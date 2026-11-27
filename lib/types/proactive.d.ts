/**
 * src/proactive.ts — 主动发言闸门（默认不做）
 *
 * 机制来源：dsh-superagent-prototype 的
 *   - `src/admission.ts`：per-scope 准入矩阵，把消息判成 explicit / inferred / ignore
 *   - `docs/000-philosophy.md`：没人点名的工作先「只记录 agent 本来会做什么」，不发言
 *
 * 这里把它落成两段式判断：
 *   冷场触发 → observe() 永远只返回 OBSERVE（记录，不说话）
 *            → judge() 二次判断，才可能返回 SPEAK
 * 默认 recordOnly = true，即使二次判断通过也只记录草稿（SILENT + draft），
 * 和官方「proactive work only recorded」的默认姿态一致。
 */
export type Admission = 'explicit' | 'inferred' | 'ignore';
export type GateState = 'OBSERVE' | 'SPEAK' | 'SILENT';
/** 一次冷场信号。 */
export interface ColdSignal {
    /** 已经安静了多久（毫秒）。 */
    silenceMs: number;
    topic?: string;
    /** 这条消息是否直接点名了 agent。 */
    addressed?: boolean;
    /** 发送者是否在允许名单里。 */
    listed?: boolean;
}
export interface Observation {
    id: string;
    signal: ColdSignal;
    admission: Admission;
    score: number;
    recordedAt: number;
}
export interface GateDecision {
    state: GateState;
    admission: Admission;
    reason: string;
    observationId: string;
    /** 本来会说的话；recordOnly 时也留在这里，供事后复盘。 */
    draft?: string;
    /**
     * PRISM：这个判断是否落在决策边界附近、值得多花一次「慢判断」。
     *
     * 依据 PRISM（arXiv:2602.01532）的 slow-margin 消融：
     * 只在「|score − 阈值| < δ」时才触发昂贵的慢推理，δ=0.1 是最优点——
     * F1 从 83.09%（纯快）升到 88.15%，而 token 只从 510 增到 541（+6%）。
     * δ 再大到 0.15 收益递减、延迟和 token 明显上涨。
     *
     * **注意：标记为 true 只说明「值得多看一眼」，不代表该发言。**
     * 真正的慢判断由调用方决定要不要做（可能要花一次模型调用）。
     */
    needsSlowCheck?: boolean;
    /** 为什么需要/不需要慢判断（可解释，不黑盒）。 */
    slowReason?: string;
}
export interface ProactiveOptions {
    now?: () => number;
    /** 冷场多久算「冷」。 */
    idleThresholdMs?: number;
    /** 二次判断的通过线。 */
    minScore?: number;
    /** 默认只记录不发言（官方默认姿态）。 */
    recordOnly?: boolean;
    /** 两次发言之间的冷却，避免刷屏。 */
    cooldownMs?: number;
    /**
     * PRISM 的 slow margin，默认 0.1。
     *
     * 落在「minScore ± slowMargin」内 → 标记 needsSlowCheck，
     * 说明这次判断处在边界上、值得多花一次慢判断。
     * **默认 0.1 来自论文实测最优点**（arXiv:2602.01532 Table 9：
     * δ=0.1 时 F1 88.15% 且 token 只 +6%）。
     *
     * 设 0 = 关闭慢判断标记（永远走快判）。
     */
    slowMargin?: number;
    /**
     * 成本比（PRISM 的核心思想）：误报 vs 漏报的相对代价。
     *
     * **我们默认 1:1，并且仍然用固定阈值 minScore——这是有意的。**
     * PRISM 自己的消融（Table 2）显示：p_need **未校准**时，
     *   Fixed τ=0.5        F1 80.74
     *   Dynamic τ(p_need)  F1 70.29
     *   Static-cost        F1 46.83
     * 也就是公式只有在概率已校准时才赢；我们没做概率校准，
     * 所以按论文自己的数据，固定阈值是对的。这两个数只用于
     * suggestedThreshold() 给出「如果将来校准了，阈值该是多少」的参考。
     */
    costRatio?: {
        falseAlarm: number;
        falseNegative: number;
    };
}
/** 准入矩阵：与官方 ADMISSION_DEFAULTS 同构（点名的允许发送者恒为 explicit）。 */
export declare const ADMISSION_DEFAULTS: Readonly<Record<'listedUnaddressed' | 'unlistedAddressed' | 'unlistedUnaddressed', Admission>>;
/**
 * PRISM 的成本敏感阈值（arXiv:2602.01532 式 3.1）：
 *
 *   τ(p_need) = C_FA / (C_FA + p_need · C_FN)
 *
 * 含义：需要帮助的概率越高，能容忍的「被接受概率」就越低——越该主动。
 * C_FA 是误报代价（不该说却说了），C_FN 是漏报代价（该说没说）。
 *
 * ⚠️ **别直接拿它替换固定阈值。** PRISM 自己的消融（Table 2）显示：
 * 在 p_need 未校准时，固定阈值 τ=0.5 的 F1(80.74) 明显高于动态阈值(70.29)
 * 和静态成本阈值(46.83)。**公式只有在概率已校准时才有意义。**
 * 我们没做概率校准，所以 ProactiveGate 仍用固定 minScore；
 * 这个函数只用于回答「如果将来校准了，阈值该是多少」。
 *
 * @param pNeed 需要帮助的概率（0-1，必须是**校准过**的才可信）
 * @param costs 误报/漏报的相对代价，都应为正数
 */
