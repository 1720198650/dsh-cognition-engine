/**
 * src/injection_log.ts — 注入快照 + 反馈识别 + 轮次跟踪
 *
 * 解决的问题：整个「学习」链条是断的——
 *
 *   模型使用准则 → 没人记录用得对不对 → 蒸馏时模型自己评自己
 *
 * appliedGood / appliedBad 字段早就有了，但没有自动来源。
 * 这里补上三个东西：
 *   1. 每轮注入了哪些准则（快照）
 *   2. 用户下一轮的反应（纠正 / 确认）→ 回写给上一轮的准则
 *   3. 用宿主真实轮次推进状态机（见 TurnFeedbackTracker）
 *
 * ## v2：为什么必须改成按「真实轮次」记
 *
 * v1 把 `record()` 放在 `buildInjectedContext()` 里，而这个函数有三个调用点：
 * 系统提示段（每次拼提示都调）、页面 `/state` 快照（面板每 2 秒轮询一次）、
 * `/injected` 路由。结果 2026-11-05 实测：88 分钟写了 2432 行，
 * 其中绝大多数是面板轮询，真正的用户轮次只有几十个。
 *
 * 这不是「日志多了一点」，而是**整个度量被污染**：轮次号变成轮询计数器，
 * 「注入→反馈」的归因链断了。
 *
 * v2 的做法：
 *   - 渲染函数**纯化**（不再有副作用），面板轮询多少次都不写一行；
 *   - 只在宿主的 `session/event` 上推进：turn/start 记本轮注入，
 *     turn/end 用这一轮的用户消息给上一轮打分——一轮 1 行（有反馈时 2 行）。
 *   - 旧行（没有 `v: 2`）读的时候直接跳过，不动文件、不删数据。
 *
 * 关键设计：**单次纠正不降级**。
 * ReasoningBank 的结论：判官只有 72.7% 准确，但 70–90% 噪声下性能不敏感。
 * 所以累计 appliedBad ≥ 3 且 > appliedGood 才进入 disputed（由 playbook.markUsage 处理）。
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { resolveDataFile } from './util.ts';
import type { InjectionBlock, InjectionBudgetInfo, InjectionDropped } from './auto_gate.ts';

/** 当前记录格式版本。旧行没有这个字段，读取时跳过。 */
export const INJECTION_LOG_VERSION = 2;

/** 一条注入快照（一轮一行）。 */
export interface InjectionSnapshot {
  /** 记录格式版本；v1 没有这个字段。 */
  v?: number;
  at: number;
  sessionId: string;
  /** 宿主给的轮次号（session/event 的 turn/start.data.turn）。 */
  turn: number;
  /** 本轮注入的准则 id。 */
  ruleIds: string[];
  /** 注入总字符数。 */
  chars: number;
  /** 反馈回写状态：pending 还没判定，scored 已回写，neutral 判定为中性的。 */
  verdict?: 'pending' | 'scored' | 'neutral';
  /** 回写时的反馈类型。 */
  feedback?: FeedbackKind;
  /** S6A：结构化注入块（commit 冻结快照派生写入） */
  blocks?: InjectionBlock[];
  /** S6A：注入预算/已用/剩余 */
  budget?: InjectionBudgetInfo;
  /** S6A：被挤掉/裁剪项（只记字数与原因） */
  dropped?: InjectionDropped[];
}

export interface InjectionDetails {
  blocks?: InjectionBlock[];
  budget?: InjectionBudgetInfo;
  dropped?: InjectionDropped[];
}

/** 用户反应的判定结果。 */
export type FeedbackKind = 'correction' | 'confirmation' | 'neutral' | 'implicitOk';

/**
 * `markVerdict` 的结果（OPS-04）。
 *
 * 三种 outcome 必须分开，不能都塌成「空数组」：
 * - `applied`：判定成功写回
 * - `already-judged`：之前已判定过（幂等），**正常**
 * - `missing`：内存窗口里找不到这轮，**说明判定丢了**——这条会永远停在 pending
 */
