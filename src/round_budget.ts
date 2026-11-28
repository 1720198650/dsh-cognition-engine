/**
 * src/round_budget.ts — 每轮成本上限 + 选择性花（OPS-06 / PRISM-04）
 *
 * ## 这个模块解决什么问题
 *
 * 引擎会「额外」调模型和联网：
 * - 纠正链的反思（`purpose: 'correction'`）
 * - 纠正后自动联网（`importFromSearch`）
 *
 * 这些都不受「一轮对话」的预算约束。异常情况下（比如一次纠正触发三条链、
 * 每条链又抓五个页面）会**悄悄烧掉几十次调用**，而且没人知道。
 *
 * ## 支撑（五条，都指向「降级而不是失败」）
 *
 * **Economic Circuit Breaker**（Zenodo）：
 * > `**Economic Circuit Breaker: Graceful Cost-Driven Degradation for Multi-Agent AI Systems**`
 * >
 * > `the highest-volume consumer of EXPLORATORY operations is the **first workload to yield
 * > budget to critical operations**`
 *
 * **降级不是失败，是按优先级让低价值的先退。**
 *
 * **OrcaRouter**（项目，给出「用分」的依据）：
 * > `cap_cost 防火牆裁決是一個**每執行的花費斷路器**`
 * >
 * > `cap_cost_cents ... 將一個金鑰上的任何執行的累計花費設上限為 $5.00`
 * > `cap_cost_cents 為 500（**分**）`
 *
 * **verdity `budget_enforcer`**（项目）：
 * > `when spend crosses thresholds, the orchestrator **degrades rather than errors or
 * > overspends**`
 *
 * **tardigrade-ai**（项目）：
 * > `Collect **partial results** instead of crashing`
 *
 * **SK-QUAL-013**（项目）：
 * > `**Capacity-honest budget stop: a rate-limit breaker wall pauses the run**, it never
 * > scores `no_sql``
 *
 * **「诚实地说我停了」**——不是假装「没有答案」。
 *
 * ## 为什么金额用「分」（整数）
 *
 * OrcaRouter 用 `cap_cost_cents = 500` 表示 $5.00。**整数分**避免浮点累加误差
 * （0.1 + 0.2 ≠ 0.3 这种）。
 *
 * ## ⚠️ 我们**不算真实金额**
 *
 * `usage.jsonl` 只记 `promptChars` / `outputChars`，**没有 token 数，更没有单价**。
 * 不知道单价就不编——所以：
 * - 主限额是 **调用次数** 和 **字符数**
 * - `cents` 字段保留结构，单价没配就是 `0`（不是「免费」，是「不知道」）
 */

/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

/** 金额：分（整数）。 */
export type Cents = number;

/** 一轮里额外花掉的东西。 */
export interface RoundSpend {
  /** 这一轮的序号（引擎自己的计数器） */
  turn: number;
  /** 额外调用次数（反思 + 联网） */
  calls: number;
  /** 累计字符数（prompt + output） */
  chars: number;
  /** 估算金额（分）。**没配单价就是 0，不代表免费** */
  cents: Cents;
}

/** 每轮限额。 */
export interface RoundBudgetConfig {
  /**
   * 每轮最多几次额外调用。
   *
   * **默认 3**：OP 里写的是「起始 3~5 倍正常轮次」。
   * 正常轮次通常是 1 次额外调用（一次反思或一次联网），所以 3 是下限档。
   */
  maxCalls: number;
  /** 每轮最多多少字符（prompt + output）。默认 20000。 */
  maxChars: number;
  /** 每轮金额上限（分）。不配就不限金额。 */
  maxCents?: Cents;
}

/** 判定结果。 */
export type RoundVerdict =
  /** 允许花 */
  | { action: 'allow'; remainingCalls: number }
  /** 降级：只做低成本的（比如只反思不联网），**不失败** */
  | { action: 'degrade'; reason: string; remainingCalls: number }
  /** 暂停：本轮不再花，**不失败** */
  | { action: 'pause'; reason: string };

/** 默认限额。 */
export const DEFAULT_ROUND_BUDGET: RoundBudgetConfig = {
  maxCalls: 3,
  maxChars: 20_000,
};

/** 降级阈值：用掉 70% 名额时开始降级（还能做低成本的）。 */
export const DEGRADE_RATIO = 0.7;

/* ------------------------------------------------------------------ *
 * 选择性地花（PRISM-04）
 * ------------------------------------------------------------------ */

