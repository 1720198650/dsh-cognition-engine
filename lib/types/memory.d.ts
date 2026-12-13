/**
 * src/memory.ts — TemporalMemoryStore
 *
 * 双时态记忆存储，工程机制对齐 LongMemory（CaviraOSS/LongMemory）的
 * `src/core/temporal/bitemporal.ts` 与 `docs/temporal.md`：
 *
 *   - 两条独立时间轴：
 *       valid time    → validFrom / validTo     （事实在「世界」里何时为真）
 *       recorded time → recordedAt / supersededAt（系统在「事务时间」何时知道）
 *   - `validTo === null`     表示「仍然有效」
 *   - `supersededAt === null` 表示「仍是当前版本」
 *   - 闭合区间（写 validTo / supersededAt）不改变内容的 durable identity：
 *     hash 只由 subject + content + validFrom 计算，被取代的事实保留原 id 与 hash，
 *     只是从「当前视图」里退场。
 *   - 严格召回只取 current truth；历史召回保留被取代的真值（point-in-time truth）。
 *
 * 情绪联动（本次新增）：
 *   - `ingest()` 在「本条取代了旧事实」时返回 `onConflictTriggered = true`；
 *
 * 存储：纯 TypeScript + Map，无任何外部数据库。
 */
import type { AdmissionRules, WriteOrigin } from './admission.ts';
/**
 * 视角（StructMem, ACL 2026 §3.1）。
 *
 * 定义放这里而不是 import event_memory.ts，是为了避免 memory ← event_memory 反向依赖。
 * 两边结构一致即可（event_memory.ts 有自己的同名字面量类型）。
 */
export type Perspective = 'fact' | 'relation';
export type RecallMode = 'strict' | 'historical' | 'belief' | 'associative';
/** 记忆作用域：全局共享 / 工作区共享 / 会话私有。 */
export type MemoryScope = 'global' | 'workspace' | 'session';
/**
 * 记忆的出处锚（MEM-09）。
 *
 * 为什么要有：只有结论、没有出处的记忆，事后无法回答「凭什么这么说」。
 * 学界的标准做法就是「事实 + 出处」（Extract fact + provenance）；
 * Anthropic 的 agent memory 研究也给出对照：摘要入表事实保留 41/57，
 * 逐字引用 57/57 —— 保真度靠引文，不靠摘要。
 *
 * 结构上与 learning.ts 的 Anchor 一致（那边负责在候选阶段抓锚，这边负责落库）。
 * 这里单独定义而不是 import，是为了避免 memory ← learning 的循环依赖。
 */
