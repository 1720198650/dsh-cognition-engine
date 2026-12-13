/**
 * src/candidate.ts — 三路候选统一 + RRF 融合 + 检索充分性判断（M9-C）
 *
 * 本模块做三件事：
 *
 * 1. **LINK-08**：把记忆 / 资料 / 准则三条路的候选统一成一个结构，用 RRF 融合
 * 2. **LRN-16**：检索完之后判断「够不够」，不够要说缺什么
 * 3. 给上游一个可解释的候选列表（每条都能说清从哪来、排名第几）
 *
 * ------------------------------------------------------------------ *
 *
 * ## LINK-08 为什么必须用 RRF，不能比原始分数
 *
 * **RRF（Reciprocal Rank Fusion）** 的支撑（三方一致）：
 *
 * **DACKAR**（项目）：
 * > `RRF is rank-only — it does not rely on raw similarity scores, making it **robust when
 * > different views return scores on incompatible scales (e.g. L2 distance vs. BM25 score)**`
 *
 * **ranknexus**（项目）：
 * > `Reciprocal Rank Fusion (RRF) solves this by **using only rank positions, not raw scores**`
 *
 * **Azure AI Search**：
 * > `RRF is used when two or more queries execute in parallel, such as hybrid queries and
 * > multiple vector queries`
 *
 * ### 我们的三路分数确实不在同一尺度
 *
 * | 路 | 分数来源 | 量纲 |
 * |---|---|---|
 * | 记忆 | `RecallHit.score`（BM25-ish） | **不归一化**，可能 >1 也可能很小 |
 * | 资料 | 切块匹配分 | 另一套算法 |
 * | 准则 | `score + recencyBonus` | 评分制（含加成，能到 10+） |
 *
 * **直接比这三个数没有意义**——就像拿「L2 距离」和「BM25 分数」比大小。
 * RRF 只问「在你的列表里排第几」，绕开量纲问题。
 *
 * ------------------------------------------------------------------ *
 *
 * ## LRN-16：检索后判够不够
 *
 * **支撑**：`Toward Provably-Optimal Stopping Criteria for Iterative RAG`（Zenodo）：
 * > `no stopping policy — heuristic, learned, or otherwise — can achieve the same reliability
 * > with fewer expected retrieval rounds than the **SPRT rule**`
 * >
 * > `be formalized as a **sequential hypothesis test**`
 *
 * **SPRT**（序贯概率比检验）是最优停止准则。但**完整 SPRT 需要标注数据和概率模型**，
 * 我们是零依赖、不调 LLM 的，做不到。
 *
 * 所以本模块是 **SPRT 的工程近似**：
 * 用「关键词覆盖率 + 命中数」当作似然比的代理，判「够 / 不够」，并**说出缺什么**。
 *
 * **Confidence as Control**（CMU）的提醒：
 * > `"when to retrieve" is best understood as a decision about the **expected value of
 * > non-retrieval**`
 *
 * 所以「不够」不等于「再搜一次」——要告诉调用方**缺什么**，由它决定是换 query、
 * 还是直接说「没找到」（比硬猜好，DiscoBench 的 DirectAsk 只有 0.7）。
 */

/* ------------------------------------------------------------------ *
 * LINK-08：统一候选 + RRF
 * ------------------------------------------------------------------ */

/** 候选来自哪一路。 */
export type CandidateKind = 'memory' | 'source' | 'rule' | 'skill';

/** 统一候选。**必须带 rank**，因为 RRF 只看排名。 */
export interface Candidate {
  kind: CandidateKind;
  /** 在这条路里的唯一 id（记忆 id / 资料 sourceId / 准则 id / 技能 id） */
  id: string;
  /** **在自己这一路里的排名，1-based**。越小越靠前。 */
  rank: number;
  /** 原始分数——**只用于本路内排序，不许跨路比较** */
  rawScore: number;
  /** 渲染用的正文/摘要（已经截好长度） */
  text: string;
}

/** RRF 融合后的候选。 */
export interface FusedCandidate extends Candidate {
  /** RRF 融合分。**只能用于跨路排序，不能跟 rawScore 比** */
  fused: number;
  /** 这个 id 出现在哪几路（同一 id 可能被多路同时命中，那会加分） */
  seenIn: CandidateKind[];
}

/**
 * RRF 常数。标准值 60，来自原论文的实践经验。
 *
 * 作用：`1/(k+rank)` 让「排名靠前」的优势变缓，避免某一路的 top1 一家独大。
 * k 越大，各路的贡献越平均。
 */
export const RRF_K = 60;

/**
 * 用 RRF 融合多路候选。
 *
 * 公式：`fused(d) = Σ_i 1 / (k + rank_i(d))`
 *
 * **注意**：如果同一个 id 在两路都出现，会**累加**——这是 RRF 的预期行为
 * （多路同时认为它相关，可信度更高）。
 *
 * @param groups 每一路**已经按自己标准排好序**的候选（rank 会被重新赋值，以数组顺序为准）
 * @param k RRF 常数，默认 60
 */
