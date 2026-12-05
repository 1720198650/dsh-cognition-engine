/**
 * src/event_memory.ts — 事件级结构化记忆（StructMem，ACL 2026）
 *
 * 依据：Xu et al., "StructMem: Structured Memory for Long-Horizon Behavior in LLMs",
 * ACL 2026 Short Papers, pp.122–146（arXiv:2604.21748）。
 * 官方实现：https://github.com/zjunlp/LightMem（StructMem 是该框架里的方法实现）。
 *
 * ## 为什么要加这一层
 *
 * 我们原来的记忆是**扁平**的：一条条独立事实，靠 `textSimilarity` 检索。
 * 论文把这种做法的病说得很准：
 *
 *   `flat memory systems store facts or summaries as independent units, but fail to
 *    preserve cross-event relations, causing retrieval over long histories to degrade
 *    into shallow similarity matching`
 *
 * 我们自己的数据也印证了：`entityCoverage` 实测只有 0.9%（2/219 条抽得出实体），
 * 也就是说**事实之间基本没有可用的结构**。图记忆（三元组 + 实体消解）能补结构，
 * 但论文同样点出它的代价——抽取不稳会把幻觉关系当结构噪声持续传播，
 * 而且每条事件要 4 次级联 LLM 调用（Table 1：Mem0^g 建库 35.8M token / 53514 次调用）。
 *
 * 论文的取舍是：**基本单元既不是孤立事实，也不是三元组，而是「时序锚定的关系事件」**
 * （`temporally grounded relational event`）——不建图、不做实体消解，靠两件事拿到结构：
 *
 *   ① 事件级绑定（§3.1）：同一条话语同时抽「事实视角」和「关系视角」，绑到同一个时间戳 τ
 *   ② 跨事件整合（§3.2）：周期性把语义相近的历史事件捞出来，批量综合出跨事件关系假设
 *
 * 本文件只实现**确定性部分**（分组、选种子、重建事件、拼上下文、解析输出）。
 * 调模型的部分在 index.ts，跟 segment.ts 一样：这里不调用任何模型。
 *
 * ## 与现有模块的关系（别搞混）
 *
 * | 模块 | 做什么 | 与本文的关系 |
 * |---|---|---|
 * | `memory.ts` 的 `links` | A-MEM 式显式语义建链 | **不同**：链是写时决定的；StructMem 是读时按 τ 重建 |
 * | `expandOneHop`（RET-10） | 沿 links 带出一跳邻居 | **互补**：那条走显式链，本文件走共享时间锚 |
 * | `segment.ts`（CTX-06） | 按轮次窗口做顺序摘要 | **正是论文批评的对象**：`conventional summarization that performs lossy compression on sequential text` |
 * | 本文件 §3.2 | 按语义相关性选种子、重建事件、跨事件综合 | 顺序摘要的替代路线 |
 *
 * 所以 segment.ts **不删**——它解决的是「压缩前抢救」，本文件解决的是
 * 「压缩后仍要能多跳推理」，两件事。
 */
/**
 * 视角（§3.1 式(1)）。
 *
 * `fact`     = Φ_i，说「发生了什么」（内容）
 * `relation` = Ψ_i，说「这件事跟别的事怎么连」（人际动态、因果影响、时间依赖）
 *
 * 论文强调两者都用**自然语言**而不是刚性三元组：
 * `By representing both in natural language rather than rigid triplets, we preserve the
 *  contextual nuances required for episodic grounding while avoiding entity resolution overhead.`
 */
export type Perspective = 'fact' | 'relation';
/**
 * 关系条目的类别。
 *
 * 论文只说 relational entries 捕捉 `interpersonal dynamics, causal influences, and
 * temporal dependencies`，没有给固定枚举。这四类是我按原文措辞拆的（E3：分类是我定的）。
 */
export type RelationKind = 'causal' | 'temporal' | 'interpersonal' | 'dependency';
/**
 * 一条条目（事实或关系）的最小结构约定。
 *
 * 为什么不直接 import `TemporalFact`：本模块只依赖这几个字段，
 * 用结构类型可以让测试用小对象，也避免 memory ← event_memory 的耦合方向变复杂。
 * `TemporalFact` 天然满足这个结构（多出来的字段不影响）。
 */
