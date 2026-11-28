# MAGE 深度研究（arXiv:2605.10064）

> 《MAGE: Multi-Agent Self-Evolution with Co-Evolutionary Knowledge Graphs》
> Ruiyi Yang 等（UNSW / MBZUAI），2026-10。
>
> **结论先说**：这篇跟我们的处境**完全一致**（冻结骨干 + 外部知识载体）。
> 但它最有价值的东西不是那套四子图，而是它指出的**一个结构性条件**——
> `bounded coverage gap`。对照我们的实测：**我们的覆盖差距是死锁的，4/10 条准则从未被注入过。**

---

# 一、论文做了什么

## 核心：把自我知识外化成知识图

```
EvoKG（四子图）
  G_cap   能力（capability）
  G_task  任务（task）
  G_exp   经验（experience）  ← 关键
  G_env   环境（environment）
```

**经验子图存两种互补记忆**：
- **failure memories**：强 guidance tier 写的失败纠正
- **success memories**：从冻结执行层**自己的正确推理轨迹**采集

`correct answers become future demonstrations, failures become future corrections`

## 三个状态变量共演化（同一奖励流）

1. **graph** 累积结构化经验
2. **task-level search bandit** 学检索策略
3. **skill-level routing bandit** 选推理时策略

**骨干全程冻结**——和我们的处境一样。

## 成功记忆节点的结构（附录 F）

一条 success memory 存**四个 payload 字段**：

| 字段 | 内容 |
|---|---|
| 原问题 | **逐字**（verbatim question） |
| 推理轨迹 | 冻结 learner 的原始 CoT，**有字符上限** |
| 正确答案 | 字符串 |
| **子步骤分解** | `(skill_name, step_output)` 元组，多步任务才有 |

论文原话：
> `The decomposition field is the channel that lets a future similar multi-step question
> retrieve not only "here is a question-answer pair" but "here is the full reasoning trace
> and the sub-step pattern that worked," which is what distinguishes the success-memory
> channel from ordinary few-shot exemplars.`

**这就是成功记忆区别于 few-shot 的地方**：不是 Q&A 对，是**带子步骤的推理轨迹**。

## 三种结构性保证（论文的「定理」）

| 机制 | 保证 |
|---|---|
| **append-only** 记忆增长 | 信息单调不减（information-monotonicity） |
| **round-robin** 课程 | **覆盖差距有界**（bounded coverage gap） |
| **asymmetric mastery ratchet** | 稳定性界（掌握了不容易退，退得慢） |
| task-filtered retrieval | 在这些条件下，检索基底能提升而不动参数 |

## 附录 G：零 LLM 调用的证明

> `No language model is involved in the round-robin selector, the mastery ratchet,
> the two bandits, the embedding retrieval, or the topological frontier computation.`

**所有结构化操作（轮转选择、掌握棘轮、Thompson bandit、余弦 top-K 检索）都不调 LLM。**
只有 guidance tier 写图时才调。

**这条直接验证了我们的零依赖设计**——结构化逻辑全是纯代码。

---

# 二、我们必须诚实读的一个弱点

Table 9（HotpotQA，三种指标）：

| 方法 | Judge（语义） | EM | F1 | Lenient |
|---|---|---|---|---|
| **MAGE** | **89.5** | 42.5 | 60.3 | 60.0 |
| Standalone Qwen3-8B | 84.5 | 41.5 | 56.8 | 55.5 |
| SC (N=10) | 80.5 | 39.0 | 55.0 | 53.5 |
| **8-shot CoT** | 78.5 | **55.5** | **70.5** | **74.0** |
| Reflexion | 78.5 | 38.5 | 53.2 | 52.5 |
| ReAct | 70.5 | 38.0 | 54.4 | 55.0 |

**MAGE 只在「语义 judge」这一个指标上最高（89.5 vs 84.5，+5）**，
在 EM/F1/Lenient 上**明显不如 8-shot CoT**（42.5 vs 55.5；60.3 vs 70.5）。

论文自己的解释：
> `Eight-shot CoT produces terser outputs that score highly under token-level overlap
> but that the semantic judge labels as less correct`

**读法**：MAGE 的优势**依赖于「语义 judge 认为它更对」这个评价器**。
如果 judge 有偏（比如偏好更长、更 elaborated 的答案），结论就不稳。

**我们连 judge 都没有**（我们的 judge 是用户本人）。所以：
- **不能搬「+5 分」这个数字**
- 能搬的是**机制**，不是效果

---

# 三、对我们最有价值的东西：它指出了我们的一个死锁

## 论文的条件

`bounded coverage gap for the round-robin curriculum`——
**轮流课程**保证「每条知识都有机会被覆盖、被检验」，差距**有界**。

## 我们的实测（这才是重点）

查 `cognition-injection.jsonl` 里 499 轮真实注入记录：

| 准则 | 被注入次数 |
|---|---|
| ctxt-00005 / 00002 / 00001 | **460** |
| ctxt-00003 | 452 |
| ctxt-00008 | 267 |
| ctxt-00004 | 127 |
| ctxt-00010 | 6 |
| **ctxt-00006** 前后照片同机位 | **0** |
| **ctxt-00007** 子代理互斥路径 | **0** |
| **ctxt-00009** 发版清理范围 | **0** |
| **ctxt-00011** 标题前缀用实际房间名 | **0** |

**10 条准则里 4 条从没被注入过**，其中 ctxt-00006 / ctxt-00011 是相片文档工作的
高价值准则——**等于白存**。