export interface MemoryAnchor {
    /** source = 资料块；turn = 某一轮对话；tool = 一次工具调用。 */
    readonly type: 'source' | 'turn' | 'tool';
    /** 锚点的标识：资料块 id / 轮次 id / 工具调用 id。 */
    readonly ref: string;
    /** 逐字引文（支撑这条记忆的原文片段）。 */
    readonly quote: string;
}
export interface TemporalFact {
    readonly id: string;
    /** 冲突检测的归一化主题键。 */
    readonly subject: string;
    readonly content: string;
    /** 内容指纹：subject + content + validFrom。不含 validTo / supersededAt。 */
    readonly hash: string;
    readonly validFrom: number;
    readonly validTo: number | null;
    readonly recordedAt: number;
    readonly supersededAt: number | null;
    readonly supersededBy: string | null;
    /**
     * 出处锚（MEM-09）。有了它，「这条记忆凭什么这么说」才答得上来。
     * 不参与 hash —— 它描述来源，不描述内容。
     */
    readonly anchor?: MemoryAnchor;
    /**
     * 被取代的理由（人话，一句话）。
     *
     * 为什么单独存：只知道「这条什么时候死的」不够审计，还要知道「为什么判它死了」。
     * 对应 Zep/Graphiti 给旧边打 t_invalid 时记录失效原因的做法（arXiv:2501.13956）。
     * 不参与 hash——它只是元数据。
     */
    readonly supersedeReason?: string;
    readonly tags: readonly string[];
    readonly source: string;
    readonly importance: number;
    /**
     * 归属主题（多对多）。空 = 未归类。
     *
     * 主题是人定的适用范围键，不是自动聚类的结果——
     * 调研结论见 docs/topic-research.md。
     */
    readonly topicIds: readonly string[];
    /**
     * **场合标签**（MEM-12）。空 = 不限场合，任何场景都可注入。
     *
     * 与 `topicIds` 的区别：
     * - `topicIds` 是「**内容属于哪个主题**」（插件开发 / 照片文档）
     * - `scene` 是「**这个场合是什么性质**」（tech / chat / doc）
     *
     * 为什么需要它：CTX-12 要在工程任务里**不注入语感/立场**。
     * 依据 arXiv:2408.08631（E1）：role-playing prompts 在 llama3 的 12 个数据集里
     * **7 个推理下降**——工程任务注入人格是有害的。
     *
     * **等级说明（B）**：「加场景标签能减少过度泛化」这条本身**未验证**。
     * Memory Trap（2611.07554）只确认了「写记忆和使用记忆都会过度泛化」这个问题，
     * 「preserve scope」是它呼吁的新研究方向。所以这个字段是**前置数据结构**，
     * 不是独立的有 E1 支撑的功能。详见 docs/m3-evidence-audit.md。
     *
     * 不参与 hash——它是元数据，改场景不该改变记忆的身份。
     */
    readonly scene?: readonly string[];
    /** 作用域，默认 global。 */
    readonly scope: MemoryScope;
    /** scope = workspace 时的归属工作区 id。 */
    readonly workspaceId: string | null;
    /** scope = session 时的归属会话 id。 */
    readonly sessionId: string | null;
    /** 强化量（每次 recall 命中或被显式 reinforce 时增加），不参与 hash。 */
    readonly activation: number;
    /** 是否已归档：不进 strict 召回，但历史与联想仍可查。 */
    readonly archived: boolean;
    /** 最近一次手动修正的时间（用户改过内容/状态/录入时间）。 */
    readonly revisedAt?: number;
    /** 已被归并到哪条记忆（归并后不进 strict 召回，但历史仍可查）。 */
    readonly mergedInto?: string;
    /** 软删除时间：任何召回口径都不再返回，但数据保留可恢复。 */
    readonly deletedAt?: number;
    /** 写入通道：agent_tool / ui / import / reflection。 */
    readonly origin?: WriteOrigin;
    /**
     * 衰减倍率（MEM-21），1-10，默认 1。
     *
     * 依据 Deep Personalization 附录 B.2：
     * `Decay is 1 for short-lived context and 10 for durable context.`
     *
     * 含义：这个值**乘在半衰期上**。1 = 按基准半衰期衰减（当前行为）；
     * 10 = 衰减慢 10 倍（持久规律）。
     *
     * **默认 1 而不是 5/8**，理由写在这里：库里 108/208 条是「资料:」类，
     * 如果我们按 subject 前缀自动推断并给高衰减倍率，等于**悄悄改掉一半记忆的排序**，
     * 而我们没有验证过这个改法是否真的更好。所以默认保持基准行为，
     * 由调用方**显式**给出（论文只说了「命题自带 1-10」，没说怎么推断——
     * 怎么看一条记忆是短期还是持久，没有依据，属于 E3 判断）。
     *
     * 不参与 hash——它是排序参数，不改变记忆的身份。
     */
    readonly decay?: number;
    readonly lastAccessedAt: number;
    /**
     * 关联记忆（MEM-15：A-MEM 的 Zettelkasten 建链）。
     *
     * 依据 arXiv:2502.12110（A-MEM，NeurIPS 2025）：
     * `Zettelkasten-inspired, note-based agent memory that dynamically links notes and
     * updates historical note attributes ('memory evolution')`。
     *
     * **只加链、不改内容**——同一篇明确警告 `don't silently rewrite high-influence
     * memories`，这也是我们「沉积层绝不回写事实」禁令的来源。建链是纯元数据，
     * 不参与 hash（改链不该改变记忆的身份）。
     */
    readonly links?: readonly MemoryLink[];
    /**
     * 关联的原文 id（`vrb-xxx`）。MEM-19。
     *
     * **为什么需要**：BPMA（Zenodo）指出 `they treat memory as a mutable cache of
     * extracted facts, so **provenance is destroyed at write time**`。
     * 存了原文之后，才能回查「当时到底怎么说的」，也才能核对摘要有没有写歪。
     *
     * **可选**：0.15.0 之前的记忆没有这个字段，渲染时要标「无原文」而不是拿
     * content 冒充（Personal Understanding：`no summary ever poses as the user's words`）。
     */
    rawId?: string;
    /**
     * 这条命题说的是哪个实体（UNIFY-01）。
     *
     * **为什么要从 `subject` 换成实体**：`subject` 是字符串分类（`资料:审批规则`），
     * 不是实体。M9-B 实测后果：232 条记忆检出 221 处「冲突」，**没有一处是真的**——
     * 因为「同 subject」只说明「同分类」，不说明「说同一件事」。
     *
     * 依据 caura `contradiction_detector.py`：
     * `same_subject: true **ONLY when ... refer to the SAME real-world entity**`
     *
     * **可选**：抽不出来就是 undefined（D3 的抽取是正则粗抽，覆盖率有限）。
     */
    entityId?: string;
    /**
     * 视角（StructMem, ACL 2026 §3.1）。
     *
     * 依据 arXiv:2604.21748：记忆的基本单元不是孤立事实，而是
     * `temporally grounded relational event`——同一条话语同时产出
     * **事实视角**（Φ_i，发生了什么）和**关系视角**（Ψ_i，跟别的事怎么连）。
     *
     * - undefined / 'fact' = 事实（老数据全是这个，向后兼容）
     * - 'relation'        = 关系（因果 / 时间 / 人际 / 依赖）
     *
     * **为什么不参与 hash**：视角是元数据，改视角不该改变记忆的身份。
     * 也不进 strict 召回的事实排序——它跟事实同等参与，只是多一个标签。
     */
    perspective?: Perspective;
    /**
     * 谁断言的（UNIFY-01）。
     *
     * **跟 `source` 的区别**：`source` 是**类别**（user/agent/imported），
     * 这个是**具体身份**（哪个 agent / 哪个人）。
     *
     * 依据 **W3C PROV for LLM Context**：
     * `From provenance content to **accountable assertion**` /
     * `records **who asserted** the lineage`
     *
     * 依据 **CIDOC CRM** 的 reification 模型（E13 Attribute Assignment）：
     * 把「断言」本身变成实体，才能记录「谁在什么活动中断言了什么」。
     */
    assertedBy?: {
        kind: 'user' | 'agent' | 'imported';
        id?: string;
    };
    /**
     * 从哪些观察推出来的（UNIFY-01）。
     *
     * **跟 `rawId` 的区别**：`rawId` 是 1:1 的「关联的原文」，
     * 这个是「**依据哪几条观察得出的结论**」——一条命题可能由多条观察合成。
     *
     * 为什么需要：没有它，就无法在观察被证伪时**连坐撤销命题**。
     *
     * 依据 **Zenodo**（数据表示的本质）：`defer proposition formation`——
     * 不急着下结论，也就意味着「结论的依据要能追溯」。
     */
    derivedFrom?: {
        observationIds?: string[];
    };
    /**
     * 依据失效标记（连坐撤销）。
     *
     * ## 这是什么
     *
     * 当这条命题的 `derivedFrom` 里某条观察被删除/淘汰时，
     * **不是删掉命题，而是标记它「依据不足」**。
     *
     * ## 依据
     *
     * **PALIMPSEST（Zenodo）**：
     * > `justification- and assumption-based truth maintenance **withdraw conclusions
     * > whose premises are withdrawn** [Doyle, 1979]`
     * >
     * > `maintain which conclusions remain supported when premises are withdrawn`
     *
     * **arXiv:2610.05732《Provenance-Aware Cascading Memory Invalidation》**：
     * > `**Removing ... cascading traversal drives affected recall to 0.00**`
     * >
     * > `while **raising stale-in-context from 0.34 to 0.37 and 0.41**`
     *
     * **不做连坐的两个后果都有实测**：受影响召回降到 0，过期内容留在上下文里。
     *
     * **TMS 的经典原则（Doyle 1979 / de Kleer）**：
     * > `sentence marked IN or OUT (**avoid deleting**)`
     * > `retracts only **relevant** conclusions`
     *
     * **「标记不删」** —— 这也是 `defer proposition destruction` 的另一面：
     * 不急着下结论，也就不急着销毁结论。依据回来了还能恢复。
     */
    stale?: {
        /** 标记时间 */
        at: number;
        /** 为什么失效（人话） */
        reason: string;
        /** 具体缺了哪几个依据 id */
        missing: string[];
        /** 失效程度：全部依据都没了 / 只缺一部分 */
        severity: 'all' | 'partial';
    };
}
/**
 * 一条出链。权重给 MEM-17 的检索传播用（简化版 HippoRAG PPR：
 * `personalized PageRank` 做单步多跳，见 arXiv:2405.14831）。
 */
