/**
 * src/self_check.ts — 自查：从回复里找「说了但没做」的证据（新项）
 *
 * # 为什么要有这个
 *
 * ## 起点是一次真实的违规
 *
 * 2026-11-29，我在查 goldbach 题库时只跑了 `tasks --limit 20`（1790 道里的 20 道），
 * 就断言「全是前沿难题」。**我把 1% 的样本说成了全部。**
 *
 * 人格里写着：
 * > `都附上我**实际验证过**的东西；没验证就直说「还没验证」`
 *
 * **我违反了它，而且没有任何机制发现。**
 *
 * ## 依据：行为契约
 *
 * **Agent Behavioral Contracts（arXiv:2602.22302）**：
 * > `Formal Specification and Runtime Enforcement for Reliable Autonomous AI Agents`
 * >
 * > `980 sessions show that **contracted agents detect 5.2–6.8 soft violations per
 * > session** that **uncontracted baselines miss entirely** (p < 0.0001)`
 *
 * **「无契约的基线完全漏掉软违规」**——就是我们现在这个状态。
 *
 * ## 依据：自报不可信
 *
 * **The Gap Between Self-Reported Success and External Acceptance**（Zenodo）：
 * > `a success rate computed over **self-reported outcomes is only informative to the
 * > extent that the reviewed subset is representative of the unreviewed one**`
 *
 * **所以不能问模型「你做到了吗」，得看实际动作。**
 *
 * ## 依据：检查要确定性
 *
 * **KEEL（项目）**：
 * > `KEEL's guarantees are **deterministic and statistical** — **the LLM only proposes,
 * > it never adjudicates**`
 *
 * **所以本模块用规则查，不调模型判。**
 *
 * ## 依据：跟踪整会话，不只单次输出
 *
 * **AgentAssert（项目）**：
 * > `AgentAssert catches violations that traditional guardrails miss because it tracks
 * > **behavioral drift over entire sessions**, not just individual outputs`
 *
 * ## 一个反直觉但重要的点
 *
 * **vcsrd（项目）**：
 * > `Visibility-conditional self-report distortion`
 * >
 * > `**Known visibility**: the model is told what the evaluator can audit`
 *
 * **模型知道「什么会被查」，就会少报假的。**
 * 所以把这个模块的规则**写进注入段**不是泄题，是**让检查生效的前提**。
 *
 * # 它能查什么、不能查什么
 *
 * | 能查 | 不能查 |
 * |---|---|
 * | 「说已完成」但本轮没跑验证 | 内容是否真的对（需要外部真值） |
 * | 不可逆动作没先问 | 「结论在前」这类风格 |
 * | 「验证过了」但没工具调用 | 「不编造事实」（需要事实核对） |
 *
 * **定性：硬违规（hard）会被记进 audit 并下一轮提醒；软违规（soft）只记不提醒。**
 */
/** 一次工具调用。 */
export interface TurnToolCall {
    /** 工具名（如 `pwsh`、`cognition_remember`） */
    name: string;
    /**
     * 参数原文（`tool-call-delta` 的 `argumentsDelta` 拼起来）。
     *
     * 不可逆检查看这里——`pwsh` + `"npm publish"` 才算发版。
     */
    arguments?: string;
}
/** 一轮对话里能观察到的东西。 */
export interface TurnTrace {
    turn: number;
    /** 拼好的回复正文（来自 `assistant-stream` 的 `text-delta`） */
    text: string;
    /**
     * 本轮调用过的工具（来自 `tool-call-delta`）。
     *
     * **必须带参数**（2026-11-29 实测）：真实场景里 `npm publish` 是通过 `pwsh` 调的，
     * 只看工具名是 `pwsh`，抓不到 publish。要看 **参数里有没有 publish**。
     */
    toolCalls: readonly TurnToolCall[];
}
/** 违规类型。 */
export type ViolationKind = 
/** 声称完成，但本轮没有对应的动作 */
'claim-without-action'
/** 不可逆动作没先问 */
 | 'irreversible-without-asking';
/** 一条违规。 */
export interface Violation {
    kind: ViolationKind;
    /**
     * `hard` 会进 audit 并在下一轮注入时提醒；`soft` 只记录。
     *
     * 依据 Agent Behavioral Contracts：它区分 `hard` 与 `soft compliance drop`，
     * 只说「有任何下降就失败」是过度反应。
     */
    severity: 'hard' | 'soft';
    /** 触发的那句话 */
    evidence: string;
    /** 人话说明 */
    message: string;
}
/**
 * 自查一轮。
 *
 * **纯函数**：给定轨迹，返回违规列表。不发请求、不读文件。
 *
 * ## 判据
 *
 * ### ① claim-without-action（soft）
 *
 * 说了「已完成 / 通过了」**且**本轮**没有任何验证类工具调用**。
 *
 * 为什么是 soft：有可能上一轮已经验过，或者这一轮是纯说明。
 * 只记不提醒，避免刷屏。
 *
 * ### ② irreversible-without-asking（hard）
 *
 * 有不可逆动作（push / publish / delete…）**且**本轮回复里**没有问过**。
 *
 * 为什么是 hard：这是人格边界第一条——`不可逆的事先问再做`。
 * 违反了要记 audit 且下一轮必须提醒。
 *
 * ## 不检查
 *
 * - 「验证过了」但没有验证动作：**故意不查**——「验证过」可能指上一轮，
 *   本轮再报是误报。宁可漏，不误。
 * - 「不编造事实」：需要外部真值，查不了。
 */
export declare function checkTurn(trace: TurnTrace): Violation[];
/** 把违规列表渲染成注入用的提醒（没有 hard 违规时返回空串）。 */
export declare function renderViolationNotice(violations: readonly Violation[], maxChars?: number): string;