## 根因是一个正反馈死锁

`renderDetailed()` 的逻辑（playbook.ts:1521）：

```ts
const list = group.list.sort((a, b) => score(b) - score(a));  // 固定按分数排序
for (const entry of list) {
  if (total >= this.maxEntries) break;   // 数量上限，尾部直接砍掉
```

而 `score` 来自 `effectiveScore()`，依赖 usage 记录（appliedGood/appliedBad）。于是：

```
从没被注入 → 没有 usage 记录 → 分数最低 → 排在最后
           → 被 maxEntries 截掉 → 永远不注入 → 分数永远低
```

**这不是「差距大」，是「死锁」。** MAGE 说的 bounded 是「差距有上限」，
我们的是「底部永远为 0」。

---

# 四、能拿的 / 不能拿的

## 能拿

| 项 | 内容 | 等级 |
|---|---|---|
| **覆盖轮转** | 每轮预留名额给「最近最少被注入」的条目，打破死锁 | **E1**（bounded coverage gap）+ **A**（我们有实测死锁） |
| **成功记忆带子步骤分解** | success memory 存 `(skill_name, step_output)`，不是 Q&A 对 | **E1**（附录 F 原文） |
| **skill-level routing bandit** | 按技能维度路由推理策略，Thompson bandit，**零 LLM 调用** | **E1**（附录 G） |
| **四子图分法** | cap / task / exp / env | **E2**（结构合理，但我们的 UNIFY-01 已有骨架） |
| **零 LLM 结构化操作** | 轮转/棘轮/bandit 都可纯代码实现 | **E1**（附录 G 明确） |

## 不能拿

| 不拿 | 为什么 |
|---|---|
| 「+5 judge 分」这个数字 | 只在语义 judge 上赢，EM/F1 输给 8-shot CoT；我们没有那个 judge |
| 四子图全套 | 需要建图数据库和拓扑计算，我们是纯 JSON；UNIFY-01 已有更轻的骨架 |
| teacher/learner 双层 | 我们只有一个模型，没有「强 teacher tier」 |
| append-only 保证 | 我们**故意**有 supersede/删除（数据卫生要求），照搬会跟 CLN-06/07 冲突 |

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| round-robin 能保证覆盖差距**有界** | **E1** | MAGE 定理 + 附录 A |
| 我们的覆盖差距是**死锁**（不是有界） | **A（审计）** | 499 轮实测：460 次 vs 0 次 |
| 成功记忆要带子步骤分解才有别于 few-shot | **E1** | 附录 F 原文 |
| skill-level routing bandit 有效 | **E1** | 主结果 + 消融（但受 judge 问题影响） |
| 结构化操作不需要 LLM | **E1** | 附录 G 明确列举 |
| 我们的 mastery ratchet 已符合 asymmetric | **A** | 代码：bad≥3 且 > good 才降级 |
| MAGE 的绝对提升我们能复现 | **❌ 不能声称** | judge 依赖 + 我们没有那个评价器 |

---

# 六、MAGE-01 试行记录：第一次实现失败（2026-11-28）

## 我原本以为的问题

`renderDetailed()` 里有两个上限：

```ts
if (lines.length >= this.maxPerSection) break;   // 每组最多 N 条
if (total >= this.maxEntries) break;             // 总数上限
```

我以为瓶颈是 `maxEntries`，于是做了三版改动：
1. 给「从没被判定过」的条目组内提权 → **无效**
2. 让它绕过 `maxEntries` → **无效**
3. 把它所在的组提到最前 → **输出反而更少**（2 条 vs 4 条）

## 实测查出来的真实瓶颈

```
maxEntries  = 12   ← 比 active 的 6 条还大，**根本不是瓶颈**
maxChars    = 700  ← 字符预算只够 2~4 条，**这才是真瓶颈**
maxPerSection = 5
```

**所有三版改动都打在一个永远触发不了的条件上。**

## 第二个原因：分组结构

active 条目的主题分布：

| 组 | 条目 |
|---|---|
| `t_001` | ctxt-00001（h5）、ctxt-00002（h1）、ctxt-00005（h2） |
| `t_002` | ctxt-00003（h0） |
| 未归类 | ctxt-00010（h0）、ctxt-00011（h0） |

不传种子时输出 `00001, 00005, 00003`——
`t_001` 出了 2 条、`t_002` 出了 1 条，**未归类组因字符预算耗尽整组没进**。

而 `ctxt-00010/00011` 恰恰就在未归类组。**组顺序 + 字符预算，两者叠加才导致它们永远进不来。**

## 正确的改法（下一步）

不是「绕过条数上限」，而是**按字符预算做轮转**：

```
1. 先估算轮转目标的渲染长度
2. 从 maxChars 里给它预留这块（而不是从 maxEntries 里预留名额）
3. 剩下的预算再走正常的分组渲染
4. 它的组仍然按原位置呈现（不重排，避免打乱主题结构）
```

**关键教训**：改之前要先量出「真正的限制在哪」。
我这轮直接假设了 maxEntries，连值都没查就动手，三版全打在空气上。

## 分级

| 命题 | 等级 |
|---|---|
| 我们的覆盖差距是死锁（4/10 条从未注入） | **A（审计）** |
| 根因是 `maxChars=700` 的字符预算 + 组顺序，**不是 maxEntries** | **A（实测）** |
| 「组内提权」这个改法无效 | **A（实测三版）** |
| 正确改法要按字符预算预留 | **E3（未验证的设想）** |
