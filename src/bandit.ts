/**
 * src/bandit.ts — Thompson sampling（MAGE-03）
 *
 * ## 为什么需要
 *
 * 技能库建起来之后，一个问题：**同类任务有好几个技能都能用，选哪个？**
 *
 * 最简单的做法是「按成功次数排」——但这会**锁死在早期运气好的那个**：
 * 一个技能前两次恰好成功（2/2），另一个十次里成功八次（8/10），
 * 按比例前者 100% 后者 80%，于是永远选前者，永远发现不了后者更好。
 * 这就是多臂老虎机的经典 **explore-exploit 困境**。
 *
 * **Thompson sampling** 的解法：不按点估计选，而是按**后验分布采样**再选。
 * 样本少的选择分布宽（可能采到高分，于是被探索），样本多的分布窄
 * （分数稳定在真实水平附近）。**探索是自动发生的，不需要额外调参数。**
 *
 * ## 依据
 *
 * **MAGE（arXiv:2605.10064，NeurIPS 2026）**：
 * `a skill-level routing bandit selects inference-time strategies`，
 * 且附录 G 明确：
 * `No language model is involved in the round-robin selector, the mastery ratchet,
 * the two bandits, the embedding retrieval, or the topological frontier computation.`
 * ——**bandit 是纯程序操作，不调 LLM**。这跟我们的零依赖约束完全一致。
 *
 * **Voyager（arXiv:2305.16291）**：技能库的价值是
 * `temporally extended, interpretable, and compositional`，
 * 效果 `3.3x more unique items ... unlocks key tech tree milestones up to 15.3x faster`。
 * 但它存的是**可执行代码**，我们只能存自然语言步骤——见 skill.ts 的差异说明。
 *
 * **bayesian-cortex**（成熟项目，PyPI）：用 `Beta(α, β)` 做 skill routing，
 * `For each candidate candidate, sample a success probability`，
 * 并演示了 `Thompson Sampling adapt to drifting API failure rates in real time`。
 * 这是「Beta 先验 + 成功/失败计数」这套做法的工程验证。
 *
 * ## 算法选择
 *
 * Beta 分布 = 两个 Gamma 分布之比。Gamma 采样用 **Marsaglia–Tsang**（2000），
 * 这是标准方法，纯算术实现，不引任何库。
 *
 * α、β 都 ≥ 1（因为我们用 `成功+1 / 失败+1` 的均匀先验），
 * 正好落在 Marsaglia–Tsang 的主分支（shape ≥ 1）里，不需要 boost 分支的复杂处理——
 * 但保险起见还是实现了 boost 分支，免得以后有人传 α<1。
 */

/** 可注入的随机源：测试要用确定序列，生产用 Math.random。 */
export type Rng = () => number;

/**
 * Marsaglia–Tsang 法采一个 Gamma(shape, 1) 样本。
 *
 * @param shape 形状参数（> 0）
 * @param rng 0..1 的随机源
 */
