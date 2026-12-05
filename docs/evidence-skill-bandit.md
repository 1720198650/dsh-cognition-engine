# LRN-12a + MAGE-03 的支撑：技能层 + Thompson bandit

> 用户要求：做 LRN-12a + MAGE-03，记得查项目、论文支撑。
> 查下来找到 **4 个来源**，其中 **1 个成熟项目**（bayesian-cortex）给了工程验证，
> 另外 1 个发现：**MAGE 已被 NeurIPS 2026 接收**，官方代码库存在。

---

# 一、Voyager（arXiv:2305.16291）—— LRN-12a 的原始依据

## 三大组件（原文）

> Voyager consists of three key components:
> 1) **an automatic curriculum** that maximizes exploration,
> 2) **an ever-growing skill library of executable code** for storing and retrieving
>    complex behaviors, and
> 3) **a new iterative prompting mechanism** that incorporates environment feedback,
>    execution errors, and self-verification for program improvement.

## 技能的性质（原文）

> The skills developed by Voyager are **temporally extended, interpretable, and
> compositional**, which **compounds the agent's abilities rapidly** and
> **alleviates catastrophic forgetting**.

## 效果（原文数字）

> It obtains **3.3x more unique items**, travels **2.3x longer distances**, and unlocks
> key tech tree milestones up to **15.3x faster** than prior SOTA.
> Voyager is able to **utilize the learned skill library in a new Minecraft world**
> to solve novel tasks from scratch.

## ⚠️ 我们和 Voyager 的三处关键差异（不能装作一样）

| 项 | Voyager | 我们 |
|---|---|---|
| 技能形态 | **可执行代码**（JS 函数） | **自然语言步骤** |
| 验证通道 | **执行错误**（三大组件之一） | **没有**；只能靠用户认可/纠正推断 |
| 运行环境 | Minecraft（可反复试错） | 真实工作（发版/写文档，不能乱试） |

**后果**：
1. 我们不能「执行技能」，只能把步骤注入给模型让它照着做
2. 学不到「第 3 步失败了」这种细粒度反馈，只有「整体行/不行」
3. 试错成本高，所以技能的可靠性门槛要比 Voyager 更高

**这条差异必须写在代码注释里**（skill.ts 文件头写了），
否则以后有人会以为我们的技能和 Voyager 一样能自验证。

---

# 二、MAGE（arXiv:2605.10064，**NeurIPS 2026**）—— MAGE-03 的依据

## 架构位置（原文）

> During evolution, the graph, a **task-level search bandit**, and a
> **skill-level routing bandit** are updated from the same reward stream,
> while the learner's backbone remains unchanged.

## 零 LLM 调用（附录 G，原文）

> `No language model is involved in the round-robin selector, the mastery ratchet,
> **the two bandits**, the embedding retrieval, or the topological frontier computation.`

**这条是我们的关键支撑**：bandit 是纯程序操作 → 符合零依赖约束。

## 超参（附录 D，原文表格）

| 参数 | 值 |
|---|---|
| `Skill growth cap` | **30** |
| `Principles per skill cap` | **12** |
| `Search-bandit warm-up pulls per arm` | 20 |
| Per-iter delta-guard δ | 0.03 |
| Catastrophic-rollback threshold | 0.05 |

**我们采用了前两个**（`MAX_SKILLS = 30`、`SKILL_STEPS_CAP = 12`）。
**warm-up 用 3 不是 20**——MAGE 跑 20 轮迭代，我们的技能使用频率低得多，
20 次 warm-up 意味着半年内都进不了正常比较。这是 E3 的调整，不是论文值。

## 官方代码库

`https://github.com/RuiyiYang01/mage-alg`（已被 NeurIPS 2026 接收）。
这是「论文数字可查」的额外保障。

---

# 三、bayesian-cortex（成熟项目，PyPI）—— Thompson 做 skill routing 的工程验证

> `Thompson sampling/UCB routes incoming tasks to the **best sub-candidate/skill
> candidate** and automatically applies execution feedback.`
>
> `For each candidate candidate, **sample a success probability**`
>
> `To witness **Thompson Sampling adapt to drifting API failure rates** in real time,
> run the built-in simulation script`
>
> 数据结构：`Beta(α, β)`

**这是「Beta 先验 + 成功/失败计数」这套做法的工程验证**——
不是论文里的单次实验，是一个真在用的库。

---

# 四、Subgoal-aware（arXiv:2610.31307）—— 步骤粒度

> `Single-step actions are often too fine-grained to carry meaningful semantics, since
> the success of an individual action does not necessarily imply progress towards the
> overall goal. In contrast, whole trajectories are often too coarse-grained and
> difficult to reuse across different tasks.`
>
> `We define a subgoal as **consecutive actions sharing a single intent**`