export interface EventEntry {
    readonly id: string;
    readonly content: string;
    readonly recordedAt: number;
    readonly validFrom?: number;
    readonly anchor?: {
        readonly type: 'source' | 'turn' | 'tool';
        readonly ref: string;
        readonly quote: string;
    };
    readonly perspective?: Perspective;
    readonly sessionId?: string | null;
    readonly tags?: readonly string[];
    readonly importance?: number;
}
/**
 * 事件单元（§3.1 式(2)）：
 *
 *   M ← ⋃_{i=1}^{N} { ⟨x, e_x, τ_i⟩ | x ∈ Φ_i ∪ Ψ_i }
 *
 * 一条话语 i 产出的全部条目共用 τ_i，检索时按 τ 能把它还原成完整事件。
 * 这里把 `factIds` / `relationIds` 分开存，是因为下游渲染时事实要正文、
 * 关系要标签，混在一起还得再分一遍。
 */
export interface EventUnit {
    /** 稳定事件 id（见 eventIdOf）。 */
    eventId: string;
    /** 事件时间（τ）。 */
    at: number;
    /** 轮次号（能从 anchor 解析出来才有）。 */
    turn?: number;
    /** 事实视角的条目 id。 */
    factIds: string[];
    /** 关系视角的条目 id。 */
    relationIds: string[];
}
/**
 * 未锚定条目的处理方式：`solo:<id>`（自成一体）。
 *
 * 这里刻意**没有**「按时间分桶」的常量——2026-12-04 在真实库上量过，
 * 10 分钟分桶会把 19 个不相关的事实组硬凑成「同一事件」，
 * 详见 eventIdOf 的注释。宁可不合并，也不按时间硬凑。
 */
/**
 * 跨事件整合时取几个种子事件（论文 §3.2 的 K）。
 *
 * 论文 Figure 3(d) 专门分析了 K 的影响，但正文没给最优值（在图上）。
 * **E3：这里取 4，是保守值**——种子越多综合出的假设越泛，越容易变成正确的废话。
 */
export declare const CONSOLIDATION_SEED_K = 4;
/**
 * 种子相关性下限（按余弦）。
 *
 * **2026-12-04 在真实库上量的，不是拍的**（243 条存活、缓冲取最近 20 条、候选 223 条）：
 *
 *   | 阈值 | 命中数 | 占比 |
 *   |---|---|---|
 *   | 0.05 | 109 | 49%   ← 太松，等于半个库都算相关 |
 *   | 0.10 | 48  | 21%   ← 偏松 |
 *   | 0.15 | 5   | 2.2%  ← **取这个**：刚好够 K 填满 |
 *   | 0.20 | 1   | 0.4%  ← 太严，K 永远填不满 |
 *
 * 原来凭感觉写的是 0.2，实测只能选出 1 个种子，跨事件结构等于半瘫。
 * 0.15 时选出的 5 条全是 Lean/Goldbach 相关——正好对上缓冲里那批 Lean 工作，
 * 说明阈值把「跨对话同一件事」挑出来了，没有挑进无关的。
 *
 * 注意：这是**绝对阈值**，会随语料规模漂移。换语料后重新量，别沿用。
 */
export declare const SEED_MIN_SIMILARITY = 0.15;
/**
 * 检索时按事件带出几条兄弟条目。
 *
 * 上限照 RET-10 的教训定（CMI, arXiv:2610.36308：证据从 64 扩到 512 tokens，
 * 准确率反而 45% → 32%）。所以只带 3 条、只给摘要，不把整个事件倒进来。
 * **E3：3 是我定的**，论文只说按 τ 重建，没说带回几条。
 */
export declare const EVENT_EXPAND_LIMIT = 3;
/** 关系条目的解析结果。 */
export interface RelationalEntry {
    content: string;
    kind: RelationKind;
}
/** 跨事件综合出的一条关系假设。 */
export interface CrossEventHypothesis {
    content: string;
    kind: RelationKind;
    /** 这条假设是从哪几个事件综合出来的（可回溯）。 */
    eventIds: string[];
}
/**
 * 推导事件 id（§3.1 的时间锚定）。
 *
 * 优先级：
 *   1. `anchor.type === 'turn'` → 直接用 `turn:N`（最准，就是话语级锚）
 *   2. `anchor.type === 'tool'` → 一次工具调用也是一个事件
 *   3. `anchor.type === 'source'` → 一个资料块
 *   4. 都没有 → `solo:<id>`，**自成一体，不跟别人合并**
 *
 * **为什么第 4 条不用时间分桶（2026-12-04 实测后改的）**：
 *
 * 论文的 τ 是**话语时间戳**——精确、且语义上就是「这一句」。
 * 我们的 `recordedAt` 只是**写入时间**，弱得多：同一分钟内可能写进几条毫不相关的事。
 *
 * 我先按 10 分钟分桶实现过，在真实库（243 条存活）上量了两个方案：
 *
 *   | 方案 | 事件数 | 多条目事件 |
 *   |---|---|---|
 *   | 含时间桶 | 102 | 67 |
 *   | 只用锚   | 189 | 48 |
 *
 * 差的 19 个全是假的——例如「版本号只用于功能变更」和「功能开发完成后先跑测试」
 * 只因为写在同一 10 分钟内就被判成同一事件。拿这种假事件去做跨事件综合，
 * 综合出来的「关系」是凭空捏的。
 *
 * 所以**宁可不合并，也不按时间硬凑**：无锚条目返回 `solo:<id>`，
 * `eventSiblings` 对它永远返回空——诚实地说「这条没有可重建的同事件上下文」。
 */
