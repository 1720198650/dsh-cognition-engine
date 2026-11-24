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
}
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