export interface VerdictResult {
  /** 命中并生效时这轮的准则 id；其余情况为空数组。 */
  ruleIds: string[];
  outcome: 'applied' | 'already-judged' | 'missing';
}

/**
 * 纠正信号。
 *
 * 只用正则，**不调 LLM**：每轮都调成本太高；正则能覆盖绝大多数明确表达，
 * 剩下的靠其他信号（比如用户直接改代码）补。
 *
 * 注意：要匹配「开头」或「独立短句」，避免「不是这样，但也差不多」这种误判。
 * 也要匹配「整句只有这个词」的情况——用户最常见的反馈就是「不对」两个字，没有标点。
 */
const CORRECTION_PATTERNS: RegExp[] = [
  /^(不对|错了|不是这样|不是这个意思|你搞错|搞错了|弄错了|算错了|理解错了|误会了)[，。,.!！\s]/,
  /^(不对|错了|不是这样|不是这个意思|你搞错了?|弄错了|算错了|理解错了|误会了)$/,
  /^(重新|重来|再做一次|再试试)/,
  /(你)?(刚才|上次)(说的|做的)(不对|错了)/,
];

/**
 * 确认信号。
 *
 * 刻意**只收明确肯定**。v1 把「可以 / 好的 / 行 / 嗯」也算确认，
 * 但这些词多半是「同意下一步动作」而不是「你这条准则用对了」，
 * 误判会直接抬高 appliedGood，把整条证据链洗白。
 */
const CONFIRMATION_PATTERNS: RegExp[] = [
  /^(没错|是的|对的|正确|就是这样|正解|完美|完全正确)$/,
  /^(对|是的|没错|就是这样|正确)[，。,.!！\s]/,
  // 「继续」只在整句时算——「继续做 X」是在下指令，不是确认
  /^(继续|接着来|下一步)$/,
];

/**
 * 判定用户这句话是「纠正」「确认」还是「中性」。
 *
 * 只取消息**开头**前 30 字判断——用户的反应通常在句首。
 */
export function classifyFeedback(message: string): FeedbackKind {
  const head = message.trim().slice(0, 30);
  if (head.length === 0) return 'neutral';
  for (const re of CORRECTION_PATTERNS) if (re.test(head)) return 'correction';
  for (const re of CONFIRMATION_PATTERNS) if (re.test(head)) return 'confirmation';
  return 'neutral';
}

/**
 * 从一条 user 消息里取出纯文本。
 *
 * 宿主的 `UserMessage.content` 是内容块数组（text / image / file / tool-*），
 * 一条用户消息还可能被拆成多个事件（见 session 日志）。这里只拼 text 块，
 * 图片和附件对「用户在说什么」没有贡献。
 *
 * 写成容错形式：宿主换了表示法也不要抛异常——事件监听器里抛错会污染会话。
 */
export function extractUserText(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message === null || typeof message !== 'object') return '';
  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
      continue;
    }
    if (block === null || typeof block !== 'object') continue;
    const typed = block as { type?: unknown; text?: unknown };
    if (typed.type === 'text' && typeof typed.text === 'string') parts.push(typed.text);
  }
  return parts.join('\n');
}

export interface InjectionLogOptions {
  filePath?: string;
  now?: () => number;
  /** 内存保留最近多少条（默认 200，足够回溯）。 */
  keepRecent?: number;
}

/**
 * 注入快照日志。
 *
 * 一轮一行 JSONL；读取时只保留最近 N 条在内存。
 * 回写反馈时用 `markVerdict()` 追加一条带 verdict 的记录（不改原行），
 * 读取时以后出现的为准——同样是「append-only」的思路。
 */
export class InjectionLog {
  private readonly filePath: string;
  private readonly clock: () => number;
  private readonly keepRecent: number;
  private snapshots: InjectionSnapshot[] = [];
  private loaded = false;
  /** 读文件时被跳过（v1 格式）的行数，供面板显示「旧日志已忽略」。 */
  private legacyRows = 0;

  constructor(options: InjectionLogOptions = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-injection.jsonl') : resolve(options.filePath);
    this.clock = options.now ?? (() => Date.now());
    this.keepRecent = options.keepRecent ?? 200;
  }