**用途**：技能步骤的粒度参考——一步应该是「一个意图」，不是「一个动作」。

---

# 五、实现：两个文件

## `src/bandit.ts`（MAGE-03）

纯数学，零依赖：
- `sampleGamma()`：Marsaglia–Tsang 法
- `sampleBeta()`：两个 Gamma 之比
- `selectArm()`：warm-up 优先 + Thompson 采样
- `updateArm()`：共轭更新（成功 α+1 / 失败 β+1 / 中性只加 pulls）
- `posteriorSpread()`：后验均值与标准差（判断「测够了没有」）

**为什么用 Thompson 而不是「按成功率排」**：
按点估计排会**锁死在早期运气好的那个**——一个技能 2/2 成功（100%），
另一个 8/10（80%），永远选前者，永远发现不了后者更好。这是多臂老虎机的经典困境。
Thompson 用后验采样，**探索自动发生，不需要调 ε**。

## `src/skill.ts`（LRN-12a）

- `Skill` 结构：name / trigger / steps / doneWhen / ruleIds + bandit 字段
- `SkillStore`：CRUD + 匹配 + pick + recordOutcome + proposeFromTraces
- `matchScore()`：任务与技能的相关性
- `render()`：渲染成可注入段落

**三条设计约束**（写在文件头）：
1. 技能不进记忆库（流程不是事实）
2. 技能可关联准则，但不替代准则（准则是约束，技能是做法）
3. 选择走 Thompson bandit，不按点估计排

---

# 六、实测：bandit 数学全部验证通过

| 检验 | 结果 |
|---|---|
| `Gamma(shape,1)` 均值 ≈ shape | 1.004 / 1.995 / 4.992 ✅ |
| `Beta(a,b)` 均值 ≈ a/(a+b) | 误差 < 0.001 ✅ |
| 样本全在 [0,1] | 5000 样本 0 越界 ✅ |
| Warm-up 优先没试过的臂 | 「新技能」胜出 ✅ |
| 过了 warm-up 按采样选 | A（均值 0.9）**1000/1000** 胜出 ✅ |
| **Explore 机制** | 均值相同（0.667）时，样本少的臂胜率 **55.2%** ✅ |
| 共轭更新 | α/β/pulls 正确 ✅ |
| 后验宽度随样本减少 | sd 0.2236 → 0.1043 → 0.0493 ✅ |

**第 6 条最有价值**：它证明「样本少 → 分布宽 → 更容易被采到高分」这个机制真的在工作。
这就是 Thompson 比「按成功率排」强的地方。

## 实测撞到并修掉的 bug：匹配算法

第一版用 `queryCoverage`（命中词数 / 任务词数）：

```
任务「这次要发版了，帮我走一遍流程」（8+ 个词）
trigger「发版 发布 publish npm 上线」（5 个词）
只命中「发版」→ 覆盖率 0.125 → **低于阈值 0.3 → 匹配失败**
```

**但「发版」一个词就足以判断相关性。比率算法把短任务稀释了。**

改成：**分母用 `min(3, trigger 词数)`，命中 3 个词就算完全匹配**。

修完实测：
```
「这次要发版了」        → 发版流程 0.33 ✓
「npm 发布前要做什么」   → 发版流程 0.67 ✓
「照片整理成相片素材」   → 照片文档整理 1.00 ✓
「帮我把这个函数改名」   → 无匹配 ✓
「今天天气不错」         → 无匹配 ✓
「发改版」              → 0.00 ✓（字面相近但不误匹配）
```

---

# 七、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 技能库能让能力复利、缓解遗忘 | **E1** | Voyager 3.3x / 15.3x |
| 技能可迁移到新环境 | **E1** | Voyager：`in a new Minecraft world` |
| bandit 可纯代码实现，不调 LLM | **E1** | MAGE 附录 G 明确列举 |
| Thompson 优于点估计（探索自动） | **E1** | 多臂老虎机理论 + bayesian-cortex 实践 |
| 技能总数上限 30、步骤上限 12 | **E1（MAGE 的值）** | MAGE 附录 D |
| 我们的技能达到 Voyager 的自验证水平 | **❌ 没达到** | 没有可执行代码，没有执行错误通道 |
| warm-up 取 3 | **E3** | 我们的使用频率远低于 MAGE 的 20 轮迭代 |
| 匹配用命中数归一而非覆盖率 | **A（实测修正）** | 覆盖率算法在短任务上实测失败 |
| 子步骤粒度 = 一个意图 | **E1** | 2610.31307 |
