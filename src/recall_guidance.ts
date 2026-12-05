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
export const TOP_CLEAR_GAP = 0.15;

/**
 * 置信度分类映射成分数，用于统一比较。
 *
 * verified = 用户说的 / 被修订过 → 可当事实；
 * reported = 转述来的 → 参考；
 * inferred = 自己推的 → 最弱。
 *
 * 这套分级来自 memory.ts 的 memoryConfidence()，不在这里另立标准。
 */
export function confidenceScore(c: 'verified' | 'reported' | 'inferred'): number {
  if (c === 'verified') return 1;
  if (c === 'reported') return 0.7;
  return 0.4;
}

/** 置信度低于这条线算「偏低」。inferred(0.4) 会被算进去，reported(0.7) 不会。 */
export const LOW_CONFIDENCE = 0.5;

/** 命中超过这么多个主题就提醒「先确认问的是哪个」。 */
export const MANY_SUBJECTS = 3;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * 从命中集合算解读信号。
 *
 * 纯函数：同样的命中永远同样的输出，便于测试和复盘。
 *
 * @param hits 召回结果（应已按分数降序）
 * @param now 当前时刻，用于判断 validTo 是否已过；不给取 Date.now()
 */
export function buildGuidanceSignals(hits: readonly GuidanceHit[], now = Date.now()): GuidanceSignals {
  const count = hits.length;
  if (count === 0) {
    return {
      count: 0,
      superseded: 0,
      expired: 0,
      lowConfidence: 0,
      subjects: 0,
      topGap: 0,
      topIsClear: false,
      topScore: 0,
      bottomScore: 0,
      usable: 0,
    };
  }

  let superseded = 0;
  let expired = 0;
  let lowConfidence = 0;
  let usable = 0;
  const subjects = new Set<string>();

  for (const hit of hits) {
    const isSuperseded = typeof hit.supersededBy === 'string' && hit.supersededBy.length > 0;
    const isExpired = typeof hit.validTo === 'number' && Number.isFinite(hit.validTo) && hit.validTo < now;
    if (isSuperseded) superseded += 1;
    if (isExpired) expired += 1;
    // 一条只算一次：既被取代又过期时不算 usable，但也不重复计数
    if (!isSuperseded && !isExpired) usable += 1;
    if (confidenceScore(hit.confidence) < LOW_CONFIDENCE) lowConfidence += 1;
    subjects.add(hit.subject);
  }

  const topScore = finiteOr(hits[0]!.score, 0);
  const bottomScore = finiteOr(hits[count - 1]!.score, 0);
  // 只有一条时，「领先多少」没有意义，用 topScore 本身当 gap 会误判成「明显领先」，
  // 所以这里明确置 0，让 topIsClear 只在真有对比时才可能为 true。
  const topGap = count >= 2 ? topScore - finiteOr(hits[1]!.score, 0) : 0;

  return {
    count,
    superseded,
    expired,
    lowConfidence,
    subjects: subjects.size,
    topGap: Number(topGap.toFixed(4)),
    topIsClear: count === 1 || topGap >= TOP_CLEAR_GAP,
    topScore: Number(topScore.toFixed(4)),
    bottomScore: Number(bottomScore.toFixed(4)),
    usable,
  };
}

/**
 * 生成解读提示。
 *
 * **只陈述数据事实**，不给行动建议、不猜用户想要什么。
 * 每条提示都对应一个可核对的条件，不做「可能」「大概」这类模糊判断。
 */
export function buildRecallGuidance(hits: readonly GuidanceHit[], now = Date.now()): RecallGuidance {
  const s = buildGuidanceSignals(hits, now);
  const notes: string[] = [];

  if (s.count === 0) {
    return {
      summary: '没命中任何记忆。',
      notes: ['换个说法、放宽 scope，或者确认这件事确实记过。'],
      signals: s,
    };
  }

  // ① 已被取代：最危险的一种——看着像结论，其实过期了
  if (s.superseded > 0) {
    notes.push(
      `${s.superseded} 条已被新结论取代（看 supersededBy 字段）：这些是历史值，不要当现行事实用。`,
    );
  }

  // ② 已过有效期
  if (s.expired > 0) {
    notes.push(`${s.expired} 条已过有效期（validTo 早于现在）：只在问「当时是什么情况」时才用。`);
  }

  // ③ 置信度偏低
  if (s.lowConfidence > 0) {
    notes.push(`${s.lowConfidence} 条置信度是 inferred（自己推的，不是用户说的也不是转述）：可以作参考，别当确凿结论引用。`);
  }

  // ④ 跨多个主题
  if (s.subjects >= MANY_SUBJECTS) {
    notes.push(`命中跨 ${s.subjects} 个主题：先确认问的是哪一件，别把不同主题的拼在一起。`);
  }

  // ⑤ 分数没有明显差距 —— 这条最实用
  if (!s.topIsClear && s.count >= 2) {
    notes.push(
      `前两条分数只差 ${s.topGap}（< ${TOP_CLEAR_GAP}）：没有明显更相关的一条，` +
        `建议都看一遍，或者补充检索词再查一次。`,
    );
  }

  // ⑥ 分数区间
  if (s.count >= 2 && s.topScore > 0) {
    const ratio = s.bottomScore / s.topScore;
    if (ratio < 0.5) {
      notes.push(
        `分数从 ${s.topScore} 降到 ${s.bottomScore}（末位只有首位的 ${Math.round(ratio * 100)}%）：` +
          `靠后的几条相关性明显更弱，优先看前面。`,
      );
    }
  }

  // ⑦ 全部干净时也给一句，免得模型以为「没提示=有问题」
  if (notes.length === 0) {
    notes.push('这些命中没有已取代/过期/低置信的问题，分数也拉得开，可以按顺序用。');
  }

  const summary =
    `${s.count} 条命中，其中可直接当现行结论的 ${s.usable} 条` +
    (s.superseded > 0 ? `、${s.superseded} 条已被取代` : '') +
    (s.expired > 0 ? `、${s.expired} 条已过期` : '') +
    (s.lowConfidence > 0 ? `、${s.lowConfidence} 条是推断` : '') +
    '。';

  return { summary, notes, signals: s };
}