  loadSync(): boolean {
    if (this.loaded) return true;
    this.loaded = true;
    try {
      if (!existsSync(this.filePath)) return false;
      const text = readFileSync(this.filePath, 'utf8');
      const rows: InjectionSnapshot[] = [];
      let legacy = 0;
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        try {
          const row = JSON.parse(trimmed) as InjectionSnapshot;
          // v1 行是「面板轮询」和「真实轮次」混在一起的，无法区分，直接跳过。
          // 不删文件里的旧行，只是不认它们。
          if (row.v !== INJECTION_LOG_VERSION) {
            legacy += 1;
            continue;
          }
          rows.push(row);
        } catch {
          /* 单行坏了跳过 */
        }
      }
      this.legacyRows = legacy;
      // 同 (sessionId, turn) 以最后一条为准（verdict 回写是追加的）
      const map = new Map<string, InjectionSnapshot>();
      for (const r of rows) map.set(`${r.sessionId}#${r.turn}`, r);
      this.snapshots = [...map.values()].sort((a, b) => a.at - b.at).slice(-this.keepRecent);
      return true;
    } catch {
      return false;
    }
  }

  /** 记录一轮注入。 */
  record(sessionId: string, turn: number, ruleIds: string[], chars: number, details?: InjectionDetails): void {
    this.loadSync();
    const snap: InjectionSnapshot = {
      v: INJECTION_LOG_VERSION,
      at: this.clock(),
      sessionId,
      turn,
      ruleIds: [...ruleIds],
      chars,
      verdict: 'pending',
      ...(details?.blocks === undefined ? {} : { blocks: details.blocks }),
      ...(details?.budget === undefined ? {} : { budget: details.budget }),
      ...(details?.dropped === undefined ? {} : { dropped: details.dropped }),
    };
    this.snapshots.push(snap);
    if (this.snapshots.length > this.keepRecent) this.snapshots.shift();
    this.#append(snap);
  }

  /**
   * S6A：commit 成功后从冻结快照派生写入；同 (sessionId, turn) 幂等。
   * 返回是否新追加了一行（重复提交返回 duplicate，不重复记账）。
   */
  recordFromCommit(
    sessionId: string,
    turn: number,
    ruleIds: string[],
    chars: number,
    details?: InjectionDetails,
  ): { appended: boolean; outcome: 'recorded' | 'duplicate' } {
    this.loadSync();
    const existing = this.snapshots.find((s) => s.sessionId === sessionId && s.turn === turn);
    if (existing !== undefined) return { appended: false, outcome: 'duplicate' };
    this.record(sessionId, turn, ruleIds, chars, details);
    return { appended: true, outcome: 'recorded' };
  }

  /** 查询某一轮已记录的注入快照（含 commit 明细）。 */
  findByTurn(sessionId: string, turn: number): InjectionSnapshot | undefined {
    this.loadSync();
    return this.snapshots.find((s) => s.sessionId === sessionId && s.turn === turn);
  }

  /**
   * 给某一轮打反馈判定。返回命中的准则 id（供调用方批量 markUsage）。
   *
   * **OPS-04：不能再用「返回空数组」表示两种不同的事。**
   *
   * 原来签名是 `string[]`，`return []` 同时表示三种情况：
   * ① 这一轮根本没有注入记录 ② 已经判定过（幂等）③ 成功但 feedback 是 neutral。
   * 调用方无法区分，于是 ②③ 正常、① 却意味着「判定丢了」——而丢了的那条
   * 会永远停在 `pending`，没人知道。
   *
   * 依据：Anthropic《Building effective agent automations》规则 4——
   * `the post counts as sent only if Slack returns "ok": true` /
   * `If the result is unclear, it marks the run "maybe posted"`。
   * 判定失败要留痕，不能安静地当成成功。
   *
   * 实测证据：CLN-05 裁剪时 `injection.jsonl` 3498 行里 3089 条 pending（88.3%），
   * 其中多数不是「还没判定」，是判定没落上或超出 keepRecent 窗口后悬挂。
   */
  markVerdict(sessionId: string, turn: number, feedback: FeedbackKind): VerdictResult {
    this.loadSync();
    const snap = this.snapshots.find((s) => s.sessionId === sessionId && s.turn === turn);
    if (snap === undefined) return { ruleIds: [], outcome: 'missing' };
    if (snap.verdict === 'scored' || snap.verdict === 'neutral') {
      return { ruleIds: [], outcome: 'already-judged' }; // 已判定过，幂等
    }
    snap.verdict = feedback === 'neutral' ? 'neutral' : 'scored';
    snap.feedback = feedback;
    this.#append(snap);
    return {
      ruleIds: feedback === 'neutral' ? [] : [...snap.ruleIds],
      outcome: 'applied',
    };
  }

  /**
   * LRN-10：找最近「用户认可过」的轮次，用来和当前错误配成对比。
   *
   * ## 为什么需要
   *
   * **Deep Personalization §3.3（对比证据）**：
   * `Incorrectly predicted examples are s[ampled and compared with correct ones]`——
   * 只有错例时，提炼出来的规则是模糊的（「方向别判反」）；
   * 加上时间相邻的对例，规则才有判据（「同部位特写配特写；6742/6751 是跨景别」）。
   *
   * **ExpeL（arXiv:2308.10144）**：「经验」包含成功与失败。
   * 它把学习方式限制成只有 insights 或只有 retrieval 时，HotpotQA 和 ALFWorld
   * 表现出**相反的量化差异（36%/31% 和 50%/55%）**——说明单模式学习不稳。
   *
   * ## 只取 confirmation，不取 implicitOk
   *
   * `implicitOk` 是「用户没纠正」这种弱信号，拿它当「做对了」的样板会把噪声
   * 放大成判据。只有 `confirmation`（明确说「对/没错/就是这样」）才算数。
   *
   * @param sessionId 限定会话
   * @param beforeTurn 只看这个轮次之前的（默认不设限）
   * @param limit 最多取几条（默认 3，最近的优先）
   */
  confirmedSince(
    sessionId: string,
    options: { beforeTurn?: number; limit?: number } = {},
  ): InjectionSnapshot[] {
    this.loadSync();
    const limit = Math.max(1, Math.min(20, options.limit ?? 3));
    const out: InjectionSnapshot[] = [];
    for (let i = this.snapshots.length - 1; i >= 0 && out.length < limit; i -= 1) {
      const snap = this.snapshots[i]!;
      if (snap.sessionId !== sessionId) continue;
      if (snap.feedback !== 'confirmation') continue;
      if (options.beforeTurn !== undefined && snap.turn >= options.beforeTurn) continue;
      out.push(snap);
    }
    return out;
  }

  /**
   * LRN-10：在 (fromTurn, toTurn) 之间有没有发生过纠正？
   *
   * 用来判断「上次确认的样本还能不能当对例」。
   *
   * **为什么不用固定轮次窗口**：实测撞到过——最近一次确认在 124 轮前，
   * 但中间纠过 5 次，场景早变了。反过来，如果两次之间一直没出错，
   * 哪怕隔了 100 轮，那个对例仍然是有效的参照。
   * **真正的判据是「中间有没有改过」，不是「隔了多少轮」。**
   */
  hasCorrectionBetween(sessionId: string, fromTurn: number, toTurn: number): boolean {
    this.loadSync();
    for (const snap of this.snapshots) {
      if (snap.sessionId !== sessionId) continue;
      if (snap.turn <= fromTurn || snap.turn >= toTurn) continue;
      if (snap.feedback === 'correction') return true;
    }
    return false;
  }

  /**
   * 对账报告（OPS-04）：把「有多少注入没闭环」变成一个能查的数。
   *
   * 读**文件**而不是内存快照——因为悬挂的那些恰恰是已经被挤出内存窗口的，
   * 只看内存永远看不到它们。
   *
   * `stale` 的定义：超过 `staleAfterMs`（默认 7 天，与 CLN-05 的 keepDays 对齐）
   * 仍是 pending 的记录。**这些永远不会再被判定**（markVerdict 找不到它们），
   * 所以它们不是「待判定」，是「判定丢了」。
   */
  pendingReport(options: { staleAfterMs?: number; now?: number } = {}): {
    totalRecords: number;
    pending: number;
    pendingStale: number;
    scored: number;
    neutral: number;
    oldestPendingAt: number | null;
    staleAfterMs: number;
  } {
    const now = options.now ?? this.clock();
    const staleAfterMs = options.staleAfterMs ?? 7 * 24 * 60 * 60 * 1000;
    const cutoff = now - staleAfterMs;

    const merged = new Map<string, InjectionSnapshot>();
    try {
      if (existsSync(this.filePath)) {
        for (const line of readFileSync(this.filePath, 'utf8').split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed.length === 0) continue;
          try {
            const row = JSON.parse(trimmed) as InjectionSnapshot;
            if (row.v !== INJECTION_LOG_VERSION) continue;
            if (typeof row.sessionId !== 'string') continue;
            merged.set(`${row.sessionId}#${row.turn}`, row);
          } catch {
            /* 坏行跳过 */
          }
        }
      }
    } catch {
      /* 读不到就给全零，调用方会看到「没法对账」而不是假的好消息 */
    }

    let pending = 0;
    let pendingStale = 0;
    let scored = 0;
    let neutral = 0;
    let oldestPendingAt: number | null = null;
    for (const row of merged.values()) {
      if (row.verdict === 'pending' || row.verdict === undefined) {
        pending += 1;
        if (row.at < cutoff) pendingStale += 1;
        if (oldestPendingAt === null || row.at < oldestPendingAt) oldestPendingAt = row.at;
      } else if (row.verdict === 'scored') scored += 1;
      else if (row.verdict === 'neutral') neutral += 1;
    }

    return {
      totalRecords: merged.size,
      pending,
      pendingStale,
      scored,
      neutral,
      oldestPendingAt,
      staleAfterMs,
    };
  }

  /** 最近 N 条快照（新的在前）。 */
  recent(limit = 10): InjectionSnapshot[] {
    this.loadSync();
    return this.snapshots.slice(-limit).reverse();
  }

  /** 找最近一轮（用于手动 `/feedback` 与排查）。 */
  latest(sessionId?: string): InjectionSnapshot | undefined {
    this.loadSync();
    const pool = sessionId === undefined ? this.snapshots : this.snapshots.filter((s) => s.sessionId === sessionId);
    return pool[pool.length - 1];
  }

  statistics(): {
    total: number;
    pending: number;
    corrected: number;
    confirmed: number;
    /** MOD-11：注入后用户没纠正、继续推进的轮次数（弱正信号）。 */
    implicitOk: number;
    /** v1 旧行数（已被跳过）；大于 0 说明这个文件里有历史噪声。 */
    legacyRows: number;
  } {
    this.loadSync();
    let pending = 0;
    let corrected = 0;
    let confirmed = 0;
    let implicitOk = 0;
    for (const s of this.snapshots) {
      if (s.verdict === 'pending' || s.verdict === undefined) pending += 1;
      else if (s.feedback === 'correction') corrected += 1;
      else if (s.feedback === 'confirmation') confirmed += 1;
      else if (s.feedback === 'implicitOk') implicitOk += 1;
    }
    return { total: this.snapshots.length, pending, corrected, confirmed, implicitOk, legacyRows: this.legacyRows };
  }

  get path(): string {
    return this.filePath;
  }

  /**
   * 裁剪日志文件（CLN-05）。**只动文件，不动内存快照。**
   *
   * ## 为什么需要裁
   *
   * 这个文件是 append-only：`record` 追加一行，`markVerdict` 再追加一行（不改原行）。
   * 2026-11-25 实测：**3498 行 / 603.9 KB，20 天，每天约 175 行 / 30 KB**，
   * 其中 **pending 占 3089 条（88.3%）**。
   *
   * ## 为什么这 3089 条 pending 是死数据
   *
   * `markVerdict` 只在 `this.snapshots` 里找目标轮次，而 `snapshots`
   * 最多 `keepRecent`（默认 200）条、只覆盖约 1.1 天的量。
   * 找不到就 `return []`，什么也不写。
   * **所以超出 200 条窗口的 pending 行，永远不会变成 scored/neutral。**
   *
   * ## 裁剪规则（按 slackoutbox 的 terminal-row 语义）
   *
   * - **终态行全留**（`verdict` 不是 pending）：它们是 MOD-02 归因链的证据，
   *   删了就断链。不论多旧都留。
   * - **最近 keepDays 天的行全留**：可能还在判定窗口内。
   * - **其余**（旧 + pending）删。
   *
   * `keepDays` 默认 7：内存窗口约 1.1 天，7 天是它的 6 倍余量。
   * **这是工程判断（E3），不是论文结论**——论文只说明「终态行可按窗口裁」，
   * 没说窗口多长。真实分布（每天 175 行）才是这个数字的来源。
   *
   * ## 安全性
   *
   * 先写临时文件再 rename：中途失败不会把原文件截断成半截。
   * 同一 `(sessionId, turn)` 只留最后一条——`loadSync` 本来就这么去重（第 191 行），
   * 所以写回去重后的版本对读取方是等价的。
   */
  prune(options: { keepDays?: number; now?: number; dryRun?: boolean } = {}): {
    /** 原始行数（含 v1 旧格式）。 */
    beforeLines: number;
    /** 去重后的当前格式记录数。 */
    beforeRecords: number;
    /** v1 旧格式行数——这些本来就不被 loadSync 认，裁剪时一并清掉。 */
    legacyLines: number;
    /** 写回后的行数。 */
    afterLines: number;
    /** 实际删掉的行数（beforeLines - afterLines），这才是文件瘦身量。 */
    removedLines: number;
    /** 去重后删掉的记录数（beforeRecords - afterRecords）。 */
    removedRecords: number;
    keptTerminal: number;
    keptRecent: number;
  } {
    this.loadSync();
    const keepDays = options.keepDays ?? 7;
    const dryRun = options.dryRun === true;
    const now = options.now ?? this.clock();
    const cutoff = now - keepDays * 24 * 60 * 60 * 1000;

    // 读原始行（不去重），按 (sessionId#turn) 归并，保留最后一条。
    //
    // 注意：**必须分开统计「行数」和「记录数」。** 2026-11-25 实测这个文件
    // 3498 行里只有 924 行是当前格式（v2），其余 2574 行是 v1 旧格式——
    // 而 v2 去重后只有 515 条唯一记录。只报「删了 71 条」会让人以为没效果，
    // 实际文件从 3498 行瘦到 444 行。
    const raw: InjectionSnapshot[] = [];
    let beforeLines = 0;
    let legacyLines = 0;
    try {
      if (!existsSync(this.filePath)) {
        return {
          beforeLines: 0,
          beforeRecords: 0,
          legacyLines: 0,
          afterLines: 0,
          removedLines: 0,
          removedRecords: 0,
          keptTerminal: 0,
          keptRecent: 0,
        };
      }
      for (const line of readFileSync(this.filePath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        beforeLines += 1;
        try {
          const row = JSON.parse(trimmed) as InjectionSnapshot;
          if (row.v !== INJECTION_LOG_VERSION) {
            legacyLines += 1;
            continue;
          }
          if (typeof row.sessionId === 'string') raw.push(row);
        } catch {
          /* 单行坏了跳过，跟 loadSync 一致 */
        }
      }
    } catch {
      return {
        beforeLines: 0,
        beforeRecords: 0,
        legacyLines: 0,
        afterLines: 0,
        removedLines: 0,
        removedRecords: 0,
        keptTerminal: 0,
        keptRecent: 0,
      };
    }

    const merged = new Map<string, InjectionSnapshot>();
    for (const row of raw) merged.set(`${row.sessionId}#${row.turn}`, row);

    let keptTerminal = 0;
    let keptRecent = 0;
    const kept: InjectionSnapshot[] = [];
    for (const row of merged.values()) {
      const isTerminal = row.verdict !== undefined && row.verdict !== 'pending';
      const isRecent = row.at >= cutoff;
      if (isTerminal) keptTerminal += 1;
      else if (isRecent) keptRecent += 1;
      if (isTerminal || isRecent) kept.push(row);
    }
    kept.sort((a, b) => a.at - b.at);

    // dryRun：只算不写，用来先看会删多少
    if (dryRun) {
      return {
        beforeLines,
        beforeRecords: merged.size,
        legacyLines,
        afterLines: kept.length,
        removedLines: beforeLines - kept.length,
        removedRecords: merged.size - kept.length,
        keptTerminal,
        keptRecent,
      };
    }

    // 原子写：临时文件 + rename
    const body = kept.map((row) => JSON.stringify(row)).join('\n');
    const tmp = `${this.filePath}.tmp-${this.clock()}`;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(tmp, body.length > 0 ? `${body}\n` : '', 'utf8');
      renameSync(tmp, this.filePath);
    } catch {
      try {
        if (existsSync(tmp)) rmSync(tmp, { force: true });
      } catch {
        /* 清理临时文件失败就留着，不影响主流程 */
      }
      // 写失败：文件没动，如实报告「一行没删」
      return {
        beforeLines,
        beforeRecords: merged.size,
        legacyLines,
        afterLines: beforeLines,
        removedLines: 0,
        removedRecords: 0,
        keptTerminal,
        keptRecent,
      };
    }

    return {
      beforeLines,
      beforeRecords: merged.size,
      legacyLines,
      afterLines: kept.length,
      removedLines: beforeLines - kept.length,
      removedRecords: merged.size - kept.length,
      keptTerminal,
      keptRecent,
    };
  }

  #append(snap: InjectionSnapshot): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, JSON.stringify(snap) + '\n', 'utf8');
    } catch {
      /* 落盘失败不影响内存 */
    }
  }
}

