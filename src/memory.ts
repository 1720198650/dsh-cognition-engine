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

/** 召回口径。 */
import { DEFAULT_RULES, describeRejection, evaluateAdmission } from './admission.ts';
import type { AdmissionRules, WriteOrigin } from './admission.ts';
import { judgeConflict } from './conflict.ts';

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

/** 一条不可变记忆事实。内容字段创建后不再改写（闭合区间时整体替换为新对象）。 */
/** MEM-15：建链的相似度门槛。低于这个值不算「相关」。 */
const LINK_SIMILARITY_THRESHOLD = 0.35;
/** MEM-15：每条记忆最多保留多少条出链（防止链爆炸）。 */
const MAX_LINKS_PER_FACT = 8;
/** MEM-17：检索传播系数——邻居得分 = 命中得分 × 链权重 × 这个系数。 */
const LINK_PROPAGATION_FACTOR = 0.15;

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
  assertedBy?: { kind: 'user' | 'agent' | 'imported'; id?: string };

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
  derivedFrom?: { observationIds?: string[] };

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
  assertedBy?: { kind: 'user' | 'agent' | 'imported'; id?: string };
  /** 从哪些观察推出来的（UNIFY-01）。 */
  derivedFrom?: { observationIds?: string[] };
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
  stats: { inline: number; spilled: number; savedChars: number };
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
    before?: { hash?: string; subject?: string; preview?: string };
    /** OPS-02：变更后的值 */
    after?: { hash?: string; subject?: string; preview?: string };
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

const DEFAULT_HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;

/** 同主题自动取代的默认阈值。默认 0 = 关闭（见 MemoryOptions.autoSupersedeThreshold）。 */
const DEFAULT_AUTO_SUPERSEDE_THRESHOLD = 0;

/** 强度放大的上限倍数（activation 每 1 点让半衰期翻倍，最多到此）。 */
const MAX_STRENGTH_BOOST = 5;

/** MEM-18：跨 subject 近似去重的余弦阈值（超过就判为近似重复）。E3 估计值。 */
const MMR_NEAR_DUP_THRESHOLD = 0.85;

/** MEM-21：decay 倍率的上下界（论文给的是 1-10）。 */
export const MIN_DECAY_SCALE = 1;
export const MAX_DECAY_SCALE = 10;

/**
 * 把 decay 倍率夹回 [1, 10]。
 *
 * 为什么要有下界 1 而不是 0：0 会让半衰期变成 0（除零 / 瞬间衰减到地板），
 * 那是「这条记忆不存在」的意思，但删除有独立的软删/真删机制，不该用衰减表达。
 * 缺省（undefined）按 1 处理——保证存量数据行为完全不变。
 */
export function clampDecayScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIN_DECAY_SCALE;
  return Math.min(MAX_DECAY_SCALE, Math.max(MIN_DECAY_SCALE, value));
}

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
export function shouldDeferToUser(
  previousSource: string,
  nextSource: string,
): { defer: boolean; reason: string } {
  const prevIsUser = previousSource === 'user';
  const nextIsUser = nextSource === 'user';
  if (prevIsUser && !nextIsUser) {
    return {
      defer: true,
      reason:
        `这条记忆是用户亲口说的（source=user），而本次写入来源是 ${nextSource}——` +
        'agent 不能单方面盖掉用户的原话。要改请让用户自己说，或显式确认。',
    };
  }
  return { defer: false, reason: '' };
}

/** 召回强化：低于这个相似度的命中不加权，避免把噪声记忆越喂越重。 */
export const RECALL_REINFORCE_FLOOR = 0.12;
/** 单次召回命中给多少激活量。 */
export const RECALL_ACTIVATION_GAIN = 0.1;

/** importance ≥ 此值视为「核心记忆」（对应需求里的 CORE 级）。 */
export const CORE_IMPORTANCE = 0.8;

/** 超过这个年龄的核心记忆会触发「怀旧」。 */
export const NOSTALGIA_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* 时间可见性：逐条对齐 LongMemory bitemporal.ts                        */
/* ------------------------------------------------------------------ */

/** 事实在世界时间 t 是否为真（含被取代的历史真值）。 */
export function isValidAt(fact: TemporalFact, validTime: number): boolean {
  return fact.validFrom <= validTime && (fact.validTo === null || validTime < fact.validTo);
}

/** 系统在事务时间 t 是否已经知道这条事实（含后来被取代的版本）。 */
export function isRecordedAt(fact: TemporalFact, recordedTime: number): boolean {
  return (
    fact.recordedAt <= recordedTime &&
    (fact.supersededAt === null || recordedTime < fact.supersededAt)
  );
}

/** 是否「此刻的当前真值」：未被取代 + 已知 + 当前有效。 */
export function isCurrent(fact: TemporalFact, now: number): boolean {
  return fact.supersededAt === null && fact.recordedAt <= now && isValidAt(fact, now);
}

/* ------------------------------------------------------------------ */
/* 轻量文本相似度（无第三方库、无向量服务）                             */
/* ------------------------------------------------------------------ */

const CJK = /[\u4e00-\u9fff]+/g;
const LATIN = /[a-z0-9_]+/g;

/**
 * 中文虚词集合。
 *
 * 只用于过滤「纯虚词 bigram」——两个字都在集合里才丢弃（如「的是」「了的」），
 * 这样「在华东」这类混着实词的组合仍然保留。零依赖，内联四十余字即可。
 */
const CJK_STOPWORDS = new Set(
  '的了是在和与或就都也很还又再而且因所以如果把这被给让从到对于为之其者呢吧吗啊呀哦嗯那这些么什怎样'.split(''),
);

/**
 * 归一化文本，仅用于**比较**（不要拿它存库）。
 *
 * 干掉「同一条被存两遍」的最常见来源：全半角、大小写、空白、
 * 标点、零宽字符。这一步几乎零成本，收益比换任何相似度算法都直接
 * （SimHash/MinHash 在几百条规模是过度设计）。
 */
export function normalizeForCompare(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u200b-\u200d\ufeff]+/gu, '')
    .replace(/[\p{P}\p{S}]/gu, '');
}

/** 英文按词、中文按二元组切分，返回词频表（纯虚词 bigram 不产出）。 */
export function tokenize(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const lower = text.toLowerCase();
  for (const word of lower.match(LATIN) ?? []) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  for (const run of lower.match(CJK) ?? []) {
    if (run.length === 1) {
      if (CJK_STOPWORDS.has(run)) continue;
      counts.set(run, (counts.get(run) ?? 0) + 1);
      continue;
    }
    for (let i = 0; i < run.length - 1; i += 1) {
      const gram = run.slice(i, i + 2);
      // 两个字都是虚词才算噪声；混着实词的一律保留
      if (CJK_STOPWORDS.has(gram[0] ?? '') && CJK_STOPWORDS.has(gram[1] ?? '')) continue;
      counts.set(gram, (counts.get(gram) ?? 0) + 1);
    }
  }
  return counts;
}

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
export function lcsSimilarity(a: string, b: string): number {
  const ca = comparableChars(a);
  const cb = comparableChars(b);
  const n = ca.length;
  const mm = cb.length;
  if (n === 0 || mm === 0) return 0;
  let prev = new Uint16Array(mm + 1);
  let cur = new Uint16Array(mm + 1);
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= mm; j += 1) {
      cur[j] = ca[i - 1] === cb[j - 1] ? (prev[j - 1] ?? 0) + 1 : Math.max(prev[j] ?? 0, cur[j - 1] ?? 0);
    }
    const swap = prev;
    prev = cur;
    cur = swap;
    cur.fill(0);
  }
  const lcs = prev[mm] ?? 0;
  if (lcs === 0) return 0;
  return (2 * lcs) / (n + mm);
}

/** 参与 LCS 比较的字符：去掉标点空格与常用虚词，只留实词与字母数字。 */
function comparableChars(text: string): string[] {
  const out: string[] = [];
  for (const ch of text.toLowerCase()) {
    if (/[\u4e00-\u9fff]/.test(ch)) {
      if (!CJK_STOPWORDS.has(ch)) out.push(ch);
    } else if (/[a-z0-9]/.test(ch)) {
      out.push(ch);
    }
  }
  return out;
}

/**
 * 两个短文本的综合相似度：二元组余弦与 LCS 取较大者。
 *
 * 余弦擅长「用词重合」，LCS 擅长「改写」。两者都高才算像，
 * 取 max 是因为任一种命中都足够说明问题。
 */