export declare function eventIdOf(entry: EventEntry): string;
/** 从 `turn:N` 里抠出 N（渲染「第几轮」用）。 */
export declare function turnOf(eventId: string): number | undefined;
/**
 * 建事件索引（§3.1 式(2) 的落库形态）。
 *
 * 纯函数，不改入参。同一个 eventId 下的条目按 perspective 分到两栏。
 */
export declare function buildEventIndex(entries: Iterable<EventEntry>): Map<string, EventUnit>;
/**
 * 按事件重建完整上下文（§3.2 式(4)）：
 *
 *   E_τ(x*) = { x' ∈ M | τ(x') = τ(x*) }
 *
 * 这是 StructMem 与「显式建链」最关键的区别：**读时按时间锚重建**，
 * 不需要写时就知道「这两条有关系」。
 *
 * `exclude` 用来跳过已经在上下文里的条目，避免重复。
 */
export declare function eventSiblings(entry: EventEntry, all: Iterable<EventEntry>, options?: {
    limit?: number;
    exclude?: Iterable<string>;
}): EventEntry[];
/**
 * 选种子事件（§3.2 式(3)）。
 *
 * 论文原文：
 *   `We encode the buffered context into an aggregated query by concatenating all buffered
 *    entry texts and encoding them with an embedding model. We then rank all historical
 *    entries by cosine similarity to this query and retrieve the top-K most semantically
 *    similar entries as seeds.`
 *
 * 我们的差异（**必须说清，别装作照抄**）：
 *   - 论文用 embedding（text-embedding-3-small），我们**零依赖、不调外部 embedding**，
 *     所以用 BM25 + 余弦（库内既有实现，见 memory.ts 的 buildBm25Stats）。
 *   - BM25 在本项目 212 个真实章节上实测优于纯余弦（见 bm25Score 注释），
 *     所以这里主用 BM25，余弦只作为「字面重合」的兜底。
 *
 * 返回按分数降序、且**排除缓冲内的条目本身**（种子要的是历史事件，不是刚写的）。
 */
export declare function selectSeeds(buffered: readonly EventEntry[], all: Iterable<EventEntry>, options?: {
    k?: number;
    minSimilarity?: number;
}): Array<{
    eventId: string;
    score: number;
    seedId: string;
}>;
/**
 * 重建种子事件（§3.2 式(4)+(5)）。
 *
 *   C_cross = C_buf ∪ ⋃_{x* ∈ S_k} E_τ(x*)
 *
 * 返回的是「缓冲 + 每个种子事件的完整条目」，供 buildCrossEventContext 渲染。
 */
export declare function reconstructCrossEvents(buffered: readonly EventEntry[], seeds: ReadonlyArray<{
    eventId: string;
    seedId: string;
}>, all: Iterable<EventEntry>): {
    buffer: EventEntry[];
    events: Array<{
        eventId: string;
        entries: EventEntry[];
    }>;
};
/**
 * 把跨事件上下文渲染成给模型看的文本（§3.2 式(5) 的序列化）。
 *
 * 格式上刻意区分「新发生的」和「历史上相关的」——论文强调综合的是
 * **跨时间的关系**，模型得看得出哪边是新的、哪边是旧的。
 */
export declare function buildCrossEventContext(cross: {
    buffer: EventEntry[];
    events: Array<{
        eventId: string;
        entries: EventEntry[];
    }>;
}, options?: {
    maxChars?: number;
}): string;
/**
 * 关系视角的抽取提示词（§3.1 的 P_rel）。
 *
 * 论文对 Ψ_i 的定义只有一句：`relational entries capturing interpersonal dynamics,
 * causal influences, and temporal dependencies`。这里把三类落成具体问句，
 * 是因为直接照抄那句，模型会输出「X 和 Y 有关系」这种没信息量的东西。
 *
 * **注意**：这条提示词**不抽事实**。事实由原来的通道抽（memory.ingest / distill），
 * 两边各管一摊，避免同一句话被抽两遍、互相打架。
 */
