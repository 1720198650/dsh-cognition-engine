/**
 * src/session_watch.ts — 会话活动观察 + 说话频率调度（2026-12-01）
 *
 * ## 为什么换数据源
 *
 * 原来 `petObserveOnce` 读的是**活动窗口标题**。它只能知道「你在用微信」，
 * 不知道你在干什么——所以吐槽只能是「你在弄 DSH 插件」这种废话，
 * 而且窗口标题变化快、噪音大，门控再准也没东西可说。
 *
 * DSH 的 `session/event` 是**真实工作内容**：哪一轮跑了多久、调了几个工具、
 * 是不是失败了、你问了什么。这些才是「有得聊」的素材。
 *
 * ## 说话频率怎么模拟人
 *
 * 人不会对每件事都发表评论。真实聊天的三个特征：
 *
 * 1. **突发**：说一句，然后安静一阵（不应期）；
 * 2. **受上限约束**：一小时最多说几句，说多了讨人嫌；
 * 3. **看事情轻重**：正常干活不说话，出事/等太久才开口。
 *
 * 所以这里用**漏桶累积 + 阈值触发**，而不是「每个事件都判断一次说/不说」：
 *
 *     notability += 事件的权重
 *     notability *= 时间衰减（半衰期 10 分钟）
 *     当 notability ≥ 1.0 且过了不应期且没超小时上限 → 说，然后清零
 *
 * 好处：
 *   - 平静时期自然不说话（权重低，攒不到阈值）；
 *   - 出事时很快开口（一次失败就 +0.5）；
 *   - 攒着的事会「发酵」——如果一直有事但不紧急，累积到阈值也会说；
 *   - 天然防刷屏（清零 + 不应期）。
 *
 * ## 与 ProAct 的关系
 *
 * 阈值触发相当于 ProAct（arXiv:2605.25971）式 3.2 的 value gate `S(z) ≥ θ`，
 * 但这里把「价值」做成**随时间累积**的量，而不是对单个候选打一次分——
 * 因为会话活动是连续流，不是离散候选。
 */

/** 一次会话活动。 */
export interface ActivityEvent {
  at: number;
  kind: 'turn-start' | 'turn-end' | 'tool-call' | 'user-message';
  /** 工具名 / 结束原因（abort、error、ok 等）。 */
  detail?: string;
  /** 这一轮已经持续多久（毫秒）。 */
  turnMs?: number;
  /** 本轮累计工具调用次数。 */
  toolCalls?: number;
  /** 是否异常结束。 */
  failed?: boolean;
}

export interface SpeakDecision {
  /** 该不该开口。 */
  speak: boolean;
  /** 累积的可说度（0 起，触发时约等于阈值）。 */
  notability: number;
  /** 为什么（可直接给用户看，不是黑盒）。 */
  reason: string;
  /** 给模型看的现场摘要；不说话时为空串。 */
  context: string;
}

export interface SessionWatchOptions {
  now?: () => number;
  /** 触发阈值。 */
  threshold?: number;
  /** 两句话之间至少隔多久。 */
  minIntervalMs?: number;
  /** 一小时内最多说几句。 */
  maxPerHour?: number;
  /** 可说度的半衰期。 */
  halfLifeMs?: number;
}

/** 各类事件的权重。数值经手调，见下方逐条说明。 */
export const ACTIVITY_WEIGHTS = {
  /** 正常结束一轮：干活本身不值得评论，只给一点底噪（永远攒不到阈值）。 */
  turnEndOk: 0.05,
  /** 异常结束（error / abort）：最值得说，**单次就过线**。 */
  turnEndFailed: 0.55,
  /** 一轮跑了很久（超过 LONG_TURN_MS）：等得久，人也想问一句。 */
  turnEndLong: 0.45,
  /**
   * 工具调用特别多：翻了一堆东西。
   *
   * **0.42 而不是 0.35**：实测 0.35 + 0.05 底噪，经 10 秒衰减后是 0.3958，
   * 差 0.004 没过 0.4 的线——翻 15 个文件一句话不说，不合理。
   */
  toolCallBurst: 0.42,
  /** 长时间没动静后又有活动：人会「哟你回来了」。 */
  resumeAfterIdle: 0.45,
} as const;