export interface MemoryLink {
    /** 目标记忆 id。 */
    readonly to: string;
    /** 权重 0..1：建链时 = 相似度；共现强化后累加封顶。 */
    readonly weight: number;
    /** 建链原因：同主题 / 内容相似。 */
    readonly kind: 'same-subject' | 'similar';
    readonly at: number;
}
/** 兼容旧命名：外部文档里把这条记录叫 MemoryNode。 */
export type MemoryNode = TemporalFact;
/** ingest 的返回值：事实本身 + 本次写入是否触发了「取代」。 */
export interface IngestResult extends TemporalFact {
    /** 本次写入是否把某条旧事实的 validTo 闭合、并标记了 supersededBy。 */
    readonly onConflictTriggered: boolean;
    /** 自动取代：没有显式传 supersedes，但因同主题高相似被引擎自动取代掉的旧 id。 */
    readonly autoSuperseded?: string;
    /**
     * REF-08：这次取代被**拦下待审**了（没有实际取代）。
     *
     * 只在一种情况出现：**agent 想取代用户亲口说的记忆**。
     * 依据见 `shouldDeferToUser` 的注释。
     */
    readonly reviewRequired?: {
        /** 本该被取代、但被保护下来的旧记忆 id。 */
        targetId: string;
        /** 为什么拦下。 */
        reason: string;
    };
}
/** ingest 入参。 */
export interface IngestInput {
    content: string;
    subject?: string;
    tags?: readonly string[];
    /** 归属主题 id（多对多）；不传 = 未归类。 */
    topicIds?: readonly string[];
    /** 场合标签（MEM-12）；不传 = 不限场合。 */
    scene?: readonly string[];
    source?: string;
    /** 写入通道；由入口代码决定，agent 不能自填。默认 agent_tool。 */
    origin?: WriteOrigin;
    importance?: number;
    /** 作用域，默认 global。 */
    scope?: MemoryScope;
    workspaceId?: string;
    sessionId?: string;
    validFrom?: number;
    validTo?: number | null;
    recordedAt?: number;
    /** 显式声明本条取代哪条旧事实（LongMemory 的 supersedeNode）。 */
    supersedes?: string;
    /** 取代理由（一句话）。只有带 supersedes 时有意义。 */
    supersedeReason?: string;
    /**
     * 出处锚（MEM-09）。从 learning 候选透传过来，落库后可用 /memory/:id/source 反查原文。
     * 不参与 hash。
     */
    anchor?: MemoryAnchor;
    /**
     * 衰减倍率（MEM-21），1-10，默认 1。
     *
     * 短期经验给 1（基准速度淡出），持久规律给 10（慢 10 倍）。
     * 依据 Deep Personalization 附录 B.2：`Decay is 1 for short-lived context and
     * 10 for durable context.`
     *
     * 怎么判断短期/持久**论文没给方法**，所以这里只接受显式值，不自动推断。
     */
    decay?: number;
    /**
     * 原文 id（MEM-19）。指向 {@link VerbatimStore} 里封存的原文。
     *
     * **为什么需要**：BPMA（Zenodo）指出把记忆当可变事实缓存会让
     * `provenance is destroyed at write time`。存了原文才能核对摘要有没有写歪。
     *
     * **可选**：不传就是没有原文，渲染时标「无原文」，
     * 不拿 content 冒充原话（Personal Understanding：`no summary ever poses
     * as the user's words`）。
     */
    rawId?: string;
    /** 视角（StructMem §3.1）：不传 = 事实；'relation' = 关系条目。 */
    perspective?: Perspective;
    /** 实体 id（UNIFY-01）。不传就自动抽（正则粗抽）。 */
    entityId?: string;
    /** 谁断言的（UNIFY-01）。不传就是 undefined。 */
    assertedBy?: {
        kind: 'user' | 'agent' | 'imported';
        id?: string;
    };
    /** 从哪些观察推出来的（UNIFY-01）。 */
    derivedFrom?: {
        observationIds?: string[];
    };
}
/**
 * 时间检索选项（MEM-20）。
 *
 * 为什么要有独立的时间检索入口，而不是给语义 recall 加参数：
 * Hindsight 的 TEMPR 说得很清楚——不同查询需要不同策略，
 * `"Where does Alice work?" → semantic understanding`，
 * `"What did Alice do last spring?" → temporal reasoning`，
 * 而 `No single search method handles all these well`。
 *
 * 更直接的一点（Episodic Memory）：`Semantic memory ("facts") tells you what is
 * true. Episodic memory tells you what occurred and when. Mixing the two is the
 * most common reason an agent gives a confident answer that contradicts its own
 * history.` —— 语义分数会污染「按时间找」的意图。
 *
 * 双时态依据 Zep/Graphiti（arXiv:2501.13956）：`event time`（validFrom）与
 * `transaction time`（recordedAt）要分开查。
 */
