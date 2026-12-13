/**
 * src/intent_entropy.ts — 意图稳定度熵（S3 分层意图记忆的核心度量）
 *
 * ## 依据
 *
 * - **HIM-Agent / PersonalAlign**（ACL 2026，arXiv:2601.09636）：
 *   `proactive confidence = 状态稳定性（时间偏移熵 + 场景偏移熵的归一化）+ 记录长度（频率）+ 聚合权重`，
 *   超过 confidence 边界才进 Routine Intent Memory。它把「用户隐含意图」分三层：
 *   moment（偶发）/ preference（偏好）/ routine（例行），并指出「部分用户没有任何可识别 routine」。
 *
 * - **专利 CN120630745A**（智能家居习惯建模，独立印证）：
 *   `habit strength = frequency × (1 - entropy) × duration_ratio`
 *   —— 和 HIM-Agent 同构：稳定度取「(1 - 熵)」的乘积形态。两份来源都这么做，不是巧合。
 *
 * ## 我们怎么用
 *
 * 熵越低 = 行为越集中在固定时段/固定场景 = 越像例行（routine），才值得主动提醒；
 * 熵高 = 偶发（moment）或只在某条件下成立（preference），不该被当成"每天都这样"。
 *
 * 纯计算、零外部依赖、不调模型。时间来自记录的 at/recordedAt，场景来自记忆的 scene 标签。
 */
/** 归一化香农熵：0 = 全集中一类；1 = 各类均匀分布。空/单类返回 0。 */
export declare function normalizedEntropy(counts: Iterable<number>): number;
/**
 * 时间偏移熵：把每个时间戳按「一天中的小时」分桶，算归一化熵。
 * 0 = 总在同一小时附近（例行）；1 = 24 小时均匀散开（偶发）。
 */
export declare function timeOffsetEntropy(ats: readonly number[], hourBuckets?: number): number;
/**
 * 场景偏移熵：对每条记录的场景标签集合统计标签频次，算归一化熵。
 * 0 = 总在同一场景（tech/chat/doc…）；1 = 场景完全分散。
 * 没有场景标签的记录被跳过（不把"没标"当成"同一场景"）。
 */
export declare function sceneOffsetEntropy(scenes: ReadonlyArray<readonly string[] | undefined>): number;
export interface RoutineStability {
    /** 时间偏移熵 0..1（越低越稳定）。 */
    timeEntropy: number;
    /** 场景偏移熵 0..1（越低越稳定）。 */
    sceneEntropy: number;
    /** 稳定度 0..1 = (1 - 时间熵) × (1 - 场景熵)。 */
    stability: number;
}
/**
 * 例行稳定度。只算「稳不稳」，不含频率——频率由调用方另行判断（HIM-Agent 的
 * proactive confidence 是「稳定度 + 频率 + 聚合权重」，这里拆开各算各的，便于解释）。
 */
export declare function routineStability(input: {
    ats: readonly number[];
    scenes: ReadonlyArray<readonly string[] | undefined>;
}): RoutineStability;
/**
 * routine 触发 proactive 的稳定度门槛。
 *
 * 取 0.6：与 HIM-Agent 的 proactive confidence 边界同量级（论文正文明说
 * "proactive boundary threshold ... set to 0.6"）。这是保守值——宁可少提醒，
 * 也不要在用户偶发的行为上跳出来。
 */
export declare const ROUTINE_MIN_STABILITY = 0.6;
/** 稳定度是否够格作为例行去主动提醒。 */
export declare function passesRoutineGate(stability: number, threshold?: number): boolean;
