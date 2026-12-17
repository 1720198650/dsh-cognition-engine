/**
 * CTX-06b（2026-12-17）：用户消息之间的空档也算段落边界。
 *
 * 为什么：原来只有「话题切换 / 累计 20 轮 / 任务边界 / 压缩」才会摘要。实测（register 日志
 * 1381 条用户消息）：同会话里两条用户消息的间隔中位数 3.4 分钟，≥30 分钟的间隔 145 处
 * （12%），而今天两个活跃会话分别只有 13、17 轮，谁都没碰到 20 轮 → 段落摘要实际很少产出。
 * 用户真实的工作形态是「一个会话跨几天、中间隔几小时再来」：空档后第一条消息应先给
 * 上一段收尾摘要，而不是把隔天的内容混进同一段。
 *
 * 30 分钟是工程默认（E3）：数据里 30/60/120 分钟分别能分出 145/111/97 个边界，取最小的 30
 * 尽量不丢短会话（还受 SEGMENT_MIN_TEXTS=3 二次保护：空档时不足 3 条的段直接跳过，不调模型）。
 */
export declare const SEGMENT_IDLE_GAP_MS: number;
export declare function trackSegmentImpl(api: any, sessionId: string, text: string): void;
/**
 * 会话结束（session/disposed）时把还没摘要的那段收尾；太短（< SEGMENT_MIN_TEXTS）或空就丢弃。
 * 返回 true 表示已交给 summarizeSegment（异步跑），false 表示没启动（空/太短/正在忙）。
 * 正在忙时不删 cell（留给可能的再次 dispose / 压缩补偿路径），不在监听器里排队导致并发模型调用。
 */
export declare function flushSegmentImpl(api: any, sessionId: string): boolean;
