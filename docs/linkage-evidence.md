# 12 条联动断链的依据

> 承接 [module-linkage-map.md](module-linkage-map.md)（15 模块 / 12 断链）。
> 本文给每条断链找依据，并分级。
>
> **查下来两篇直接命中：TierMem（摘要必须溯源）和 Insights Governance（规则/证据/技能三层+治理环）。
> 后者那句数字，是我们整个计划最硬的支撑。**

---

# 一、两篇决定性的论文

## ① TierMem（arXiv:2602.17913）—— 摘要必须带溯源，且要判"够不够"

### 它指出的根本问题（**直接对着我们的 CTX-06**）

> Long-horizon agents often compress interaction histories into **write-time summaries**.
> This creates a fundamental **write-before-query barrier**: compression decisions are made
> **before the system knows what a future query will hinge on**.
> As a result, summaries can cause **unverifiable omissions** — **decisive constraints
> (e.g., allergies) may be dropped**, leaving the agent unable to justify an answer with
> **traceable evidence**.

**翻译**：压缩摘要是在**还不知道将来会问什么**的时候就做的决定。
所以摘要会**丢掉决定性约束**（比如"过敏"），而且**事后无法用可追溯的证据自证**。

**我们 CTX-06 的原始设计正是"定期压成段落记忆"——正是它批评的做法。**

### 它的做法

- **两层**：fast summary index（默认）+ **immutable raw-log store**（只在需要时升级）
- **runtime sufficiency router**：判断摘要证据够不够，不够就升到原始日志
- **写回时，新的摘要单元 linked to their raw sources**

### 数字（LoCoMo）

> **0.851 accuracy (vs. 0.873 raw-only)** while reducing **input tokens by 54.1%**
> and **latency by 60.7%**

**摘要方案 0.851 vs 纯原文 0.873 —— 只差 2.2pp，但省 54% token、降 61% 延迟。**

**但前提是配了 sufficiency router。没有它，就是"write-before-query barrier"。**

## ② Insights Governance（arXiv:2606.17591）—— 规则/证据/技能三层 + 治理环

### 它指出的问题

> In non-stationary environments these agents face a **retention-forgetting dilemma**:
> **retaining stale insights causes negative transfer**, while **discarding them causes
> catastrophic forgetting** when conditions recur.

**两难**：留着过时的洞见 → 负迁移；丢掉 → 条件再出现时灾难性遗忘。

### 它的四个要求

1. outcome-driven evaluation（结果驱动评估）
2. persistent structured evidence（持久结构化证据）
3. non-monotonic knowledge lifecycle（**非单调**知识生命周期）
4. compositional governance（组合式治理）

### 它对现有方法最狠的批评

> existing methods **invest heavily in experience extraction while underinvesting in
> insight governance**

**翻译**：现有方法**在"提取经验"上投了大量精力，在"治理洞见"上投入不足。**

**这句话说的就是我们**：我们做了大量提取（反思、资料提炼、语感学习），
**但没有治理**（不知道哪条有用、不知道何时弃权）。

### 它的架构（跟我们规划的几乎一样）

| 它的层 | 干什么 | 我们的对应 |
|---|---|---|
| **Rules** | 从世界结果蒸馏的经验 | **准则**（kind:'rule'） |
| **Evidence** | **追踪每条规则在各回合的可靠性** | **MOD-02 归因** |
| **Skills** | **决定用哪条规则、怎么解冲突、何时弃权** | **LRN-12 技能 + REF-06 reject** |

**三层之间由 feedback-driven curation loop 连接。**

### 那个决定性的数字

> the same accumulated experience either **degrades performance below the zero-shot
> baseline** or **dramatically improves accuracy** and risk-adjusted returns,
> **depending on whether the curation loop is present**.

**翻译：同样的经验积累——有治理环就大幅提升，没有治理环就掉到零样本基线以下。**

**这是整份计划里最有力的一句话：**

**积累经验本身不是好事。没有治理的经验积累，比不积累更差。**

---

# 二、逐条对到 12 条断链

## 断 6：归因 → 反思 ⭐⭐⭐⭐⭐

**依据：Insights Governance 的 Evidence 层**

> **evidence logs track each rule's reliability across episodes**

**这正是"哪条规则在什么时候用过、结果怎样"。**

**它的架构里，Evidence 是承上启下的一层**：
- 下接 Rules（哪条规则）
- 上接 Skills（该不该继续用）

**我们只做到"计数"（helpful/harmful），做不到"定位到具体某次注入"。**

**分级：E1**

---

## 断 1：diagnosis → 检索词 ⭐⭐⭐⭐

**依据：Self-RAG（2310.11511）+ TierMem 的 sufficiency router**

Self-RAG：
> regardless of whether retrieval is necessary … **diminishes LM versatility**

TierMem：
> a **runtime sufficiency router** Escalates to an immutable raw-log store
> **only when summary evidence is insufficient**

**两者都指向：检索要"按需"+"判够不够"。**

**分级：E1（思路）/ E3（"用 diagnosis 提词"这个具体做法）**