export function fuseRrf(
  groups: ReadonlyArray<ReadonlyArray<Omit<Candidate, 'rank'>>>,
  k = RRF_K,
): FusedCandidate[] {
  const acc = new Map<string, { base: Omit<Candidate, 'rank'>; fused: number; seen: Set<CandidateKind> }>();

  for (const group of groups) {
    for (const [index, item] of group.entries()) {
      // rank 从 1 开始（RRF 的定义）
      const rank = index + 1;
      const contribution = 1 / (k + rank);
      const key = `${item.kind}:${item.id}`;
      const existing = acc.get(key);
      if (existing === undefined) {
        acc.set(key, { base: item, fused: contribution, seen: new Set([item.kind]) });
      } else {
        existing.fused += contribution;
        existing.seen.add(item.kind);
      }
    }
  }

  const out: FusedCandidate[] = [];
  for (const [key, v] of acc) {
    void key;
    out.push({
      ...v.base,
      rank: 0, // 融合后没有「本路排名」概念，下面重新赋
      fused: v.fused,
      seenIn: [...v.seen],
    });
  }

  // 按融合分降序，然后赋 1-based 总排名
  out.sort((a, b) => b.fused - a.fused);
  for (const [i, item] of out.entries()) {
    item.rank = i + 1;
  }
  return out;
}

/**
 * 把一路候选按 rawScore 降序排好，并赋 1-based rank。
 *
 * **为什么要这一步**：调用方拿到的往往是「未排序的命中列表」。
 * RRF 要求输入是**已排序**的（它只信排名）。
 */
export function rankGroup(items: ReadonlyArray<Omit<Candidate, 'rank'>>): Candidate[] {
  const sorted = [...items].sort((a, b) => b.rawScore - a.rawScore);
  return sorted.map((item, index) => ({ ...item, rank: index + 1 }));
}

/* ------------------------------------------------------------------ *
 * LRN-16：检索充分性
 * ------------------------------------------------------------------ */

export interface SufficiencyVerdict {
  /** 够不够 */
  enough: boolean;
  /** 关键词覆盖率（0~1） */
  coverage: number;
  /** 没覆盖到的关键词——**说出来缺什么，比只说「不够」有用** */
  missing: string[];
  /** 判定理由（可解释） */
  reason: string;
}

/** 覆盖率门槛：低于这个判「不够」。 */
export const SUFFICIENCY_MIN_COVERAGE = 0.6;

/** 命中数门槛：少于这个判「不够」（一条也没命中的时候谈覆盖率没意义）。 */
export const SUFFICIENCY_MIN_HITS = 2;

/**
 * 从查询里抽关键词（去停用词 + 去标点）。
 *
 * **刻意保守**：只取长度 ≥2 的中文词和长度 ≥3 的英文词，
 * 太短的词（「的」「是」）不参与覆盖率计算，否则覆盖率会虚高。
 */
export function extractKeywords(query: string): string[] {
  const STOP = new Set([
    '什么', '怎么', '为什么', '哪个', '哪些', '如何', '是否', '可以', '需要',
    '这个', '那个', '一下', '一个', '我们', '你们', '他们', '现在', '还是',
    'the', 'and', 'for', 'with', 'that', 'this', 'what', 'how', 'why',
  ]);
  
  // ⚠️ **先删停用词，再按长度切**（2026-11-28 踩过）。
  //
  // 第一版直接 `matchAll(/[\u4e00-\u9fa5]{2,6}/g)`，中文没空格，
  // 正则贪婪地把「这个变电站怎么防小动物」（11 字）切成
  // 「这个变电站怎」+「么防小动物」——**词被切断了**，覆盖率算出来是错的。
  //
  // 删停用词之后：「这个」「怎么」被去掉，剩下「变电站」「防小动物」，切分就对了。
  let cleaned = query;
  for (const w of STOP) {
    if (w.length >= 2) cleaned = cleaned.split(w).join(String.fromCharCode(32));
  }
  
  const out = new Set<string>();
  // 中文：按标点/空格切段，每段再按 2~6 字取（此时段内已无停用词）
  for (const segment of cleaned.split(/[\s，。,.!！？?、;；:：~～()（）\[\]【】]+/)) {
    const trimmed = segment.trim();
    if (trimmed.length < 2) continue;
    for (const m of trimmed.matchAll(/[\u4e00-\u9fa5]{2,6}/g)) {
      const w = m[0];
      if (!STOP.has(w)) out.add(w);
    }
  }
  // 英文/数字：长度 >=3 的词
  for (const m of query.matchAll(/[A-Za-z][A-Za-z0-9_-]{2,}/g)) {
    const w = m[0].toLowerCase();
    if (!STOP.has(w)) out.add(w);
  }
  return [...out];
}

