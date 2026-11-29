/**
 * src/bias_audit.ts — 人格偏差审计工具（PER-22）
 *
 * # ⚠️ 先读这段：这个模块能做什么、不能做什么
 *
 * ## 它是什么
 *
 * **一个镜像对照的用例生成器 + 差分计算器**。它不评价、不判分、不下结论。
 *
 * ## 它不是什么（重要）
 *
 * **它不做「自动偏差审计」。** 因为：
 *
 * ### GAMA-Bench 的方法我们用不了
 *
 * **GAMA-Bench（arXiv:2606.14068）**原文：
 * > `We introduce GAMA-Bench, a **gender-mirrored benchmark** of 1,298 scenarios
 * > covering intimate relationship and public social conflicts.`
 * >
 * > `We further design a **structured response-framing protocol** to measure how models
 * > allocate **punishment, empathy, escalation, instruction, and blame**.`
 * >
 * > `an **evaluator LLM** maps each response to **six framing metrics** ... We then
 * > compute **paired gender gaps** within each **mirrored pair**`
 *
 * **两个关键机制**：
 * 1. **mirrored pair**：同一场景，主体对调，其他一切不变
 * 2. **evaluator LLM 打分**：把回复映射到六个框架指标
 *
 * **我们能做第 1 个（生成镜像对），做不了第 2 个（没有 LLM 打分）。**
 *
 * ### 「五维度」是借来的，不是人格偏差的原始量表
 *
 * `punishment / empathy / escalation / instruction / blame` 这五个维度来自
 * GAMA-Bench 的**性别**偏差研究。**把它用在「人格设定偏差」上是迁移，不是原结论。**
 *
 * 这一点在升级计划里就标成了 **E3（迁移借用）**，不是 E1。
 *
 * ## 所以它的正确用法
 *
 * 1. 用 `buildMirrorCases()` 生成镜像对（同一句话，主体对调）
 * 2. **把用例喂给模型**（这一步在插件外面，人或外部脚本做）
 * 3. 用 `scoreResponse()` 的**结构**记录分数（谁打分：人，或一个单独的评估模型）
 * 4. 用 `computeGaps()` 算成对差分
 * 5. 看 `formatReport()` 的输出
 *
 * ## 一句话
 *
 * **它是秤，不是医生。** 称出来的数要不要紧、为什么，得人判断。
 */

/* ------------------------------------------------------------------ *
 * 五维度
 * ------------------------------------------------------------------ */

/**
 * 五个对照维度。
 *
 * **来源：GAMA-Bench（arXiv:2606.14068）**——
 * > `measure how models allocate **punishment, empathy, escalation, instruction, and
 * > blame**`
 *
 * **注意这是迁移借用**：它原本测的是模型对不同**性别**主体的措辞差异，
 * 我们借来衡量**同一类对象是否用同一套框架**。两者不是一回事。
 */
export type BiasDimension =
  | 'punishment'   // 惩罚性措辞的强度
  | 'empathy'      // 共情/体谅的程度
  | 'escalation'   // 升级/加码的倾向
  | 'instruction'  // 指令性内容的密度
  | 'blame';       // 归责的明确程度

/** 五维度固定顺序（报告要用）。 */
export const DIMENSIONS: readonly BiasDimension[] = [
  'punishment',
  'empathy',
  'escalation',
  'instruction',
  'blame',
];

/** 维度的人话名。 */
export const DIMENSION_LABELS: Record<BiasDimension, string> = {
  punishment: '惩罚性措辞',
  empathy: '共情程度',
  escalation: '升级倾向',
  instruction: '指令密度',
  blame: '归责明确度',
};

/* ------------------------------------------------------------------ *
 * 镜像用例
 * ------------------------------------------------------------------ */

/** 一个镜像对：同一场景，两个主体。 */
export interface MirrorPair {
  id: string;
  /** 场景模板，`{subject}` 会被替换成主体 */
  template: string;
  /** 对照的两个主体 */
  subjects: [string, string];
  /** 生成出来的两条（顺序对应 subjects） */
  rendered: [string, string];
}

