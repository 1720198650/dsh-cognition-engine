/**
 * src/web_fetch.ts — L2 白名单抓取（唯一会主动联网的模块）。
 *
 * 设计底线（写死在代码里，不靠"记得"）：
 *   - 只允许 http/https，且**必须在白名单域名内**；空白名单 = 一律拒绝。
 *   - 封掉本机与内网地址（SSRF）：localhost / 127.* / 10.* / 172.16-31.* / 192.168.* / ::1 / .local
 *   - 遵守 robots.txt：Disallow 路径不抓，Crawl-delay 参与限速。
 *   - 限速：同一站点两次抓取间隔 ≥ max(crawlDelay, 3 秒)。
 *   - 上限：单页 2MB、15 秒超时、最多 3 次重定向。
 *
 * 抓回来的正文一律走 extractText 当**数据**处理（剥脚本/注释/零宽 + 标可疑句式），
 * 与收件箱同一条管道，不允许网页内容直接影响指令。
 *
 * 零依赖：只用 Node 全局 fetch。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';

export interface FetchPolicy {
  /** 允许的域名（含子域）。空数组 = 一律拒绝。 */
  hosts: string[];
  /** 同站点最小间隔毫秒（robots 的 crawl-delay 若更大则取大者）。 */
  minIntervalMs: number;
  /** 单页最大字节数。 */
  maxBytes: number;
  /** 单次请求超时毫秒。 */
  timeoutMs: number;
  /** 最大重定向次数。 */
  maxRedirects: number;
  userAgent: string;
  /**
   * 允许抓本机回环地址。**只给本地自测用**，默认 false。
   * 生产语义是「封内网」，打开它会破坏这条保证，所以必须显式开。
   */
  allowLoopback?: boolean;
}

export const DEFAULT_POLICY: Omit<FetchPolicy, 'hosts'> = {
  minIntervalMs: 3000,
  maxBytes: 2 * 1024 * 1024,
  timeoutMs: 15000,
  maxRedirects: 3,
  userAgent: 'dsh-cognition-engine/0.13 (+local reading assistant)',
  allowLoopback: false,
};

function bareHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '');
}

