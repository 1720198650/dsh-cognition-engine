/**
 * src/repeat_pattern.ts — 重复工作模式检测（LRN-18）
 *
 * ## 这是什么
 *
 * 从历史用户消息里找「反复做同一件事」的模式，产出一份**候选清单**：
 * 「这件事你做过 5 次，可以考虑固化/自动化」。
 *
 * ## 依据
 *
 * **Deep Personalization（Coco）**：四类隐式信号里，`repeated work patterns`
 * （反复做同一件事）→ **该自动化**。原文把隐式信号分四类：
 * engagement（用了）/ dismissal（没理）/ explicit requests（直接要）/
 * **repeated work patterns（反复做）**。
 * 论文数字：`macro F1 from 0.12-0.19 under direct prompting to 0.35-0.48
 * after adaptation`，一周用户研究 `0.199 → 0.515`。
 *
 * **门槛「3」不是拍脑袋**，有四个独立来源：
 *
 * | 来源 | 判据 |
 * |---|---|
 * | **AceClaw Issue #15 PatternDetector** | `Threshold: same 3+ tool sequence appears 3+ times → emit PatternInsight` |
 * | **memorylane discover-patterns** | `For each candidate with 3+ occurrences` |
 * | **专利 JP5928165B2**（頻出系列パターンマイニング） | パターンのサイズ **3**、頻度閾値 **δ=3** |
 * | **ServiceNow 流程挖掘** | `Finds simple patterns such has repetitions... number of repetitions` |
 *
 * **pi-session-pattern-miner（npm 包）** 的做法跟我们一致：
 * `Mine repeated work, corrections, and manual procedures from past sessions,
 * then **identify** the smallest deterministic script or reusable skill that would
 * prevent repeating them`——是「找出来给人看」，不是自动执行。
 *
 * ## 硬约束：只记录，不执行
 *
 * **绝不自动建技能、绝不自动改准则、绝不自动跑任何东西。**
 * 理由：
 * 1. Huang et al. 2024——没有外部反馈的自学越改越差
 * 2. 重复 3 次不等于「该自动化」：可能是每次都要人判断的事（比如发版）。
 *    判断「哪些该自动化」需要人来做，机器只负责**把重复指出来**。
 *
 * 所以本模块的输出是**纯信息**：一份清单 + 每条的理由。没有任何副作用。
 */
/** 一条重复模式候选。 */
export interface RepeatedPattern {
    /** 稳定的 id（由共同关键词的 hash 派生，便于「我看过了」去重）。 */
    id: string;
    /** 模式名：从共同关键词提，给人看。 */
    name: string;
    /** 出现次数。 */
    occurrences: number;
    /** 证据：每次出现的时间与原话（截断）。 */
    evidence: Array<{
        at: number;
        excerpt: string;
    }>;
    /** 第一次 / 最后一次。 */
    firstAt: number;
    lastAt: number;
    /** 建议：可以固化/自动化成什么。**只是建议，不会自动做。** */
    suggestion: string;
    /** 共同关键词（判据，让人能核对「凭什么说这是同一件事」）。 */
    sharedKeywords: string[];
}
export interface RepeatDetectOptions {
    /**
     * 至少出现几次才算「重复」。
     *
     * **默认 3**：AceClaw / memorylane / 专利 JP5928165B2 三处独立都用 3。
     * 2 次是偶然，3 次才是模式。
     */
    minOccurrences?: number;
    /**
     * 两条消息算「同一件事」的最低相似度。默认 0.82。
     *
     * E3：0.82 比记忆去重阈值（0.85）略低——因为这里是「粗分类」，
     * 分错了代价只是多一条候选让人看一眼，不像去重那样会吞数据。
     */
    similarity?: number;
    /** 只看最近多少条（默认 500，避免 O(n²) 在几千条上变慢）。 */
    maxMessages?: number;
    /** 最多返回几条候选（默认 10）。 */
    maxPatterns?: number;
}
/**
 * 从用户消息历史里检测重复工作模式。
 *
 * ## 算法（单遍贪心聚类）
 *
 * 1. 过滤：太短、纯应答的不要
 * 2. 逐条和已存在的簇比相似度，够像就并入，否则开新簇
 * 3. 簇大小 ≥ minOccurrences → 一条候选
 *
 * **为什么用贪心而不是全量聚类**：O(n²) 在 500 条上是 12.5 万次比较，
 * 可接受；但真做层次聚类或 K-means 要引库，违反零依赖。
 * 贪心的问题是会受输入顺序影响——所以**先按时间正序**，
 * 让「早期定型的簇」代表它最初的样子。
 *
 * @returns 按出现次数降序的候选清单；**不修改任何东西**
 */
export declare function detectRepeatedPatterns(messages: ReadonlyArray<{
    at: number;
    text: string;
}>, options?: RepeatDetectOptions): RepeatedPattern[];
/**
 * 一组文本的「共同关键词」。
 *
 * 判据：出现在**至少一半**样本里的词（长度 ≥ 2）。
 * 用一半而不是全部：完全共同往往只有虚词，一半能抓到主题词。
 */
export declare function sharedKeywordsOf(texts: readonly string[]): string[];