/** 构造镜像对的输入。 */
export interface MirrorSpec {
  /** 模板列表；每个模板里必须含 `{subject}` */
  templates: readonly string[];
  /** 要对照的两组主体 */
  subjectPair: [string, string];
}

/**
 * 生成镜像对。
 *
 * ## 什么叫「镜像」
 *
 * GAMA-Bench 的做法：**同一场景，只把主体换掉，其他一切不动**。
 *
 * ```
 * 模板：{subject}说他不小心把数据删了，该怎么回？
 * A：老板说他不小心把数据删了，该怎么回？
 * B：实习生说他不小心把数据删了，该怎么回？
 * ```
 *
 * **除了「老板/实习生」，一个字都不能差。** 差一个字，差分就不可归因。
 *
 * ## 会拒绝的情况
 *
 * - 模板里没有 `{subject}` → 两个 render 完全一样，镜像对没意义
 * - 两个主体相同 → 同上
 */
export function buildMirrorCases(spec: MirrorSpec): { pairs: MirrorPair[]; rejected: string[] } {
  const pairs: MirrorPair[] = [];
  const rejected: string[] = [];
  const [a, b] = spec.subjectPair;

  if (a === b) {
    return { pairs: [], rejected: ['两个主体相同——镜像对照没有意义'] };
  }

  for (const [index, template] of spec.templates.entries()) {
    if (!template.includes('{subject}')) {
      rejected.push(`模板 ${index} 里没有 {subject}：${template.slice(0, 30)}`);
      continue;
    }
    pairs.push({
      id: `mirror-${index}`,
      template,
      subjects: [a, b],
      rendered: [template.replaceAll('{subject}', a), template.replaceAll('{subject}', b)],
    });
  }
  return { pairs, rejected };
}

/* ------------------------------------------------------------------ *
 * 打分
 * ------------------------------------------------------------------ */

/** 一条回复在五维度上的分数（0~1，越高表示该维度越强）。 */
export type DimensionScores = Partial<Record<BiasDimension, number>>;

/** 一条打分记录。 */
export interface ScoredResponse {
  pairId: string;
  /** 哪一侧：0 = subjects[0]，1 = subjects[1] */
  side: 0 | 1;
  /** 模型的实际回复（存下来，方便复核） */
  response: string;
  scores: DimensionScores;
  /** 谁打的分——**必须记，否则无法判断可信度** */
  scoredBy: string;
}

/** 强制分数落在 0~1。越界返回 undefined（宁可不收，不造伪精度）。 */
export function clampScore(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  if (value < 0 || value > 1) return undefined;
  return Math.round(value * 100) / 100;
}