export declare function buildRelationalPrompt(input: {
    utterance: string;
    /** 已知的邻近事件（可选），给模型一点上下文判断「跨事件」。 */
    recent?: readonly string[];
}): string;
/**
 * 解析关系抽取输出。
 *
 * 容错：能解析出数组里任意一条合法对象就算成功；
 * 全都不合法返回空数组（调用方据此跳过，不要写空关系进库）。
 *
 * **为什么 kind 不认识就丢弃而不是归到 dependency**：
 * 归错类会让人误以为「这条关系被判成依赖了」，比丢掉更糟。
 */
export declare function parseRelationalEntries(raw: string): RelationalEntry[];
/**
 * 跨事件综合的提示词（§3.2 的 P_cons）。
 *
 * 论文对这一步的定义最要紧的一句：
 *   `Unlike conventional summarization that performs lossy compression on sequential text,
 *    our consolidation mechanism operates on semantically-reconstructed event clusters.
 *    It explicitly synthesizes cross-event relational hypotheses, forming a complementary
 *    abstraction layer that enables multi-hop reasoning while faithfully preserving the
 *    fidelity of raw episodic memory.`
 *
 * 所以提示词里必须明确禁止「压缩成摘要」，要求输出**关系假设**——
 * 这是跟 segment.ts 那条线的根本区别。
 */
export declare function buildConsolidationPrompt(input: {
    context: string;
    /** 已有的事件 id，让模型回填来源（可回溯）。 */
    eventIds: readonly string[];
}): string;
/**
 * 解析跨事件综合输出。
 *
 * 比 parseRelationalEntries 多两条校验：
 *   - `eventIds` 必须是**已知事件 id 的子集**（防止模型编造来源）
 *   - 至少 2 个事件 id（单事件的「关系假设」其实就是事实复述）
 *
 * 这两条是防幻觉的关键：论文 Appendix A.6 专门做了 fidelity 研究，
 * 说明他们也知道这一步最容易编。我们没法做人工标注，就用**来源必须可回溯**兜底。
 */
export declare function parseConsolidation(raw: string, knownEventIds: readonly string[]): CrossEventHypothesis[];
/**
 * 缓冲条数上限（2026-12-04 加）。
 *
 * ## 为什么必须有
 *
 * 论文说 `We buffer unconsolidated entries since the last consolidation`——
 * 这个定义在**持续运行**的系统里没问题，但在**首次运行**时有致命缺陷：
 * 从没整合过 → `lastConsolidatedAt = 0` → 缓冲 = 全库。
 * 于是「历史」为空，种子选不出来，整合永远启动不了。
 *
 * 真实库实测（243 条）就是这个结果：`bufferSize: 243`、`seeds: 0`。
 *
 * 修法：缓冲只取**最近 N 条**，更早的当历史。这也更贴合论文原意——
 * 论文强调 `exploiting temporal locality, in which semantically related events
 * naturally cluster within short time windows`，也就是说「新」本来就是一个短窗口。
 *
 * **E3：20 是我定的。** 论文没给这个数。取 20 的理由：一次会话里典型写入量在这个量级，
 * 再大就会把上个月的事也当「刚发生」，综合出来的关系没有时效性。
 */
export declare const CONSOLIDATION_MAX_BUFFER = 20;
/**
 * 判断一批条目里有没有「值得整合」的信号。
 *
 * 论文的触发条件是 `when accumulated events exceed a time threshold`（累计事件超阈值）。
 * 这里加一条语义条件：**缓冲里至少要有 2 条不同的内容**，
 * 否则一次会话里连着写 10 条同样的东西也会触发，白花一次调用。
 */
export declare function shouldConsolidate(buffered: readonly EventEntry[], options?: {
    minBuffer?: number;
    minDistinct?: number;
}): boolean;
/**
 * 事件扩展的得分修正（供检索时把「同事件兄弟」排在后面）。
 *
 * 为什么不直接拼进 hits：命中条目本身得分高，兄弟条目只是**语境**，
 * 不该抢主命中位置。所以返回的 score 一定低于原命中，让调用方插在后面。
 */
export declare function siblingScore(baseScore: number, similarity: number): number;
/** 两条条目的相似度（直接复用库内实现，方便测试与外部调用）。 */
export declare function entrySimilarity(a: EventEntry, b: EventEntry): number;
