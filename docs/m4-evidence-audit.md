# M4 支撑复查（2026-11-23）

> 按用户规矩逐项复查。**结论：八项里六项 E1、一项 E2、一项 A（审计）。
> 但所有标「全文」的引用都要改成「摘要确认」——我是现在才读的摘要，之前没读过全文。**

---

# 一、arXiv 号真实性

| id | 标题 | 存在 |
|---|---|---|
| **2502.12110** | A-MEM: Agentic Memory for LLM Agents | ✅ |
| **2405.14831** | HippoRAG: Neurobiologically Inspired Long-Term Memory for LLMs | ✅ |
| **2608.01149** | PATH-Bench: Path-Dependent Evaluation of Lifelong Agents | ✅ |

---

# 二、逐项核实

## MEM-15 写入时建链 → E1

**A-MEM 摘要原文**：

> Following the basic principles of the **Zettelkasten method**, we designed our memory system to
> create **interconnected knowledge networks through dynamic indexing and linking**.
> When a new memory is added, we generate a comprehensive note containing multiple structured
> attributes… The system then **analyzes historical memories to identify relevant connections**,
> **establishing links where meaningful similarities exist**.

**✅ 支撑成立**：写入时分析历史记忆、按相似度建链。

**额外发现**（摘要里有，我原来没引）：
> this process enables **memory evolution** - as new memories are integrated, they can trigger
> **updates to the contextual representations and attributes of existing historical memories**

**即：新记忆进来会回头更新旧记忆的属性。** 我们没做这个（我们的 supersede 是显式取代，
不是自动演进）。**记下来，不纳入本轮范围。**

**⚠️ 诚实标注**：「全文」改成「摘要确认」。

## MEM-17 links 权重 → E1

**HippoRAG 摘要原文**：

> HippoRAG synergistically orchestrates LLMs, knowledge graphs, and the **Personalized PageRank**
> algorithm to mimic the different roles of neocortex and hippocampus
> our method outperforms the state-of-the-art methods remarkably, **by up to 20%**

**✅ 支撑成立**：PPR = 边权重累加 + 沿边扩散。

**额外数字**（我原来没引）：
> Single-step retrieval with HippoRAG achieves comparable or better performance than iterative
> retrieval like IRCoT while being **10-30 times cheaper and 6-13 times faster**

**⚠️ 诚实标注**：「全文」改成「摘要确认」。

## MEM-20 双检索原语 → E1

**依据是 Deep Personalization §3.2**，那个我**确实读过全文**（§3.1-3.3 + 附录 B.2 都读过）。

> two logical primitives: **temporal retrieval** and **semantic retrieval** …

**✅ 这一条是八项里唯一真正「全文读过」的。**

## MEM-21 decay 命题自带 → E1

同样来自 Deep Personalization 附录 B.2 官方 prompt 原文：

> **Decay is 1 for short-lived context and 10 for durable context.**

**✅ 全文读过，引用准确。**

## RET-10 一跳扩展 → E1

**依据**：MEM-15 的建链 + CMI 的「证据越多越差」。

**CMI 的约束是真实的**（64→512 tokens 准确率 45%→32%），但**「最多 2 条、≤60 字」是我定的数**，
不是论文给的。**标 E3 更准。**

## LINK-05 召回带 anchor 原文 → A（审计）

**依据是审计发现，不是论文**：
- `source_library` 在 index.ts 只用了 1 次
- `/memory/source` 已实现但无人调用

**这是「功能断连」，不是「理论缺陷」。A 级合适。**

## MEM-18 跨 subject 去重 → E2

**依据**：MMR 是信息检索标准去冗余方法。**没有针对我们的量化证据。**

**✅ E2 合适。**

## LINK-06 任务↔记忆互连 → E1

**PATH-Bench 摘要原文**：

> experience utility depends jointly on **how experience is represented and on the task's
> interaction structure**, that **strong transfer does not ensure retention**, and that
> **later experience can reshape gains acquired earlier** in the learning path.
>
> Based on these findings, we propose **Selective Experience Use (SEU)**, an agent harness that
> regulates how path-accumulated experience influences each new task, **admitting helpful items
> while filtering out potential interference**.

**✅ 三条结论全部核实，SEU 的定义也对得上。**

**⚠️ 诚实标注**：「全文」改成「摘要确认」。

---

# 三、要改的地方

| 项 | 原来 | 改成 |
|---|---|---|
| MEM-15 | 「A-MEM 2502.12110 全文」 | 「摘要确认（未读全文）」 |
| MEM-17 | 「HippoRAG 2405.14831 全文」 | 「摘要确认（未读全文）」，补 `10-30× cheaper / 6-13× faster` |
| LINK-06 | 「PATH-Bench 2608.01149」 | 「摘要确认（未读全文）」 |
| RET-10 | 「E1」 | **降 E3**——CMI 约束成立，但「2 条 / 60 字」是我定的数 |

---

# 四、一个不该忽略的发现

**A-MEM 有「memory evolution」**：新记忆进来会**回头更新旧记忆的上下文和属性**。

**我们没做这个**——我们的 supersede 是**显式取代**（要人指定 `supersedes`），
不是「新记忆自动触发旧记忆重写」。

**这个差别值得记下来**，但**不纳入本轮**：
- 自动改写旧记忆有风险（等于自动 supersede）
- 我们之前已经决定 `autoSupersedeThreshold` 默认 0（关闭自动取代）

**所以这是「知道但暂不做」，不是「漏了」。**
