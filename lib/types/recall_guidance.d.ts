/**
 * src/recall_guidance.ts — 召回结果的「解读层」（2026-12-01）
 *
 * ## 为什么加这一层
 *
 * 依据 HyperHarness（arXiv:2611.29062）把检索拆成两段：
 *
 *     c = h_u.recall(q, z)     召回：查什么
 *     a = h_u.apply(q, c)      指导：**这些证据该怎么解读**
 *     y = f_θ(q, c, a)         交给冻结的模型
 *
 * 我们原来只有第一段：`cognition_recall` 返回 score / similarity / decay /
 * confidence / supersededBy 一堆数字，然后**指望模型自己从数字里看出该信哪条**。
 * 实测里模型经常直接拿最上面那条当结论，哪怕它已被取代、或和第二条分数几乎一样。
 *
 * ## 为什么不用 LLM 生成指导
 *
 * HyperHarness 的 `a` 是构造 LLM 写出来的，但它有**几十上百个训练用户的下游评分**
 * 来监督。我们只有一个用户，没有可泛化的 cohort——照抄会过拟合到今天的偏好。
 *
 * 所以这里用**确定性规则**：从命中集合本身算出「数据长什么样」，
 * 只陈述可核对的事实（几条被取代、分数差多少、跨几个主题），
 * 不猜测用户意图，也不替模型下结论。
 *
 * 这符合论文里 host 与 harness 的分层：host 拥有数据和预算，负责校验；
 * 只有「怎么解读」是指导层。我们把指导层压到最保守的形态。
 */
/** 解读层需要的命中信息（只取用得到的字段，避免依赖 Fact 全量类型）。 */
export interface GuidanceHit {
    id: string;
    subject: string;
    score: number;
    /** 置信度分类（与 memory.ts 的 MemoryConfidence 一致）。 */
    confidence: 'verified' | 'reported' | 'inferred';
    validFrom?: number | null;
    validTo?: number | null;
    /** 被哪条取代；有值说明这条不是现行结论。 */
    supersededBy?: string | null;
}
export interface GuidanceSignals {
    /** 命中的总条数。 */
    count: number;
    /** 已被新结论取代的条数。 */
    superseded: number;
    /** 已过有效期（validTo 早于 now）的条数。 */
    expired: number;
    /** 置信度低于 0.5 的条数。 */
    lowConfidence: number;
    /** 命中涉及的主题数。 */
    subjects: number;
    /** top1 与 top2 的分数差；只有一条时等于 top1 本身。 */
    topGap: number;
    /** top1 是否明显领先（见 TOP_CLEAR_GAP）。 */
    topIsClear: boolean;
    /** 最高分。 */
    topScore: number;
    /** 最低分。 */
    bottomScore: number;
    /**
     * 既没被取代、也没过期的条数——真正能当现行结论用的。
     *
     * **必须单独算，不能用 count - superseded - expired**：
     * 同一条可能既被取代又过期，减两次会算出负数或夸大问题数量
     * （实测真实数据里 5 条算出「3+3=6」，明显不对）。
     */
    usable: number;
}
export interface RecallGuidance {
    /** 一句话总述，直接可读。 */
    summary: string;
    /** 具体提示，每条一句话；空数组表示「没有需要特别提醒的」。 */
    notes: string[];
    /** 原始信号，供页面展示或事后复盘。 */
    signals: GuidanceSignals;
}
/**
 * 「top1 明显领先」的门槛。
 *
 * 取值依据：BM25 在 6K 历史语料上，相邻名次的分数差通常在 0.05~0.3 之间浮动
 * （见 memory.ts 里 BM25 段落引的实测：余弦 49.7% → BM25 77.0%，相邻差距不稳定）。
 * 定 0.15 是保守取值：差距小于它时，说「没有明显最优」比说「就是第一条」更安全。
 */
export declare const TOP_CLEAR_GAP = 0.15;
/**
 * 置信度分类映射成分数，用于统一比较。
 *
 * verified = 用户说的 / 被修订过 → 可当事实；
 * reported = 转述来的 → 参考；
 * inferred = 自己推的 → 最弱。
 *
 * 这套分级来自 memory.ts 的 memoryConfidence()，不在这里另立标准。
 */
export declare function confidenceScore(c: 'verified' | 'reported' | 'inferred'): number;
/** 置信度低于这条线算「偏低」。inferred(0.4) 会被算进去，reported(0.7) 不会。 */
export declare const LOW_CONFIDENCE = 0.5;
/** 命中超过这么多个主题就提醒「先确认问的是哪个」。 */
export declare const MANY_SUBJECTS = 3;
/**
 * 从命中集合算解读信号。
 *
 * 纯函数：同样的命中永远同样的输出，便于测试和复盘。
 *
 * @param hits 召回结果（应已按分数降序）
 * @param now 当前时刻，用于判断 validTo 是否已过；不给取 Date.now()
 */
export declare function buildGuidanceSignals(hits: readonly GuidanceHit[], now?: number): GuidanceSignals;
/**
 * 生成解读提示。
 *
 * **只陈述数据事实**，不给行动建议、不猜用户想要什么。
 * 每条提示都对应一个可核对的条件，不做「可能」「大概」这类模糊判断。
 */
export declare function buildRecallGuidance(hits: readonly GuidanceHit[], now?: number): RecallGuidance;
