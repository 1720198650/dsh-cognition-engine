# M3 支撑复查（MEM-12 / CTX-12）

> 按用户规矩逐项复查。**结论：v6 里 MEM-12 的依据是错的，已修正；CTX-12 部分属实。**

---

# 一、MEM-12：v6 里我引错了

## v6 原来写的

> Anthropic Contextual BM25：失败率 **-49%**（配 rerank -67%）；AWS：准确率 40%→64%

## 复查结果：这是另一件事

**Anthropic Contextual Retrieval 实际做的**（官方页面原文数字）：

> **Contextual Embeddings** reduced the top-20-chunk retrieval failure rate by **35%** (5.7% → 3.7%)
> **Combining Contextual Embeddings and Contextual BM25** reduced it by **49%** (5.7% → **2.9%**)
> **+ reranking** → **67%**

**它的做法**：给每个 chunk **加一段「这段在文档里讲什么」的描述**，然后重做 BM25 / embedding。

**它解决的是**：chunk 被切碎后**语义不全**。

**MEM-12 要解决的是**：记忆的**适用范围**（技术场合 vs 闲聊场合）。

**这不是一回事。** 我把两个不同的东西当成了同一个支撑。

## 台账里的依据（B 级，本来就比 v6 诚实）

> Memory Trap **全文核实**：93%/2.05 级属实，但实验里记忆是**自动全加载不检索**，
> 且**原始 transcript 也会过度泛化**；「存 scope」是其 Future work 的 **could**，非已验证

## Memory Trap（2611.07554）原文核实

> **memory traps can arise both from overgeneralizations in memory writing, and when acting on memory**,
> These findings demonstrate that even benign interactions can lead to serious risks from memory systems,
> and thus **motivate the need for new research into ensuring that agents preserve the scope of their memories**.

**关键**：
- ✅ 问题被确认（写记忆和使用记忆都会过度泛化）
- ❌ **「preserve scope」是它呼吁的新研究方向，不是已验证的解法**

**所以 MEM-12 的真实等级是 B：方向对、效果未验证。**

## 修正后的定位

**MEM-12（给记忆加 `scene` 字段）本身不是独立的有 E1 支撑的功能。**

**它的存在理由是**：CTX-12（场景模式）有 E1 支撑，而 CTX-12 需要 `scene` 这个键才跑得起来。

**这跟 CTX-10 是同一个模式：为实现一个有依据的功能而必须的数据结构。**

---

# 二、CTX-12：部分属实

## 论文核实（2408.08631）

**标题**：Persona is a Double-edged Sword: Mitigating the Negative Impact of Role-playing Prompts in Zero-shot Reasoning Tasks

**摘要原文**：

> role-playing prompts **sometimes distract LLMs, degrading their reasoning abilities
> in 7 out of 12 datasets in llama3**.

## 三处需要标注

| 台账写的 | 复查结果 |
|---|---|
| 12 个数据集里 7 个推理下降（llama3） | ✅ **摘要原文确认** |
| 4 个（GPT-4） | ⚠️ **摘要里没有**，可能在正文，**我没读到** |
| 「Jekyll&Hyde 是跑两份选优，我们按场景选一种更省」 | ⚠️ **跑两份选优是它的做法**，我们的简化**不是论文做法**，是我们的工程选择（E3） |

## 修正后的表述

**CTX-12 的核心依据**：role-playing prompts **会损害推理**（llama3 7/12，E1）。

**我们的做法**：按场景选一种注入（工程模式下不注入语感/立场），
**不是** Jekyll&Hyde 的两份选优。**这条简化标 E3。**

---

# 三、结论：M3 该做，但预期要调

| 项 | 支撑 | 该怎么看它 |
|---|---|---|
| **MEM-12 加 `scene`** | **B** | 「为实现 CTX-12 而必须的数据结构」，本身不宣称效果 |
| **CTX-12 场景模式** | **E1（部分）** | 「工程任务不该注入人格」有依据；「按场景选一种」是我们的简化 |

**M3 合起来值 3 天**，收益是「排相片时不再混进语感/立场这些东西」。

**但不要指望它提升检索准确率**——那是 Anthropic Contextual Retrieval 的事，我们没做那个。
