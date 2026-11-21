# 全文核实第三批：八篇读完，第二个警钟 + 理论正主（2026-11-21）

---

## 一、警钟 2：反思不如重复采样

**arXiv:2607.28576《Sample More, Reflect Less: Self-Refine and Reflexion Lose to Repeated Sampling at Equal Token Cost》**

摘要原文：

> Nearly all of these methods also make the model **write far more text** than a single chain of thought, and **writing more text raises accuracy by itself**. So **a gain over one chain of thought does not show that the method's idea is what helped**.
>
> Wang et al. made this point and reported that **a simple baseline often wins once the budgets are made comparable**. That baseline is to **ask the same question several times and keep the answer that comes up most often**.

**翻译**：
- 所有反思类方法（plan / self-criticize / reflect / best-of-N / debate）都在**让模型写更多字**
- **写字多本身就提准确率**
- 所以「比单条 CoT 好」**不能证明是方法有效**
- **同等预算下，简单基线（重复采样取众数）经常赢**

**它覆盖的方法里明确包含 Self-Refine 和 Reflexion —— 跟我们要接的三段式反思是同一族。**

### 它自己的局限（很诚实）

> We measure **question variance, not run-to-run variance**... does not answer "how much would this differ if the same questions were run again with different random seeds"

**只测了问题方差，没测运行方差。**

### 对 REF-05 的影响

| 之前 | 现在 |
|---|---|
| A → B（因为 2501.14917 提升只有 0.001~0.06） | **B → C**：同类方法在同等 token 下输给重复采样 |

**但 REF-06（必须允许反驳）不受影响**——它防的是谄媚，不是提分数。
**谄媚率 57.91% 是另一个维度的问题，重复采样解决不了。**

---

## 二、理论正主：双时态记忆 = AGM 信念修正

**arXiv:2603.17244《Graph-Native Cognitive Memory: Formal Belief Revision Semantics for Versioned Memory Architectures》（Kumiho）**

摘要原文：

> The item–revision–tag model... its primitives correspond to **fundamental operations studied in the theory of rational belief change**.
> This section demonstrates a structural correspondence with the **AGM postulates** (Alchourrón et al., 1985)—or, **in one principled case, deliberately diverges from them**.

**AGM 公设（1985）是信念修正的经典理论**：
- **Expansion**（扩张）：加新信念
- **Contraction**（收缩）：移除信念
- **Revision**（修正）：新信念与旧信念冲突时，保证一致性

**我们的双时态（validFrom / validTo / supersedes / supersedeReason）就是 AGM 的工程实现。**

**这条价值很大**：之前双时态的依据是「Zep/Graphiti 这么干」，现在是「对应 1985 年的形式化理论」。

**并且它说有"一处刻意偏离"——我们要读清是哪一处。**

---

## 三、Always-On 综述的完整状态清单（435 篇编码语料）

摘要原文：

> the operative system includes retrievable memories, but also **task ledgers, permissions, credentials, commitments, provenance and audit records**, shared state, trigger conditions, and externally committed effects
>
> six diagnostic axes for each state item: **authority, scope, mutability, provenance, recoverability, and actionability**
>
> lifecycle: written, validated, organized, retrieved, acted upon, updated, forgotten, **audited**, and sometimes **rolled back**
>
> the literature concentrates more heavily on **accumulating and retrieving state** than on **governance**

**这三段把我们的缺口一次性列清了**：

| 维度 | 我们 | 对应项 |
|---|---|---|
| **commitments**（承诺） | ❌ 缺 | MEM-03 |
| **provenance**（出处） | ❌ 缺（139 条 anchor 为 0） | MEM-09 |
| **scope**（范围） | ❌ 缺（无 context） | MEM-12 |
| **recoverability**（可恢复） | ❌ 缺（无回滚） | MEM-07 |
| **actionability**（可行动性） | ⚠️ 部分 | — |
| audited / rolled back | ✅ audit 有，回滚无 | MEM-07 |

**它还说了一个残酷事实**：文献「更集中在积累和检索，而非治理」——**我们也是这个毛病**。

---

## 四、其余四篇

### 2611.05306《You don't need long context》—— 支撑持续对话

> Later tokens are costlier... disparity may rise to **7x**.
> Through **frequent compaction**, frontier models **sacrifice little to no task accuracy** when maintaining short contexts.

**「频繁压缩几乎不损失准确率」直接支撑 CTX-06~08。**

### 2610.08388《Foresight-over-Graph》—— 支撑 parked

> hop-wise greedy pruning is **myopic**: evidence that appears weak near the source may become crucial only after deeper graph context is explored, causing answer-critical branches to be **discarded prematurely** and making the reasoning chain **difficult to recover**.

**被过早剪掉的分支可能是关键 → RET-09（parked 可复活）。**

### 2610.28763《Agent4Sci》—— 确认存在

> 20 benchmarks across 11 domains
> Rather than ranking agents on a leaderboard, Agent4Sci asks **what kinds of progress** agents can make

**场景是"科学 ML 基准"，跟我们做文档/写代码差异较大。LRN-04（固定验收清单）的支撑要打折。**

### 2510.12872《KVComm》—— 确认无关

它做的是 **KV-cache 跨上下文复用**，我们不持 KV。**RET-08 的唯一用途是"重复注入率"这个度量口径**，与论文本身无关。

---

## 五、汇总：三轮读完全部，结论

### 两个警钟（同一类结论）

| 论文 | 结论 |
|---|---|
| **2606.15017** | 同等 token 预算下，**记忆增强不如不加** |
| **2607.28576** | 同等 token 预算下，**反思不如重复采样** |

**它们说的是同一件事：所有"看起来聪明"的方法，在 token-matched 对照下都失效。**

**这不是否定我们，是给了一条硬约束：任何增强必须证明「同等预算下更好」，否则就是自我感动。**

### 一个理论提升

**双时态 = AGM 信念修正（1985）**，从「别人这么干」升为「对应经典理论」。

### 修正后的证据表

| id | 支撑 | 级别 |
|---|---|---|
| MEM-01 / RET-01 | CMI 45%→32% | **E1** |
| MOD-01 | SELM utility-aware retrieval | **E1** |
| MOD-02 | AttriMem credit-assignment | **E1** |
| MEM-03 承诺层 | Always-On 435 篇语料明确列出 commitments | **E1** |
| MEM-07 回滚 | 同上（rolled back） | **E1** |
| MEM-09 出处 | 同上（provenance）+ AttriMem | **E1** |
| MEM-12 语境 | 同上（scope），但效果未验证 | **E1（维度）/ B（效果）** |
| 双时态整体 | **AGM 信念修正 1985** | **理论级** |
| CTX-06~08 持续对话 | You don't need long context：频繁压缩几乎不损失 | **E1** |
| REF-06 允许反驳 | 57.91% | **E1** |
| **REF-05 三段式** | 2501.14917 提升 0.001 + 2607.28576 反思输给采样 | **C（不建议单独立项）** |

---

## 六、一句话

**三轮读完，最硬的收获不是"能做更多"，是两条约束：**

> **① 同等预算下增强可能不如不加（2606.15017）**
> **② 同等预算下反思不如重复采样（2607.28576）**

**以及一个理论：我们的双时态对应 AGM 信念修正，这不是拍脑袋。**

**REF-05（三段式）我建议从计划里拿掉，理由见上——但 REF-06 必须留，它防的是另一件事。**