/* ------------------------------------------------------------------ */
/* 轮次跟踪：把「宿主轮次」翻译成「上一轮注入了什么 + 用户怎么反应」      */
/* ------------------------------------------------------------------ */

/** 当前应该注入的准则（由调用方从准则本现算）。 */
export interface InjectionBudget {
  ruleIds: string[];
  chars: number;
}

/** 判定出反馈后的回调（调用方负责 markUsage / 写事件日志）。 */
export interface TurnFeedbackHooks {
  /** 开新轮时调一次，取这一轮将要注入的准则。 */
  injection(): InjectionBudget;
  /** 判出非中性反馈时调一次；ruleIds 是**被测那一轮**注入的准则。 */
  onFeedback(feedback: FeedbackKind, ruleIds: string[], reaction: string, sessionId: string): void;
}

interface TurnSlot {
  turn: number;
  ruleIds: string[];
  chars: number;
  /** 这一轮的用户文本（可能由多个事件拼成）。 */
  text: string;
  /** 是否已落盘为 pending 行（避免重复写）。 */
  recorded: boolean;
}

/**
 * 用宿主真实轮次推进「注入 → 反馈」状态机。
 *
 * 时序（实测自 session 日志）：
 *
 *   agent/inbox/spliced → turn/start[T] → step/start → system/message
 *     → user/message × N（一条用户消息可能拆成多个事件）
 *     → 若干 step → turn/end[T]
 *
 * 所以：
 *   - `turn/start[T]` 时，T-1 的注入内容还在手上 → 挪进 pending；
 *   - `user/message` 累加到当前轮的 text；
 *   - `turn/end[T]` 时，用**当前轮**的 text 给 **pending（T-1）** 打分。
 *     「用户对上一轮的纠正」正是这个时序：这句话出现在第 T 轮，针对第 T-1 轮。
 *
 * 没反馈信号（neutral）也落一行，这样分母是真实的，不会被「只记成功」拉偏。
 */
