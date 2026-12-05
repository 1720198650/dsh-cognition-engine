# Deep Personalization 的记忆/上下文/反思细节（§3.1-3.3 全文）

> 补上一轮只提取隐式信号的不足。这篇论文真正的设计在 §3，尤其是三处：
> **二分图（观察 vs 命题）**、**双检索原语**、**退化策略与对比证据**。

---

# 一、§3.1 Observer Agent：结构化观察四字段

## 它的形式化

```
(y_t, h_t) = O(s_t, h_{t-1})
```
- `s_t` = 桌面截图 + 时间戳
- `h_{t-1}` = 之前累积的个性化上下文
- **输出两样**：`o_t`（结构化观察）、`y_t`（是否干预）

## `o_t` 的四个字段（**这条最该抄**）

| 字段 | 作用 |
|---|---|
| **observation** | 从最近活动提炼的**紧凑增量更新** |
| **user intent** | 推断用户可能的**即时目标** |
| **rationale** | 简短解释决策依据（**基于之前状态 + 新证据**） |
| `y_t` | 二元决策 |

**然后**：
> Each `o_t` is written to **long-term memory** and **consolidated into higher-level information**
> `h_t = Retrieve(M, o_t, t)`

## 对照我们

**我们的 `session/event` 只记原始事件**（user/message、assistant/message、turn/start）。
**没有"结构化观察"这一层。**

**这对 CTX-06（段落摘要）直接有用**：段落摘要现在设计成"一段自由文本"，
**应该改成四字段结构**：

```
本段在做什么（observation）
用户当时想达成什么（user intent）
我为什么这么做（rationale）
结论（是否达成）
```

**为什么这个结构更好**：自由文本摘要检索时只能靠字面相似；**结构化字段能按字段取**（比如"只取 intent"）。

---

# 二、§3.2 上下文管理：两个关键设计

## 设计 ①：Proposition-Observation 二分图 ★★★★

> We organize M as a **bipartite graph** with two sets of vertices:
> **timestamped Observer outputs {o_1…o_T}** and **higher-level user propositions {p_1…p_N}**.
> … GUM periodically **synthesizes propositions from sequences of Observer outputs** …
> Each proposition p_i represents an **inferred property of the user**, while **edges connect p_i
> to the observations that provide evidence for it**.

**结构**：

```
观察层（事件，带时间戳）          命题层（规律，高层结论）
  o_1 ──┐
  o_2 ──┼──────────►  p_1「用户偏好结论在前」
  o_3 ──┘
  o_5 ──┐
  o_6 ──┴──────────►  p_2「照片配对要同机位」
```

**边 = "这个命题由这些观察支撑"。**

**而且它有"新建 vs 修订"的判断**：
> When a new proposition is synthesized, Coco retrieves the **top-k most similar existing
> propositions** and determines whether the new evidence should **create a new proposition
> or revise an existing one**. **When a proposition is revised, its supporting observation set
> is updated accordingly.**

### 对照我们：这是**最大的结构差距**

**我们现在的 179 条记忆是扁平的**：所有东西都是 `kind:'fact'`，`similarLive` 找相似，
`supersedes` 显式取代。

**没有"事件 vs 规律"的分层。**

**后果很具体**：
- 「11.22 红谷滩 18 组配对」是**事件**
- 「配对要同机位」是**规律**
- **它们现在平级躺在同一个池子里，按 BM25 抢召回**

**该吸收什么**：

```
记忆分两层：
  observation 层 —— 带时间戳的事件，会衰减、可归档
  proposition 层 —— 由多个观察支撑的规律，不衰减

边：proposition ←──支撑── observation[]
```

**这条比 MEM-15（记忆之间随机建边）更准**：MEM-15 是"相似就连"，它是"**有支撑关系才连**"。

**但它不是小事**：要改数据结构 + 迁移 179 条。
**建议：并进 UNIFY-01**（本来就是统一实体的大改），而不是单独开一项。

## 设计 ②：双检索原语（temporal + semantic）★★★

> To retrieve content from M, we focus on two logical primitives:
> **temporal retrieval** and **semantic retrieval**.
> After producing o_t, Coco retrieves the **k most recent** Observer outputs **together with
> the k propositions most semantically relevant** to o_t. Their combination forms h_t.

**即：注入的上下文 = 最近 k 条（时间）+ 最相关 k 条（语义），两类各取。**

### 对照我们：**我们只有语义**

```ts
recall(query) → BM25 排序
```

**没有"最近 k 条"这个原语。**

**虽然我们有 `historical` 模式，但那是"查某个时刻"，不是"给我最近 k 条"。**

**后果**：注入里可能全是"语义相关但很久以前"的，**最近的反而没进**。

**这个改动很小、收益明确**：
```
注入装配时：
  最近 3 条观察（按时间，不看相似度）
  + 语义最相关的 2 条命题
```

**成本：0.5 天。**

## 设计 ③：记忆暴露成"可搜索工具"

> the Execution Agent can decide what information is needed and **retrieve it from M through
> multi-turn tool calls** … This separation **resembles the interaction between a file system
> and an agent that selectively searches it**.

### 对照我们：**已经是这个模式**

`cognition_recall` 就是"按需检索的工具"。✅ **平手，不用改。**

---

# 三、§3.3 持续适应：两个我们必须处理的问题

