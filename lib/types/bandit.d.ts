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
export declare function sampleGamma(shape: number, rng?: Rng): number;
/**
 * 采一个 Beta(alpha, beta) 样本。
 *
 * alpha / beta 都 ≥ 1 时等价于 Gamma(a)/(Gamma(a)+Gamma(b))。
 */
export declare function sampleBeta(alpha: number, beta: number, rng?: Rng): number;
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
export declare const DEFAULT_WARMUP_PULLS = 3;
/** 选择结果，带解释（面板/调试要看「凭什么选它」）。 */
export interface SkillSelection {
    /** 选中的 id；候选为空时 undefined。 */
    chosen?: string;
    /** 每个候选的采样分与是否处于 warm-up。 */
    samples: Array<{
        id: string;
        sampled: number;
        mean: number;
        pulls: number;
        warmup: boolean;
    }>;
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
export declare function selectArm(arms: readonly BanditArm[], options?: {
    rng?: Rng;
    warmup?: number;
}): SkillSelection;
/** Beta 分布均值 = α/(α+β)。 */
export declare function meanOf(arm: BanditArm): number;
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
export declare function updateArm(arm: BanditArm, outcome: 'success' | 'failure' | 'neutral'): BanditArm;
/**
 * 后验的可信区间宽度（用均值 ± 1 标准差的近似）。
 *
 * 用来判断「这个技能到底靠不靠谱」：
 * Beta(a,b) 的标准差 = sqrt(ab / ((a+b)^2 (a+b+1)))。宽度大 = 还没测够。
 */
export declare function posteriorSpread(arm: BanditArm): {
    mean: number;
    sd: number;
    low: number;
    high: number;
};