export class TurnFeedbackTracker {
  private readonly log: InjectionLog;
  private readonly hooks: TurnFeedbackHooks;
  private readonly commitOnly: boolean;
  /** 当前轮（还没结束）。 */
  private readonly current = new Map<string, TurnSlot>();
  /** 上一轮（等这一轮的用户文本打分）。 */
  private readonly pending = new Map<string, TurnSlot>();

  constructor(log: InjectionLog, hooks: TurnFeedbackHooks, options: { commitOnly?: boolean } = {}) {
    this.log = log;
    this.hooks = hooks;
    this.commitOnly = options.commitOnly === true;
  }

  /** 宿主开了一轮。 */
  beginTurn(sessionId: string, turn: number): void {
    const prev = this.current.get(sessionId);
    if (prev === undefined) this.pending.delete(sessionId);
    else this.pending.set(sessionId, prev);
    const budget = this.hooks.injection();
    this.current.set(sessionId, {
      turn,
      ruleIds: [...budget.ruleIds],
      chars: budget.chars,
      text: '',
      recorded: false,
    });
  }

  /** 这一轮里用户说了一句话（可能被拆成多个事件）。 */
  appendUserText(sessionId: string, text: string): void {
    if (text.length === 0) return;
    const cur = this.current.get(sessionId);
    if (cur === undefined) return;
    cur.text += text;
  }