export function sampleGamma(shape: number, rng: Rng = Math.random): number {
  if (!Number.isFinite(shape) || shape <= 0) return 0;

  // shape < 1：用 boost 关系 G(a) = G(a+1) · U^(1/a)
  if (shape < 1) {
    const u = Math.max(Number.EPSILON, rng());
    return sampleGamma(shape + 1, rng) * Math.pow(u, 1 / shape);
  }

  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  // 上限防止 rng 退化（返回恒定值）时死循环
  for (let guard = 0; guard < 1000; guard += 1) {
    let x: number;
    let v: number;
    do {
      // 标准正态（Box–Muller）
      const u1 = Math.max(Number.EPSILON, rng());
      const u2 = rng();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    // 快速接受
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    // 慢速接受
    if (Math.log(Math.max(Number.EPSILON, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
  // 兜底：返回均值（几乎走不到）
  return shape;
}

/**
 * 采一个 Beta(alpha, beta) 样本。
 *
 * alpha / beta 都 ≥ 1 时等价于 Gamma(a)/(Gamma(a)+Gamma(b))。
 */
export function sampleBeta(alpha: number, beta: number, rng: Rng = Math.random): number {
  const a = Number.isFinite(alpha) && alpha > 0 ? alpha : 1;
  const b = Number.isFinite(beta) && beta > 0 ? beta : 1;
  const x = sampleGamma(a, rng);
  const y = sampleGamma(b, rng);
  const sum = x + y;
  if (!Number.isFinite(sum) || sum <= 0) return a / (a + b);
  return x / sum;
}

/** 一个可被 bandit 选择的「臂」。 */
export interface BanditArm {
  /** 唯一标识（技能 id）。 */
  id: string;
  /** Beta 分布 α = 成功次数 + 先验。 */
  alpha: number;
  /** Beta 分布 β = 失败次数 + 先验。 */
  beta: number;
  /** 已被拉取多少次（warm-up 判定用）。 */
  pulls: number;
}

/**
 * 每个臂至少要拉多少次才允许进入正常比较。
 *
 * **这是 MAGE 论文附录 D 的取值**：`Search-bandit warm-up pulls per arm = 20`。
 * 为什么需要：样本太少时后验分布太宽，一次幸运的成功就可能让某个臂
 * 在几十轮里都被压着——它不是更好，只是运气好。
 *
 * **注意**：MAGE 用 20 是因为它在 9 个 benchmark 上跑 10~20 轮迭代。
 * 我们的使用频率低得多（技能被选中的次数），20 可能太多。
 * 所以做成可配置，默认取 **3**（E3：我们的判断，不是论文数）。
 */
export const DEFAULT_WARMUP_PULLS = 3;

/** 选择结果，带解释（面板/调试要看「凭什么选它」）。 */
export interface SkillSelection {
  /** 选中的 id；候选为空时 undefined。 */
  chosen?: string;
  /** 每个候选的采样分与是否处于 warm-up。 */
  samples: Array<{ id: string; sampled: number; mean: number; pulls: number; warmup: boolean }>;
  /** 为什么选它（一句话，给人和日志看）。 */
  reason: string;
}

/**
 * 用 Thompson sampling 从候选里选一个。
 *
 * ## 三条规则（顺序很重要）
 *
 * 1. **Warm-up 优先**：pulls < warmup 的臂先按 pulls 升序补齐。
 *    依据 MAGE 的 `warm-up pulls per arm`——没试过的先试，不能一上来就按均值排。
 * 2. **同处 warm-up 时按均值排**（而不是采样）：warm-up 阶段要的是覆盖，不是赌。
 * 3. **都过了 warm-up 才采样**：`p ~ Beta(α, β)`，选最大的。
 *
 * @param arms 候选臂（调用方负责先按任务相关性过滤）
 * @param options.rng 随机源（测试注入）
 * @param options.warmup 每个臂的 warm-up 次数
 */
export function selectArm(
  arms: readonly BanditArm[],
  options: { rng?: Rng; warmup?: number } = {},
): SkillSelection {
  const rng = options.rng ?? Math.random;
  const warmup = Math.max(0, Math.trunc(options.warmup ?? DEFAULT_WARMUP_PULLS));

  if (arms.length === 0) return { samples: [], reason: '没有候选技能' };

  const underWarm = arms.filter((a) => a.pulls < warmup);
  if (underWarm.length > 0) {
    // 按 pulls 升序（最没试过的先），同 pulls 时按均值降序（先试看起来靠谱的）
    const sorted = [...underWarm].sort((a, b) => {
      if (a.pulls !== b.pulls) return a.pulls - b.pulls;
      return meanOf(b) - meanOf(a);
    });
    const chosen = sorted[0]!;
    return {
      chosen: chosen.id,
      samples: arms.map((a) => ({
        id: a.id,
        sampled: meanOf(a),
        mean: meanOf(a),
        pulls: a.pulls,
        warmup: a.pulls < warmup,
      })),
      reason:
        `「${chosen.id}」还只被用过 ${chosen.pulls} 次（低于 warm-up 门槛 ${warmup}）——` +
        '先补齐探索，不按均值赌',
    };
  }

  const samples = arms.map((a) => ({
    id: a.id,
    sampled: sampleBeta(a.alpha, a.beta, rng),
    mean: meanOf(a),
    pulls: a.pulls,
    warmup: false,
  }));
  let best = samples[0]!;
  for (const s of samples) if (s.sampled > best.sampled) best = s;
  return {
    chosen: best.id,
    samples,
    reason:
      `Thompson 采样：选中「${best.id}」（采样 ${best.sampled.toFixed(3)}，` +
      `历史均值 ${best.mean.toFixed(3)}，已用 ${best.pulls} 次）`,
  };
}

/** Beta 分布均值 = α/(α+β)。 */
export function meanOf(arm: BanditArm): number {
  const a = Number.isFinite(arm.alpha) && arm.alpha > 0 ? arm.alpha : 1;
  const b = Number.isFinite(arm.beta) && arm.beta > 0 ? arm.beta : 1;
  return a / (a + b);
}

/**
 * 记一次结果，更新后验。
 *
 * - 成功：α += 1
 * - 失败：β += 1
 * - 中性（用了但不知道好不好）：只加 pulls，不动 α/β
 *
 * **为什么不给成功更高权重**：Beta 后验的共轭更新就是 +1，
 * 加权需要引入额外参数，而我们没有校准依据。简单更新反而更稳。
 */
export function updateArm(arm: BanditArm, outcome: 'success' | 'failure' | 'neutral'): BanditArm {
  return {
    id: arm.id,
    alpha: arm.alpha + (outcome === 'success' ? 1 : 0),
    beta: arm.beta + (outcome === 'failure' ? 1 : 0),
    pulls: arm.pulls + 1,
  };
}

/**
 * 后验的可信区间宽度（用均值 ± 1 标准差的近似）。
 *
 * 用来判断「这个技能到底靠不靠谱」：
 * Beta(a,b) 的标准差 = sqrt(ab / ((a+b)^2 (a+b+1)))。宽度大 = 还没测够。
 */
export function posteriorSpread(arm: BanditArm): { mean: number; sd: number; low: number; high: number } {
  const a = Number.isFinite(arm.alpha) && arm.alpha > 0 ? arm.alpha : 1;
  const b = Number.isFinite(arm.beta) && arm.beta > 0 ? arm.beta : 1;
  const n = a + b;
  const mean = a / n;
  const sd = Math.sqrt((a * b) / (n * n * (n + 1)));
  return {
    mean,
    sd,
    low: Math.max(0, mean - sd),
    high: Math.min(1, mean + sd),
  };
}
