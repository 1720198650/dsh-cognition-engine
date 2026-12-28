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
import type { InjectionBlock, InjectionBudgetInfo, InjectionDropped } from './auto_gate.ts';
/** 当前记录格式版本。旧行没有这个字段，读取时跳过。 */
export declare const INJECTION_LOG_VERSION = 2;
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
 * 判定用户这句话是「纠正」「确认」还是「中性」。
 *
 * 只取消息**开头**前 30 字判断——用户的反应通常在句首。
 */
export declare function classifyFeedback(message: string): FeedbackKind;
/**
 * 从一条 user 消息里取出纯文本。
 *
 * 宿主的 `UserMessage.content` 是内容块数组（text / image / file / tool-*），
 * 一条用户消息还可能被拆成多个事件（见 session 日志）。这里只拼 text 块，
 * 图片和附件对「用户在说什么」没有贡献。
 *
 * 写成容错形式：宿主换了表示法也不要抛异常——事件监听器里抛错会污染会话。
 */
export declare function extractUserText(message: unknown): string;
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
export declare class InjectionLog {
    #private;
    private readonly filePath;
    private readonly clock;
    private readonly keepRecent;
    private snapshots;
    private loaded;
    /** 读文件时被跳过（v1 格式）的行数，供面板显示「旧日志已忽略」。 */
    private legacyRows;
    constructor(options?: InjectionLogOptions);
    loadSync(): boolean;
    /** 记录一轮注入。 */
    record(sessionId: string, turn: number, ruleIds: string[], chars: number, details?: InjectionDetails): void;
    /**
     * S6A：commit 成功后从冻结快照派生写入；同 (sessionId, turn) 幂等。
     * 返回是否新追加了一行（重复提交返回 duplicate，不重复记账）。
     */
    recordFromCommit(sessionId: string, turn: number, ruleIds: string[], chars: number, details?: InjectionDetails): {
        appended: boolean;
        outcome: 'recorded' | 'duplicate';
    };
    /** 查询某一轮已记录的注入快照（含 commit 明细）。 */
    findByTurn(sessionId: string, turn: number): InjectionSnapshot | undefined;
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
    markVerdict(sessionId: string, turn: number, feedback: FeedbackKind): VerdictResult;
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
    confirmedSince(sessionId: string, options?: {
        beforeTurn?: number;
        limit?: number;
    }): InjectionSnapshot[];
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
    hasCorrectionBetween(sessionId: string, fromTurn: number, toTurn: number): boolean;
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
    pendingReport(options?: {
        staleAfterMs?: number;
        now?: number;
    }): {
        totalRecords: number;
        pending: number;
        pendingStale: number;
        scored: number;
        neutral: number;
        oldestPendingAt: number | null;
        staleAfterMs: number;
    };
    /** 最近 N 条快照（新的在前）。 */
    recent(limit?: number): InjectionSnapshot[];
    /** 找最近一轮（用于手动 `/feedback` 与排查）。 */
    latest(sessionId?: string): InjectionSnapshot | undefined;
    statistics(): {
        total: number;
        pending: number;
        corrected: number;
        confirmed: number;
        /** MOD-11：注入后用户没纠正、继续推进的轮次数（弱正信号）。 */
        implicitOk: number;
        /** v1 旧行数（已被跳过）；大于 0 说明这个文件里有历史噪声。 */
        legacyRows: number;
    };
    get path(): string;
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
    prune(options?: {
        keepDays?: number;
        now?: number;
        dryRun?: boolean;
    }): {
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
    };
}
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
export declare class TurnFeedbackTracker {
    private readonly log;
    private readonly hooks;
    private readonly commitOnly;
    /** 当前轮（还没结束）。 */
    private readonly current;
    /** 上一轮（等这一轮的用户文本打分）。 */
    private readonly pending;
    constructor(log: InjectionLog, hooks: TurnFeedbackHooks, options?: {
        commitOnly?: boolean;
    });
    /** 宿主开了一轮。 */
    beginTurn(sessionId: string, turn: number): void;
    /** 这一轮里用户说了一句话（可能被拆成多个事件）。 */
    appendUserText(sessionId: string, text: string): void;
    /**
     * pre-step 的显式提交点拿到**本轮真实注入快照**后，用它修正当前轮槽。
     * beginTurn 时还没有当轮用户消息，`injection()` 钩子只能给近似值；
     * 不修正的话，本轮落盘的 ruleIds 会是上一轮文本算出来的那批。
     */
    setCurrentInjection(sessionId: string, turn: number, ruleIds: string[], chars: number): boolean;
    /** 宿主结束一轮：给上一轮打分，并把这一轮落盘等下一轮打。 */
    endTurn(sessionId: string): void;
    /** 会话销毁时清掉内存槽，避免长跑进程里越积越多。 */
    forget(sessionId: string): void;
    /** 排查用：这个会话现在等着被打分的那一轮。 */
    pendingOf(sessionId: string): {
        turn: number;
        ruleIds: string[];
    } | undefined;
    /** 排查用：这个会话正在进行的那一轮。 */
    currentOf(sessionId: string): {
        turn: number;
        ruleIds: string[];
        chars: number;
    } | undefined;
}