## 问题 ①：退化策略 ★★★★ **这是最该警惕的**

> relying solely on these signals risks a **degenerate policy** in which O **learns to intervene
> less frequently and receives fewer signals**.

**翻译**：只靠"用户反应"学，会**越学越不敢出手**，因为不出手就没有负反馈。

**这正好戳中我们的两个现状**：

1. **proactive 默认 `recordOnly = true`** —— 什么都不做
2. **MOD-11 如果只把 "dismissal" 当负信号** —— 会越来越保守

**它的解法**：
> To recover such missed opportunities, we employ the same model to **retrospectively scan**
> {h_1…h_T} and identify cases in which **the user subsequently exhibits evidence of needing
> assistance** based on heuristics, such as **repeatedly performing the same operation**,
> **becoming stuck**, or **explicitly invoking AI**.
>
> When such evidence follows a timestep with y_t = 0, we treat the preceding decision as a
> **missed intervention opportunity** and assign **negative feedback** to that decision.

**翻译：回头看——如果用户在我没出手之后表现出"需要帮助"（反复操作/卡住/主动问 AI），
那次"没出手"就是错过，给负反馈。**

**对我们的意义**：

**MOD-11（隐式反馈三档）原来只做"出手后"的信号**，**缺"没出手"的后悔**。

**要补**：`missedOpportunity`（错过）这个信号。

**成本：+0.5 天**（含在 MOD-11 里）

## 问题 ②：对比证据 ★★★★ 这条最巧

> **Incorrectly predicted examples are selected and augmented with temporally adjacent correctly
> predicted examples to provide contrastive evidence.** These examples are then passed through
> **reflection and curation** to identify useful behavioral rules.

**翻译**：把"判错的例子"和"**时间相邻、判对的例子**"配成对，作为**对比证据**，
再提炼规则。

### 对照我们：LRN-08 只做了"错的对照"，没做"对的对照"

```
LRN-08：错的那次（原输出）+ 用户纠正  → 学一条规则
它：    错的那次 + 相邻对的那次       → 对比出差异
```

**这个差别很大**：

| | 只有错的 | 加上相邻对的 |
|---|---|---|
| 输入 | 我错在哪 | **我错在哪 + 我什么时候对** |
| 产出 | "不要做 X" | "**做 X 是错的，做 Y 才是对的**" |

**举例**：
```
只有错的：你纠正「6742→6751 判反了」
          → 规则：「方向别判反」（模糊）

加上对的：你上次说「6410→6411 对」（相邻的好例子）
          → 规则：「同部位特写配特写；6742/6751 是跨景别，所以不成对」（**有判据**）
```

**这直接改造 LRN-10（成功也沉淀）**：
- 不是"孤立的成功也记一条"
- 而是**"把成功和相邻的失败配成对比"**

**而且它给了 LRN-10 一个明确的触发条件**：纠正发生时，**顺便找时间相邻的成功案例**。

**成本：LRN-10 从 1.5 天 → 2 天。**

---

# 四、Prompt Evolution：验证了我们的方向

> **Prompt Evolution (Coco-PE)**: following ACE, we maintain a **compact bullet-point instruction
> memory** that is iteratively refined through **generation, reflection, and curation**.

**它不能训练时选的路，跟我们的准则本几乎一样**：
- 紧凑的 bullet-point 指令记忆 = **我们的准则本**
- generation → reflection → curation = **我们的反思 → 候选 → 采纳**
- "用错例 + 相邻对例做对比" = **我们该补的**

**而且它明确说这是"低资源适应策略"之一**（另一个是 LoRA）。

**含义**：**在不能训练的条件下，指令记忆迭代是被验证有效的路子。**

---

# 五、该吸收什么（按价值）

| 排名 | 内容 | 对我们的谁 | 成本 |
|---|---|---|---|
| **1** | **退化策略防护**：加"错过机会"信号（用户在我没出手后反复操作/卡住/主动问） | **MOD-11 补充** | +0.5 天 |
| **2** | **对比证据**：错例 + 时间相邻的对例，配成对比再提炼 | **LRN-10 改造** | +0.5 天 |
| **3** | **双检索原语**：最近 k 条（时间）+ 最相关 k 条（语义） | **新增，注入装配** | 0.5 天 |
| **4** | **结构化观察四字段**：observation / user intent / rationale / decision | **CTX-06 改造** | +0.5 天 |
| **5** | **观察 vs 命题二分图** | **并进 UNIFY-01** | 含在大改里 |

**前四条都是小改动、直接可用。第 5 条是大改。**

---

# 六、明确不吸收

| 不吸收 | 为什么 |
|---|---|
| 桌面截图观察 | 我们只看得到会话 |
| LoRA 训练 | 只能 API 调用，不能训练 |
| GUM（General User Model） | 外部模型，论文没给公开细节 |

---

# 七、最重要的两句原文

**关于退化**：
> relying solely on these signals **risks a degenerate policy** in which O learns to **intervene
> less frequently and receives fewer signals**.

**→ 只学"被拒绝"会越来越保守。必须同时学"该出手却没出手"。**

**关于对比**：
> Incorrectly predicted examples … **augmented with temporally adjacent correctly predicted
> examples** to provide **contrastive evidence**.

**→ 反思不该只看失败，要把失败和相邻的成功配对看。**
