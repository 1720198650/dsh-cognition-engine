/**
 * src/strategic_monitor.ts — 规则版「战略监察」（CMP-02，COMPASS, ACL 2026, arXiv:2510.08790）
 *
 * 抄的是 COMPASS 的 Meta-Thinker 的**判例**，不是它的实现：
 *   - Table 1 的四种战略决策：Local Error → Persist；Global Dead-end → Pivot（换法）；
 *     Verified Solution → Conclude；Incorrect Solution → Continue（再核）。
 *   - Table 3：去掉 Meta-Thinker，BrowseComp 35.4 → 15.2，Strategy Adequacy 0.69 → 0.55。
 *
 * COMPASS 的 Meta-Thinker 是异步的 LLM 监察；我们零依赖、不调模型，只能做**规则版**：
 * 只看最近一小段 tools/result 的「工具名 + 参数指纹 + 是否报错」，命中两条规则就给一句提示。
 *
 *   1) loop    —— 同一个工具 + 同样参数出现 ≥3 次（同一条路原样重试）→ 提示换法（Pivot）
 *   2) failure —— 最近连续 ≥3 次工具调用 isError → 提示先核对/换工具（Verify）
 *
 * 不做「Conclude（收尾）」：没有可靠的规则信号，硬编会乱喊停（宁可不做，不猜）。
 * 用它的数字时注意：35.4→15.2 是 Gemini 2.5 Pro 在 BrowseComp 上、LLM 监察的数，不是规则版的预期。
 */
export interface StrategicObservation {
    /** 工具名（可能带 mcp 前缀）。 */
    tool: string;
    /** 参数指纹：参数对象稳定序列化后的短串（用来判「同参数」）。 */
    argsKey: string;
    /** 这次工具调用是否报错（tools/result 的 isError）。 */
    isError: boolean;
}
export interface StrategicState {
    /** 自上次用户消息以来（或上次 reset）的观测，只留最近 16 条。 */
    recent: StrategicObservation[];
}
export interface StrategicSignal {
    /** loop=同调用重复（该换法）；failure=连续报错（该先核对）。 */
    kind: 'loop' | 'failure';
    /** 注入 dynamicText 的一句话（自带【】标记）。 */
    text: string;
}
export declare const STRATEGIC_RECENT_MAX = 16;
export declare const STRATEGIC_LOOP_THRESHOLD = 3;
export declare const STRATEGIC_FAILURE_THRESHOLD = 3;
export declare function newStrategicState(): StrategicState;
/** 稳定序列化参数（键排序，截 300 字）——用来判「同样的参数」。 */
export declare function strategicArgsKey(args: unknown): string;
export declare function recordStrategicObservation(state: StrategicState, obs: StrategicObservation): void;
export declare function resetStrategicState(state: StrategicState): void;
/** 看当前状态有没有该说的战略提示（纯读，不改状态）。 */
export declare function strategicSignalOf(state: StrategicState): StrategicSignal | null;