export interface TimeRecallOptions {
    /** 起始时间（含），按 field 比较。不传 = 不限。 */
    from?: number;
    /** 结束时间（含）。不传 = 不限。 */
    to?: number;
    /** 按哪个时间字段：validFrom（事件时间，默认）或 recordedAt（事务时间）。 */
    field?: 'validFrom' | 'recordedAt';
    /** 排序：desc（最近在前，默认）/ asc（最早在前）。 */
    order?: 'desc' | 'asc';
    /** 只要当前有效的（默认 true）。传 false 会把被取代/软删/归档的也算进来。 */
    currentOnly?: boolean;
    limit?: number;
}
export interface RecallOptions {
    mode?: RecallMode;
    /** historical 模式下「那时」的世界时间。 */
    validTime?: number;
    /** belief 模式下「那时」的事务时间。 */
    recordedTime?: number;
    limit?: number;
    minScore?: number;
    subject?: string;
    tags?: readonly string[];
    /**
     * 同 subject 只保留 validFrom 最新的一条（默认 true）。
     *
     * 依据 CMI（arXiv:2610.36308）：检索证据里新旧并存会互相干扰，
     * 证据从 64 扩到 512 tokens 时准确率反而从 45% 掉到 32%。
     * 传 false 可关掉（历史回溯类调用应关掉，它要的正是各版本）。
     */
    dedupeSubject?: boolean;
    /**
     * 跨 subject 近似去重（MEM-18），默认 true。
     *
     * 依据 MMR（Maximal Marginal Relevance, Carbonell & Goldstein, SIGIR '98）：
     * `argmax[λ·sim(d,q) − (1−λ)·max sim(d,d')]` —— 在保相关的同时惩罚与已选项的相似度。
     * 我们取它的**简化形式**：按分数顺序走，与已选内容的余弦重合度 > 阈值就丢掉。
     * （不做完整 λ 加权重排，因为我们的 similarity 不归一化，加权会失真——见实现处注释。）
     *
     * MEM-01 只去「同 subject 的旧版本」，**跨 subject 的字面近似去不掉**
     * （比如同一段话被两个不同 subject 各存了一遍）。这里补这个缺口。
     */
    dedupeNear?: boolean;
    /** 近似重复的余弦阈值（默认 0.85）。只在 dedupeNear 生效时有用。 */
    nearDupThreshold?: number;
    /**
     * 沿链做一跳传播（MEM-17，默认 true）。
     *
     * 依据 HippoRAG（arXiv:2405.14831）：`personalized PageRank` 单步多跳检索。
     * 这里做的是它的简化版：同一次检索里，互为邻居的命中互相加分，
     * 邻居没被直接命中的话按传播分拉进来（最多补 limit/2 条）。
     *
     * 关掉的办法：传 false。纯精确匹配类调用（比如按 id 查）应该关掉，
     * 否则会把不相关的邻居也带进来。
     */
    propagateLinks?: boolean;
    /**
     * 作用域过滤。
     *   'all'（默认）→ 不过滤，保持旧行为
     *   'global'      → 只要全局记忆
     *   'workspace'   → 全局 + 指定工作区
     *   'session'     → 全局 + 指定会话
     */
    scope?: MemoryScope | 'all';
    workspaceId?: string;
    sessionId?: string;
}
export interface RecallHit {
    fact: TemporalFact;
    score: number;
    similarity: number;
    decay: number;
}
/** 召回结果。 */
export interface RecallMeta {
    hits: RecallHit[];
    /** MEM-18：本次因跨 subject 近似重复被丢掉的条数（观测用）。 */
    suppressedNearDuplicates?: number;
}
export interface Conflict {
    subject: string;
    leftId: string;
    rightId: string;
    overlapFrom: number;
    overlapTo: number | null;
    /** 为什么被判成需要人裁决（M9-B：写进审计可追溯） */
    reason?: string;
    /** 命中的互斥信号类型（negation / numeric / direction） */
    signal?: 'negation' | 'numeric' | 'direction' | 'similarity';
}
/**
 * Inline & Spill 渲染参数。
 * 机制来源：dsh-superagent-prototype 的上下文装载——正文在额度内直接 inline，
 * 超限只给 `chars` 与 read pointer（docs/007-architecture.md 第 594 行）。
 */