function ipv4Blocked(parts: readonly number[]): boolean {
  const [a = 0, b = 0, c = 0] = parts;
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local，含云元数据 169.254.169.254
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 0 && c === 171) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** 把 IPv6 字面量拆成 8 个 hextet；不合法返回 undefined。支持 `::`、结尾嵌入的 IPv4。 */
function ipv6Hextets(raw: string): number[] | undefined {
  let text = raw.toLowerCase();
  const zone = text.indexOf('%');
  if (zone >= 0) text = text.slice(0, zone);
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted !== null) {
    const octets = dotted.slice(1, 5).map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return undefined;
    text = text.slice(0, dotted.index) + `${((octets[0]! << 8) | octets[1]!).toString(16)}:${((octets[2]! << 8) | octets[3]!).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  const parse = (part: string): number[] =>
    part.length === 0 ? [] : part.split(':').map((piece) => (/^[0-9a-f]{1,4}$/.test(piece) ? parseInt(piece, 16) : NaN));
  const left = parse(halves[0] ?? '');
  const right = halves.length === 2 ? parse(halves[1] ?? '') : [];
  const missing = 8 - left.length - right.length;
  if (left.some(Number.isNaN) || right.some(Number.isNaN)) return undefined;
  if (halves.length === 1) return left.length === 8 ? left : undefined;
  if (missing < 1) return undefined;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

/**
 * 地址是否属于内网/本机/保留段。覆盖 IPv4 私网 + link-local + 云元数据，
 * IPv6 的 ::1/::、ULA fc00::/7、link-local fe80::/10、多播、文档段，以及
 * IPv4-mapped ::ffff:127.0.0.1、IPv4-compatible、NAT64、6to4 等绕过写法。
 */
export function isPrivateAddress(raw: string): boolean {
  const host = bareHost(raw);
  if (isIP(host) === 4) {
    const parts = host.split('.').map(Number);
    return ipv4Blocked(parts);
  }
  if (isIP(host) === 6) {
    const h = ipv6Hextets(host);
    if (h === undefined) return true; // 解析不了就按不安全处理
    const allZero = h.every((n) => n === 0);
    if (allZero) return true; // ::
    if (h.slice(0, 7).every((n) => n === 0) && h[7] === 1) return true; // ::1
    if ((h[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((h[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((h[0]! & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
    if ((h[0]! & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // 2001:db8::/32 docs
    if (h[0] === 0x0064 && h[1] === 0xff9b && h.slice(2, 6).every((n) => n === 0)) {
      return ipv4Blocked([h[6]! >> 8, h[6]! & 0xff, h[7]! >> 8, h[7]! & 0xff]);
    }
    if (h.slice(0, 5).every((n) => n === 0) && h[5] === 0xffff) {
      return ipv4Blocked([h[6]! >> 8, h[6]! & 0xff, h[7]! >> 8, h[7]! & 0xff]); // ::ffff:a.b.c.d
    }
    if (h.slice(0, 6).every((n) => n === 0)) {
      return ipv4Blocked([h[6]! >> 8, h[6]! & 0xff, h[7]! >> 8, h[7]! & 0xff]); // IPv4-compatible
    }
    if (h[0] === 0x2002) {
      return ipv4Blocked([h[1]! >> 8, h[1]! & 0xff, h[2]! >> 8, h[2]! & 0xff]); // 6to4
    }
    return false;
  }
  const hostname = host.replace(/^\[|\]$/g, '');
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan')
  );
}

function isPrivateHost(host: string): boolean {
  return isPrivateAddress(host);
}

export interface UrlCheck {
  ok: boolean;
  url?: URL;
  host?: string;
  reason?: string;
}

/**
 * 校验一个 URL 能不能抓。
 *
 * 白名单只认域名后缀边界：白名单里有 `example.com` 时 `a.example.com` 允许，
 * 但 `notexample.com` 不允许（避免后缀匹配被绕过）。
 */
export function checkUrl(raw: string, policy: FetchPolicy): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: '不是合法的网址（要带 http:// 或 https://）' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: '只支持 http/https，不允许 ' + url.protocol };
  }
  const host = url.hostname.toLowerCase();
  if (host.length === 0) return { ok: false, reason: '网址没有域名' };
  if (isPrivateHost(host) && policy.allowLoopback !== true) {
    return { ok: false, reason: '拒绝抓取本机/内网地址（' + host + '）' };
  }
  const hosts = policy.hosts.map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0);
  if (hosts.length === 0) {
    return { ok: false, reason: '白名单是空的：先把域名加进白名单再抓', host };
  }
  const allowed = hosts.some((base) => host === base || host.endsWith('.' + base));
  if (!allowed) {
    return { ok: false, reason: '域名不在白名单里：' + host, host };
  }
  return { ok: true, url, host };
}

export interface RobotsRules {
  /** 命中的 crawl-delay 毫秒（没写则 0）。 */
  crawlDelayMs: number;
  /** 是否允许抓这个位置（传 pathname + search）。 */
  allow: (target: string) => boolean;
  /** 规则来源：'specific'（命中自己那组）/ 'star'（只有 *）/ 'none'（没规则）。 */
  matched: 'specific' | 'star' | 'none';
}

/** 把 robots 的一条路径规则编译成正则：`*` 是任意序列，结尾 `$` 是行尾锚点（RFC 9309 §2.2.3）。 */
function compileRule(pattern: string): { test: (target: string) => boolean; weight: number } {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escape = (part: string): string => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const source = body.split('*').map(escape).join('.*');
  let re: RegExp;
  try {
    re = new RegExp('^' + source + (anchored ? '$' : ''));
  } catch {
    // 规则写坏了就当成不匹配，别让一条坏规则把整站封死
    return { test: () => false, weight: 0 };
  }
  // 具体性按规则字面长度算（去掉通配符），与"最长匹配优先"一致
  return { test: (target: string) => re.test(target), weight: body.replace(/\*/g, '').length };
}

/**
 * robots.txt 解析（RFC 9309）。
 *
 * 三条容易做错的规则，这里都按规范来：
 *   1. **同名 UA 的多段规则要合并**（§2.2.1），不能只取第一组；
 *   2. 有匹配自己 UA 的组时**整组用自己那组**，`*` 组不参与；
 *   3. 规则匹配最长者优先，等长时 Allow 胜（§2.2.2）；`*` / `$` 是规范里的 MUST（§2.2.3）。
 */
export function parseRobots(text: string, userAgent: string): RobotsRules {
  interface Group {
    agents: string[];
    rules: Array<{ allow: boolean; pattern: string }>;
    crawlDelayMs: number;
  }
  const groups: Group[] = [];
  let current: Group | undefined;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (line.length === 0) continue;
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const field = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();

    if (field === 'user-agent') {
      if (current === undefined || !lastWasAgent) {
        current = { agents: [], rules: [], crawlDelayMs: 0 };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current === undefined) continue;
    if (field === 'disallow') {
      // 空 Disallow 是"没有限制"，不是"禁全站"
      if (value.length > 0) current.rules.push({ allow: false, pattern: value });
    }
    if (field === 'allow' && value.length > 0) current.rules.push({ allow: true, pattern: value });
    if (field === 'crawl-delay') {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.crawlDelayMs = Math.round(seconds * 1000);
    }
  }

  const tokens = userAgent.toLowerCase().split(/[^a-z0-9._-]+/).filter((token) => token.length > 0);
  // 自己 UA 的匹配组（可能多段），取"UA 名最长"的那一类；同长度的全并进来
  let bestAgentLength = 0;
  const specific: Group[] = [];
  for (const group of groups) {
    for (const agent of group.agents) {
      if (agent === '*' || agent.length === 0) continue;
      if (!tokens.includes(agent)) continue;
      if (agent.length > bestAgentLength) {
        bestAgentLength = agent.length;
        specific.length = 0;
        specific.push(group);
      } else if (agent.length === bestAgentLength && !specific.includes(group)) {
        specific.push(group);
      }
    }
  }

  const chosen = specific.length > 0 ? specific : groups.filter((group) => group.agents.includes('*'));
  const matched: RobotsRules['matched'] = specific.length > 0 ? 'specific' : chosen.length > 0 ? 'star' : 'none';
  const crawlDelayMs = chosen.reduce((max, group) => Math.max(max, group.crawlDelayMs), 0);

  const rules = chosen
    .flatMap((group) => group.rules)
    .map((rule) => ({ allow: rule.allow, ...compileRule(rule.pattern) }));

  return {
    crawlDelayMs,
    matched,
    allow(target: string): boolean {
      let best: { allow: boolean; weight: number } | undefined;
      for (const rule of rules) {
        if (!rule.test(target)) continue;
        if (best === undefined || rule.weight > best.weight || (rule.weight === best.weight && rule.allow)) {
          best = { allow: rule.allow, weight: rule.weight };
        }
      }
      return best === undefined ? true : best.allow;
    },
  };
}

export interface FetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  text: string;
  bytes: number;
  reason?: string;
}

/** 只读 body 到上限，避免一个巨大页面把内存吃光。 */
async function readCapped(response: Response, maxBytes: number): Promise<{ text: string; bytes: number; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return { text: buffer.toString('utf8'), bytes: buffer.length, truncated: buffer.length > maxBytes };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value === undefined) continue;
    size += value.length;
    if (size > maxBytes) {
      chunks.push(value.subarray(0, Math.max(0, value.length - (size - maxBytes))));
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), bytes: Math.min(size, maxBytes), truncated };
}

/** 测试可注入的依赖：DNS 解析与 fetch（不在测试里碰真网络）。 */
export interface FetchDeps {
  lookup?: (hostname: string) => Promise<Array<{ address: string; family?: number }>>;
  fetch?: typeof fetch;
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** 一个已校验地址（family 总是 4 或 6）。 */
export interface ValidatedAddress {
  address: string;
  family: 4 | 6;
}

export interface ResolveOutcome {
  ok: boolean;
  addresses: ValidatedAddress[];
  reason?: string;
}

/**
 * 解析并校验本次要连接的地址（**钉住用的就是这份结果**）。
 *
 * 之前的版本只做 `resolutionReason`（查一遍、判一遍），真正 fetch 时还会再解析一次——
 * 两次之间 TTL=0 的域名可以换答案（DNS rebinding TOCTOU）。现在把校验过的地址列表
 * 直接交给连接的 `lookup`（见 makePinnedLookup），连接阶段不再问系统 DNS。
 */
export async function resolveTargets(url: URL, policy: FetchPolicy, deps: FetchDeps = {}): Promise<ResolveOutcome> {
  const host = bareHost(url.hostname);
  const literal = isIP(host);
  if (literal !== 0) {
    if (isPrivateAddress(host) && policy.allowLoopback !== true) {
      return { ok: false, addresses: [], reason: '拒绝抓取本机/内网地址（' + host + '）' };
    }
    return { ok: true, addresses: [{ address: host, family: literal === 6 ? 6 : 4 }] };
  }
  let raw: Array<{ address: string; family?: number }>;
  try {
    raw = deps.lookup !== undefined ? await deps.lookup(host) : await dnsLookup(host, { all: true, verbatim: true });
  } catch (error) {
    return { ok: false, addresses: [], reason: `DNS 解析失败（${host}）：${error instanceof Error ? error.message : String(error)}` };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, addresses: [], reason: `DNS 没有解析结果（${host}）` };
  const addresses: ValidatedAddress[] = [];
  for (const item of raw) {
    const address = String(item.address ?? '').trim();
    const family = isIP(address);
    if (family === 0) continue; // 非法地址不进入钉住列表（更不会落到后面的 DNS）
    if (policy.allowLoopback !== true && isPrivateAddress(address)) {
      return { ok: false, addresses: [], reason: `域名 ${host} 解析到本机/内网地址 ${address}，已拒绝` };
    }
    addresses.push({ address, family: family === 6 ? 6 : 4 });
  }
  if (addresses.length === 0) return { ok: false, addresses: [], reason: `DNS 没有可用地址（${host}）` };
  return { ok: true, addresses };
}

/**
 * 把「校验过的地址」做成 net/http 的 lookup 回调。
 *
 * Node 的 http(s).request / net.connect 用它来把主机名换成 IP。这里**不调用任何 DNS**，
 * 只返回传入的白名单地址——连接的目标就是前面校验过的那个 IP，不存在二次解析。
 * 兼容两种调用方式：`cb(err, address, family)` 与 `{all:true}` 时的 `cb(err, addresses)`。
 */
export function makePinnedLookup(
  addresses: ReadonlyArray<ValidatedAddress>,
): (
  hostname: string,
  optionsOrCallback: { all?: boolean; family?: number } | ((...args: unknown[]) => void),
  maybeCallback?: (...args: unknown[]) => void,
) => void {
  return (hostname, optionsOrCallback, maybeCallback) => {
    const options = typeof optionsOrCallback === 'function' ? {} : optionsOrCallback;
    const callback = typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback;
    if (callback === undefined) return;
    const family = options.family === 4 || options.family === 6 ? options.family : 0;
    const list = family === 0 ? addresses : addresses.filter((item) => item.family === family);
    if (list.length === 0) {
      const error = new Error(`没有可用的已校验地址（${hostname}）`) as NodeJS.ErrnoException;
      error.code = 'ENOTFOUND';
      callback(error);
      return;
    }
    if (options.all === true) {
      callback(null, list.map((item) => ({ address: item.address, family: item.family })));
    } else {
      callback(null, list[0]!.address, list[0]!.family);
    }
  };
}

/**
 * 用 node:http(s) 发一次 GET：`lookup` 钉死为已校验地址，不交给全局 fetch 重新解析 DNS。
 * （Node 自带的 fetch/undici 不接受自定义 lookup，也没有零依赖的公开入口改 dispatcher，
 * 所以这里用标准库直接发请求；返回 WHATWG Response 让后续读取逻辑与测试假 fetch 共用。）
 */
function pinnedGet(url: URL, addresses: ReadonlyArray<ValidatedAddress>, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  return new Promise((resolvePromise, rejectPromise) => {
    const requester = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = requester(
      url,
      {
        method: 'GET',
        headers,
        signal,
        lookup: makePinnedLookup(addresses) as never,
      },
      (res) => {
        try {
          const status = typeof res.statusCode === 'number' ? res.statusCode : 502;
          const outHeaders = new Headers();
          for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) {
            outHeaders.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!);
          }
          if (status === 204 || status === 205 || status === 304) {
            res.resume();
            resolvePromise(new Response(null, { status, headers: outHeaders }));
            return;
          }
          const body = Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>;
          resolvePromise(new Response(body, { status, headers: outHeaders }));
        } catch (error) {
          res.destroy();
          rejectPromise(error);
        }
      },
    );
    req.on('error', rejectPromise);
    req.end();
  });
}

function fetchFailure(finalUrl: string, reason: string, status = 0): FetchResult {
  return { ok: false, status, finalUrl, contentType: '', text: '', bytes: 0, reason };
}

/**
 * 解析后的地址校验：DNS 可能把白名单域名解析到 127.0.0.1 / 10.x / ::ffff:169.254.169.254，
 * 只查 URL 字面量挡不住这个（DNS rebinding / 内网域名）。每一跳都要查。
 */
export async function resolutionReason(
  url: URL,
  policy: FetchPolicy,
  deps: FetchDeps = {},
): Promise<string | undefined> {
  const outcome = await resolveTargets(url, policy, deps);
  return outcome.ok ? undefined : (outcome.reason ?? 'DNS 校验失败');
}

/**
 * 抓一个页面（不含 robots 检查与限速，那些由调用方先做）。
 *
 * 重定向不再交给 fetch `redirect:'follow'`：手动逐跳（最多 policy.maxRedirects），
 * 每一跳都重跑 checkUrl（协议/白名单/私网字面量）+ resolutionReason（DNS 落点）。
 * 302 → localhost / 私网 / 云元数据 / 映射 IPv6 一律拒绝。
 */
export async function fetchOnce(url: string, policy: FetchPolicy, deps: FetchDeps = {}): Promise<FetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), policy.timeoutMs);
  const callFetch = deps.fetch ?? fetch;
  try {
    let current = url;
    for (let hop = 0; ; hop += 1) {
      const checked = checkUrl(current, policy);
      if (!checked.ok || checked.url === undefined) {
        return fetchFailure(current, checked.reason ?? '网址不允许抓取');
      }
      const targets = await resolveTargets(checked.url, policy, deps);
      if (!targets.ok) return fetchFailure(current, targets.reason ?? 'DNS 校验失败');

      const headers = { 'user-agent': policy.userAgent, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' };
      // 生产路径（没有注入 deps.fetch）：连接只认上面校验过的地址（DNS 钉住）。
      // 测试注入 deps.fetch 时仍走假 fetch（不发真请求），校验逻辑相同。
      const response =
        deps.fetch !== undefined
          ? await callFetch(current, { redirect: 'manual', signal: controller.signal, headers })
          : await pinnedGet(checked.url, targets.addresses, headers, controller.signal);

      const location = response.headers.get('location');
      if (REDIRECT_STATUS.has(response.status) && location !== null && location.length > 0) {
        if (hop >= policy.maxRedirects) {
          return fetchFailure(current, `重定向次数超过上限（${policy.maxRedirects}）`, response.status);
        }
        let next: string;
        try {
          next = new URL(location, current).toString();
        } catch {
          return fetchFailure(current, '重定向 Location 不是合法网址：' + location, response.status);
        }
        const nextChecked = checkUrl(next, policy);
        if (!nextChecked.ok) {
          return fetchFailure(next, '重定向落点不允许：' + (nextChecked.reason ?? '不在白名单内'), response.status);
        }
        try {
          await response.body?.cancel();
        } catch {
          /* 取消响应体失败不影响下一跳 */
        }
        current = next;
        continue;
      }

      const contentType = response.headers.get('content-type') ?? '';
      const capped = await readCapped(response, policy.maxBytes);
      return {
        ok: response.ok,
        status: response.status,
        finalUrl: current,
        contentType,
        text: capped.text,
        bytes: capped.bytes,
        ...(capped.truncated ? { reason: `页面超过 ${policy.maxBytes} 字节，已截断` } : {}),
      };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      contentType: '',
      text: '',
      bytes: 0,
      reason: /abort/i.test(message) ? `请求超时（${policy.timeoutMs}ms）` : message,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 白名单持久化：域名数组，落一个 JSON 文件。 */
export class WhitelistStore {
  readonly filePath: string;
  private cache: string[] | undefined;

  constructor(options: { filePath: string }) {
    this.filePath = options.filePath;
  }

  private load(): string[] {
    if (this.cache !== undefined) return this.cache;
    this.cache = [];
    if (!existsSync(this.filePath)) return this.cache;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '')) as { hosts?: unknown };
      if (Array.isArray(parsed.hosts)) {
        this.cache = parsed.hosts.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase()).filter((item) => item.length > 0);
      }
    } catch {
      this.cache = [];
    }
    return this.cache;
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify({ hosts: this.load() }, null, 2), 'utf8');
  }

  list(): string[] {
    return [...this.load()];
  }

  add(host: string): { hosts: string[]; added: boolean } {
    const clean = host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (clean.length === 0) throw new Error('域名不能为空');
    if (isPrivateHost(clean)) throw new Error('不能把本机/内网地址加进白名单：' + clean);
    const hosts = this.load();
    if (hosts.includes(clean)) return { hosts: [...hosts], added: false };
    hosts.push(clean);
    this.save();
    return { hosts: [...hosts], added: true };
  }

  remove(host: string): { hosts: string[]; removed: boolean } {
    const clean = host.trim().toLowerCase();
    const hosts = this.load();
    const index = hosts.indexOf(clean);
    if (index < 0) return { hosts: [...hosts], removed: false };
    hosts.splice(index, 1);
    this.save();
    return { hosts: [...hosts], removed: true };
  }
}

/** 每站点的上次抓取时间，用来做限速。 */
export class FetchThrottle {
  private readonly last = new Map<string, number>();
  private readonly clock: () => number;

  constructor(clock: () => number = () => Date.now()) {
    this.clock = clock;
  }

  /** 返回还需要等多少毫秒（0 表示可以立刻抓）。 */
  waitMs(host: string, intervalMs: number): number {
    const previous = this.last.get(host);
    if (previous === undefined) return 0;
    const elapsed = this.clock() - previous;
    return Math.max(0, intervalMs - elapsed);
  }

  mark(host: string): void {
    this.last.set(host, this.clock());
  }
}