/**
 * 决策边界窄带宽度（PRISM 的 `slow margin δ`）。
 *
 * **依据 PRISM Table 9**（`docs/evidence-prism.md`）：
 *
 * | δ | F1 | Tokens |
 * |---|---|---|
 * | 0（纯快） | 83.09% | 510 |
 * | **0.10** | **88.15%** | **541（+6%）** |
 * | 0.15 | 85.x | 更多 |
 *
 * **只在边界附近多花，token 只 +6%，F1 +5。** δ=0.15 就开始收益递减。
 *
 * **⚠️ PRISM 的主线公式 `p_accept ≥ C_FA/(C_FA + p_need·C_FN)` 我们不用**——
 * 论文自己的 Table 2 说 `Fixed threshold dominates when p_need is uncalibrated`，
 * 我们没做概率校准（`docs/evidence-prism.md` 的结论）。
 */
export const SLOW_MARGIN_DELTA = 0.1;

/**
 * 这个判断点是不是「离决策边界够近」，值得多花一次慢推理。
 *
 * @param margin 距决策边界的距离（0 = 正好在边界上，1 = 离得很远）。
 *               **调用方负责算这个数**——本模块不猜。
 * @param delta 窄带宽度，默认 {@link SLOW_MARGIN_DELTA}
 */
export function nearDecisionBoundary(margin: number, delta = SLOW_MARGIN_DELTA): boolean {
  if (!Number.isFinite(margin)) return false;
  return margin <= delta;
}

/* ------------------------------------------------------------------ *
 * 预算判定
 * ------------------------------------------------------------------ */

/** 把分格式化成「¥x.xx」（给日志和面板看）。 */
export function formatCents(cents: Cents): string {
  const safe = Number.isFinite(cents) ? Math.max(0, Math.round(cents)) : 0;
  return `¥${(safe / 100).toFixed(2)}`;
}

/**
 * 判断这一轮还能不能再花。
 *
 * **三档，全都不抛错**（依据 SK-QUAL-013：`pauses the run, it never scores no_sql`）：
 *
 * - `allow`：还没到 70%
 * - `degrade`：到 70% 了，**只做低成本的**（比如只反思不联网）
 * - `pause`：到 100% 了，**本轮不再花**，但不失败
 *
 * @param spend 已经花掉的
 * @param config 限额
 */
export function judgeRoundBudget(spend: RoundSpend, config: RoundBudgetConfig = DEFAULT_ROUND_BUDGET): RoundVerdict {
  const maxCalls = Math.max(1, config.maxCalls);
  const maxChars = Math.max(1, config.maxChars);
  const remainingCalls = Math.max(0, maxCalls - spend.calls);

  // 先判「满了就暂停」
  if (spend.calls >= maxCalls) {
    return {
      action: 'pause',
      reason: `本轮额外调用已到上限（${spend.calls}/${maxCalls} 次）——本轮不再花，但不影响正常对话`,
    };
  }
  if (spend.chars >= maxChars) {
    return {
      action: 'pause',
      reason: `本轮字符已到上限（${spend.chars}/${maxChars}）——本轮不再花`,
    };
  }
  if (config.maxCents !== undefined && spend.cents >= config.maxCents) {
    return {
      action: 'pause',
      reason: `本轮花费已到上限（${formatCents(spend.cents)}/${formatCents(config.maxCents)}）——本轮不再花`,
    };
  }

  // 再判「过半就降级」
  const callRatio = spend.calls / maxCalls;
  const charRatio = spend.chars / maxChars;
  const centsRatio = config.maxCents === undefined ? 0 : spend.cents / Math.max(1, config.maxCents);
  const worst = Math.max(callRatio, charRatio, centsRatio);

  if (worst >= DEGRADE_RATIO) {
    return {
      action: 'degrade',
      remainingCalls,
      reason: `本轮已用掉 ${(worst * 100).toFixed(0)}% 预算——只做低成本的，跳过可选的`,
    };
  }

  return { action: 'allow', remainingCalls };
}

/**
 * 累计一次花费，返回新的 spend。
 *
 * **不改入参**（`RoundSpend` 是不可变的），返回新对象。
 */
export function addSpend(
  spend: RoundSpend,
  delta: { calls?: number; chars?: number; cents?: Cents },
): RoundSpend {
  return {
    turn: spend.turn,
    calls: spend.calls + (delta.calls ?? 0),
    chars: spend.chars + (delta.chars ?? 0),
    cents: spend.cents + (delta.cents ?? 0),
  };
}

/** 空的一轮。 */
export function emptySpend(turn: number): RoundSpend {
  return { turn, calls: 0, chars: 0, cents: 0 };
}

/** 给日志/面板看的摘要。 */
export function describeSpend(spend: RoundSpend, config: RoundBudgetConfig = DEFAULT_ROUND_BUDGET): string {
  const parts = [`调用 ${spend.calls}/${config.maxCalls}`, `字符 ${spend.chars}/${config.maxChars}`];
  if (config.maxCents !== undefined) {
    parts.push(`花费 ${formatCents(spend.cents)}/${formatCents(config.maxCents)}`);
  }
  return parts.join(' · ');
}