export interface RenderOptions extends RecallOptions {
    /** 单条 inline 正文上限，超出只保留前缀并标记 truncated。 */
    inlineChars?: number;
    /** 多久以内算「近期」，超出则只给 ID 引用。 */
    inlineMaxAgeMs?: number;
}
export interface InlineMemory {
    id: string;
    content: string;
    chars: number;
    truncated: boolean;
    validFrom: number;
}
export interface SpilledMemory {
    id: string;
    chars: number;
    pointer: string;
    validFrom: number;
}
export interface RenderedMemory {
    inline: InlineMemory[];
    spilled: SpilledMemory[];
    /** 可直接塞进 prompt 的文本。 */
    text: string;
    stats: {
        inline: number;
        spilled: number;
        savedChars: number;
    };
}
export interface MemoryStats {
    total: number;
    current: number;
    superseded: number;
    subjects: number;
    conflicts: number;
    /** 已归档的记忆条数。 */
    archived: number;
    /** 已软删除（可恢复）的条数。 */
    deleted: number;
}
export interface MemoryOptions {
    now?: () => number;
    /** 衰减半衰期，默认 7 天。 */
    halfLifeMs?: number;
    idPrefix?: string;
    /**
     * 同主题自动取代阈值。写入时若同 subject 下存在相似度 ≥ 该值的活事实，
     * 且调用方没有显式传 supersedes，就自动取代它（而不是让两条并存）。
     *
     * 依据（CMI, arXiv:2610.36308）：6K 历史 BM25 上，检索证据从 64 扩到 512 tokens
     * 时准确率反而从 45% 掉到 32%，且 gold audit 确认最新那条每次都检索到了——
     * 错在「新旧并存互相干扰」。所以同主题新旧事实不能都留在活集合里。
     *
     * 阈值取 0.75 而不是 similarLive 的 0.55：0.55 只用来「提示候选」，
     * 强制取代必须更保守，否则「发版频率」和「发版命令」这种同主题不同事实会被误杀。
     * 传 0 或负数关闭自动取代。
     */
    autoSupersedeThreshold?: number;
    /** 审计回调：每次变更触发一次，失败不影响主流程。 */
    onEvent?: (event: {
        op: string;
        id?: string;
        subject?: string;
        hash?: string;
        source?: string;
        origin?: string;
        detail?: string;
        /** OPS-02：变更前的值（只存 hash + 摘要，不存全文——全文在 verbatim 里） */
        before?: {
            hash?: string;
            subject?: string;
            preview?: string;
        };
        /** OPS-02：变更后的值 */
        after?: {
            hash?: string;
            subject?: string;
            preview?: string;
        };
        /** OPS-02：为什么改 */
        reason?: string;
    }) => void;
    /**
     * 从记忆内容里抽实体 id（UNIFY-01 / D3）。
     *
     * **为什么是回调而不是直接依赖 `EntityStore`**：
     * memory.ts 不该知道实体怎么存（那是 entity.ts 的事）。
     * 传一个函数进来，memory 只管「调它、拿到 id、挂上去」。
     *
     * **必须 fail-safe**——依据 dsh-mneme 的做法（`LLM 抽取器 ... fail-safe`）：
     * 抽实体失败绝不能挡住记忆写入。调用方要自己 try/catch，这里也会兜一层。
     */
    onExtractEntities?: (content: string) => string[];
}
/** MEM-21：decay 倍率的上下界（论文给的是 1-10）。 */
export declare const MIN_DECAY_SCALE = 1;
export declare const MAX_DECAY_SCALE = 10;
/**
 * 把 decay 倍率夹回 [1, 10]。
 *
 * 为什么要有下界 1 而不是 0：0 会让半衰期变成 0（除零 / 瞬间衰减到地板），
 * 那是「这条记忆不存在」的意思，但删除有独立的软删/真删机制，不该用衰减表达。
 * 缺省（undefined）按 1 处理——保证存量数据行为完全不变。
 */
export declare function clampDecayScale(value: number | undefined): number;
/**
 * REF-08：agent 能不能取代用户亲口说的记忆？
 *
 * ## 规则
 *
 * | 旧记忆来源 | 新记忆来源 | 能不能取代 |
 * |---|---|---|
 * | user | user | 可以（用户自己改自己） |
 * | user | agent | **不行，拦下待审** |
 * | agent | user | 可以（用户说了算） |
 * | agent | agent | 可以（正常取代） |
 *
 * ## 依据
 *
 * **谄媚研究（arXiv:2608.28623）**：`sycophancy, the tendency of a model to agree
 * with the user over the evidence`——模型天然倾向顺着用户，而不是守住事实。
 * 反过来说，模型也容易在没有用户授权时**擅自改写用户的东西**。
 *
 * **《Anatomy of LLM Sycophancy》（arXiv:2610.06522）**：
 * `单一的"翻转率"指标将纠正和屈服混为一谈`——**改对和退让是两件事**。
 * 所以这里不做「一律不许改」，只做「agent 不许单方面盖掉用户的原话」。
 *
 * **Instruction Hierarchy（OpenAI）**：`系统 > 开发人员 > 使用者 > 工具`，
 * 且明确 `Build defenses that do not depend on the hierarchy holding`——
 * **防御不能依赖模型自觉**，必须在引擎层用规则挡住。
 * 这正是本项「不靠 prompt 靠规则」的理由。
 *
 * ## 为什么不是「完全禁止」
 *
 * 完全禁止会让 agent 永远改不掉用户记错的东西，那是另一种僵化。
 * 所以是「拦下 + 告知」，让人看见「有人想改你这条」，由人决定。
 */
export declare function shouldDeferToUser(previousSource: string, nextSource: string): {
    defer: boolean;
    reason: string;
};
/** 召回强化：低于这个相似度的命中不加权，避免把噪声记忆越喂越重。 */
export declare const RECALL_REINFORCE_FLOOR = 0.12;
/** 单次召回命中给多少激活量。 */
export declare const RECALL_ACTIVATION_GAIN = 0.1;
/** importance ≥ 此值视为「核心记忆」（对应需求里的 CORE 级）。 */
export declare const CORE_IMPORTANCE = 0.8;
/** 超过这个年龄的核心记忆会触发「怀旧」。 */
export declare const NOSTALGIA_AGE_MS: number;
/** 事实在世界时间 t 是否为真（含被取代的历史真值）。 */
export declare function isValidAt(fact: TemporalFact, validTime: number): boolean;
/** 系统在事务时间 t 是否已经知道这条事实（含后来被取代的版本）。 */
export declare function isRecordedAt(fact: TemporalFact, recordedTime: number): boolean;
/** 是否「此刻的当前真值」：未被取代 + 已知 + 当前有效。 */
export declare function isCurrent(fact: TemporalFact, now: number): boolean;
/**
 * 归一化文本，仅用于**比较**（不要拿它存库）。
 *
 * 干掉「同一条被存两遍」的最常见来源：全半角、大小写、空白、
 * 标点、零宽字符。这一步几乎零成本，收益比换任何相似度算法都直接
 * （SimHash/MinHash 在几百条规模是过度设计）。
 */
