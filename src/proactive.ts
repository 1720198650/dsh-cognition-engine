/**
 * src/proactive.ts — 主动发言闸门（默认不做）
 *
 * 机制来源：dsh-superagent-prototype 的
 *   - `src/admission.ts`：per-scope 准入矩阵，把消息判成 explicit / inferred / ignore
 *   - `docs/000-philosophy.md`：没人点名的工作先「只记录 agent 本来会做什么」，不发言
 *
 * 这里把它落成两段式判断：
 *   冷场触发 → observe() 永远只返回 OBSERVE（记录，不说话）
 *            → judge() 二次判断，才可能返回 SPEAK
 * 默认 recordOnly = true，即使二次判断通过也只记录草稿（SILENT + draft），
 * 和官方「proactive work only recorded」的默认姿态一致。
 */

export type Admission = 'explicit' | 'inferred' | 'ignore';

export type GateState = 'OBSERVE' | 'SPEAK' | 'SILENT';

/** 一次冷场信号。 */
export interface ColdSignal {
  /** 已经安静了多久（毫秒）。 */
  silenceMs: number;
  topic?: string;
  /** 这条消息是否直接点名了 agent。 */
  addressed?: boolean;
  /** 发送者是否在允许名单里。 */
  listed?: boolean;
}

export interface Observation {
  id: string;
  signal: ColdSignal;
  admission: Admission;
  score: number;
  recordedAt: number;
}

export interface GateDecision {
  state: GateState;
  admission: Admission;
  reason: string;
  observationId: string;
  /** 本来会说的话；recordOnly 时也留在这里，供事后复盘。 */
  draft?: string;
  /**
   * PRISM：这个判断是否落在决策边界附近、值得多花一次「慢判断」。
   *
   * 依据 PRISM（arXiv:2602.01532）的 slow-margin 消融：
   * 只在「|score − 阈值| < δ」时才触发昂贵的慢推理，δ=0.1 是最优点——
   * F1 从 83.09%（纯快）升到 88.15%，而 token 只从 510 增到 541（+6%）。
   * δ 再大到 0.15 收益递减、延迟和 token 明显上涨。
   *
   * **注意：标记为 true 只说明「值得多看一眼」，不代表该发言。**
   * 真正的慢判断由调用方决定要不要做（可能要花一次模型调用）。
   */
  needsSlowCheck?: boolean;
  /** 为什么需要/不需要慢判断（可解释，不黑盒）。 */
  slowReason?: string;
}

export interface ProactiveOptions {
  now?: () => number;
  /** 冷场多久算「冷」。 */
  idleThresholdMs?: number;
  /** 二次判断的通过线。 */
  minScore?: number;
  /** 默认只记录不发言（官方默认姿态）。 */
  recordOnly?: boolean;
  /** 两次发言之间的冷却，避免刷屏。 */
  cooldownMs?: number;
  /**
   * PRISM 的 slow margin，默认 0.1。
   *
   * 落在「minScore ± slowMargin」内 → 标记 needsSlowCheck，
   * 说明这次判断处在边界上、值得多花一次慢判断。
   * **默认 0.1 来自论文实测最优点**（arXiv:2602.01532 Table 9：
   * δ=0.1 时 F1 88.15% 且 token 只 +6%）。
   *
   * 设 0 = 关闭慢判断标记（永远走快判）。
   */
  slowMargin?: number;
  /**
   * 成本比（PRISM 的核心思想）：误报 vs 漏报的相对代价。
   *
   * **我们默认 1:1，并且仍然用固定阈值 minScore——这是有意的。**
   * PRISM 自己的消融（Table 2）显示：p_need **未校准**时，
   *   Fixed τ=0.5        F1 80.74
   *   Dynamic τ(p_need)  F1 70.29
   *   Static-cost        F1 46.83
   * 也就是公式只有在概率已校准时才赢；我们没做概率校准，
   * 所以按论文自己的数据，固定阈值是对的。这两个数只用于
   * suggestedThreshold() 给出「如果将来校准了，阈值该是多少」的参考。
   */
  costRatio?: { falseAlarm: number; falseNegative: number };
}