export function textSimilarity(a: string, b: string): number {
  const cosineScore = cosine(tokenize(a), tokenize(b));
  return Math.max(cosineScore, lcsSimilarity(a, b));
}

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
export function buildBm25Stats(docs: Iterable<Map<string, number>>): Bm25Stats {
  const df = new Map<string, number>();
  let totalLen = 0;
  let count = 0;
  for (const doc of docs) {
    let len = 0;
    for (const [term, tf] of doc) {
      len += tf;
      df.set(term, (df.get(term) ?? 0) + 1);
    }
    totalLen += len;
    count += 1;
  }
  return { df, avgLen: count === 0 ? 0 : totalLen / count, N: count };
}

/** 单条查询对单条文档的 BM25 得分。 */
export function bm25Score(
  query: Map<string, number>,
  doc: Map<string, number>,
  stats: Bm25Stats,
  k1 = 1.2,
  b = 0.5,
): number {
  if (stats.N === 0) return 0;
  let docLen = 0;
  for (const tf of doc.values()) docLen += tf;
  let score = 0;
  for (const [term, qtf] of query) {
    const tf = doc.get(term);
    if (tf === undefined) continue;
    const df = stats.df.get(term) ?? 0;
    // 加 1 平滑，保证 IDF 非负（小语料里 df 可能接近 N）
    const idf = Math.log(1 + (stats.N - df + 0.5) / (df + 0.5));
    const denom = tf + k1 * (1 - b + (b * docLen) / (stats.avgLen || 1));
    score += idf * ((tf * (k1 + 1)) / denom) * qtf;
  }
  return score;
}