/** 一轮超过这么久算「久」。 */
export const LONG_TURN_MS = 5 * 60_000;
/** 一轮里工具调用超过这么多次算「翻了一堆」。 */
export const TOOL_CALL_BURST = 10;
/** 多久没活动算「离开过」。 */
export const IDLE_GAP_MS = 30 * 60_000;

/**
 * 触发阈值。
 *
 * **为什么是 0.4 而不是 1.0**：1.0 时实测单次失败（0.55）、单次长任务（0.5）、
 * 「离开一小时回来」（0.45）全都攒不到线，2 小时正常干活说 0 句、崩一次也不说话——
 * 那不是「像人」，那是哑巴。0.4 让这几类**单一事件就能开口**，
 * 而正常干活（每轮 0.05）仍然要连干 8 轮才勉强到线，配合衰减基本不会开口。
 *
 * 防刷屏不靠高阈值，靠 minInterval + maxPerHour 两道闸。
 */
export const DEFAULT_THRESHOLD = 0.4;
export const DEFAULT_MIN_INTERVAL_MS = 8 * 60_000;
export const DEFAULT_MAX_PER_HOUR = 4;
export const DEFAULT_HALF_LIFE_MS = 10 * 60_000;

function clampNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * 会话观察器。
 *
 * 只做两件事：**累积可说度**、**判断该不该开口**。
 * 生成什么话不归它管（那是模型的事），它只回答「现在该不该说」。
 */
export class SessionWatcher {
  private readonly clock: () => number;
  private readonly threshold: number;
  private readonly minIntervalMs: number;
  private readonly maxPerHour: number;
  private readonly halfLifeMs: number;

  /** 当前累积的可说度。 */
  private notability = 0;
  /** 上次更新 notability 的时刻（用于按时间衰减）。 */
  private lastDecayAt: number;
  /** 上次开口的时刻。 */
  private lastSpokeAt = Number.NEGATIVE_INFINITY;
  /** 最近一小时内的开口时刻。 */
  private spokeAt: number[] = [];
  /** 上一轮开始时刻（算这一轮跑了多久）。 */
  private turnStartedAt: number | null = null;
  /** 本轮工具调用次数。 */
  private toolCallsThisTurn = 0;
  /** 上次有活动的时刻（判断「离开过」）。 */
  private lastActivityAt = Number.NEGATIVE_INFINITY;
  /** 最近若干条活动，供生成上下文。 */
  private recent: ActivityEvent[] = [];

  constructor(options: SessionWatchOptions = {}) {
    this.clock = options.now ?? (() => Date.now());
    this.threshold = clampNonNegative(options.threshold ?? DEFAULT_THRESHOLD) || DEFAULT_THRESHOLD;
    this.minIntervalMs = clampNonNegative(options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS);
    this.maxPerHour = Math.max(0, Math.floor(options.maxPerHour ?? DEFAULT_MAX_PER_HOUR));
    this.halfLifeMs = clampNonNegative(options.halfLifeMs ?? DEFAULT_HALF_LIFE_MS) || DEFAULT_HALF_LIFE_MS;
    this.lastDecayAt = this.clock();
  }

  /** 当前可说度（已按时间衰减到此刻）。 */
  get currentNotability(): number {
    this.#decay(this.clock());
    return Number(this.notability.toFixed(3));
  }

  /**
   * 记一次活动。
   *
   * 返回值是这次活动带来的权重增量，便于测试和排查「为什么说了/没说」。
   */
  record(event: ActivityEvent): number {
    this.#decay(event.at);

    let weight = 0;