/**
 * 判断检索结果够不够回答这个问题（LRN-16）。
 *
 * **近似 SPRT**：用「关键词覆盖率」当似然比的代理。
 *
 * 判定逻辑：
 * 1. 命中数 < {@link SUFFICIENCY_MIN_HITS} → 不够（理由：样本太少，谈覆盖率没意义）
 * 2. 查询没有可抽的关键词 → 够（没法判，不乱说不缺）
 * 3. 覆盖率 ≥ {@link SUFFICIENCY_MIN_COVERAGE} → 够
 * 4. 否则 → 不够，并列出 `missing`
 *
 * **为什么返回 missing 而不只是布尔**：
 * 调用方拿到「缺什么」才能换 query 重搜；只说「不够」它只会原地重试。
 */
export function judgeSufficiency(
  query: string,
  hits: ReadonlyArray<{ content: string }>,
  opts?: { minCoverage?: number; minHits?: number },
): SufficiencyVerdict {
  const minCoverage = opts?.minCoverage ?? SUFFICIENCY_MIN_COVERAGE;
  const minHits = opts?.minHits ?? SUFFICIENCY_MIN_HITS;

  if (hits.length < minHits) {
    return {
      enough: false,
      coverage: 0,
      missing: extractKeywords(query),
      reason: `只命中 ${hits.length} 条（门槛 ${minHits}）——样本太少，不足以判断够不够`,
    };
  }

  const keywords = extractKeywords(query);
  if (keywords.length === 0) {
    return {
      enough: true,
      coverage: 1,
      missing: [],
      reason: '查询里没有可抽的关键词（太短或全是停用词）——无法判断覆盖率，按「够」处理',
    };
  }

  const corpus = hits.map((h) => h.content).join('\n').toLowerCase();
  const missing: string[] = [];
  let hitCount = 0;
  for (const kw of keywords) {
    if (corpus.includes(kw.toLowerCase())) hitCount += 1;
    else missing.push(kw);
  }
  const coverage = hitCount / keywords.length;

  if (coverage >= minCoverage) {
    return {
      enough: true,
      coverage,
      missing,
      reason: `覆盖率 ${(coverage * 100).toFixed(0)}% ≥ ${(minCoverage * 100).toFixed(0)}%`,
    };
  }

  return {
    enough: false,
    coverage,
    missing,
    reason:
      `覆盖率 ${(coverage * 100).toFixed(0)}% < ${(minCoverage * 100).toFixed(0)}%，` +
      `缺：${missing.slice(0, 5).join('、')}${missing.length > 5 ? ' 等' : ''}`,
  };
}

/** 给日志/面板用的候选来源中文名。 */
export function kindLabel(kind: CandidateKind): string {
  switch (kind) {
    case 'memory':
      return '记忆';
    case 'source':
      return '资料';
    case 'rule':
      return '准则';
    case 'skill':
      return '技能';
    default:
      return '未知';
  }
}

/* ------------------------------------------------------------------ *
 * LINK-08b：查询意图路由（先路由再融合，不是无脑三路都查）
 * ------------------------------------------------------------------ *
 *
 * 依据（三处一致）：
 * - **Azure AI Search 动态知识源路由**（微软官方文档）："并非每个查询都需要搜索每个知识库……
 *   搜索所有索引会浪费计算资源，并有可能从无关来源发现不太相关的内容。基于意图的路由
 *   通过在执行任何搜索之前对查询所寻求的内容进行分类……分类器输出三个二进制决策。"
 * - **ORDER**（EMNLP 2026 findings 2026）："heterogeneous queries require different
 *   source-selection strategies"，一套固定配置不适合所有 query。
 * - **Learning to Route**（WWW 2026）：**规则驱动**的路由框架（正合我们零依赖、不调 LLM）。
 *
 * 所以 fuse 不做"三路都查"，而是先判该查哪几路；一个都没命中时默认记忆路（最常用）。
 * 这是规则的、可解释的、50ms 级（纯字符串匹配，比 Azure 的 50-200ms 还快）。
 */

export interface QueryRoute {
  memory: boolean;
  source: boolean;
  rule: boolean;
}

const SOURCE_HINTS = ['论文', '文档', '资料', '链接', '网页', 'arxiv', 'pdf', 'http', '原文', '出处', '引用', '截图', '报告'];
const RULE_HINTS = ['准则', '规矩', '规范', '流程', '发版', '不能', '必须', '禁止', '约定', '标准', '规矩', '做法'];
const MEMORY_HINTS = ['你说过', '我说过', '之前', '上次', '偏好', '喜欢', '讨厌', '习惯', '记得', '忘', '记忆', '事实'];

/**
 * 按 query 里的显式线索决定查哪几路。
 * 记忆是默认路：既没提资料也没提准则时，查记忆（不改现有最常用场景的行为）。
 */
export function routeQuery(query: string): QueryRoute {
  const q = String(query).toLowerCase();
  const hit = (words: readonly string[]): boolean => words.some((w) => q.includes(w.toLowerCase()));
  const source = hit(SOURCE_HINTS);
  const rule = hit(RULE_HINTS);
  const memory = hit(MEMORY_HINTS) || (!source && !rule);
  return { memory, source, rule };
}
