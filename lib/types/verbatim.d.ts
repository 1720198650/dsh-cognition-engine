/**
 * src/verbatim.ts — 原文封存（MEM-19）
 *
 * ## 这个模块解决什么问题
 *
 * 现在 `ingest()` 存的是**提炼后的事实**，原文随即丢掉。
 * 后果：
 * - 想回查「当时用户到底怎么说的」→ 没了
 * - 摘要写歪了 → 无从核对
 * - 摘要和原始表述的差距 → 永远不知道有多大
 *
 * ## 支撑（六条）
 *
 * **BPMA**（Bitemporal Provenance Memory Architecture, Zenodo）—— 最直接：
 * > `they treat memory as a **mutable cache of extracted facts**, so **provenance is
 * > destroyed at write time** and history is destroyed at update time`
 *
 * 这句话精确描述了我们的现状。**溯源在写入时就被销毁了。**
 *
 * **Verbatim**（项目）：
 * > `Verbatim never generates memory content - it stores **verbatim source text, derives
 * > claims with pointers to exact spans**`
 * >
 * > `reports degraded lanes honestly instead of silently serving weaker results`
 *
 * **Personal Understanding**（项目）：
 * > `📉 **Summary debt accounting** — legacy material that lost its source is labeled`
 * >
 * > `**Verbatim fidelity first — no summary ever poses as the user's words**`
 *
 * **「摘要是债」**——它在提示词里替用户说话，但不是用户说的。
 * 所以本模块的渲染一定要**标明这是摘要**，不能混成原话。
 *
 * **From Verbatim to Gist**（ACL 2026）：
 * > `the agent initiates reasoning at the abstract Symbolic Schema (gist). Only when
 * > **decision uncertainty is high** does the system progressively "drill down" to the
 * > Episodic Stream and Sensory Buffer, retrieving fine-grained perceptual traces (verbatim)`
 *
 * **平时用 gist，不确定时才 drill down。** 所以原文**不进上下文**，只在需要核对时取。
 *
 * **Deeper Can Be Better**（NeurIPS 2026）：
 * > `Language model memory systems often summarize a history in stages ... **Summarization
 * > order can determine which facts summaries retain**`
 *
 * **摘要必然丢信息**（顺序不同保留的事实就不同），原文是唯一的补偿。
 *
 * **lost in compaction**（Zenodo）：
 * > `The bottleneck is **attention capacity, not compression quality**: keywords survive
 * > summarization but the LLM cannot retrieve them, and adding more preserved summaries
 * > dilutes attention rather than helping`
 *
 * **不能靠「更好的摘要」解决**——瓶颈是注意力。所以原文按需取，不常驻。
 *
 * ## 设计取舍
 *
 * - **存 JSONL 追加式**：不塞进 `cognition-state.json`（那会让 state 膨胀到几 MB 每次全读）
 * - **按 hash 去重**：同一段原文被多条记忆引用时只存一份
 * - **上限 500 条**：超出按最旧淘汰（原文是「取证材料」，不是「资产」）
 * - **`rawId` 是可选字段**：老记忆没有它，渲染时标「无原文」
 */
/** 原文的来源类型。 */
export type VerbatimKind = 'user' | 'assistant' | 'tool' | 'manual';
/** 一条封存的原文。 */
export interface VerbatimRecord {
    /** 原文 id：`vrb-<hash 前 12 位>` */
    id: string;
    /** 存入时间 */
    at: number;
    /** 来源类型 */
    kind: VerbatimKind;
    /** 原文（已截断到 {@link VERBATIM_TEXT_CAP}） */
    text: string;
    /** 原文完整内容的 sha256（截断前的，用于去重和校验） */
    hash: string;
    /** 关联的记忆 id（一段原文可能支撑多条记忆） */
    factIds: string[];
    /** 来自哪个会话 */
    sessionId?: string;
    /** 第几轮 */
    turn?: number;
}
/** 单条原文上限（字）。超出截断并标记。 */
export declare const VERBATIM_TEXT_CAP = 4000;
/** 最多留多少条。超出按最旧淘汰。 */
export declare const VERBATIM_MAX_RECORDS = 500;
/** 截断标记。 */
export declare const VERBATIM_TRUNCATED_MARK = "\u2026[\u539F\u6587\u8D85\u957F\uFF0C\u5DF2\u622A\u65AD]";
export interface VerbatimStoreOptions {
    filePath: string;
    now?: () => number;
    /** 上限，默认 {@link VERBATIM_MAX_RECORDS} */
    maxRecords?: number;
}
export declare class VerbatimStore {
    #private;
    readonly filePath: string;
    constructor(options: VerbatimStoreOptions);
    /**
     * 存一条原文。
     *
     * **按 hash 去重**：同一段原文已经存过时，只把 `factIds` 加进去，不重复存。
     *
     * @returns 存下来的记录（去重时返回已有的那条）
     */
    seal(input: {
        text: string;
        kind: VerbatimKind;
        factId?: string;
        sessionId?: string;
        turn?: number;
    }): VerbatimRecord | undefined;
    /** 按 id 取（`vrb-xxx`）。 */
    get(id: string): VerbatimRecord | undefined;
    /** 按记忆 id 找它引用的原文。 */
    findByFact(factId: string): VerbatimRecord[];
    /** 统计。 */
    stats(): {
        total: number;
        withFacts: number;
        kinds: Record<string, number>;
    };
    /** 清空（测试用）。 */
    clear(): void;
}
/** 算原文的 sha256。 */
export declare function hashOf(text: string): string;
/**
 * 渲染一段「原文引用」，给核对用。
 *
 * **关键约束（Personal Understanding）**：`no summary ever poses as the user's words`。
 *
 * 所以这个函数**永远标明这是原文**，而且带来源类型；没有原文时**明确说没有**，
 * 不拿记忆的 content 充当原话。
 */
export declare function renderVerbatimCitation(record: VerbatimRecord | undefined, opts?: {
    maxChars?: number;
}): string;