/** 准入矩阵：与官方 ADMISSION_DEFAULTS 同构（点名的允许发送者恒为 explicit）。 */
export const ADMISSION_DEFAULTS: Readonly<Record<'listedUnaddressed' | 'unlistedAddressed' | 'unlistedUnaddressed', Admission>> =
  Object.freeze({
    listedUnaddressed: 'inferred',
    unlistedAddressed: 'ignore',
    unlistedUnaddressed: 'ignore',
  });

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * PRISM 的成本敏感阈值（arXiv:2602.01532 式 3.1）：
 *
 *   τ(p_need) = C_FA / (C_FA + p_need · C_FN)
 *
 * 含义：需要帮助的概率越高，能容忍的「被接受概率」就越低——越该主动。
 * C_FA 是误报代价（不该说却说了），C_FN 是漏报代价（该说没说）。
 *
 * ⚠️ **别直接拿它替换固定阈值。** PRISM 自己的消融（Table 2）显示：
 * 在 p_need 未校准时，固定阈值 τ=0.5 的 F1(80.74) 明显高于动态阈值(70.29)
 * 和静态成本阈值(46.83)。**公式只有在概率已校准时才有意义。**
 * 我们没做概率校准，所以 ProactiveGate 仍用固定 minScore；
 * 这个函数只用于回答「如果将来校准了，阈值该是多少」。
 *
 * @param pNeed 需要帮助的概率（0-1，必须是**校准过**的才可信）
 * @param costs 误报/漏报的相对代价，都应为正数
 */
export function costSensitiveThreshold(
  pNeed: number,
  costs: { falseAlarm: number; falseNegative: number },
): number {
  const cfa = Number.isFinite(costs.falseAlarm) && costs.falseAlarm > 0 ? costs.falseAlarm : 1;
  const cfn = Number.isFinite(costs.falseNegative) && costs.falseNegative > 0 ? costs.falseNegative : 1;
  const need = clamp01(pNeed);
  // 分母恒 > 0（cfa > 0），不会除零
  return clamp01(cfa / (cfa + need * cfn));
}

/** 判断准入等级。 */
export function classify(signal: ColdSignal): Admission {
  const listed = signal.listed ?? false;
  const addressed = signal.addressed ?? false;
  if (listed && addressed) return 'explicit';
  if (listed) return ADMISSION_DEFAULTS.listedUnaddressed;
  if (addressed) return ADMISSION_DEFAULTS.unlistedAddressed;
  return ADMISSION_DEFAULTS.unlistedUnaddressed;
}

export class ProactiveGate {
  private readonly observations = new Map<string, Observation>();
  private readonly seenTopics = new Set<string>();
  private readonly clock: () => number;
  private readonly idleThresholdMs: number;
  private readonly minScore: number;
  private readonly recordOnly: boolean;
  private readonly cooldownMs: number;
  private lastSpokeAt = Number.NEGATIVE_INFINITY;
  /** PRISM：决策边界附近多宽的带内需要慢判断。 */
  private readonly slowMargin: number;
  /** PRISM：误报/漏报的相对代价。 */
  private readonly costRatio: { falseAlarm: number; falseNegative: number };
  private seq = 0;

  constructor(options: ProactiveOptions = {}) {
    this.clock = options.now ?? (() => Date.now());
    this.idleThresholdMs = options.idleThresholdMs ?? 5 * 60_000;
    this.minScore = options.minScore ?? 0.6;
    this.recordOnly = options.recordOnly ?? true;
    this.cooldownMs = options.cooldownMs ?? 10 * 60_000;
    // PRISM slow margin：默认 0.1（论文实测最优点）
    this.slowMargin = Math.max(0, Math.min(0.5, options.slowMargin ?? 0.1));
    this.costRatio = {
      falseAlarm: options.costRatio?.falseAlarm ?? 1,
      falseNegative: options.costRatio?.falseNegative ?? 1,
    };
  }

  /** PRISM：当前成本比（误报 : 漏报）。默认 1:1。 */
  get costs(): { falseAlarm: number; falseNegative: number } {
    return { ...this.costRatio };
  }

  /**
   * PRISM：如果将来做了概率校准，按当前成本比和给定 p_need，阈值应该是多少。
   * **现在不用它做判断**（我们用的是固定 minScore），只作为参考。
   */
  suggestedThreshold(pNeed: number): number {
    return costSensitiveThreshold(pNeed, this.costRatio);
  }

  get isRecordOnly(): boolean {
    return this.recordOnly;
  }

  /**
   * 第一段：冷场触发。
   * 永远不在这里生成发言——只把观察记下来，返回 OBSERVE。
   */
  observe(signal: ColdSignal): GateDecision {
    const admission = classify(signal);
    const id = `obs-${++this.seq}`;

    if (admission === 'ignore') {
      return {
        state: 'SILENT',
        admission,
        reason: '准入为 ignore：发送者不在允许名单且没有点名，按官方默认不做',
        observationId: id,
      };
    }

    const observation: Observation = {
      id,
      signal,
      admission,
      score: this.score(signal, admission),
      recordedAt: this.clock(),
    };
    this.observations.set(id, observation);

    return {
      state: 'OBSERVE',
      admission,
      reason: '已记录观察，等待二次判断（默认不做，不在此处生成发言）',
      observationId: id,
    };
  }

