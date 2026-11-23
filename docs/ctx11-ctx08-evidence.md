# CTX-11 / CTX-08 支撑复查（2026-11-23）

> 按用户规矩「每一步升级都复查一遍论文和项目支撑」。
>
> **结论：CTX-11 支撑比原来写的强；CTX-08 有一处矛盾，要改定位。**

---

# 一、Linger 是什么（先核实存在性）

**不是虚构项目**：
- GitHub：`simplexai-labs/linger`
- 创始人：张博（Tony Zhang），前 DeepSeek 研究员
- 核心系统叫 **Another Me**
- LoCoMo 基准 **95%**（超过 Mem0、MemOS）

**之前台账里只写了「Linger」两个字，没有核实过。这次查了。**

---

# 二、CTX-11 压缩补偿：支撑很强 ✅

## Linger 原文（0.1.6，w3cschool 中文文档）

> **Consolidate（合并）**：智能体闲置一阵或**上下文压缩后**，候选并入记忆；
> 重复与被否证的事实被清除。

**「上下文压缩后」触发合并——这正是 CTX-11 要做的事。**

## 加上 TierMem

> Phase 1: Fast Path (Default). Phase 2: Provenance escalation

**两层机制对得上**：
- Linger：压缩 → 触发合并
- TierMem：摘要不够 → escalation 到原始日志

**CTX-11 的定位**：压缩发生后，检查压缩前缓存的最近 N 轮有没有对应段落记忆，
没有就补一条（带 anchor 指向被压轮次）。

**这个设计同时满足两家：**
- 补摘要 = Linger 的 consolidate
- 带 anchor = TierMem 的 linked to raw sources

**结论：CTX-11 从「依据：同上」升级为「Linger + TierMem 双支撑」。**

---

# 三、CTX-08 新会话接上：有一处矛盾，要改定位 ⚠️

## 支撑它的原文 ✅

> **Recall（召回）**：**新会话的第一条消息带上摘要索引**，其余按需读取。

> 4. **下次会话，Wiki 摘要索引随首条消息进入 Context**；

**机制完全对得上：新会话第一条消息携带「上次到哪了」的索引。**

## 但同一页明确写了相反的一条 ❌

> 它**刻意不记进度笔记**、泛泛建议、秘密和猜测；
> 只读 Room 对话，不读后台任务与文档工作。

**「刻意不记进度笔记」——而 CTX-08 原名就是「上次到哪了」。**

## 这个矛盾要怎么理解

**Linger 有两层记忆，这条限制只针对其中一层**：

| 层 | 记什么 | 不记什么 |
|---|---|---|
| **Personal Wiki** | 关于人、项目、主题的**当前认知** | — |
| **Agent Memory** | 会话摘要、候选记忆 | **刻意不记进度笔记** |

**所以「刻意不记进度笔记」说的是 Agent Memory 那一层。**

**它的理由（我的解读，标 E3）**：进度笔记会退化成流水账——
「第 N 轮做了 A，第 N+1 轮做了 B」这种东西，下次看了也不知道在讲什么。

## 对我们意味着什么

**我们的段落摘要不是流水账**：
```
observation / intent / rationale / outcome / unresolved
```
**它记的是「这一段在做什么、为什么、做到哪、还差什么」——这是结构化认知，不是进度流水。**

**所以 CTX-08 可以做，但有一条硬约束：**

> **读的是结构化的段落摘要，不是把最近 N 轮的消息拼起来。**

**如果我偷懒直接拼消息，就是 Linger 明确反对的那种「进度笔记」。**

## 修正后的定位

| 原定位 | 改后 |
|---|---|
| 新会话自动拼「上次到哪了」（读最近 3 条段落记忆） | **新会话第一条消息带「上次的项目认知索引」（读最近 3 条段落摘要，不拼原始消息）** |

---

# 四、顺带纠正台账两处

## ① CTX-02（隐藏注记注入）的依据要写全

**台账原来**：「Linger：hidden note, never system prompt」

**官方文档原文**（GitHub `docs/wiki-and-memory.md`，这次从搜索结果拿到片段）：

> The summary travels as a **hidden note on a message, never in the system prompt**,
> so a new memory does not invalidate the **prompt cache** or restart the agent.

**关键后半句是理由是**：不进 system prompt 是为了**不破坏 prompt cache**。

**这跟我们的 token 成本直接相关**（cache hit $0.003 vs miss $0.15 / 1M，**50 倍差**）。

## ② CTX-11 的「同上」要写清

「同上 + CTX-06」这种写法等于没写。改成明确引 Linger + TierMem。

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **上下文压缩后应触发合并/补偿** | **E1** | Linger 原文：`Consolidate：…或上下文压缩后，候选并入记忆` |
| **新会话第一条消息带摘要索引** | **E1** | Linger 原文：`新会话的第一条消息带上摘要索引` |
| **不该记进度笔记（会退化成流水账）** | **E1**（原文） + **E3**（我对理由的解读） | Linger 原文 + 我的判断 |
| **摘要不够时要 escalation 到原始日志** | **E1** | TierMem 原文 |
| **不进 system prompt 以保住 prompt cache** | **E1** | Linger 文档片段 |

**CTX-11 / CTX-08 都标 E1，但 CTX-08 附带一条 E3 约束（读结构化摘要而非拼消息）。**