  /**
   * pre-step 的显式提交点拿到**本轮真实注入快照**后，用它修正当前轮槽。
   * beginTurn 时还没有当轮用户消息，`injection()` 钩子只能给近似值；
   * 不修正的话，本轮落盘的 ruleIds 会是上一轮文本算出来的那批。
   */
  setCurrentInjection(sessionId: string, turn: number, ruleIds: string[], chars: number): boolean {
    const cur = this.current.get(sessionId);
    if (cur !== undefined && cur.turn === turn) {
      cur.ruleIds = [...ruleIds];
      cur.chars = chars;
      cur.recorded = true;
      return true;
    }
    const prev = this.pending.get(sessionId);
    if (prev !== undefined && prev.turn === turn) {
      prev.ruleIds = [...ruleIds];
      prev.chars = chars;
      prev.recorded = true;
      return true;
    }
    return false;
  }

  /** 宿主结束一轮：给上一轮打分，并把这一轮落盘等下一轮打。 */
  endTurn(sessionId: string): void {
    const cur = this.current.get(sessionId);
    const prev = this.pending.get(sessionId);
    const reaction = cur === undefined ? '' : cur.text;

    if (prev !== undefined) {
      if (!prev.recorded && !this.commitOnly) {
        this.log.record(sessionId, prev.turn, prev.ruleIds, prev.chars);
        prev.recorded = true;
      }
      const kind = classifyFeedback(reaction);
      const verdict = this.log.markVerdict(sessionId, prev.turn, kind);
      if (verdict.ruleIds.length > 0) {
        this.hooks.onFeedback(kind, verdict.ruleIds, reaction.slice(0, 60), sessionId);
      }
    }

    // 本轮注入也落一行：万一下一轮永远不来（关窗/断电），数据不至于丢。
    if (!this.commitOnly && cur !== undefined && !cur.recorded && cur.ruleIds.length > 0) {
      this.log.record(sessionId, cur.turn, cur.ruleIds, cur.chars);
      cur.recorded = true;
    }
  }

  /** 会话销毁时清掉内存槽，避免长跑进程里越积越多。 */
  forget(sessionId: string): void {
    this.current.delete(sessionId);
    this.pending.delete(sessionId);
  }

  /** 排查用：这个会话现在等着被打分的那一轮。 */
  pendingOf(sessionId: string): { turn: number; ruleIds: string[] } | undefined {
    const prev = this.pending.get(sessionId);
    return prev === undefined ? undefined : { turn: prev.turn, ruleIds: [...prev.ruleIds] };
  }

  /** 排查用：这个会话正在进行的那一轮。 */
  currentOf(sessionId: string): { turn: number; ruleIds: string[]; chars: number } | undefined {
    const cur = this.current.get(sessionId);
    return cur === undefined ? undefined : { turn: cur.turn, ruleIds: [...cur.ruleIds], chars: cur.chars };
  }
}
