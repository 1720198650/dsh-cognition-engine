# Deep Personalization 还能吸收什么（第二批：Limitations + 官方 prompt）

> 补上第一批没挖的：**Limitations 全文**和**Appendix B 的 prompt 原文**。
>
> **结论：又找到 5 条可吸收的，其中两条是"治我们的病"的。**

---

# 一、官方 prompt 原文里藏着的四条设计

## 原文（Proposition Synthesis Prompt）

> You maintain a grounded model of a user's work context.
> **Infer only claims supported by the supplied observations.**
> **Preserve named tools, documents, projects, people, and tasks**
> **because they improve later retrieval.**
> Return JSON only.
>
> Analyze these observations about {user_name}:
> Every observation begins with a stable "[observation_id=…]" marker.
> Return up to max_propositions non-overlapping propositions as:
> `{"propositions":[{"proposition":"...","reasoning":"...",`
> `"confidence":1,"decay":1,"observation_ids":["id"]}]}`
>
> **Each proposition must cite only the observation IDs that directly support it.**
> **Confidence is 1-10 evidence strength.**
> **Decay is 1 for short-lived context and 10 for durable context.**
> **Be conservative and do not treat visible content as proof of a lasting preference.**

## 设计 ①：「看到 ≠ 偏好」★ 这条最治我们的病

> **Be conservative and do not treat visible content as proof of a lasting preference.**

**翻译：保守——不要因为看到某样东西，就当成用户的持久偏好。**

### 为什么这条对我们特别重要

**我们的病**：用户说一次「先给结论」，我们就记成"用户偏好结论在前"，
**然后在所有场合都这么干——包括他只想闲聊的时候。**

**这不是个例**。任何"用户说了一次就存成准则"的机制，都有这个风险。

**而且我们的准则里已经有这条**（`boundaryEnvs` 就是"在什么环境下适用"），
**但 prompt 里没有明确要求"别过度泛化"。**

**具体改法**：在反思的 prompt 里加一条硬约束：

```
不要把"这一次的具体情况"当成"用户的持久偏好"。
如果这条经验只适用于当前任务/当前站/当前批次，写进 trigger 里限定范围，
不要写成通用规矩。
```

**这条能直接减少"准则过度泛化"这个病。**

## 设计 ②：`decay` 是**命题自己声明的属性**

> **Decay is 1 for short-lived context and 10 for durable context.**

**一条命题自带"我该多快淡出"**：短期的给 1，持久的给 10。

### 对照我们

**我们的所有记忆统一半衰期 7 天。**

**这是我们一个明显的粗糙处**：
- 「这个站这批照片要按时间排序」——**短期，做完就该淡**
- 「配对要同机位」——**持久，不该淡**

**现在它们衰减速度一样。**

**改法**：`TemporalFact` 加 `decay` 字段（1-10），衰减时按它缩放。

**成本：0.5 天**（加字段 + 改衰减函数 + 迁移时为存量补默认值）

## 设计 ③：**必须引用支撑观察的 id**

> **Each proposition must cite only the observation IDs that directly support it.**

**每条命题必须写明"我是从哪几条观察推出来的"。**

### 对照我们

**我们有 `anchor`（单一出处），但没有"支撑集"。**

**区别**：
- `anchor`：这条记忆来自哪句话（**一个点**）
- `observation_ids`：这条规律由哪几条观察支撑（**一组点**）

**这正是"观察 vs 命题二分图"的边**（第一批提过，并进 UNIFY-01）。

## 设计 ④：**保留具名实体以提高检索命中**

> **Preserve named tools, documents, projects, people, and tasks because they improve later retrieval.**

**保留具体名词**（工具名/文档名/项目名/人名/任务名），因为**它们是检索的抓手**。

### 对照我们

**我们的记忆是自然语言句子**，entities 没有单独抽。

**后果**：查"银三角"时，如果那条记忆写的是"那个站"，搜不到。

**改法（轻量版）**：不建实体图，只在入库时**确保具名实体不被摘要掉**。

**成本：含在 MEM-12（scene 标签）里，顺手做**

---

# 二、Limitations 里挖到的三条

## 局限 ①：用户要能看见"学到了什么" ★★★