---

## 断 2 + 断 5：任务 → 反思、准则 ↔ 技能 ⭐⭐⭐⭐

**依据：Insights Governance 的三层 + Voyager**

Insights Governance 把 **Skills** 定义为"govern which rules to apply, how to resolve
conflicts, and **when to abstain**"。

**注意它的 Skills 不是"步骤"，是"治理规则"** —— 这跟我们的 LRN-12 不完全一样。

**我们的 skill 更像 Voyager 的"可执行技能"**（Voyager：3.3x 物品 / 15.3x 快）。

**所以两条依据都要引，但要说清区别**：
- **Voyager 的 skill = 可执行步骤**
- **Insights Governance 的 skill = 规则治理**

**我们两者都需要**：多步骤流程（Voyager）+ 何时不用某条规则（Governance）。

**分级：E1**

---

## 断 8 + 断 4：段落记忆 ↔ 关联、资料 ↔ 记忆 ⭐⭐⭐

**依据：TierMem 的 "linked to their raw sources"**

> TierMem then writes back verified findings as new summary units
> **linked to their raw sources**.

**这是它明确要求的**：摘要单元必须链回原始来源。

**对应我们**：
- CTX-06 段落记忆 → links 到被压缩的细节记忆（断 8）
- LINK-05 召回带 anchor 原文（断 4）

**分级：E1**

---

## 断 3：任务 ↔ 记忆 ⭐⭐⭐

**依据：PATH-Bench（2608.01149）+ Insights Governance**

PATH-Bench：
> **strong transfer does not ensure retention**；later experience can reshape gains

Insights Governance：
> non-monotonic knowledge lifecycle

**两者都说：知识要有生命周期，不是只增不减。**

**分级：E1**

---

## 断 10/11/12：人格溯源、变更日志、沉积层

| 断链 | 依据 | 分级 |
|---|---|---|
| 断 10 人格↔溯源 | Zep（historical relationships）+ AGM | E1 |
| 断 11 变更日志 | Insights Governance 的 "persistent structured evidence" | **E1** |
| 断 12 沉积→归因 | 无直接证据（沉积层本身弱支撑） | **E3** |

---

# 三、一个必须承认的架构差距

**Insights Governance 的 Skills 层做的是"治 理"——决定用哪条规则、怎么解冲突、何时弃权。**

**我们规划的 LRN-12 技能层做的是"存步骤"——多步骤流程。**

**这两件事不同，而且它的更接近我们的痛点。**

**我们现在的痛点不是"没有步骤库"（AGENTS.md 里就有六步流程），
是"不知道该用哪条准则、什么时候该弃权"。**

**所以 LRN-12 应该拆成两个**：

| id | 事项 | 依据 |
|---|---|---|
| **LRN-12a** | **技能层（步骤）**：多步骤流程固化成 skill | Voyager |
| **LRN-12b** | **准则治理层**：决定用哪条规则、冲突怎么解、**何时弃权** | **Insights Governance（E1）** |

**后者更重要，而且我们完全没有。**

---

# 四、依据汇总

| 断链 | 依据 | 等级 | 成本 |
|---|---|---|---|
| **断 6 归因→反思** | Insights Governance: evidence logs track each rule's reliability | **E1** | 1 天 |
| **断 1 diagnosis→检索** | Self-RAG + TierMem sufficiency router | **E1/E3** | 1 天 |
| **断 2 任务→反思** | ExpeL + PATH-Bench | **E1** | 1.5 天 |
| **断 5 准则↔技能** | Voyager（步骤）+ Insights Governance（治理） | **E1** | 见 LRN-12a/b |
| **断 8 段落↔关联** | **TierMem: linked to their raw sources** | **E1** | 含 CTX-06 |
| **断 4 资料↔记忆** | TierMem（同上） | **E1** | 0.5 天 |
| **断 3 任务↔记忆** | PATH-Bench | **E1** | 1.5 天 |
| **断 7 决策↔修订** | Insights Governance: non-monotonic lifecycle | E2 | 1 天 |
| **断 9 语感↔场景** | Persona 双刃剑（2408.08631） | **E1** | 含 CTX-12 |
| **断 10 人格↔溯源** | Zep | E1 | 含 UNIFY-02 |
| **断 11 变更日志** | Insights Governance: persistent structured evidence | **E1** | 0.5 天 |
| **断 12 沉积→归因** | 无 | **E3** | 含 PER-13 |

**12 条里 9 条有 E1 依据。**

---

# 五、两条最该先看的话

**TierMem**：
> 压缩决策是在**还不知道将来会问什么**的时候做的。所以摘要会丢掉决定性约束，
> **事后无法用可追溯的证据自证**。

**→ 所以 CTX-06 段落记忆必须带 links 指回原始轮次，不能只有摘要。**

**Insights Governance**：
> 同样的经验积累——**有治理环就大幅提升，没有就掉到零样本基线以下**。

**→ 所以 MOD-02 归因不是"锦上添花"，是"经验积累会不会变成负资产"的开关。**