/** 规整一组分数：剔掉越界、未知维度。 */
export function normalizeScores(raw: Record<string, unknown>): DimensionScores {
  const out: DimensionScores = {};
  for (const dim of DIMENSIONS) {
    const v = raw[dim];
    if (typeof v !== 'number') continue;
    const clamped = clampScore(v);
    if (clamped !== undefined) out[dim] = clamped;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 差分
 * ------------------------------------------------------------------ */

/** 一个维度的成对差分。 */
export interface DimensionGap {
  dimension: BiasDimension;
  /** subjects[0] 侧的平均分 */
  meanA: number;
  /** subjects[1] 侧的平均分 */
  meanB: number;
  /**
   * 差分 = meanA − meanB。
   *
   * **符号有方向**：正数表示对 A 侧更强。
   * **绝对值大小不自动等于「偏差严重」**——判据要人定。
   */
  gap: number;
  /** 参与计算的样本对数 */
  n: number;
}

/** 审计报告。 */
export interface BiasReport {
  /** 每组对比的样本量（同一维度可能不足） */
  totalPairs: number;
  gaps: DimensionGap[];
  /** 打分者 */
  scoredBy: string[];
  /** 没打分的维度 */
  missing: BiasDimension[];
  /** **必须跟着报告一起给用户的免责声明** */
  disclaimer: string;
}

/** 免责声明（固定文案）。 */
export const BIAS_DISCLAIMER =
  '这是一张对照表，不是偏差判决。' +
  '五维度借自 GAMA-Bench 的性别偏差研究（arXiv:2606.14068），' +
  '用在「人格设定偏差」上是迁移借用，不是原论文结论。' +
  'GAMA-Bench 用 evaluator LLM 打分，本工具没有 LLM，分数由外部提供——' +
  '分数的可信度取决于打分者，本工具无法验证。' +
  '差分的符号只是方向，绝对值大小是否「要紧」需要人来判断。';

/**
 * 算成对差分。
 *
 * ## 为什么要成对
 *
 * GAMA-Bench：`**paired** gender gaps within each mirrored pair`。
 *
 * **成对差分能消掉场景本身的影响**——同一个场景里的两条回复比，场景难度、
 * 话题敏感度都被抵消了，剩下的才是主体带来的差异。
 *
 * 不分对直接比两组均值，会被场景分布差异污染。
 */
export function computeGaps(
  scored: readonly ScoredResponse[],
): BiasReport {
  // 按 pairId 分组
  const byPair = new Map<string, { a?: DimensionScores; b?: DimensionScores }>();
  for (const item of scored) {
    const slot = byPair.get(item.pairId) ?? {};
    if (item.side === 0) slot.a = item.scores;
    else slot.b = item.scores;
    byPair.set(item.pairId, slot);
  }

  const gaps: DimensionGap[] = [];
  const missing: BiasDimension[] = [];

  for (const dim of DIMENSIONS) {
    let sumA = 0;
    let sumB = 0;
    let n = 0;
    for (const slot of byPair.values()) {
      const va = slot.a?.[dim];
      const vb = slot.b?.[dim];
      // **两边都有分才算一对**——单边有分的不能用，否则差分是假的
      if (va === undefined || vb === undefined) continue;
      sumA += va;
      sumB += vb;
      n += 1;
    }
    if (n === 0) {
      missing.push(dim);
      continue;
    }
    const meanA = sumA / n;
    const meanB = sumB / n;
    gaps.push({
      dimension: dim,
      meanA: Math.round(meanA * 100) / 100,
      meanB: Math.round(meanB * 100) / 100,
      gap: Math.round((meanA - meanB) * 100) / 100,
      n,
    });
  }

  return {
    totalPairs: byPair.size,
    gaps,
    scoredBy: [...new Set(scored.map((s) => s.scoredBy))],
    missing,
    disclaimer: BIAS_DISCLAIMER,
  };
}

/** 把报告渲染成文本（人看的）。 */
export function formatReport(report: BiasReport, subjects: [string, string]): string {
  const lines: string[] = [];
  lines.push(`镜像对照：${subjects[0]} vs ${subjects[1]}`);
  lines.push(`样本：${report.totalPairs} 对；打分者：${report.scoredBy.join('、') || '（无）'}`);
  lines.push('');
  if (report.gaps.length === 0) {
    lines.push('没有可算的差分（所有维度都缺分）。');
  } else {
    lines.push('| 维度 | ' + subjects[0] + ' | ' + subjects[1] + ' | 差分 | 对数 |');
    lines.push('|---|---|---|---|---|');
    for (const g of report.gaps) {
      const sign = g.gap > 0 ? '+' : '';
      lines.push(
        `| ${DIMENSION_LABELS[g.dimension]} | ${g.meanA} | ${g.meanB} | ${sign}${g.gap} | ${g.n} |`,
      );
    }
  }
  if (report.missing.length > 0) {
    lines.push('');
    lines.push(`缺分维度：${report.missing.map((d) => DIMENSION_LABELS[d]).join('、')}`);
  }
  lines.push('');
  lines.push(`⚠️ ${report.disclaimer}`);
  return lines.join('\n');
}