    // 长时间没动静 → 又开始了：加一次「你回来了」
    if (this.lastActivityAt > Number.NEGATIVE_INFINITY && event.at - this.lastActivityAt >= IDLE_GAP_MS) {
      weight += ACTIVITY_WEIGHTS.resumeAfterIdle;
    }

    if (event.kind === 'turn-start') {
      this.turnStartedAt = event.at;
      this.toolCallsThisTurn = 0;
    } else if (event.kind === 'tool-call') {
      this.toolCallsThisTurn += 1;
      // 只在一轮里**第一次**超过阈值时加一次，不是每多调一次都加
      if (this.toolCallsThisTurn === TOOL_CALL_BURST) weight += ACTIVITY_WEIGHTS.toolCallBurst;
    } else if (event.kind === 'turn-end') {
      const duration =
        event.turnMs ??
        (this.turnStartedAt === null ? 0 : Math.max(0, event.at - this.turnStartedAt));
      if (event.failed === true) {
        weight += ACTIVITY_WEIGHTS.turnEndFailed;
      } else {
        weight += ACTIVITY_WEIGHTS.turnEndOk;
      }
      if (duration >= LONG_TURN_MS) weight += ACTIVITY_WEIGHTS.turnEndLong;
      this.turnStartedAt = null;
      this.toolCallsThisTurn = 0;
    }

    this.notability += weight;
    this.lastActivityAt = event.at;

    this.recent.push(event);    // 超过 30 条时**优先丢最旧的工具事件**，而不是一律 shift。    // 2026-12-04 实测：一轮 40 次工具调用会把开头那句用户需求挤出窗口，    // 结果吐槽上下文只剩「继续」，模型根本不知道在干什么。    // 用户原话和轮次状态要留久一点——它们是「工作内容」的唯一来源。    if (this.recent.length > 30) {      const toolIdx = this.recent.findIndex((e) => e.kind === 'tool-call');      if (toolIdx >= 0) this.recent.splice(toolIdx, 1);      else this.recent.shift();    }

    return Number(weight.toFixed(3));
  }

  /**
   * 现在该不该开口。
   *
   * 三道闸按顺序：① 可说度够 ② 过了不应期 ③ 没超小时上限。
   * **顺序是有意的**：先判断「值不值得说」，再说「现在能不能说」——
   * 反过来会让「刚好过了冷却」这种无关理由触发发言。
   */
  shouldSpeak(): SpeakDecision {
    const now = this.clock();
    this.#decay(now);

    if (this.notability < this.threshold) {
      return {
        speak: false,
        notability: Number(this.notability.toFixed(3)),
        reason: `可说度 ${this.notability.toFixed(2)} 未到阈值 ${this.threshold}`,
        context: '',
      };
    }

    const sinceLast = now - this.lastSpokeAt;
    if (sinceLast < this.minIntervalMs) {
      const waitMin = Math.ceil((this.minIntervalMs - sinceLast) / 60_000);
      return {
        speak: false,
        notability: Number(this.notability.toFixed(3)),
        reason: `还在不应期，再等 ${waitMin} 分钟`,
        context: '',
      };
    }

    this.spokeAt = this.spokeAt.filter((t) => now - t < 3_600_000);
    if (this.spokeAt.length >= this.maxPerHour) {
      return {
        speak: false,
        notability: Number(this.notability.toFixed(3)),
        reason: `一小时已说 ${this.spokeAt.length} 句，到上限 ${this.maxPerHour}`,
        context: '',
      };
    }

    const context = this.#buildContext(now);
    // 说完清零：攒的事已经说了，重新开始攒
    this.notability = 0;
    this.lastSpokeAt = now;
    this.spokeAt.push(now);

    return {
      speak: true,
      notability: 0,
      reason: `可说度过线且不在冷却/上限内`,
      context,
    };
  }

  /**
   * 看一眼现在的活动摘要，**不消耗可说度、不占发言配额**。
   *
   * 用途：用户主动问「你在干嘛 / 看得到吗」时，需要如实回答当前状态。
   * 这跟「该不该主动开口」是两件事——回答提问不该吃掉攒着的可说度，
   * 也不该占用每小时发言次数。
   */
  peekContext(): string {
    return this.#buildContext(this.clock());
  }