  /**
   * 第二段：二次判断。
   * 只有这里才可能 SPEAK；recordOnly 模式下把结论降级为 SILENT 并保留草稿。
   */
  judge(observationId: string): GateDecision {
    const observation = this.observations.get(observationId);
    if (observation === undefined) {
      return {
        state: 'SILENT',
        admission: 'ignore',
        reason: `未知观察 ${observationId}`,
        observationId,
      };
    }

    const { signal, admission, score } = observation;
    // PRISM：先算这条判断离边界多远。边界附近才值得多花一次慢判断。
    const slow = this.checkSlowMargin(score);
    if (score < this.minScore) {
      return {
        state: 'SILENT',
        admission,
        reason: `分数 ${score.toFixed(2)} 未过线 ${this.minScore}`,
        observationId,
        ...slow,
      };
    }

    const now = this.clock();
    if (now - this.lastSpokeAt < this.cooldownMs) {
      return { state: 'SILENT', admission, reason: '处于冷却期，本轮不发言', observationId };
    }

    const draft = this.compose(signal);
    if (this.recordOnly) {
      return {
        state: 'SILENT',
        admission,
        reason: 'recordOnly：只记录本来会说的话，不发送',
        observationId,
        draft,
        ...slow,
      };
    }

    this.lastSpokeAt = now;
    if (signal.topic !== undefined) this.seenTopics.add(signal.topic);
    return {
      state: 'SPEAK',
      admission,
      reason: `分数 ${score.toFixed(2)} 过线，允许发言`,
      observationId,
      draft,
      ...slow,
    };
  }

  /** 尚未二次判断的观察。 */
  pending(): Observation[] {
    return [...this.observations.values()];
  }

  /** 观察的分数构成，便于解释为什么说/不说。 */
  explain(observationId: string): Record<string, number> | undefined {
    const observation = this.observations.get(observationId);
    if (observation === undefined) return undefined;
    return {
      silence: clamp01(observation.signal.silenceMs / this.idleThresholdMs),
      novelty: this.novelty(observation.signal),
      admission: observation.admission === 'explicit' ? 1 : observation.admission === 'inferred' ? 0.5 : 0,
      score: observation.score,
      // PRISM：离决策边界的距离，用来解释「为什么这次值得/不值得慢判断」
      distanceToThreshold: Math.abs(observation.score - this.minScore),
      slowMargin: this.slowMargin,
    };
  }

  /**
   * PRISM：判断这次决策是否落在边界带内。
   *
   * 论文的 slow-margin 消融（Table 9）：只在 |score − 阈值| < δ 时才跑慢推理，
   * δ=0.1 时 F1 88.15%（纯快 83.09%），token 只 +6%（510→541）。
   * δ=0.15 收益递减、成本明显上升。所以默认取 0.1。
   *
   * 返回的是**建议**，不是决定：调用方自己决定要不要花这次慢判断。
   */
  private checkSlowMargin(score: number): { needsSlowCheck: boolean; slowReason: string } {
    if (this.slowMargin <= 0) {
      return { needsSlowCheck: false, slowReason: 'slowMargin=0，不做慢判断' };
    }
    const distance = Math.abs(score - this.minScore);
    const inside = distance < this.slowMargin;
    return {
      needsSlowCheck: inside,
      slowReason: inside
        ? `分数 ${score.toFixed(3)} 距阈值 ${this.minScore} 只有 ${distance.toFixed(3)}（< δ=${this.slowMargin}），在边界带内，建议多花一次慢判断`
        : `分数 ${score.toFixed(3)} 距阈值 ${this.minScore} 有 ${distance.toFixed(3)}（≥ δ=${this.slowMargin}），离边界远，快判即可`
    };
  }

  private score(signal: ColdSignal, admission: Admission): number {
    if (admission === 'ignore') return 0;
    const silence = clamp01(signal.silenceMs / this.idleThresholdMs);
    const novelty = this.novelty(signal);
    const weight = admission === 'explicit' ? 1 : 0.5;
    return 0.4 * silence + 0.3 * novelty + 0.3 * weight;
  }

  private novelty(signal: ColdSignal): number {
    if (signal.topic === undefined) return 0.3;
    return this.seenTopics.has(signal.topic) ? 0.2 : 1;
  }

  private compose(signal: ColdSignal): string {
    const topic = signal.topic ?? '当前话题';
    return `关于「${topic}」，我可以补充一条可验证的观察（草稿，未发送）。`;
  }
}
