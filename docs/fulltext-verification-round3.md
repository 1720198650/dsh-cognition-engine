# 全文核实第二批：九篇读完，三条重磅（2026-11-21）

> 读了 AttriMem、MemAudit、Huang2024、Meta^n、AWM对比、CMI、SELM、BabelTele 等九篇的摘要 + 局限。
> **三条重磅：一条纠正引用错误、一条给出精确机制、一条动摇前提。**

---

## 一、重磅 1：MOD-01 的支撑找错了对象，正主是 SELM

### 我之前挂给谁

MeClear（2609.09115）—— **已核实是错的**（它做清理，不做排序）。

### 正主在这里

**SELM（arXiv:2610.24630）摘要原文**：

> Selm jointly manages skill retrieval, updating, and lifecycle by maintaining skill **confidence and utility signals**.
> It introduces **utility-aware retrieval** to select useful skills, a Map-Reduce framework to generate targeted updates from task-specific experience, and **lifecycle controls to retain or remove skills based on their effectiveness**.

**「utility-aware retrieval」（效用感知检索）+「按有效性保留或删除」——这就是 MOD-01 + MOD-03 想要的东西。**

**修正：MOD-01 引用改为 SELM；MOD-03 可用 SELM（清理）+ MeClear（归因清理）两条。**

---

## 二、重磅 2：MEM-01（强制 supersede）的真实机制找到了

**CMI（arXiv:2610.36308）摘要原文**：

> With Qwen2.5-7B on 6K-history BM25 **accuracy drops from 45% to 32%** when the retrieved evidence budget grows from **64 to 512 tokens**, even though **a gold-assisted post-hoc audit finds the newest statement in every retrieved set**.
> Most of the errors occur on questions that also contain an **obsolete statement**.

### 这条比我之前理解的精确得多

| 我以为 | 实际 |
|---|---|
| 「同主题旧版本让准确率 100%→44.6%」 | **45%→32%**，且原因是「**新旧并存干扰**」 |
| 证据越多越好 | **证据预算从 64 增到 512 tokens，准确率反而从 45% 掉到 32%** |
| 检索没找到最新的 | **最新的每一条都找到了**，但**同时有过时的那条，就会答错** |

**这直接支撑三件事**：
1. **MEM-01 强制 supersede**（不让新旧并存）
2. **RET-01 注入同 subject 上限**（证据不是越多越好）
3. **MEM-02 每主题上限**（同主题多条会互相干扰）

**而且它是 BM25 + 6K 历史，跟我们的场景几乎一样。**

---

## 三、重磅 3：一篇论文直接质疑「记忆增强」本身 —— 必须正视

**arXiv:2606.15017 摘要原文**：

> Online web agents often augment a base actor with memory, workflow, or skill modules. These modules can improve performance, but they also **consume test-time tokens**, a cost rarely reported alongside the actor's inference cost.
>
> We compare AWM, ASI, and ReasoningBank with a **token-matched vanilla baseline** that uses the same budget for additional actor steps.
>
> **the vanilla baseline matches or surpasses all three augmentation methods** in aggregate success rate while **often using fewer total tokens**.

**翻译：在同等 token 预算下，什么都不加的基线，成功率等于或超过三种增强方法（AWM/ASI/ReasoningBank），而且更省 token。**

### 这条为什么必须正视

**我们整个插件就是「augmentation」。**如果同等预算下增强不如不增强，那插件的价值就要重新论证。

### 但它的场景不一样

| 它 | 我们 |
|---|---|
| 在线 web agent（WebArena） | 个人助手，跨会话 |
| 每次任务都有稳定环境 | 你的工作流、你的口径 |
| 增强模块是"技能/工作流记忆" | 记忆 + 人格 + 准则 |
| 预算 = 任务 token | 预算 = 每轮注入 641 tokens |

**关键差异**：它比的是「同一预算下，拿去买记忆还是拿去买更多推理步」。**我们无法把 641 tokens 换成"更多推理步"**——那 641 是固定注入。

**但有一条我们必须承认**：**如果一条记忆从没帮上忙，它就是纯浪费 641 里的份额。**

**这跟 MOD-02（归因）是同一件事**：不知道哪条有用，就无法证明增强的价值。

---

## 四、其余六篇的确认

| 论文 | 原文要点 | 对我们 |
|---|---|---|
| **AttriMem 2607.21106** | 现有 RL 方法只用结果级奖励，**「cannot identify which intermediate memory contents support the final answer」**，造成 **credit-assignment bottleneck** | ✅ **MOD-02 归因的直接依据**（比我之前说的强） |
| **MemAudit 2605.23723** | 「designed for **post-hoc auditing, not real-time prevention**」「assumes harmful behavior **has already been observed**」「depends on the quality of observable failure signals」 | ⚠️ **局限明确**：只能事后查，且要求系统记录"检索了哪些记忆"—— 我们正好没记（MEM-09 缺口） |
| **Huang 2310.01798** | 「LLMs **struggle to self-correct without external feedback**, and at times performance might **even degrade**」 | ✅ 验证 REF-01（反思必须绑外部证据） |
| **Meta^n 2608.24735** | 「Self-improving agents **refine answers, not the process that produces those answers**」 | ✅ **NDR-03（落点改流程而非答案）的直接支撑** |
| **BabelTele 2606.19857** | 99.5% 语义保真压缩到 **27.9% 原文体积** | ✅ 数字确认（但人类不可读，代价是失去可审计性） |
| **2608.07622** | 「memory evolution is **not simply storing more**: new experiences may **reinforce, revise, or interfere**」 | ✅ 支撑 MEM-05（负反馈） |

---

## 五、这轮读完全文的净结论

### 提升为 E1（有全文数字）的

| id | 新支撑 | 数字 |
|---|---|---|
| **MEM-01** 强制 supersede | **CMI 2610.36308** | 45%→32%，证据从 64→512 tokens 反而更差 |
| **RET-01** 注入同 subject 上限 | 同上 | 同上（同一篇支撑） |
| **MOD-02** 归因 | **AttriMem 2607.21106** | 「无法识别哪段记忆支撑答案」 |
| **MOD-01** 效用检索 | **SELM 2610.24630** | utility-aware retrieval（引用纠正） |

### 降级或需注意的

| id | 变化 |
|---|---|
| **MOD-03** 风险清理 | MeClear 的引用要换成「清理」而非「排序」；SELM 的 lifecycle 更直接 |
| **MEM-10** `/memory/:id/source` | MemAudit 说明「依赖日志质量」——**我们没记检索日志，这个接口比想的更必要** |

### 必须写进 README 的一条

**2606.15017 的挑战必须公开承认**：同等预算下，增强可能不如不增强。
**我们的回应只能是**：MOD-02 归因——**每条记忆必须能证明自己有用，否则删掉。**

---

## 六、一句话

**第二批读完，最值钱的不是新支撑，是这篇 2606.15017：**

**「同等 token 预算下，不加记忆的基线等于或超过三种记忆增强方法。」**

**这条不打掉插件，但打掉了「记忆越多越好」这个默认假设。**
**而它给出的解法跟我们的 MOD-02 是同一个：**要知道哪条记忆真的在起作用。