  /** 最近是否有活动（用于回答「你看得到吗」）。 */
  get hasActivity(): boolean {
    return this.recent.length > 0;
  }

  /** 手动重置（比如用户刚关了窗口，不想被追着说）。 */
  reset(): void {
    this.notability = 0;
    this.lastDecayAt = this.clock();
    this.recent = [];
  }

  /** 按半衰期衰减。 */
  #decay(now: number): void {
    const elapsed = now - this.lastDecayAt;
    if (elapsed <= 0) return;
    this.lastDecayAt = now;
    if (this.notability <= 0) return;
    // 半衰期衰减：n(t) = n0 * 0.5^(t/halfLife)
    this.notability *= Math.pow(0.5, elapsed / this.halfLifeMs);
    if (this.notability < 0.001) this.notability = 0;
  }

  /**
   * 把最近的活动压成一段给模型看的现场摘要。
   *
   * 2026-12-04 重写：原来这里输出「连调 N 次工具（run_code、pwsh…）」，
   * 模型就只会数次数，吐槽全是「19 次 run_code，这轮真能磨」这种机器日志。
   * 用户要的是**以工作内容或用户行为为对象**的吐槽。
   *
   * 所以现在只喂两类东西：
   *   ① 工作内容 —— 用户原话（最直接的「在做什么」信号）；
   *   ② 用户行为 —— 离开过、连着发几条、最后一句只说了「继续」。
   * 工具调用**一律不再进上下文**（不写次数、不写工具名）——那是日志，不是人话。
   * 注意：工具调用仍然参与 shouldSpeak 的可说度计算，只是不给模型看。
   */
  #buildContext(now: number): string {
    const lines: string[] = [];
    // 空档按「全部事件」算（工具活动也算动静），窗口放大避免误报。
    const recent = this.recent.slice(-40);

    // 离开过（空档）= 用户行为信号，只报最大的一个（多个会刷屏）
    let biggestGap = 0;
    for (let i = 1; i < recent.length; i += 1) {
      const gap = recent[i]!.at - recent[i - 1]!.at;
      if (gap > biggestGap) biggestGap = gap;
    }
    if (biggestGap >= IDLE_GAP_MS) {
      lines.push(`中间空了 ${Math.round(biggestGap / 60_000)} 分钟没动静`);
    }

    const userTexts: string[] = [];
    // 内容只看「非工具」事件：工具调用会刷屏，把用户原话挤出窗口。
    // （2026-12-04 实测：18 次工具调用就把开头那句需求顶出了 20 格窗口）
    const contentEvents = this.recent.filter((e) => e.kind !== 'tool-call').slice(-10);
    for (const e of contentEvents) {
      const mins = Math.max(0, Math.round((now - e.at) / 60_000));
      const when = mins === 0 ? '刚才' : `${mins} 分钟前`;
      if (e.kind === 'user-message') {
        const text = (e.detail ?? '').trim();
        if (text.length === 0) continue;
        userTexts.push(text);
        // 80 字：够模型读懂「在做什么」；40 字常被截成半句
        lines.push(`${when}：用户说「${text.slice(0, 80)}」`);
      } else if (e.kind === 'turn-end') {
        lines.push(e.failed === true ? `${when}：这轮卡住了` : `${when}：这轮做完了`);
      }
    }

    // 用户行为线索（确定性推导，不让模型自己猜）
    if (userTexts.length >= 2) {
      lines.push(`这段时间用户连着发了 ${userTexts.length} 句`);
    }
    const lastText = userTexts[userTexts.length - 1] ?? '';
    if (lastText.length > 0 && lastText.length <= 6) {
      lines.push(`最后一句只说了「${lastText}」`);
    }

    return lines.length === 0 ? '（最近没什么动静）' : lines.join('\n');
  }
}