/** 余弦相似度。 */
export function cosine(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [term, va] of a) {
    na += va * va;
    const vb = b.get(term);
    if (vb !== undefined) dot += va * vb;
  }
  for (const vb of b.values()) nb += vb * vb;
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** FNV-1a 32 位内容指纹（纯 TS，不依赖 node:crypto）。 */
export function contentHash(...parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  const payload = parts.join('\u0000');
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 从正文推导主题键：优先取冒号前的短语，否则取前 16 个字符。 */
export function deriveSubject(content: string): string {
  const trimmed = content.trim();
  const sep = trimmed.search(/[:：]/);
  const head = sep > 0 ? trimmed.slice(0, sep) : trimmed.slice(0, 16);
  return head.replace(/\s+/g, ' ').trim().toLowerCase();
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/* ------------------------------------------------------------------ */
/* TemporalMemoryStore                                                 */
/* ------------------------------------------------------------------ */

export class TemporalMemoryStore {
  private readonly facts = new Map<string, TemporalFact>();
  private readonly bySubject = new Map<string, Set<string>>();
  /** 用户可配置的准入规则。 */
  private rules: AdmissionRules = DEFAULT_RULES;
  /** 同主题自动取代的相似度阈值。 */

  private readonly tokens = new Map<string, Map<string, number>>();
  /**
   * 被检索索引的文本（MEM-12）。
   *
   * **为什么 scene 要拼进来**：索引原来是 `subject + content`，
   * 场景标签不进索引的话，按场景检索时命不中——那 scene 就只是个没用的字段。
   *
   * 为什么用空格分隔而不是加前缀：tokenize 是词频统计，
   * 加 `scene:` 这种前缀会把它变成一个只有前缀相同的 token，反而降低可检索性。
   */
  private indexText(fact: { subject: string; content: string; scene?: readonly string[] | undefined }): string {
    const base = `${fact.subject} ${fact.content}`;
    const scene = fact.scene;
    return scene === undefined || scene.length === 0 ? base : `${base} ${scene.join(' ')}`;
  }

  private readonly clock: () => number;
  private readonly halfLifeMs: number;
  private readonly idPrefix: string;
  private readonly onEvent: MemoryOptions['onEvent'];
  /** UNIFY-01 D3：从内容抽实体 id。fail-safe（失败不影响写入）。 */
  private readonly onExtractEntities?: (content: string) => string[];
  /** 同主题自动取代阈值；<=0 关闭。 */
  private readonly autoSupersedeThreshold: number;
  private seq = 0;

  constructor(options: MemoryOptions = {}) {
    this.clock = options.now ?? (() => Date.now());
    this.halfLifeMs = options.halfLifeMs ?? DEFAULT_HALF_LIFE_MS;
    this.idPrefix = options.idPrefix ?? 'mem';
    this.onEvent = options.onEvent;
    this.onExtractEntities = options.onExtractEntities;
    this.autoSupersedeThreshold = options.autoSupersedeThreshold ?? DEFAULT_AUTO_SUPERSEDE_THRESHOLD;
  }

  /** 安全触发审计回调。 */
  private emit(event: Parameters<NonNullable<MemoryOptions['onEvent']>>[0]): void {
    try {
      this.onEvent?.(event);
    } catch {
      // 审计失败不能影响写入
    }
  }

  /** 当前时钟。 */
  now(): number {
    return this.clock();
  }

  get size(): number {
    return this.facts.size;
  }

  /**
   * 写入一条记忆。内容与时间戳立即冻结；重复内容（同 hash）直接返回既有事实，
   * 不做覆盖写，这就是「不可变内容」的落地方式。
   *
   * 返回 `IngestResult`：事实字段全部保留，另外带 `onConflictTriggered`——
   * 当本次写入通过 `supersedes` 把某条旧事实的 validTo 闭合时，它为 true。
   */
  ingest(input: IngestInput): IngestResult {
    const content = input.content.trim();
    if (content.length === 0) throw new Error('ingest: content 不能为空');

    const subject = (input.subject ?? deriveSubject(content)).trim();
    let validFrom = input.validFrom ?? this.clock();

    // MEM-01：同主题自动取代。
    // 显式 supersedes 优先；没传就查同 subject 的高相似活事实，命中就自动取代。
    // 依据 CMI（arXiv:2610.36308）：新旧并存会互相干扰，证据越多准确率反而越低。
    let effectiveSupersedes = input.supersedes;
    let autoSuperseded: string | undefined;
    if (effectiveSupersedes === undefined && this.autoSupersedeThreshold > 0) {
      try {
        const hits = this.similarLive(content, subject, this.autoSupersedeThreshold, 1);
        const hit = hits[0];
        if (hit !== undefined) {
          effectiveSupersedes = hit.id;
          autoSuperseded = hit.id;
        }
      } catch {
        // 自动取代失败就退回并存，不影响写入
      }
    }

    // REF-08：agent 不能单方面盖掉用户亲口说的记忆（引擎级规则，不靠 prompt）。
    let reviewRequired: IngestResult['reviewRequired'];
    if (effectiveSupersedes !== undefined) {
      const target = this.facts.get(effectiveSupersedes);
      if (target !== undefined) {
        const verdict = shouldDeferToUser(target.source, input.source ?? 'agent');
        if (verdict.defer) {
          reviewRequired = { targetId: target.id, reason: verdict.reason };
          // 不取代：退回并存，让用户看见「有人想改你这条」
          effectiveSupersedes = undefined;
          autoSuperseded = undefined;
        }
      }
    }

    // 同一毫秒内写入的「取代」会把旧区间压成空集 [T, T)，历史真值就丢了。
    // 这里保证新事实严格晚于被取代的旧事实开始生效。
    if (effectiveSupersedes !== undefined) {
      const previous = this.facts.get(effectiveSupersedes);
      if (previous !== undefined && validFrom <= previous.validFrom) {
        validFrom = previous.validFrom + 1;
      }
    }

    // 准入策略（移植自 memoripy/admission.py）：
    // 噪声 → 敏感数据 → 指令注入 → 权威冲突。
    //
    // GUARD-01 之后语义变了：
    // - 噪声 / 权威冲突 → **仍拒绝**（合法记忆不该长这样）
    // - 敏感数据 / 指令注入 → **按清理后的文本入库**（decision.text）
    //
    // 所以这里必须在**算 hash 之前**跑：hash 用的是最终入库内容，
    // 先算 hash 再改内容会导致 hash 和内容不一致（去重会失效）。
    const decision = evaluateAdmission({
      text: content,
      subject,
      source: input.source ?? 'agent',
      origin: input.origin ?? 'agent_tool',
      existing: [...this.facts.values()]
        .filter((fact) => fact.supersededAt === null && !fact.archived)
        .map((fact) => ({ id: fact.id, subject: fact.subject, content: fact.content, source: fact.source, origin: fact.origin })),
    }, this.rules);
    if (decision.action === 'reject') {
      throw new Error(`记忆未准入：${describeRejection(decision)}`);
    }
    // redact / strip：用清理后的文本作为**最终入库内容**
    const finalContent = decision.text ?? content;

    const hash = contentHash(subject, finalContent, String(validFrom));

    const existing = this.findByHash(hash);
    if (existing !== undefined) {
      return { ...existing, onConflictTriggered: false };
    }

    // UNIFY-01：自动抽实体（D3）。
    //
    // 依据 openclaw-hybrid-memory 的 Issue #154：
    // `Currently, graph edges are only created when the agent explicitly calls
    // memory_link.` —— 指望模型主动挂实体，实践中不可靠。所以写入时自动抽。
    //
    // **fail-safe**：依据 dsh-mneme（`fail-safe`），抽失败绝不能挡住写入。
    let autoEntityId: string | undefined;
    if (input.entityId === undefined && this.onExtractEntities !== undefined) {
      try {
        const ids = this.onExtractEntities(content);
        autoEntityId = ids[0];
      } catch {
        /* 抽实体失败 = 没有实体，不影响写入 */
      }
    }

    const fact: TemporalFact = Object.freeze({
      id: `${this.idPrefix}-${++this.seq}-${hash.slice(0, 6)}`,
      subject,
      // GUARD-01：存清理后的文本。用原始 content 的话，redact/strip 就白做了——
      // hash 是清理后的、内容是原始的，既存了密钥又对不上指纹。
      content: finalContent,
      hash,
      validFrom,
      validTo: input.validTo ?? null,
      recordedAt: input.recordedAt ?? this.clock(),
      supersededAt: null,
      supersededBy: null,
      tags: Object.freeze([...(input.tags ?? [])]),
      topicIds: Object.freeze([...(input.topicIds ?? [])]),
      ...(input.scene === undefined || input.scene.length === 0
        ? {}
        : { scene: Object.freeze([...input.scene]) }),
      source: input.source ?? 'manual',
      importance: clamp01(input.importance ?? 0.5),
      scope: input.scope ?? 'global',
      workspaceId: input.workspaceId ?? null,
      sessionId: input.sessionId ?? null,
      activation: 0,
      archived: false,
      // MEM-21：只有显式传了才落字段。不传 = 不写（读的时候按 1 处理），
      // 这样存量数据和新数据的 JSON 形状一致，不会多出一堆 decay:1。
      ...(input.decay === undefined ? {} : { decay: clampDecayScale(input.decay) }),
      lastAccessedAt: this.clock(),
      ...(input.origin === undefined ? {} : { origin: input.origin }),
      // MEM-09：出处锚随记忆一起落库。没有它，「这条凭什么这么说」答不上来。
      ...(input.anchor === undefined
        ? {}
        : {
            anchor: Object.freeze({
              type: input.anchor.type,
              ref: input.anchor.ref,
              quote: input.anchor.quote,
            }),
          }),
      // MEM-19：原文关联（可选）
      ...(input.rawId === undefined ? {} : { rawId: input.rawId }),
    ...(input.perspective === undefined ? {} : { perspective: input.perspective }),
      // UNIFY-01：实体（自动抽的优先，显式传的覆盖）
      ...((input.entityId ?? autoEntityId) === undefined ? {} : { entityId: input.entityId ?? autoEntityId }),
      ...(input.assertedBy === undefined ? {} : { assertedBy: input.assertedBy }),
      ...(input.derivedFrom === undefined ? {} : { derivedFrom: input.derivedFrom }),
    });

    this.facts.set(fact.id, fact);
    this.emit({
      op: 'remember',
      id: fact.id,
      subject: fact.subject,
      hash: fact.hash,
      // OPS-02：取代场景要记旧值（breadcrumbs：Log the prior value before an overwrite）。
      //
      // 用 effectiveSupersedes 而不是 autoSuperseded：
      // 显式传 supersedes 时 autoSuperseded 是 undefined，但同样是「覆盖了旧值」，
      // 必须记 before。（踩过：第一版用 autoSuperseded，显式取代时不记旧值）
      ...(effectiveSupersedes !== undefined
        ? {
            before: {
              hash: this.facts.get(effectiveSupersedes)?.hash,
              subject: this.facts.get(effectiveSupersedes)?.subject,
              preview: this.facts.get(effectiveSupersedes)?.content.slice(0, 60),
            },
          }
        : {}),
      after: { hash: fact.hash, subject: fact.subject, preview: fact.content.slice(0, 60) },
      ...(input.supersedeReason === undefined ? {} : { reason: input.supersedeReason }),
    });
    this.tokens.set(fact.id, tokenize(this.indexText(fact)));
    const bucket = this.bySubject.get(fact.subject) ?? new Set<string>();
    bucket.add(fact.id);
    this.bySubject.set(fact.subject, bucket);
    // MEM-15：写入时建链（只加 links，不改内容）。失败不影响写入。
    this.buildLinks(fact);

    let onConflictTriggered = false;
    if (effectiveSupersedes !== undefined) {
      const previous = this.facts.get(effectiveSupersedes);
      if (previous !== undefined) {
        const reason =
          input.supersedeReason ??
          (autoSuperseded === undefined ? undefined : `同主题自动取代（相似度≥${this.autoSupersedeThreshold}）`);
        this.supersede(effectiveSupersedes, fact.id, validFrom, reason);
        onConflictTriggered = previous.supersededAt === null;
      }
    }

    const stored = this.facts.get(fact.id) ?? fact;
    return {
      ...stored,
      onConflictTriggered,
      ...(autoSuperseded === undefined ? {} : { autoSuperseded }),
      ...(reviewRequired === undefined ? {} : { reviewRequired }),
    };
  }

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
  buildLinks(fact: TemporalFact): void {
    try {
      const candidates: Array<{ id: string; sim: number; kind: 'same-subject' | 'similar' }> = [];
      for (const other of this.facts.values()) {
        if (other.id === fact.id) continue;
        if (other.deletedAt !== undefined || other.supersededAt !== null || other.archived === true) continue;
        const sameSubject = other.subject === fact.subject;
        const sim = textSimilarity(fact.content, other.content);
        if (sameSubject || sim >= LINK_SIMILARITY_THRESHOLD) {
          candidates.push({
            id: other.id,
            sim: sameSubject ? Math.max(sim, 0.5) : sim,
            kind: sameSubject ? 'same-subject' : 'similar',
          });
        }
      }
      if (candidates.length === 0) return;
      candidates.sort((a, b) => b.sim - a.sim);
      const top = candidates.slice(0, MAX_LINKS_PER_FACT);
      const at = this.clock();
      const self = this.facts.get(fact.id);
      if (self === undefined) return;
      const outLinks = top.map((c) => ({
        to: c.id,
        weight: Math.min(1, Math.max(0, c.sim)),
        kind: c.kind,
        at,
      }));
      this.facts.set(fact.id, Object.freeze({ ...self, links: Object.freeze(outLinks) }));
      // 双向：对方也链回来
      for (const c of top) {
        const other = this.facts.get(c.id);
        if (other === undefined) continue;
        const existing = [...(other.links ?? [])];
        const back = { to: fact.id, weight: Math.min(1, Math.max(0, c.sim)), kind: c.kind, at };
        const idx = existing.findIndex((link) => link.to === fact.id);
        if (idx >= 0) existing[idx] = back;
        else existing.push(back);
        const trimmed = existing.sort((a, b) => b.weight - a.weight).slice(0, MAX_LINKS_PER_FACT);
        this.facts.set(c.id, Object.freeze({ ...other, links: Object.freeze(trimmed) }));
      }
    } catch {
      /* 建链失败不影响写入 */
    }
  }

  get(id: string): TemporalFact | undefined {
    return this.facts.get(id);
  }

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
  similarLive(
    content: string,
    subjectHint?: string,
    threshold = 0.55,
    limit = 3,
  ): Array<{ id: string; content: string; similarity: number; validFrom: number }> {
    const trimmed = content.trim();
    if (trimmed.length === 0) return [];
    const subject = (subjectHint ?? deriveSubject(trimmed)).trim();
    const ids = this.bySubject.get(subject);
    if (ids === undefined) return [];
    const out: Array<{ id: string; content: string; similarity: number; validFrom: number }> = [];
    for (const id of ids) {
      const fact = this.facts.get(id);
      if (fact === undefined) continue;
      if (fact.deletedAt !== undefined || fact.supersededAt !== null || fact.archived === true) continue;
      if (fact.content.trim() === trimmed) continue;
      const similarity = textSimilarity(trimmed, fact.content);
      if (similarity < threshold) continue;
      out.push({ id: fact.id, content: fact.content, similarity, validFrom: fact.validFrom });
    }
    out.sort((a, b) => b.similarity - a.similarity);
    return out.slice(0, Math.max(1, limit));
  }

  all(): readonly TemporalFact[] {
    return [...this.facts.values()];
  }

  /** 删除一条事实（连同索引与分词缓存）。用于纠正错误数据、清理测试数据。 */
  remove(id: string): boolean {
    const fact = this.facts.get(id);
    if (fact === undefined) return false;
    this.emit({ op: 'forget', id: fact.id, subject: fact.subject, hash: fact.hash });
    // CLN-07：物理删同样要维护取代链（Doyle TMS）。
    // 原来这里漏了——softDelete 有 #reviveOrphansOf，remove 没有。
    // 删掉「取代者」而不让「被取代者」回到 current，会让后者永远悬空：
    // supersededBy 指向一条已经不在的记录，既不生效也说不清为什么。
    this.#reviveOrphansOf(id);
    // 连坐撤销（UNIFY-01）：依赖这条记录作为「依据」的命题，标「依据不足」。
    //
    // **标但不删**——TMS 的经典原则 `sentence marked IN or OUT (avoid deleting)`。
    // 依据回来了还能恢复；删了就没了。
    this.#markDependentsStale([id], `依据 ${id} 被删除`);
    this.facts.delete(id);
    this.tokens.delete(id);
    const bucket = this.bySubject.get(fact.subject);
    if (bucket !== undefined) {
      bucket.delete(id);
      if (bucket.size === 0) this.bySubject.delete(fact.subject);
    }
    return true;
  }

  /** 按来源批量删除，返回删除条数。 */
  removeBySource(source: string): number {
    const targets = [...this.facts.values()].filter((fact) => fact.source === source);
    for (const fact of targets) this.remove(fact.id);
    return targets.length;
  }

  /** 按主题批量删除，返回删除条数。 */
  removeBySubject(subject: string): number {
    const ids = [...(this.bySubject.get(subject) ?? [])];
    for (const id of ids) this.remove(id);
    return ids.length;
  }

  /** 按来源批量软删除（可恢复），返回条数。S2b：cognition_forget 默认走这条路。 */
  softDeleteBySource(source: string): number {
    const targets = [...this.facts.values()].filter(
      (fact) => fact.source === source && fact.deletedAt === undefined,
    );
    for (const fact of targets) this.softDelete(fact.id);
    return targets.length;
  }

  /** 按主题批量软删除（可恢复），返回条数。S2b。 */
  softDeleteBySubject(subject: string): number {
    const ids = [...(this.bySubject.get(subject) ?? [])].filter(
      (id) => this.facts.get(id)?.deletedAt === undefined,
    );
    for (const id of ids) this.softDelete(id);
    return ids.length;
  }

  /** 已软删除（回收站）里的事实，供面板/恢复用。 */
  listDeleted(): readonly TemporalFact[] {
    return [...this.facts.values()].filter((fact) => fact.deletedAt !== undefined);
  }

  /**
   * 用新事实取代旧事实：给旧事实闭合 validTo 与 supersededAt，并记下 supersededBy。
   * id / hash 不变——被取代的版本仍然可以被「历史召回」找回。
   */
  supersede(
    oldId: string,
    newId: string,
    at: number = this.clock(),
    reason?: string,
  ): { superseded: TemporalFact; current: TemporalFact } {
    const old = this.facts.get(oldId);
    const current = this.facts.get(newId);
    if (old === undefined) throw new Error(`supersede: 未知的旧事实 ${oldId}`);
    if (current === undefined) throw new Error(`supersede: 未知的新事实 ${newId}`);
    if (oldId === newId) throw new Error('supersede: 不能用自己取代自己');

    const closeAt = old.validTo !== null && old.validTo < at ? old.validTo : at;
    const trimmedReason = reason === undefined ? '' : reason.trim().slice(0, 200);
    const superseded: TemporalFact = Object.freeze({
      ...old,
      validTo: closeAt,
      supersededAt: at,
      supersededBy: newId,
      ...(trimmedReason.length === 0 && old.supersedeReason === undefined
        ? {}
        : { supersedeReason: trimmedReason.length > 0 ? trimmedReason : old.supersedeReason }),
    });
    this.facts.set(oldId, superseded);
    return { superseded, current };
  }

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
  decay(factOrId: TemporalFact | string, now: number = this.clock()): number {
    const fact = typeof factOrId === 'string' ? this.facts.get(factOrId) : factOrId;
    if (fact === undefined) return 0;
    const elapsed = Math.max(0, now - fact.lastAccessedAt);
    const boost = 1 + Math.min(Math.max(0, fact.activation), MAX_STRENGTH_BOOST);
    // MEM-21：衰减倍率乘在半衰期上。1 = 基准（当前行为），10 = 慢 10 倍。
    // 缺省按 1 处理 —— 存量数据（没有 decay 字段）排序完全不变。
    const decayScale = clampDecayScale(fact.decay);
    const raw = Math.pow(1 + (19 / 81) * (elapsed / (this.halfLifeMs * boost * decayScale)), -0.5);
    return Math.max(0.2, Math.min(1, raw));
  }

  /**
   * 设置一条记忆的归属主题。
   *
   * 主题是人定的适用范围键，所以这里只接受显式 id 列表；
   * 传空数组表示移回「未归类」。
   */
  setTopics(id: string, topicIds: readonly string[]): TemporalFact {
    const fact = this.facts.get(id);
    if (fact === undefined) throw new Error(`setTopics: 未知事实 ${id}`);
    const next: TemporalFact = Object.freeze({
      ...fact,
      topicIds: Object.freeze([...new Set(topicIds.filter((t) => t.length > 0))]),
    });
    this.facts.set(id, next);
    return next;
  }

  /**
   * 设置一条记忆的衰减倍率（MEM-21）。
   *
   * 为什么单独一个方法而不是塞进 updateFact：改衰减不改变记忆的「身份」，
   * 也不该触发 revisedAt（用户没改内容）。它只是排序参数。
   */
  setDecay(id: string, decay: number): TemporalFact {
    const fact = this.facts.get(id);
    if (fact === undefined) throw new Error(`setDecay: 未知事实 ${id}`);
    const next: TemporalFact = Object.freeze({ ...fact, decay: clampDecayScale(decay) });
    this.facts.set(id, next);
    return next;
  }

  /** 显式强化：提升激活量并重置衰减计时。 */
  reinforce(id: string, amount = 0.3, now: number = this.clock()): TemporalFact {
    const fact = this.facts.get(id);
    if (fact === undefined) throw new Error(`reinforce: 未知事实 ${id}`);
    const next: TemporalFact = Object.freeze({
      ...fact,
      activation: fact.activation + Math.max(0, amount),
      lastAccessedAt: now,
    });
    this.facts.set(id, next);
    return next;
  }

  /**
   * 按时间口径召回（保持原签名，返回命中数组）。
   * 需要情绪聚合时用 `recallWithMeta()`。
   */
  recall(query: string, options: RecallOptions = {}): RecallHit[] {
    return this.recallWithMeta(query, options).hits;
  }

  /**
   * 按时间范围检索（MEM-20 双检索原语的时间侧）。
   *
   * **不计算相似度**——这是「按时间找」，不是「按意思找」。两者混用会互相干扰：
   * 语义分数会把不相关但「看起来沾边」的旧记忆排到前面，答「上周做了什么」时
   * 反而漏掉真正的时间窗内的事（依据见 TimeRecallOptions 注释）。
   *
   * 双时态：`field` 可切 validFrom（事件时间）/ recordedAt（事务时间）。
   */
  recallByTime(options: TimeRecallOptions = {}): RecallHit[] {
    const now = this.clock();
    const field = options.field ?? 'validFrom';
    const currentOnly = options.currentOnly !== false;
    const hits: RecallHit[] = [];
    for (const fact of this.facts.values()) {
      if (currentOnly) {
        if (fact.deletedAt !== undefined) continue;
        if (fact.supersededAt !== null) continue;
        if (fact.archived === true) continue;
        if (fact.mergedInto !== undefined) continue;
      }
      const t = fact[field];
      if (options.from !== undefined && t < options.from) continue;
      if (options.to !== undefined && t > options.to) continue;
      const freshness = this.decay(fact, now);
      hits.push({ fact, score: freshness, similarity: 0, decay: freshness });
    }
    hits.sort((a, b) => {
      const ta = a.fact[field];
      const tb = b.fact[field];
      if (ta !== tb) return options.order === 'asc' ? ta - tb : tb - ta;
      // 同时间用 id 兜底，保证稳定排序（否则同一毫秒的几条会随机换位）
      return a.fact.id < b.fact.id ? -1 : 1;
    });
    return hits.slice(0, options.limit ?? 10);
  }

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
  expandOneHop(
    sourceIds: readonly string[],
    options: { limit?: number; maxChars?: number } = {},
  ): Array<{ id: string; subject: string; summary: string }> {
    const limit = Math.min(5, Math.max(1, options.limit ?? 2));
    const maxChars = Math.max(20, options.maxChars ?? 60);
    const seen = new Set(sourceIds);
    const candidates: Array<{ id: string; weight: number }> = [];
    for (const sourceId of sourceIds) {
      const source = this.facts.get(sourceId);
      if (source === undefined) continue;
      for (const link of source.links ?? []) {
        if (seen.has(link.to)) continue;
        const target = this.facts.get(link.to);
        // 死链：目标根本不存在
        if (target === undefined) continue;
        // 死链：目标已软删 / 被取代 / 归档 / 已归并 —— 不把「已经不成立的记忆」带进来
        if (
          target.deletedAt !== undefined ||
          target.supersededAt !== null ||
          target.archived === true ||
          target.mergedInto !== undefined
        ) {
          continue;
        }
        seen.add(link.to);
        candidates.push({ id: link.to, weight: link.weight });
      }
    }
    candidates.sort((a, b) => b.weight - a.weight);
    return candidates.slice(0, limit).map(({ id }) => {
      const fact = this.facts.get(id)!;
      const flat = fact.content.replace(/\s+/g, ' ').trim();
      const summary = flat.length > maxChars ? `${flat.slice(0, maxChars - 1)}…` : flat;
      return { id: fact.id, subject: fact.subject, summary };
    });
  }

  /**
   * 按时间口径召回，并计算本批结果的情绪聚合。
   *
     *   isNostalgic  = 是否命中「30 天前 + 核心权重」的记忆
   */
  recallWithMeta(query: string, options: RecallOptions = {}): RecallMeta {
    const mode = options.mode ?? 'strict';
    const now = this.clock();
    const limit = options.limit ?? 5;
    const minScore = options.minScore ?? 0;
    const queryTokens = tokenize(query);

    // 先跑一遍过滤，收集候选——BM25 需要语料统计（df / 平均长度），
    // 只对「当前可见的候选」统计，避免被归档/过期的条目污染 IDF。
    const candidates: Array<{ fact: TemporalFact; tokens: Map<string, number> }> = [];
    for (const fact of this.facts.values()) {
      if (!this.visible(fact, mode, options, now)) continue;
      if (options.subject !== undefined && fact.subject !== options.subject) continue;
      if (!this.visibleByScope(fact, options)) continue;
      if (options.tags !== undefined && options.tags.length > 0) {
        const own = new Set(fact.tags);
        if (!options.tags.every((tag) => own.has(tag))) continue;
      }
      candidates.push({ fact, tokens: this.tokens.get(fact.id) ?? tokenize(fact.content) });
    }
    const stats = buildBm25Stats(candidates.map((c) => c.tokens));

    const hits: RecallHit[] = [];
    for (const { fact, tokens: factTokens } of candidates) {
      // 用 BM25 而不是纯 TF 余弦：实测在真实语料上 Top1 高 13-27 个百分点
      const similarity = bm25Score(queryTokens, factTokens, stats);
      const decay = this.decay(fact, now);
      // 权重依据：时间项**不能**比重要性还大。
      // 原来是 0.6/0.25/0.15/0.1——衰减 0.25 压过重要度 0.15，
      // 结果是「新而无关」压过「旧而重要」，与"记得住"的初衷相反。
      const score =
        0.6 * similarity +
        0.1 * decay +
        0.2 * fact.importance +
        // activation 用饱和曲线而不是硬截断在 1：
        // 原来 Math.min(1, activation) 意味着召回 10 次后打分不再增长，
        // 却同时让 autoArchive 永久豁免它，两个语义在 1.0 处撞车。
        0.1 * (fact.activation / (1 + fact.activation));
      if (score < minScore) continue;
      hits.push({ fact, score, similarity, decay });
    }

    // MEM-17：沿链做一跳传播（简化 HippoRAG PPR，arXiv:2405.14831）。
    //
    // 为什么只一跳：HippoRAG 原文是 `Static graph at query time`，多跳在纯内存
    // map 上代价线性增长、收益递减。一跳已能把「同主题/高相似的关联记忆」拉进结果，
    // 正是 A-MEM（arXiv:2502.12110）建链想要的效果。
    //
    // 两个动作：① 已有命中互为邻居 → 互相加分；② 邻居没被直接命中 → 按传播分拉进来。
    // 都可以用 options.propagateLinks = false 关掉。
    if (options.propagateLinks !== false && hits.length > 0) {
      const byId = new Map(hits.map((hit) => [hit.fact.id, hit]));
      const boosts = new Map<string, number>();
      for (const hit of hits) {
        for (const link of hit.fact.links ?? []) {
          const add = hit.score * link.weight * LINK_PROPAGATION_FACTOR;
          if (add <= 0) continue;
          boosts.set(link.to, Math.max(boosts.get(link.to) ?? 0, add));
        }
      }
      let pulled = 0;
      const pullCap = Math.max(1, Math.floor(limit / 2));
      for (const [id, add] of boosts) {
        const existing = byId.get(id);
        if (existing !== undefined) {
          // ⚠️ 不能 clamp 到 1：score 是 BM25 量纲（实测能到 60+），
          // `Math.min(1, ...)` 会把一条 60 分的命中压成 1 分，排序直接毁掉。
          // 这是 MEM-17 最初版本的 bug（MEM-18 测试时发现的）。
          existing.score = existing.score + add;
          continue;
        }
        // 拉入新邻居：要过可见性 + 上限，别喧宾夺主
        if (pulled >= pullCap) continue;
        const fact = this.facts.get(id);
        if (fact === undefined) continue;
        if (!this.visible(fact, mode, options, now)) continue;
        if (!this.visibleByScope(fact, options)) continue;
        if (options.subject !== undefined && fact.subject !== options.subject) continue;
        // 同理不 clamp：add 本身就比直接命中低（乘了 LINK_PROPAGATION_FACTOR），
        // 自然排在后面；硬压成 1 会让它在高分量纲里永远垫底。
        const pulledHit: RecallHit = { fact, score: add, similarity: 0, decay: this.decay(fact, now) };
        hits.push(pulledHit);
        byId.set(id, pulledHit);
        pulled += 1;
      }
    }

    hits.sort((a, b) => b.score - a.score || b.fact.validFrom - a.fact.validFrom);
    // MEM-01：召回时同 subject 只保留最新的一条。
    //
    // 依据（CMI, arXiv:2610.36308）：6K 历史 BM25 上，检索证据从 64 扩到 512 tokens
    // 时准确率反而从 45% 掉到 32%，且 gold audit 确认**最新那条每次都检索到了**——
    // 错不在"没找到新的"，在"新旧并存互相干扰"。
    //
    // 所以修复点不在存储（并存要留着，conflicts() 靠它提示、历史要可审计），
    // 而在召回：同一个 subject 里只把 validFrom 最新那条交给模型。
    // 关掉的办法：RecallOptions.dedupeSubject = false。
    const deduped =
      options.dedupeSubject === false || mode === 'historical' || mode === 'belief'
        ? // 历史/信念口径要的正是「各版本分别是什么」，去重会把历史抹平
          hits
        : ((): RecallHit[] => {
            const newest = new Map<string, RecallHit>();
            for (const hit of hits) {
              const prev = newest.get(hit.fact.subject);
              if (prev === undefined || hit.fact.validFrom > prev.fact.validFrom) {
                newest.set(hit.fact.subject, hit);
              }
            }
            // 保持原有的得分顺序，只是把同 subject 的旧版本剔掉
            return hits.filter((hit) => newest.get(hit.fact.subject) === hit);
          })();
    // MEM-18：跨 subject 近似去重（MMR 式）。
    //
    // MMR 原文（Carbonell & Goldstein, SIGIR '98）：
    //   `argmax[λ·sim(d,q) − (1−λ)·max_{d'∈S} sim(d,d')]`
    // 完整版要做 λ 加权重排。但我们的 `hit.score` / `similarity` **不是 0-1 归一化的**
    // （BM25 分量，实测能到 13.7），直接套 λ 权重会让相关项彻底压倒新颖项，失去意义。
    // 所以取它最稳的那一半：**保持分数顺序，只把与已选项高度重合的丢掉**。
    // 这既符合原意（reduce redundancy while maintaining relevance），也不改排序语义。
    //
    // 覆盖 MEM-01 的盲区：MEM-01 只去「同 subject 的旧版本」，跨 subject 的字面近似
    // 去不掉（同一段话被两个 subject 各存一遍）。
    const nearDupThreshold =
      typeof options.nearDupThreshold === 'number' && Number.isFinite(options.nearDupThreshold)
        ? Math.min(1, Math.max(0.5, options.nearDupThreshold))
        : MMR_NEAR_DUP_THRESHOLD;
    let suppressedNearDuplicates = 0;
    const top =
      options.dedupeNear === false
        ? deduped.slice(0, limit)
        : ((): RecallHit[] => {
            const selected: RecallHit[] = [];
            const selectedTokens: Array<Map<string, number>> = [];
            for (const hit of deduped) {
              if (selected.length >= limit) break;
              const tk = tokenize(hit.fact.content);
              let maxSim = 0;
              for (const other of selectedTokens) {
                const sim = cosine(tk, other);
                if (sim > maxSim) maxSim = sim;
              }
              if (maxSim > nearDupThreshold) {
                suppressedNearDuplicates += 1;
                continue;
              }
              selected.push(hit);
              selectedTokens.push(tk);
            }
            return selected;
          })();

    for (const hit of top) {
      // 只有真正相关（相似度过线）的命中才自我强化。
      // 否则查一个完全无关的词，返回的低分命中也会被越喂越重。
      if (hit.similarity < RECALL_REINFORCE_FLOOR) continue;
      const bumped = this.reinforce(hit.fact.id, RECALL_ACTIVATION_GAIN, now);
      hit.fact = bumped;
    }

    return {
      hits: top,
      ...(suppressedNearDuplicates === 0 ? {} : { suppressedNearDuplicates }),
    };
  }

  /**
   * Inline & Spill：按需装载。
   * 近期记忆直接给正文（可截断并标记 chars / truncated），
   * 久远记忆只给 ID 引用（pointer），由调用方决定要不要再取一次。
   */
  render(query: string, options: RenderOptions = {}): RenderedMemory {
    const inlineChars = options.inlineChars ?? 240;
    const inlineMaxAgeMs = options.inlineMaxAgeMs ?? 24 * 60 * 60 * 1000;
    const now = this.clock();
    const hits = this.recall(query, options);

    const inline: InlineMemory[] = [];
    const spilled: SpilledMemory[] = [];
    let savedChars = 0;

    for (const hit of hits) {
      const { fact } = hit;
      const age = Math.max(0, now - fact.recordedAt);
      const chars = fact.content.length;

      if (age <= inlineMaxAgeMs) {
        const truncated = chars > inlineChars;
        inline.push({
          id: fact.id,
          content: truncated ? `${fact.content.slice(0, inlineChars)}…` : fact.content,
          chars,
          truncated,
          validFrom: fact.validFrom,
        });
        continue;
      }

      spilled.push({ id: fact.id, chars, pointer: `memory://${fact.id}`, validFrom: fact.validFrom });
      savedChars += chars;
    }

    const lines: string[] = [];
    if (inline.length > 0) {
      lines.push('近期记忆（inline）：');
      for (const item of inline) {
        lines.push(`- [${item.id}] ${item.content}${item.truncated ? `（全文 ${item.chars} 字，已截断）` : ''}`);
      }
    }
    if (spilled.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('久远记忆（仅 ID 引用，需要时再按 id 取回）：');
      for (const item of spilled) {
        lines.push(`- ${item.id} (chars=${item.chars}, pointer=${item.pointer})`);
      }
    }

    return {
      inline,
      spilled,
      text: lines.join('\n'),
      stats: { inline: inline.length, spilled: spilled.length, savedChars },
    };
  }

  /** 同一 subject 的完整时间线（按 validFrom 升序）。 */
  history(subject: string): TemporalFact[] {
    const ids = this.bySubject.get(subject) ?? new Set<string>();
    return [...ids]
      .map((id) => this.facts.get(id))
      .filter((fact): fact is TemporalFact => fact !== undefined && fact.deletedAt === undefined)
      .sort((a, b) => a.validFrom - b.validFrom);
  }

  /**
   * 冲突检测：同一 subject 下，两条内容不同的事实其有效区间发生重叠，
   * 说明系统同时持有两个互斥的「当前真值」。
   *
   * **只统计还活着的事实**：已删除 / 已被取代的不算冲突。
   * 早期版本没过滤，删掉的测试条目会一直挂在 conflicts 里（实测 3 条冲突中 2 条是已删条目），
   * 让 `cognition_state` 报出一个永远降不下来的数字。
   */
  conflicts(): Conflict[] {
    const out: Conflict[] = [];
    // 桶不是主题：「待归类」「未完成事项」里任何两条都能凑成"同主题"，
    // 但它们在语义上毫无关系（2026-11-17 实测：一条相片任务和一条 arXiv 链接被并排当冲突）。
    const BUCKETS = new Set(['待归类', '未完成事项', '未分类', '—', '']);
    for (const [subject, ids] of this.bySubject) {
      if (BUCKETS.has(subject.trim())) continue;
      const list = [...ids]
        .map((id) => this.facts.get(id))
        .filter(
          (fact): fact is TemporalFact =>
            fact !== undefined && fact.deletedAt === undefined && fact.supersededAt === null && fact.archived !== true,
        )
        .sort((a, b) => a.validFrom - b.validFrom);
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const left = list[i];
          const right = list[j];
          if (left === undefined || right === undefined) continue;
          if (left.hash === right.hash) continue;
          const overlapFrom = Math.max(left.validFrom, right.validFrom);
          const leftEnd = left.validTo ?? Number.POSITIVE_INFINITY;
          const rightEnd = right.validTo ?? Number.POSITIVE_INFINITY;
          const overlapTo = Math.min(leftEnd, rightEnd);
          if (overlapFrom >= overlapTo) continue;
          // 同一主题但内容毫不相干 ≠ 冲突（冲突必须是"说同一件事、结论不同"）
          // M9-B / CONF-01~03：判据从「同主题 + 相似度 ≥0.2」改成「命中互斥信号才算」。
          //
          // 旧判据的问题：232 条记忆检出 221 处「冲突」，逐条看没有一处是真的——
          // 全是「同主题的两条不同规定」（防夹装置 vs 排查顺序）。
          // 依据 caura：`same_subject` 必须是**同一现实实体**，不是同一字符串分类。
          // 依据 SKG-Eval：`High-precision symbolic conflicts ... are evaluated first`。
          const similarity = textSimilarity(left.content, right.content);
          const verdict = judgeConflict({
            subject,
            left: { content: left.content, source: left.source, validFrom: left.validFrom },
            right: { content: right.content, source: right.source, validFrom: right.validFrom },
            similarity,
          });
          // 只有「需要人裁决」的才进列表。
          //
          // auto-resolve（来源权威不同）**不在这里处理**——那需要写操作，
          // 由 autoResolveConflicts() 显式调用，不混进只读的 conflicts()。
          if (verdict.kind !== 'ask-human') continue;
          out.push({
            subject,
            leftId: left.id,
            rightId: right.id,
            overlapFrom,
            overlapTo: Number.isFinite(overlapTo) ? overlapTo : null,
            reason: verdict.reason,
            ...(verdict.signal === undefined ? {} : { signal: verdict.signal }),
          });
        }
      }
    }
    return out;
  }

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
  recallByEntity(entityId: string, limit = 10): TemporalFact[] {
    if (entityId.length === 0) return [];
    const out: TemporalFact[] = [];
    for (const fact of this.facts.values()) {
      if (fact.entityId !== entityId) continue;
      if (fact.deletedAt !== undefined) continue;
      if (fact.supersededAt !== null) continue;
      if (fact.archived === true) continue;
      if (!isValidAt(fact, this.clock())) continue;
      out.push(fact);
    }
    out.sort((a, b) => {
      if (b.validFrom !== a.validFrom) return b.validFrom - a.validFrom;
      return b.importance - a.importance;
    });
    return out.slice(0, Math.max(1, limit));
  }

  /** 统计：有多少记忆挂了实体（UNIFY-01 迁移进度）。 */
  entityCoverage(): { total: number; withEntity: number; ratio: number } {
    let total = 0;
    let withEntity = 0;
    for (const fact of this.facts.values()) {
      if (fact.deletedAt !== undefined) continue;
      total += 1;
      if (fact.entityId !== undefined && fact.entityId.length > 0) withEntity += 1;
    }
    return { total, withEntity, ratio: total === 0 ? 0 : withEntity / total };
  }


  stats(): MemoryStats {
    const now = this.clock();
    let current = 0;
    let superseded = 0;
    let archived = 0;
    let deleted = 0;
    const liveSubjects = new Set<string>();
    for (const fact of this.facts.values()) {
      // 软删除的条目对用户来说已经不存在，不能计入任何可见统计。
      if (fact.deletedAt !== undefined) {
        deleted += 1;
        continue;
      }
      liveSubjects.add(fact.subject);
      if (fact.supersededAt !== null) superseded += 1;
      if (fact.archived === true) archived += 1;
      if (isCurrent(fact, now) && fact.archived !== true) current += 1;
    }
    return {
      total: this.facts.size - deleted,
      current,
      superseded,
      subjects: liveSubjects.size,
      conflicts: this.conflicts().length,
      archived,
      deleted,
    };
  }

  /**
   * 手动修正一条记忆：内容、主题、录入时间、有效状态。
   *
   * 注意 recordedAt 是双时态的事务时间轴，改动会让 belief 口径的答案偏移，
   * 所以这里会打上 revisedAt 标记，表示「这条被人工改过」。
   */
  updateFact(
    id: string,
    patch: { content?: string; subject?: string; recordedAt?: number; superseded?: boolean },
  ): TemporalFact | undefined {
    const fact = this.facts.get(id);
    if (fact === undefined) return undefined;

    const content = (patch.content ?? fact.content).trim();
    if (content.length === 0) throw new Error('content 不能为空');
    const subject = (patch.subject ?? fact.subject).trim();
    const recordedAt = patch.recordedAt ?? fact.recordedAt;
    const superseded = patch.superseded ?? fact.supersededAt !== null;
    const now = this.clock();

    const next: TemporalFact = Object.freeze({
      ...fact,
      content,
      subject,
      recordedAt,
      hash: contentHash(subject, content, String(fact.validFrom)),
      supersededAt: superseded ? fact.supersededAt ?? now : null,
      validTo: superseded ? fact.validTo ?? now : null,
      supersededBy: superseded ? fact.supersededBy : null,
      revisedAt: now,
    });

    // 维护主题索引
    const oldBucket = this.bySubject.get(fact.subject);
    if (oldBucket !== undefined) {
      oldBucket.delete(id);
      if (oldBucket.size === 0) this.bySubject.delete(fact.subject);
    }
    // OPS-02：修正前记旧值
    this.emit({
      op: 'update',
      id,
      subject,
      hash: next.hash,
      detail: '手动修正',
      before: { hash: fact.hash, subject: fact.subject, preview: fact.content.slice(0, 60) },
      after: { hash: next.hash, subject: next.subject, preview: next.content.slice(0, 60) },
    });
    this.facts.set(id, next);
    this.tokens.set(id, tokenize(this.indexText({ subject, content, ...(fact.scene === undefined ? {} : { scene: fact.scene }) })));
    const bucket = this.bySubject.get(subject) ?? new Set<string>();
    bucket.add(id);
    this.bySubject.set(subject, bucket);
    return next;
  }

  /** 归档 / 取消归档一条记忆（不删数据，只影响 strict 召回）。 */
  setArchived(id: string, archived: boolean): boolean {
    const fact = this.facts.get(id);
    if (fact === undefined) return false;
    this.facts.set(id, Object.freeze({ ...fact, archived }));
    return true;
  }

  /**
   * 自动归档：长期没被访问、且从未被强化的记忆标记为 archived。
   * 不做合并、不删数据——只是让它们退出 strict 召回。
   */
  autoArchive(options: { idleDays?: number; maxActivation?: number; now?: number } = {}): string[] {
    const now = options.now ?? this.clock();
    const idleMs = (options.idleDays ?? 180) * 86_400_000;
    const maxActivation = options.maxActivation ?? 1;
    const archivedIds: string[] = [];
    for (const fact of this.facts.values()) {
      if (fact.archived === true) continue;
      if (fact.supersededAt !== null) continue;
      if (fact.activation > maxActivation) continue;
      if (now - fact.lastAccessedAt < idleMs) continue;
      this.facts.set(fact.id, Object.freeze({ ...fact, archived: true }));
      archivedIds.push(fact.id);
    }
    return archivedIds;
  }


  /**
   * 记忆归并：同一主题下，内容高度相似且极性一致的条目收敛成一条，
   * 其余标记 mergedInto（不删除，历史仍可查）。
   *
   * 纯规则实现，不调用 LLM：相似度用词频余弦，保留重要度最高的一条作为主条目。
   */
  consolidate(options: { subject?: string; threshold?: number } = {}): Array<{ kept: string[]; merged: string[] }> {
    const threshold = options.threshold ?? 0.75;
    const out: Array<{ kept: string[]; merged: string[] }> = [];
    const subjects = options.subject === undefined ? [...this.bySubject.keys()] : [options.subject];

    for (const subject of subjects) {
      const active = [...(this.bySubject.get(subject) ?? [])]
        .map((id) => this.facts.get(id))
        .filter(
          (fact): fact is TemporalFact =>
            fact !== undefined &&
            fact.supersededAt === null &&
            fact.archived !== true &&
            fact.mergedInto === undefined,
        )
        .sort((a, b) => b.importance - a.importance || b.recordedAt - a.recordedAt);

      if (active.length < 2) continue;

      const merged: string[] = [];
      const kept: TemporalFact[] = [];
      for (const fact of active) {
        const target = kept.find(
          (candidate) =>
            Math.sign(candidate.importance) === Math.sign(fact.importance) &&
            cosine(this.tokens.get(candidate.id) ?? new Map(), this.tokens.get(fact.id) ?? new Map()) >= threshold,
        );
        if (target === undefined) {
          kept.push(fact);
          continue;
        }
        this.facts.set(fact.id, Object.freeze({ ...fact, mergedInto: target.id }));
        merged.push(fact.id);
      }
      if (merged.length > 0) out.push({ kept: kept.map((f) => f.id), merged });
    }
    return out;
  }

  /** 软删除：任何召回口径都不再返回，数据保留，可恢复。 */
  softDelete(id: string): boolean {
    const fact = this.facts.get(id);
    if (fact === undefined) return false;
    // OPS-02：删除前记旧值——删了之后只剩这条日志能说明「原来是什么」
    this.emit({
      op: 'delete',
      id,
      subject: fact.subject,
      before: { hash: fact.hash, subject: fact.subject, preview: fact.content.slice(0, 60) },
    });
    this.facts.set(id, Object.freeze({ ...fact, deletedAt: this.clock() }));
    // 作废会传染（TMS）：被这条取代过的事实，现在失去了「取代者」。
    // 它们的 supersededBy 指向一条不存在的记录，于是永远不生效、也永远说不清为什么。
    // 正确语义：取代者被删 → 被取代者回到 current。
    this.#reviveOrphansOf(id);
    // 连坐撤销（UNIFY-01）：依赖这条记录作为「依据」的命题，标「依据不足」。
    //
    // **标但不删**——TMS 的经典原则 `sentence marked IN or OUT (avoid deleting)`。
    // 依据回来了还能恢复；删了就没了。
    //
    // PALIMPSEST：`withdraw conclusions whose premises are withdrawn`。
    // arXiv:2610.05732：不做级联 → 受影响召回降到 0.00、过期内容留在上下文。
    this.#markDependentsStale([id], `依据 ${id} 被删除`);
    return true;
  }

  /**
   * 依据失效连坐：把依赖了 `goneIds` 的命题标「依据不足」。
   *
   * ## 判定
   *
   * - **全部依据都失效** → `severity: 'all'`（强标记，注入时要提示）
   * - **只缺一部分** → `severity: 'partial'`（弱标记，仅记录）
   *
   * 为什么分两档：ftl-reasons 的 `all antecedents must be IN` 是严格的，
   * 但我们的 `derivedFrom` 是**软依据**（观察不是严格的逻辑前提），
   * 全按严格标准会把太多命题标死。
   *
   * **只标不删**——TMS：`sentence marked IN or OUT (avoid deleting)`。
   *
   * @returns 标记了几条
   */
  #markDependentsStale(goneIds: readonly string[], reason: string): number {
    if (goneIds.length === 0) return 0;
    const gone = new Set(goneIds);
    let marked = 0;
    for (const [factId, fact] of this.facts) {
      if (fact.deletedAt !== undefined) continue;
      const deps = fact.derivedFrom?.observationIds;
      if (deps === undefined || deps.length === 0) continue;
      const missingNow = deps.filter((d) => gone.has(d));
      if (missingNow.length === 0) continue;
      // **累积**：已有的 missing 要带上，否则分两次删永远到不了 'all'。
      // （踩过：第一次删标记 partial 且 missing=[o1]，第二次删只算 [o2]，
      //  两条都删了却还是 partial——因为没合并历史。）
      const prevMissing = fact.stale?.missing ?? [];
      const missing = [...new Set([...prevMissing, ...missingNow])];
      const severity: 'all' | 'partial' = missing.length >= deps.length ? 'all' : 'partial';
      this.facts.set(
        factId,
        Object.freeze({
          ...fact,
          stale: { at: this.clock(), reason, missing, severity },
        }),
      );
      marked += 1;
    }
    return marked;
  }

  /**
   * 公开入口：观察层（verbatim）淘汰时调用，触发连坐。
   *
   * 为什么需要这个：`softDelete` 删的是**记忆 id**（`mem-xxx`），
   * 而 `derivedFrom.observationIds` 存的是**观察 id**（`vrb-xxx`）。
   * 观察层的淘汰（`VerbatimStore` 的 500 条上限）不经过 `softDelete`，
   * 所以要单独一个入口。
   */
  markStaleByObservations(goneObservationIds: readonly string[], reason = '观察已淘汰'): number {
    return this.#markDependentsStale(goneObservationIds, reason);
  }

  /** 有多少条被标了「依据不足」（给面板/统计用）。 */
  staleCount(): { total: number; all: number; partial: number } {
    let all = 0;
    let partial = 0;
    for (const fact of this.facts.values()) {
      if (fact.deletedAt !== undefined) continue;
      if (fact.stale === undefined) continue;
      if (fact.stale.severity === 'all') all += 1;
      else partial += 1;
    }
    return { total: all + partial, all, partial };
  }

  /**
   * 取代者消失后，让被它取代的事实回到 current。
   *
   * 只解除 supersede 关系，**不改 validFrom** —— 时间线不动，
   * 只是「当前真值」这一列重新有主人。同时清掉 supersededBy，
   * 免得它还指着一条已经没有的记录。
   */
  #reviveOrphansOf(goneId: string): number {
    let revived = 0;
    for (const [factId, fact] of this.facts) {
      if (fact.supersededBy !== goneId) continue;
      this.facts.set(
        factId,
        Object.freeze({ ...fact, supersededAt: null, supersededBy: null, validTo: null }),
      );
      this.emit({ op: 'restore', id: factId, subject: fact.subject });
      revived += 1;
    }
    return revived;
  }

  /** 恢复一条软删除的记忆。 */
  restoreDeleted(id: string): boolean {
    const fact = this.facts.get(id);
    if (fact === undefined || fact.deletedAt === undefined) return false;
    this.emit({ op: 'restore', id, subject: fact.subject });
    const { deletedAt: _drop, ...rest } = fact;
    this.facts.set(id, Object.freeze(rest as TemporalFact));
    return true;
  }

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
  recentByTag(tag: string, limit = 3): TemporalFact[] {
    const out: TemporalFact[] = [];
    for (const fact of this.facts.values()) {
      if (fact.supersededBy !== null) continue;
      if (fact.deletedAt !== undefined) continue;
      if (!fact.tags.includes(tag)) continue;
      out.push(fact);
    }
    out.sort((a, b) => b.validFrom - a.validFrom);
    return out.slice(0, Math.max(0, limit));
  }

  orphans(): Array<{ id: string; subject: string; missingBy: string }> {
    const out: Array<{ id: string; subject: string; missingBy: string }> = [];
    for (const [id, fact] of this.facts) {
      if (fact.supersededBy === null) continue;
      const killer = this.facts.get(fact.supersededBy);
      if (killer === undefined || killer.deletedAt !== undefined) {
        out.push({ id, subject: fact.subject, missingBy: fact.supersededBy });
      }
    }
    return out;
  }

  /** 修掉所有孤儿取代关系（把被取代者放回 current）。返回修了几条。 */
  repairOrphans(): number {
    const targets = this.orphans();
    for (const target of targets) {
      const fact = this.facts.get(target.id);
      if (fact === undefined) continue;
      this.facts.set(
        target.id,
        Object.freeze({ ...fact, supersededAt: null, supersededBy: null, validTo: null }),
      );
      this.emit({ op: 'restore', id: target.id, subject: fact.subject });
    }
    return targets.length;
  }

  /** 设置准入规则（页面上的开关）。 */
  setRules(rules: Partial<AdmissionRules>): AdmissionRules {
    this.rules = { ...this.rules, ...rules };
    return this.rules;
  }

  /** 当前准入规则。 */
  getRules(): AdmissionRules {
    return { ...this.rules };
  }

  /** 导出为纯 JSON（可自行落盘到 .json 文件，仍然不依赖数据库）。 */
  serialize(): TemporalFact[] {
    return [...this.facts.values()].map((fact) => ({ ...fact }));
  }

  /** 从 serialize() 的结果恢复；缺失字段按默认值补齐。 */
  restore(facts: readonly TemporalFact[]): void {
    for (const raw of facts) {
      const fact: TemporalFact = Object.freeze({
        ...raw,
        // MEM-15：老状态文件没有 links 字段；有就冻结，保持只读语义。
        ...(Array.isArray(raw.links)
          ? { links: Object.freeze(raw.links.map((link) => Object.freeze({ ...link }))) }
          : {}),
        tags: Object.freeze([...(raw.tags ?? [])]),
        // 老状态文件没有 topicIds 字段，补空数组保持向后兼容
        topicIds: Object.freeze([...(raw.topicIds ?? [])]),
        // MEM-12：老状态文件没有 scene 字段。**留 undefined 而不是补空数组**——
        // 空数组会被理解成「明确了不限场合」，而 undefined 才是「这条还没标过场合」。
        ...(raw.scene === undefined || raw.scene.length === 0
          ? {}
          : { scene: Object.freeze([...raw.scene]) }),
        scope: raw.scope ?? 'global',
        workspaceId: raw.workspaceId ?? null,
        sessionId: raw.sessionId ?? null,
        archived: raw.archived ?? false,
        // ⚠️ 这两个必须补默认值，否则是**静默失败**。
        //
        // `isCurrent()` 里写的是 `fact.supersededAt === null`——
        // 缺字段时是 `undefined`，`undefined === null` 为 **false**，
        // 这条记忆就被判成「已被取代」，**strict 模式（默认）永久召回不到**，
        // 而 `all()` / `associative` 还能看到它。用户只会觉得「它怎么不记得了」，
        // 没有任何报错。
        //
        // 实测撞到：手工构造一条缺 supersededAt 的旧数据，
        // recall 返回 0 条，all() 返回 1 条，visible(strict)=false。
        //
        // activation 同理：缺了会让 score 算出 NaN，排序直接乱掉。
        supersededAt: raw.supersededAt ?? null,
        activation: raw.activation ?? 0,
        // lastAccessedAt 同理：decay() 里算 `now - fact.lastAccessedAt`，
        // 缺字段就是 NaN，**整条打分变 NaN，排序直接失效**（NaN 比较恒 false）。
        // 退到 recordedAt 而不是 clock()：老数据的真实最后访问时间不可知，
        // 用记录时间当保守估计，至少不会凭空「刷新」它的新鲜度。
        lastAccessedAt: raw.lastAccessedAt ?? raw.recordedAt ?? this.clock(),
        // MEM-21：老状态文件没有 decay 字段——留 undefined（读时按 1），
        // 有就夹回 [1,10]，防止手改文件塞进 0 或 999。
        ...(raw.decay === undefined ? {} : { decay: clampDecayScale(raw.decay) }),
        // MEM-19：原文关联（可选）
        ...(raw.rawId === undefined ? {} : { rawId: raw.rawId }),
    ...(raw.perspective === undefined ? {} : { perspective: raw.perspective }),
        // UNIFY-01：实体（restore 时从 raw 读）
        ...(raw.entityId === undefined ? {} : { entityId: raw.entityId }),
        ...(raw.assertedBy === undefined ? {} : { assertedBy: raw.assertedBy }),
        ...(raw.derivedFrom === undefined ? {} : { derivedFrom: raw.derivedFrom }),
      });
      this.facts.set(fact.id, fact);
      this.tokens.set(fact.id, tokenize(this.indexText(fact)));
      const bucket = this.bySubject.get(fact.subject) ?? new Set<string>();
      bucket.add(fact.id);
      this.bySubject.set(fact.subject, bucket);
      const tail = Number.parseInt(fact.id.split('-')[1] ?? '0', 10);
      if (Number.isFinite(tail) && tail > this.seq) this.seq = tail;
    }
  }

  private visibleByScope(fact: TemporalFact, options: RecallOptions): boolean {
    const scope = options.scope ?? 'all';
    if (scope === 'all') return true;
    if (fact.scope === 'global') return true;
    if (fact.scope === 'workspace') {
      return options.workspaceId !== undefined && fact.workspaceId === options.workspaceId;
    }
    return options.sessionId !== undefined && fact.sessionId === options.sessionId;
  }

  private visible(
    fact: TemporalFact,
    mode: RecallMode,
    options: RecallOptions,
    now: number,
  ): boolean {
    switch (mode) {
      case 'strict':
        // 已归档的记忆不再算「当前真值」，但仍可被 historical / associative 查到
        if (fact.deletedAt !== undefined) return false;
    if (fact.archived === true || fact.mergedInto !== undefined) return false;
        return isCurrent(fact, now);
      case 'historical':
        return isValidAt(fact, options.validTime ?? now);
      case 'belief':
        return isRecordedAt(fact, options.recordedTime ?? now);
      case 'associative':
        // 联想模式：不做时间过滤，被取代的、未来的都参与排序，
        // 由「相似度 + 激活量 + 重要度」决定谁浮上来（对齐 LongMemory 的 associative recall）。
        return true;
      default:
        return false;
    }
  }

  private findByHash(hash: string): TemporalFact | undefined {
    for (const fact of this.facts.values()) {
      if (fact.hash === hash) return fact;
    }
    return undefined;
  }
}


