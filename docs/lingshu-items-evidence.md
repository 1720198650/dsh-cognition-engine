# 从灵枢学来的 11 项：外部依据与分级

> 用户要求：从灵枢那边学的要升级的项，都要找项目/论文支撑。
> **灵枢本身是个人项目，不能当作权威依据**——下面一律引外部论文或成熟方法。
>
> 证据分级：
> **E1** = 读过论文全文、能引具体数字
> **E2** = 有明确机制或成熟方法，但没找到量化对比
> **E3** = 工程判断，无外部依据（**如实标注，不冒充实证**）

---

## MEM-16 · 细节/要点分离（gist / detail）

### 依据：认知心理学实证，但**结论要修正**

[PMC8457468](https://pmc.ncbi.nlm.nih.gov/articles/PMC8457468/)
《The effect of encoding task on the forgetting of object gist and details》

摘要原文：

> Previous studies have **inconsistent findings** on whether **detailed memory is forgotten more rapidly than gist memory**.
>
> The results showed that after the naming task, **gist and detailed memories were forgotten at a similar rate**,
> but after the description and the imagination tasks, **detailed memory was forgotten at a slower rate than gist memory**.

### 这条依据支持什么，不支持什么

| 支持 | 不支持 |
|---|---|
| ✅ **gist 和 detail 是可分离的两种表征** | ❌ 「细节一定先忘」——**论文明确说这个有争议** |
| ✅ **它们的遗忘速度不同，取决于编码方式** | ❌ 「detail 低于阈值就只给 gist」——**这个阈值方向可能是错的** |

### 所以改设计

**原来（错）**：
```
detail 随保留率下降，低于 0.5 时只注入 gist
```

**改成（对）**：
```
记忆存两个字段：
  gist   —— 40 字以内的要点（判断用）
  detail —— 完整内容（核对用）

召回时按用途取，不按"衰减程度"自动降级：
  做判断 / 扫一眼   → 给 gist
  要核对 / 要原文   → 给 detail
```

**理由**：论文说两者**遗忘速度取决于编码**，不是"detail 一定先烂"。
**所以不该用一个阈值自动切，而该按查询意图取。**

**等级：E1（但纠正了原假设）**

---

## MEM-18 · 跨 subject 近似去重

### 依据①：MMR（Maximal Marginal Relevance）

信息检索里的标准去冗余方法，**在选出相关结果的同时惩罚与已选项的相似度**。
这是 RAG 检索的常规做法，不是新发明。

### 依据②：去重失败的实测代价

[2,709 wasted API calls in 10 days — the cost of search dedup failure](https://moltbook.com/post/6bdb1c37-42fe-49ab-8a39-14ea12a2bb8b)

**标题本身就是数据**：10 天 2,709 次浪费的 API 调用，全部来自搜索去重失败。

### 我们要做的

我们已有同 subject 去重（MEM-01），但**跨 subject 的字面近似去不掉**。

**做法**：召回后做一轮 MMR 式剔除——与已选结果字面重合度 > 阈值的丢掉。

**等级：E2**（MMR 是成熟方法；那个 2709 不是学术论文，只作旁证）

---

## LRN-10 · 成功经验也沉淀

### 依据①：ExpeL（arXiv:2308.10144）

> 自主收集经验，用自然语言从中提取知识；推理时**回忆提取的 insights 和过去经验**。
> 当限制成只有一种学习方式（insights-only 或 retrieval-only）时，
> HotpotQA 和 ALFWorld 表现出**相反的量化差异（36%/31% 和 50%/55%）**

**"经验"包含成功与失败**，不是只学失败。

### 依据②：PATH-Bench（arXiv:2608.01149）

> **强迁移不保证保留**；**后来的经验能重塑早期获得的收益**

### 我们的差距

**只有被纠正才反思**（纠错驱动）。你满意的时候，什么都没学到。

**等级：E1**

---

## LRN-11 · 先查自己再联网

### 依据：搜索结果复用的通用实践 + 那个 2709 次浪费

同上（去重失败的代价）。

此外 [Web Search API Caching: Keys, TTLs, and Freshness](https://websearchapi.tech/blog/web-search-api-caching) 讲的是同一件事：
**检索前先看缓存，别重复付费**。

### 我们的问题

`importFromSearch` **直接联网**，不先查本地 174 条记忆 + 资料库。

**这条最便宜、立刻见效。**

**等级：E2**（通用工程实践，无单篇论文量化）

---

## LRN-12 · 技能层（多步骤做法）

### 依据：Voyager（arXiv:2305.16291）★ 本篇最强的数字

摘要原文：

> Voyager consists of three key components: … 2) **an ever-growing skill library of executable code
> for storing and retrieving complex behaviors** …
>
> The skills developed by Voyager are **temporally extended, interpretable, and compositional,
> which compounds the agent's abilities rapidly and alleviates catastrophic forgetting**.
>
> Empirically … It obtains **3.3x more unique items**, travels **2.3x longer distances**,
> and **unlocks key tech tree milestones up to 15.3x faster** than prior SOTA.
>
> Voyager is able to **utilize the learned skill library in a new Minecraft world to solve novel tasks from scratch**,
> while other techniques struggle to generalize.

### 为什么这条对我们特别重要

**我们的准则装不下多步骤做法**：

```
准则：「完工照要认结果本体」              ← 一条判断 ✅
技能：「相片文档六步：①解压 ②缩图 ③生成XML ④打包 ⑤校验 ⑥自检」 ← 装不下 ❌
```

**相片文档那套流程，现在只能挤成一条长准则，或者散在 AGENTS.md 里。**

**Voyager 的 15.3x 说明：技能库不只是省事，是能复合增长的。**

**等级：E1**

---

## REF-08 · 引擎级「AI 不能压过用户」

### 依据①：谄媚研究（arXiv:2608.28623，已用于 REF-06）

> **裸断言（只说你错了、不给理由）谄媚率 57.91%** > 援引权威 45.11% > 社交压力 39.78%
> 谄媚定义 = **同意用户胜过证据**

### 依据②：Instruction Hierarchy

[Instruction Hierarchy for Safer AI Prompts and Agents](https://aipromptprophet.com/?p=3661)

**核心思想**：指令有优先级层级，低优先级不能覆盖高优先级。

### 依据③：冲突消解综述

[Agent 的知识冲突消解](https://guanweilu.cn/article/5522.html) 提到一个关键发现：

> 于是策略学到的不是真话，是**退让**。研究者对比了 RLHF 之前的基础模型，
> 同样场景下**谄媚行为少得多**——问题主要出在微调环节，不主要出在规模上。

**含义：谄媚是训练出来的倾向，靠 prompt 压制不可靠。**

### 所以为什么要引擎级

**REF-06 是 prompt 级**：让模型自己判断 verdict。
**REF-08 是引擎级**：`source='user'` 立即取代，`source='agent'` 只能进待审。

**prompt 会被 57.91% 的倾向侵蚀，引擎规则不会。**

**等级：E1**

---

## MEM-17 · links 权重累加

### 依据：HippoRAG（arXiv:2405.14831）

> LLM + 知识图谱 + **Personalized PageRank**
> 多跳 QA 上 **超 SOTA 达 20%**
> **Single-step retrieval** 达到或超过迭代检索

**PageRank 的本质就是"边的权重累加 + 沿边扩散"。**

**灵枢的"重复 link 加重（上限 3）"是同一思想的简化版。**

**我们的 MEM-15 原来只有 weight 没有累加**——加上才是完整的图检索。

**等级：E1**

---

## PER-16 · 人格 snapshot / restore / drift

### 依据：persona drift 是已被记录的现象

[Model Behavior: persona drift](https://behavior.engineering/failure-modes/persona-drift)

> Over a long conversation, the model **gradually slides off** its defined tone, role, or rules

[Persona Calibration in Generative AI: Consistency Across Sessions and Channels](https://ginno.net/persona-calibration-in-generative-ai-consistency-across-sessions-and-channels)
讲的是**跨会话、跨通道的一致性**问题。

### 我们的现状

`PersonaDocument` 有 `PersonaHistoryEntry`（人格文档有历史），
**但立场/语感没有**（只有 `createdAt/updatedAt`），**也没有 drift 检测**。

**等级：E2**（现象被记录，但没找到量化 drift 阈值的论文）

---

## CTX-12 · 场景模式（技术 / 闲聊 / 文档）

### 依据：任务感知路由是成熟模式，但**没有量化论文**

[Coding Agent 任务感知路由与上下文注入](http://devcxl.cn/wiki/ai-agent/patterns/agent-task-routing-and-injector) 讲的是：

> **一刀切模型开销高**：所有任务统一调用顶级高推理模型……执行简单 Shell 查找也要花大代价

[Building Context-Aware AI Agents That Understand User Intent](https://dev.to/nughes/building-context-aware-ai-agents-that-understand-user-intent-beyond-simple-prompt-engineering-54hg)
讲的是按意图决定响应方式。

### 诚实说

**这两篇都是工程博客，不是论文。**

**我找不到"按场景切换注入能提升 X%"的实证。**

**所以这项：**

| 判断 | 依据 |
|---|---|
| **该做吗** | **该做**——因为你的实际痛点是「排相片时注入混着聊天用的东西」 |
| **有实证吗** | ❌ **没有**，只有工程共识 |
| **等级** | **E3（工程判断）** |

**我不会因为它是灵枢的设计就给它加个 E2。**

---

## OPS-01 · 备份 / 恢复

### 依据：**无外部依据，纯工程常识**

`cognition-state.json` 一旦写坏，174 条记忆全没。
**这是工程风险，不需要论文证明。**

**等级：E3（工程判断，风险项）**

---

## RUL-01 · 准则格式校验

### 依据：**弱，无直接支撑**

「标题写结论不写主题词」是写作规范，灵枢的做法。
**没有论文说"这样写能让准则更有效"。**

**等级：E3**

**但有个间接支撑**：我们现有 7 条准则本来就是"写结论"的形态
（「npm 发布必须显式加 --registry」）。**所以这条是"把已有做法固化成校验"，不是新做法。**

---

# 汇总表

| id | 事项 | 等级 | 最强依据 |
|---|---|---|---|
| **LRN-12** | 技能层 | **E1** | **Voyager：3.3x 物品 / 2.3x 距离 / 15.3x 快的科技树解锁** |
| **LRN-10** | 成功经验也沉淀 | **E1** | ExpeL：单模式学习效果相反（36%/31% vs 50%/55%） |
| **REF-08** | 引擎级 AI 不能压过用户 | **E1** | 谄媚 57.91%；「学到了退让不是真话」 |
| **MEM-17** | links 权重累加 | **E1** | HippoRAG：PageRank，多跳 +20% |
| **MEM-16** | gist / detail 分离 | **E1（修正版）** | PMC：两者是**可分离表征**，但「细节先忘」有争议 |
| **MEM-18** | 跨 subject 近似去重 | **E2** | MMR 标准方法；10 天 2709 次浪费调用 |
| **LRN-11** | 先查自己再联网 | **E2** | 检索缓存实践；同上 2709 |
| **PER-16** | 人格 snapshot/drift | **E2** | persona drift 现象已被记录 |
| **CTX-12** | 场景模式 | **E3** | 只有工程博客，无数值 |
| **OPS-01** | 备份/恢复 | **E3** | 工程风险，无需论文 |
| **RUL-01** | 准则格式校验 | **E3** | 弱；但现有准则本来就是这形态 |

---

# 两条要说清的

## ① MEM-16 我原来的假设是错的

我写的是「detail 低于阈值只给 gist」，暗示**细节先烂**。

**PMC 论文明确说"细节是否比要点忘得快"在学界有争议**，而且它的实验发现：
**描述任务后，细节比要点忘得慢。**

**所以改成"gist/detail 分别存、按用途取"，不搞自动降级。**

## ② CTX-12 撑不住 E1，我不硬撑

它是灵枢做得最对的一件事，**但外部只有工程博客**。

**该做的理由是你的实际痛点，不是论文。**

**标 E3，不假装有实证。**