export declare function normalizeForCompare(text: string): string;
/** 英文按词、中文按二元组切分，返回词频表（纯虚词 bigram 不产出）。 */
export declare function tokenize(text: string): Map<string, number>;
/**
 * 最长公共子序列（LCS）相似度，Dice 归一化。
 *
 * 为什么需要它：中文二元组余弦抓不住「改写」。
 * 实测：「发版前要跑完整测试」vs「发布版本之前必须先跑测试」
 *   bigram 余弦只有 0.107，LCS 有 0.600——因为字序相同、只换了个别字。
 *
 * 标定数据（本项目真实准则）：
 *   真实准则两两 LCS 最高 0.173（不会互相误判）
 *   改了否定词的冲突对 LCS 0.769 / 0.933 / 0.875（能检出）
 *
 * 只用于**短文本两两比较**（准则、记忆条目），不要拿来做全库检索——
 * 它是 O(n×m)，没有索引。
 */
export declare function lcsSimilarity(a: string, b: string): number;
/**
 * 两个短文本的综合相似度：二元组余弦与 LCS 取较大者。
 *
 * 余弦擅长「用词重合」，LCS 擅长「改写」。两者都高才算像，
 * 取 max 是因为任一种命中都足够说明问题。
 */
export declare function textSimilarity(a: string, b: string): number;
/**
 * BM25 语料统计。
 *
 * 为什么需要它：我们原来用**纯 TF 余弦**（没有 IDF）。
 * 在 212 个真实章节上实测，把查询从「原文标题」换成更真实的形态后：
 *
 *   前一半标题     余弦 49.7% → BM25 77.0%   (+27.3pp)
 *   标题 + 怎么处理 余弦 76.4% → BM25 89.2%   (+12.8pp)
 *   去掉修饰词     余弦 52.3% → BM25 74.1%   (+21.8pp)
 *
 * 原因：余弦没有 IDF，「的/是/处理」这类高频词会主导打分，
 * 长文档也会因为词多而占便宜。BM25 三个机制正好治这三个病：
 * IDF 压低常见词、长度归一化、TF 饱和。
 */
export interface Bm25Stats {
    /** 每个词出现在多少个文档里。 */
    df: Map<string, number>;
    /** 平均文档长度（词数）。 */
    avgLen: number;
    /** 文档总数。 */
    N: number;
}
/**
 * 从一批已分词的文档构建 BM25 统计。
 *
 * 参数取值依据：在本项目 212 个真实章节上网格搜索，
 * k1=1.2 / b=0.5 表现最好（短文本语料，长度差异小，所以 b 取低一些）。
 */