export declare function costSensitiveThreshold(pNeed: number, costs: {
    falseAlarm: number;
    falseNegative: number;
}): number;
/** 判断准入等级。 */
export declare function classify(signal: ColdSignal): Admission;
export declare class ProactiveGate {
    private readonly observations;
    private readonly seenTopics;
    private readonly clock;
    private readonly idleThresholdMs;
    private readonly minScore;
    private readonly recordOnly;
    private readonly cooldownMs;
    private lastSpokeAt;
    /** PRISM：决策边界附近多宽的带内需要慢判断。 */
    private readonly slowMargin;
    /** PRISM：误报/漏报的相对代价。 */
    private readonly costRatio;
    private seq;
    constructor(options?: ProactiveOptions);
    /** PRISM：当前成本比（误报 : 漏报）。默认 1:1。 */
    get costs(): {
        falseAlarm: number;
        falseNegative: number;
    };
    /**
     * PRISM：如果将来做了概率校准，按当前成本比和给定 p_need，阈值应该是多少。
     * **现在不用它做判断**（我们用的是固定 minScore），只作为参考。
     */
    suggestedThreshold(pNeed: number): number;
    get isRecordOnly(): boolean;
    /**
     * 第一段：冷场触发。
     * 永远不在这里生成发言——只把观察记下来，返回 OBSERVE。
     */
    observe(signal: ColdSignal): GateDecision;
    /**
     * 第二段：二次判断。
     * 只有这里才可能 SPEAK；recordOnly 模式下把结论降级为 SILENT 并保留草稿。
     */
    judge(observationId: string): GateDecision;
    /** 尚未二次判断的观察。 */
    pending(): Observation[];
    /** 观察的分数构成，便于解释为什么说/不说。 */
    explain(observationId: string): Record<string, number> | undefined;
    /**
     * PRISM：判断这次决策是否落在边界带内。
     *
     * 论文的 slow-margin 消融（Table 9）：只在 |score − 阈值| < δ 时才跑慢推理，
     * δ=0.1 时 F1 88.15%（纯快 83.09%），token 只 +6%（510→541）。
     * δ=0.15 收益递减、成本明显上升。所以默认取 0.1。
     *
     * 返回的是**建议**，不是决定：调用方自己决定要不要花这次慢判断。
     */
    private checkSlowMargin;
    private score;
    private novelty;
    private compose;
}
