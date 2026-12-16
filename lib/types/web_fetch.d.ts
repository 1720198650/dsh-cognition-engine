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
export declare const DEFAULT_POLICY: Omit<FetchPolicy, 'hosts'>;
/**
 * 地址是否属于内网/本机/保留段。覆盖 IPv4 私网 + link-local + 云元数据，
 * IPv6 的 ::1/::、ULA fc00::/7、link-local fe80::/10、多播、文档段，以及
 * IPv4-mapped ::ffff:127.0.0.1、IPv4-compatible、NAT64、6to4 等绕过写法。
 */
export declare function isPrivateAddress(raw: string): boolean;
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
export declare function checkUrl(raw: string, policy: FetchPolicy): UrlCheck;
export interface RobotsRules {
    /** 命中的 crawl-delay 毫秒（没写则 0）。 */
    crawlDelayMs: number;
    /** 是否允许抓这个位置（传 pathname + search）。 */
    allow: (target: string) => boolean;
    /** 规则来源：'specific'（命中自己那组）/ 'star'（只有 *）/ 'none'（没规则）。 */
    matched: 'specific' | 'star' | 'none';
}
/**
 * robots.txt 解析（RFC 9309）。
 *
 * 三条容易做错的规则，这里都按规范来：
 *   1. **同名 UA 的多段规则要合并**（§2.2.1），不能只取第一组；
 *   2. 有匹配自己 UA 的组时**整组用自己那组**，`*` 组不参与；
 *   3. 规则匹配最长者优先，等长时 Allow 胜（§2.2.2）；`*` / `$` 是规范里的 MUST（§2.2.3）。
 */
export declare function parseRobots(text: string, userAgent: string): RobotsRules;
export interface FetchResult {
    ok: boolean;
    status: number;
    finalUrl: string;
    contentType: string;
    text: string;
    bytes: number;
    reason?: string;
}
/** 测试可注入的依赖：DNS 解析与 fetch（不在测试里碰真网络）。 */
export interface FetchDeps {
    lookup?: (hostname: string) => Promise<Array<{
        address: string;
        family?: number;
    }>>;
    fetch?: typeof fetch;
}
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
export declare function resolveTargets(url: URL, policy: FetchPolicy, deps?: FetchDeps): Promise<ResolveOutcome>;
/**
 * 把「校验过的地址」做成 net/http 的 lookup 回调。
 *
 * Node 的 http(s).request / net.connect 用它来把主机名换成 IP。这里**不调用任何 DNS**，
 * 只返回传入的白名单地址——连接的目标就是前面校验过的那个 IP，不存在二次解析。
 * 兼容两种调用方式：`cb(err, address, family)` 与 `{all:true}` 时的 `cb(err, addresses)`。
 */
export declare function makePinnedLookup(addresses: ReadonlyArray<ValidatedAddress>): (hostname: string, optionsOrCallback: {
    all?: boolean;
    family?: number;
} | ((...args: unknown[]) => void), maybeCallback?: (...args: unknown[]) => void) => void;
/**
 * 解析后的地址校验：DNS 可能把白名单域名解析到 127.0.0.1 / 10.x / ::ffff:169.254.169.254，
 * 只查 URL 字面量挡不住这个（DNS rebinding / 内网域名）。每一跳都要查。
 */
export declare function resolutionReason(url: URL, policy: FetchPolicy, deps?: FetchDeps): Promise<string | undefined>;
/**
 * 抓一个页面（不含 robots 检查与限速，那些由调用方先做）。
 *
 * 重定向不再交给 fetch `redirect:'follow'`：手动逐跳（最多 policy.maxRedirects），
 * 每一跳都重跑 checkUrl（协议/白名单/私网字面量）+ resolutionReason（DNS 落点）。
 * 302 → localhost / 私网 / 云元数据 / 映射 IPv6 一律拒绝。
 */
export declare function fetchOnce(url: string, policy: FetchPolicy, deps?: FetchDeps): Promise<FetchResult>;
/** 白名单持久化：域名数组，落一个 JSON 文件。 */
export declare class WhitelistStore {
    readonly filePath: string;
    private cache;
    constructor(options: {
        filePath: string;
    });
    private load;
    private save;
    list(): string[];
    add(host: string): {
        hosts: string[];
        added: boolean;
    };
    remove(host: string): {
        hosts: string[];
        removed: boolean;
    };
}
/** 每站点的上次抓取时间，用来做限速。 */
export declare class FetchThrottle {
    private readonly last;
    private readonly clock;
    constructor(clock?: () => number);
    /** 返回还需要等多少毫秒（0 表示可以立刻抓）。 */
    waitMs(host: string, intervalMs: number): number;
    mark(host: string): void;
}