> several also wanted **greater visibility into what the system had learned** and
> **more opportunities to participate in the learning process**.
>
> … enabling users to **inspect, correct, forget, or otherwise shape** an agent's learned
> behavior **without imposing substantial cognitive or interaction costs**.
>
> Promising directions include **lightweight explanations of why an intervention was suggested**,
> **editable representations of learned preferences**, and controls that let users adjust
> the **scope and pace** of personalization.

**它自己承认的缺陷**：用户看不见系统学到了什么，也没法参与。

**要的三个东西**：
1. **轻量的"为什么建议这个"解释**
2. **可编辑的"学到的偏好"表示**
3. **调节个性化范围和节奏的控件**

### 对照我们

| 它说的 | 我们有吗 |
|---|---|
| 看得见学到了什么 | ⚠️ 面板能看准则（1 条）和记忆（179 条），**但看不出"为什么"** |
| 可编辑 | ✅ 面板能改准则、删记忆 |
| **轻量解释"为什么建议这个"** | ❌ **没有** — 注入时没有解释 |
| 调节范围/节奏 | ⚠️ 有一堆开关（injectMode/学**习档位**），但**没组织成"范围/节奏"** |

**这条最该吸收的是"轻量解释"**：

**比如注入时我可以说一句**：
```
（本次注入：发版六步。因为你这句提到"发版"）
```

**或者更省**：不出声，但面板上点开准则能看到"这条是因为你在 11-18 说了 X 而形成的"。

**我们有 `anchor`，能做到——只是没展示。**

**成本：0.5 天（面板加"为什么"展开）** —— **但 UI 按你的决定留最后**

**所以这条不急，记着。**

## 局限 ②：增强而非替代 ★★★

> poorly designed proactive assistance could encourage users to
> **trade understanding and independent thought for convenience**.
>
> … **Such interventions support the user's own learning process rather than simply
> completing the task on their behalf.**

**"增强用户"vs"代替用户"的分界线：是帮他自己学，还是替他把活干了。**

**而且它给了一个评估标准的修正**：

> This also calls for evaluation criteria that capture **learning, agency, and sustained benefit**
> in addition to **immediate suggestion acceptance**.

**评估不该只看"建议被接受率"，还要看"用户能力有没有增强"。**

### 对我们的意义

**这条直接印证了你的立场**：「少操作 > 多按钮」**不等于**「替用户做所有决定」。

**分界**：
- ✅ **自动化的**：记住、检索、格式、重复劳动
- ❌ **不该自动的**：配对判断（要你确认）、标题措辞（要你定）、哪些照片算"后"

**我们的相片文档流程正好是这个分布**：我出成品稿，你在 Word 里微调。

**这条不用改代码，但要在文档里写清"哪些自动化、哪些不"。**

## 局限 ③：隐私张力

> access to richer user context and feedback can improve personalization,
> but broader observation [raises privacy concerns]

**它自己承认：看得越多越准，但越有隐私问题。**

**对我们的意义**：我们已经在 README 里该写清"它会看什么"（之前 OPS-01 提过"风险告知"应该进 README）。

---

# 三、该吸收的五条（排序）

| 排名 | 内容 | 对我们的作用 | 成本 |
|---|---|---|---|
| **1** | **「看到 ≠ 持久偏好」写进反思 prompt** | **直接治"准则过度泛化"** | **0.2 天（改 prompt）** |
| **2** | **`decay` 从全局半衰期改成命题自带**（1-10） | 短期经验不该和长期规律同速衰减 | 0.5 天 |
| **3** | **命名实体不被摘要掉** | 检索抓手（查"银三角"能命中） | 含 MEM-12 |
| **4** | **命题引用支撑观察 id** | 就是二分图的边 | 含 UNIFY-01 |
| **5** | **轻量解释"为什么注入这条"** | 用户能看见为什么 | 0.5 天（面板，UI 延后） |

**第 1 条成本最低、最治本，应该并入 LRN-09 或 REF-06 的 prompt。**

---

# 四、一句话

**官方 prompt 里那句「Be conservative and do not treat visible content as proof of a
lasting preference」，比它整个架构更能治我们的病——**

**因为我们最容易犯的错，就是把你一次的具体纠正，写成一条放之四海的规矩。**

**而它自己的 Limitations 也老实说了：用户看不见系统学到了什么，
这是"深度个性化"目前最大的缺陷。**

**我们的面板能看准则和记忆，但看不出"为什么"——这条我们有锚点，只是没展示。**