export declare function buildBm25Stats(docs: Iterable<Map<string, number>>): Bm25Stats;
/** 单条查询对单条文档的 BM25 得分。 */
export declare function bm25Score(query: Map<string, number>, doc: Map<string, number>, stats: Bm25Stats, k1?: number, b?: number): number;
/** 余弦相似度。 */
export declare function cosine(a: Map<string, number>, b: Map<string, number>): number;
/** FNV-1a 32 位内容指纹（纯 TS，不依赖 node:crypto）。 */
export declare function contentHash(...parts: readonly string[]): string;
/** 从正文推导主题键：优先取冒号前的短语，否则取前 16 个字符。 */
export declare function deriveSubject(content: string): string;
export declare class TemporalMemoryStore {
    #private;
    private readonly facts;
    private readonly bySubject;
    /** 用户可配置的准入规则。 */
    private rules;
    /** 同主题自动取代的相似度阈值。 */
    private readonly tokens;
    /**
     * 被检索索引的文本（MEM-12）。
     *
     * **为什么 scene 要拼进来**：索引原来是 `subject + content`，
     * 场景标签不进索引的话，按场景检索时命不中——那 scene 就只是个没用的字段。
     *
     * 为什么用空格分隔而不是加前缀：tokenize 是词频统计，
     * 加 `scene:` 这种前缀会把它变成一个只有前缀相同的 token，反而降低可检索性。
     */
    private indexText;
    private readonly clock;
    private readonly halfLifeMs;
    private readonly idPrefix;
    private readonly onEvent;
    /** UNIFY-01 D3：从内容抽实体 id。fail-safe（失败不影响写入）。 */
    private readonly onExtractEntities?;
    /** 同主题自动取代阈值；<=0 关闭。 */
    private readonly autoSupersedeThreshold;
    private seq;
    constructor(options?: MemoryOptions);
    /** 安全触发审计回调。 */
    private emit;
    /** 当前时钟。 */
    now(): number;
    get size(): number;
    /**
     * 写入一条记忆。内容与时间戳立即冻结；重复内容（同 hash）直接返回既有事实，
     * 不做覆盖写，这就是「不可变内容」的落地方式。
     *
     * 返回 `IngestResult`：事实字段全部保留，另外带 `onConflictTriggered`——
     * 当本次写入通过 `supersedes` 把某条旧事实的 validTo 闭合时，它为 true。
     */
    ingest(input: IngestInput): IngestResult;
    /**
     * 写入时建链（MEM-15，A-MEM 的 Zettelkasten 思路）。
     *
     * 判据（确定性，不调 LLM——零依赖 + 成本）：
     * - **同 subject**：直接建链（同类事实天然相关）
     * - **内容相似度 ≥ LINK_SIMILARITY_THRESHOLD**：建 similar 链
     *
     * **双向**：A 链 B 时 B 也链 A，否则传播只能单向，PPR 那套就不成立。
     * **每条最多 MAX_LINKS_PER_FACT 条**：防止链爆炸（A-MEM 也没让人无限连）。
     * **只加 links、绝不改 content**——A-MEM 原文警告 `don't silently rewrite
     * high-influence memories`。
     * **失败不影响写入**：链是锦上添花，不是写入前提。
     */
    buildLinks(fact: TemporalFact): void;
    get(id: string): TemporalFact | undefined;
    /**
     * 写入前的「候选冲突」提示：同主题下语义相近的活事实。
     *
     * 为什么要有：原本模型要取代一条旧事实，得凭空想起它的 id——记错一个字符就污染，
     * 想不起来就只能让两条并存。业界做法（Mem0, arXiv:2504.19413）是**先检索候选，
     * 再让模型在 ADD/UPDATE/DELETE/NOOP 里选**。这里只做「检索候选」，不改任何数据，
     * 所以即使提示不准也不会污染记忆库。
     *
     * 注意：仅按 subject 分桶，跨主题的语义重复抓不到（已知局限，见 README）。
     */
    similarLive(content: string, subjectHint?: string, threshold?: number, limit?: number): Array<{
        id: string;
        content: string;
        similarity: number;
        validFrom: number;
    }>;
    all(): readonly TemporalFact[];
    /** 删除一条事实（连同索引与分词缓存）。用于纠正错误数据、清理测试数据。 */
    remove(id: string): boolean;
    /** 按来源批量删除，返回删除条数。 */
    removeBySource(source: string): number;
    /** 按主题批量删除，返回删除条数。 */
    removeBySubject(subject: string): number;
    /** 按来源批量软删除（可恢复），返回条数。S2b：cognition_forget 默认走这条路。 */
    softDeleteBySource(source: string): number;
    /** 按主题批量软删除（可恢复），返回条数。S2b。 */
    softDeleteBySubject(subject: string): number;
    /** 已软删除（回收站）里的事实，供面板/恢复用。 */
    listDeleted(): readonly TemporalFact[];
    /**
     * 用新事实取代旧事实：给旧事实闭合 validTo 与 supersededAt，并记下 supersededBy。
     * id / hash 不变——被取代的版本仍然可以被「历史召回」找回。
     */
    supersede(oldId: string, newId: string, at?: number, reason?: string): {
        superseded: TemporalFact;
        current: TemporalFact;
    };
    /**
     * 衰减系数。
     *
     * 对齐 MemoryBank (AAAI 2024) 的 R = exp(-t/S)：强度 S 随召回增长，
     * 于是常用的记忆衰减更慢。我们用半衰期当 S——activation 每 +1，半衰期翻倍，
     * 最多放大 1 + MAX_STRENGTH_BOOST（=6）倍，避免高频记忆永不衰减。
     */
    /**
     * 时间衰减（0.2 ~ 1.0）。
     *
     * 两个依据：
     * 1. **幂律优于指数**——Wixted & Ebbesen 1991、Rubin & Wenzel 1996（210 个数据集）
     *    都显示幂函数拟合更好。两者在短延迟几乎一致，**分歧在长延迟**：
     *    指数半衰期 7 天时 90 天后只剩 0.0001（等于判死），
     *    同样参数下幂律还有 0.50。这是「长期记忆」和「短期缓存」的区别。
     * 2. **衰减不能决定真假**——条数少、使用频率低时，衰减参数根本估不出来。
     *    它只该影响**排序**，不该影响一条记忆是否还成立，
     *    更不能拿它触发删除（arXiv 2604.11364：最近没被访问 ≠ 不太真）。
     *
     * 公式照 FSRS：R = (1 + 19/81 · t/S)^(-0.5)，t=S 时 R=0.9。
     * 取了下界 0.2——半年前的笔记仍有基础分，只是排序靠后。
     */
    decay(factOrId: TemporalFact | string, now?: number): number;
    /**
     * 设置一条记忆的归属主题。
     *
     * 主题是人定的适用范围键，所以这里只接受显式 id 列表；
     * 传空数组表示移回「未归类」。
     */
    setTopics(id: string, topicIds: readonly string[]): TemporalFact;
    /**
     * 设置一条记忆的衰减倍率（MEM-21）。
     *
     * 为什么单独一个方法而不是塞进 updateFact：改衰减不改变记忆的「身份」，
     * 也不该触发 revisedAt（用户没改内容）。它只是排序参数。
     */
    setDecay(id: string, decay: number): TemporalFact;
    /** 显式强化：提升激活量并重置衰减计时。 */
    reinforce(id: string, amount?: number, now?: number): TemporalFact;
    /**
     * 按时间口径召回（保持原签名，返回命中数组）。
     * 需要情绪聚合时用 `recallWithMeta()`。
     */
    recall(query: string, options?: RecallOptions): RecallHit[];
    /**
     * 按时间范围检索（MEM-20 双检索原语的时间侧）。
     *
     * **不计算相似度**——这是「按时间找」，不是「按意思找」。两者混用会互相干扰：
     * 语义分数会把不相关但「看起来沾边」的旧记忆排到前面，答「上周做了什么」时
     * 反而漏掉真正的时间窗内的事（依据见 TimeRecallOptions 注释）。
     *
     * 双时态：`field` 可切 validFrom（事件时间）/ recordedAt（事务时间）。
     */
    recallByTime(options?: TimeRecallOptions): RecallHit[];
    /**
     * 一跳扩展（RET-10）：命中 A 后，沿 A 的 links 带出邻居。
     *
     * 三条硬约束，来自 CMI（arXiv:2610.36308）的教训——
     * 检索证据从 64 扩到 512 tokens，准确率反而 45% → 32%：
     * **塞得越多不一定越好，关联的价值在「想起来还有另一条」，不在「把相关的全倒进来」。**
     *
     * - **最多 2 条**（不是 5、不是 10）
     * - **只给一行摘要 ≤60 字**，不带正文（正文让它自己再 recall）
     * - **只走活链**：目标已软删 / 被取代 / 归档的「死链」跳过，不把死记忆带进来
     *
     * ⚠️ 数值（2 条 / 60 字）是**我的工程选择（E3）**，不是论文结论——
     * 论文只说「扩太多会降准确率」，没说具体几条。
     * ⚠️ **只走一跳**，不传递闭包（否则 A→B→C 会把无关的 C 拖进来）。
     */
    expandOneHop(sourceIds: readonly string[], options?: {
        limit?: number;
        maxChars?: number;
    }): Array<{
        id: string;
        subject: string;
        summary: string;
    }>;
    /**
     * 按时间口径召回，并计算本批结果的情绪聚合。
     *
       *   isNostalgic  = 是否命中「30 天前 + 核心权重」的记忆
     */
    recallWithMeta(query: string, options?: RecallOptions): RecallMeta;
    /**
     * Inline & Spill：按需装载。
     * 近期记忆直接给正文（可截断并标记 chars / truncated），
     * 久远记忆只给 ID 引用（pointer），由调用方决定要不要再取一次。
     */
    render(query: string, options?: RenderOptions): RenderedMemory;
    /** 同一 subject 的完整时间线（按 validFrom 升序）。 */
    history(subject: string): TemporalFact[];
    /**
     * 冲突检测：同一 subject 下，两条内容不同的事实其有效区间发生重叠，
     * 说明系统同时持有两个互斥的「当前真值」。
     *
     * **只统计还活着的事实**：已删除 / 已被取代的不算冲突。
     * 早期版本没过滤，删掉的测试条目会一直挂在 conflicts 里（实测 3 条冲突中 2 条是已删条目），
     * 让 `cognition_state` 报出一个永远降不下来的数字。
     */
    conflicts(): Conflict[];
    /**
     * 按实体查记忆（UNIFY-01 / D4）。
     *
     * ## 为什么要这个
     *
     * 注入时想把「同一个实体的所有信息放一起」——但 `recall()` 是按**内容相似度**排的，
     * 不按实体。
     *
     * 所以需要这个：给定 `entityId`，返回挂在它下面的所有**当前有效**记忆。
     *
     * ## 排序
     *
     * 按 `validFrom` 倒序（新的在前），同时间按 `importance` 倒序。
     * **不按打分排**——同实体下不该再分高低，它们说的是同一件事的不同方面。
     *
     * ## 只返回活着的
     *
     * 已删除 / 已被取代 / 已归档的不返回——跟 `conflicts()` 的原则一致。
     */
    recallByEntity(entityId: string, limit?: number): TemporalFact[];
    /** 统计：有多少记忆挂了实体（UNIFY-01 迁移进度）。 */
    entityCoverage(): {
        total: number;
        withEntity: number;
        ratio: number;
    };
    stats(): MemoryStats;
    /**
     * 手动修正一条记忆：内容、主题、录入时间、有效状态。
     *
     * 注意 recordedAt 是双时态的事务时间轴，改动会让 belief 口径的答案偏移，
     * 所以这里会打上 revisedAt 标记，表示「这条被人工改过」。
     */
    updateFact(id: string, patch: {
        content?: string;
        subject?: string;
        recordedAt?: number;
        superseded?: boolean;
    }): TemporalFact | undefined;
    /** 归档 / 取消归档一条记忆（不删数据，只影响 strict 召回）。 */
    setArchived(id: string, archived: boolean): boolean;
    /**
     * 自动归档：长期没被访问、且从未被强化的记忆标记为 archived。
     * 不做合并、不删数据——只是让它们退出 strict 召回。
     */
    autoArchive(options?: {
        idleDays?: number;
        maxActivation?: number;
        now?: number;
    }): string[];
    /**
     * 记忆归并：同一主题下，内容高度相似且极性一致的条目收敛成一条，
     * 其余标记 mergedInto（不删除，历史仍可查）。
     *
     * 纯规则实现，不调用 LLM：相似度用词频余弦，保留重要度最高的一条作为主条目。
     */
    consolidate(options?: {
        subject?: string;
        threshold?: number;
    }): Array<{
        kept: string[];
        merged: string[];
    }>;
    /** 软删除：任何召回口径都不再返回，数据保留，可恢复。 */
    softDelete(id: string): boolean;
    /**
     * 公开入口：观察层（verbatim）淘汰时调用，触发连坐。
     *
     * 为什么需要这个：`softDelete` 删的是**记忆 id**（`mem-xxx`），
     * 而 `derivedFrom.observationIds` 存的是**观察 id**（`vrb-xxx`）。
     * 观察层的淘汰（`VerbatimStore` 的 500 条上限）不经过 `softDelete`，
     * 所以要单独一个入口。
     */
    markStaleByObservations(goneObservationIds: readonly string[], reason?: string): number;
    /** 有多少条被标了「依据不足」（给面板/统计用）。 */
    staleCount(): {
        total: number;
        all: number;
        partial: number;
    };
    /** 恢复一条软删除的记忆。 */
    restoreDeleted(id: string): boolean;
    /**
     * 体检：找出「取代者已经不存在，但自己还被标成已取代」的事实。
     *
     * 这是历史数据里的常见坏味道（删掉新版本后旧版永久失效）。
     * 返回 id 供页面提示，`repairOrphans()` 才是修。
     */
    /**
     * 按 tag 取最近 N 条**当前有效**的记忆（CTX-08 用）。
     *
     * 为什么不用 `recall`：recall 按相似度排序，而「最近几条段落」要的是**时间序**。
     * 这里只做一次线性扫描，不做打分——数据量很小（百级），够用。
     */
    recentByTag(tag: string, limit?: number): TemporalFact[];
    orphans(): Array<{
        id: string;
        subject: string;
        missingBy: string;
    }>;
    /** 修掉所有孤儿取代关系（把被取代者放回 current）。返回修了几条。 */
    repairOrphans(): number;
    /** 设置准入规则（页面上的开关）。 */
    setRules(rules: Partial<AdmissionRules>): AdmissionRules;
    /** 当前准入规则。 */
    getRules(): AdmissionRules;
    /** 导出为纯 JSON（可自行落盘到 .json 文件，仍然不依赖数据库）。 */
    serialize(): TemporalFact[];
    /** 从 serialize() 的结果恢复；缺失字段按默认值补齐。 */
    restore(facts: readonly TemporalFact[]): void;
    private visibleByScope;
    private visible;
    private findByHash;
}
