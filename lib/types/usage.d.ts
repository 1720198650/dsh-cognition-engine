export interface UsageEntry {
    at: number;
    purpose: string;
    promptChars: number;
    outputChars: number;
    model: string;
    /**
     * 这次调用实际用的推理档位（BUDGET-03）。
     *
     * 为什么必须记：原来不记，就无法事后核对「判定类到底给了 high 还是还在 off」。
     * 可选字段——老记录没有它，读的时候按 undefined 处理。
     */
    effort?: string;
    /**
     * 本次调用给的 maxTokens 预算（BUDGET-01）。
     *
     * 为什么记：判断「这个用途的预算够不够」只有两种可靠办法——
     * ① 输出是否触顶（hitMaxTokens）；② 输出长度离上限多远。
     * 不记这个，讨论「judge 该给 700 还是 3000」就只能靠猜。
     */
    maxTokens?: number;
    /**
     * 本次输出是否触及 maxTokens 上限（BUDGET-01）。
     *
     * **这是「预算不够」的唯一硬信号。** 依据 Mirage（arXiv:2506.04210）：
     * 不是预算越大越好，超过阈值会退化——所以要看「有没有真的被卡住」，
     * 而不是一律往上加。
     */
    hitMaxTokens?: boolean;
    /**
     * BUDGET-02：这次调用属于哪个 A/B 组。
     *
     * - `wait`：reflection prompt 末尾带了「Wait」复查段
     * - `control`：没带
     *
     * 只有 A/B 开关打开时才会有这个字段。**用途是事后能分开统计两组的输出长度**，
     * 不是用来证明「哪组更好」——质量判据靠 CPE 回归，不靠这个。
     */
    abGroup?: 'wait' | 'control';
}
/**
 * BUDGET-01：判断某个用途的 token 预算够不够。
 *
 * 返回四档：
 * - `under-budget`：有触顶记录，**确实被卡住**，该加
 * - `near-limit`：最长输出已接近预算 80%，有触顶风险
 * - `enough`：没触顶且离上限远，**不该加**
 * - `no-budget-data`：没有 maxTokens 记录（旧数据），无法判断
 *
 * ## 依据
 *
 * **s1（arXiv:2501.19393）**：`budget forcing … lengthening it by appending "Wait"
 * multiple times`，AIME24 50%→57%——延长思考确实能修复错误推理。
 *
 * **但 Mirage（arXiv:2506.04210, NeurIPS 2025）给了强反面证据**：
 * `while extended thinking initially improves accuracy, continued reasoning beyond a
 * threshold **degrades performance**—a phenomenon we term overthinking`；
 * `these early gains are often **illusory, stemming from increased response variance
 * rather than genuine reasoning improvements**`。
 *
 * 所以判据不是「越大越好」，而是「**有没有真的被卡住**」。
 * 没有触顶证据就加预算，只是让它多想——按 Mirage 那可能更差。
 *
 * ## 换算说明
 *
 * `approxTokens = maxOutputChars * 2` 是**保守估计**（中文约 1 字 ≈ 1.5-2 token）。
 * 只用来判断「离上限多远」，不做精确核算。
 */
export type BudgetVerdict = 'under-budget' | 'near-limit' | 'enough' | 'no-budget-data';
export declare function judgeBudget(input: {
    currentBudget: number | null;
    maxOutputChars: number;
    hitMaxTokensCount: number;
}): {
    verdict: BudgetVerdict;
    advice: string;
    approxTokens: number;
};
export declare function recordUsage(filePath: string, entry: UsageEntry): void;
export interface UsageSummary {
    injection: {
        turns: number;
        totalChars: number;
        todayChars: number;
        monthChars: number;
        estTokens: number;
    };
    model: {
        calls: number;
        monthCalls: number;
        todayCalls: number;
        promptChars: number;
        outputChars: number;
        estTokens: number;
        byPurpose: Record<string, number>;
    };
    pricePerMTokens: number;
    /** 估算花费（元），注入 + 输出的粗略合计 */
    estCostYuan: number;
    estTokensPerTurn: number;
}
export declare function summarizeUsage(options: {
    injectionFile: string;
    usageFile: string;
    now?: number;
    pricePerMTokens?: number;
}): UsageSummary;
