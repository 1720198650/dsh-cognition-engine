# LRN-13 的依据：用错因驱动检索

> 用户要求：这个修改查项目和论文支撑。
>
> **结论：找到一篇 E1（Self-RAG）+ 一个成熟研究方向（反馈驱动查询重写）。
> 但"用 diagnosis 生成检索词"这个具体做法，严格说仍是我们自己的工程判断。
> 所以标 E2，不冒充 E1。**

---

# 一、Self-RAG（arXiv:2310.11511，ICLR 2024）—— 最强依据

## 摘要原文（三段都关键）

**第一段，点出问题**：

> However, **indiscriminately retrieving and incorporating a fixed number of retrieved passages,
> regardless of whether retrieval is necessary, or passages are relevant, diminishes LM versatility
> or can lead to unhelpful response generation.**

**翻译**：不加区分地检索固定数量的内容、**不管检索是否必要**，会**损害模型的多面性**、
或者产生**没用的回答**。

**第二段，给出做法**：

> We introduce … Self-Reflective Retrieval-Augmented Generation (Self-RAG) … trains a single
> arbitrary LM that **adaptively retrieves passages on-demand**, and **generates and reflects on
> retrieved passages and its own generations using special tokens, called reflection tokens**.

**第三段，效果**：

> Experiments show that Self-RAG (7B and 13B parameters) **significantly outperforms state-of-the-art
> LLMs and retrieval-augmented models** on a diverse set of tasks. Specifically, Self-RAG outperforms
> **ChatGPT and retrieval-augmented Llama2-chat** … and it shows **significant gains in improving
> factuality and citation accuracy**.

## 它支撑我们哪件事

| Self-RAG 说的 | 对应我们的问题 |
|---|---|
| **不管需不需要都检索，会损害能力** | **我们现在每次纠正都 `importFromSearch`——正是"不管需不需要"** |
| **按需检索（on-demand）** | LRN-11（用检索结果判断要不要联网） |
| **对检索结果做反思（reflect on retrieved passages）** | LRN-13（用反思结果反过来指导检索） |
| **7B/13B 超过 ChatGPT** | 说明这套机制的价值不靠模型规模 |

**关键一条**：Self-RAG 是 7B/13B 的小模型，**靠"该不该检索"的判断超过了 ChatGPT**。
**这证明"检索策略"本身比模型大小更重要——正是我们该做的事。**

---

# 二、它不支撑什么（必须说清）

**Self-RAG 没有说「用错误诊断生成检索词」。**

它用的是**训练出来的 reflection token**（`Retrieve` / `IsRel` / `IsSup` / `IsUse` 四种），
通过监督学习让模型自己判断：
- 要不要检索
- 检索到的相关吗
- 支撑我的生成吗
- 有用吗

**而 LRN-13 的具体做法是**：把 `diagnosis` 里的关键词抽出来拼查询。

**这是"用规则模拟反思"，不是"训练出反思能力"。**

**两者的区别**：

| | Self-RAG | 我们（LRN-13） |
|---|---|---|
| 反思能力来源 | **训练**（reflection token） | **prompt + 规则** |
| 能不能自己判断"该检索什么" | ✅ | ⚠️ 只能从现有字段（diagnosis/wrong）抽词 |
| 成本 | 要训练 | 0（纯函数） |

**所以我们借的是「思路」，不是「实现」。**

---

# 三、第二个证据：反馈驱动查询重写（成熟方向）

[Agent-Based Query Reformulation: Simulating Feedback and Mitigating Negation Blindness](https://acm-prod.literatumonline.com/doi/10.1145/3805622.3810694)（ACM）

> Agent-Based Query Reformulation: **Simulating Feedback** and Mitigating Negation Blindness

**核心：用反馈信号重写查询。**

**另有一个专门的研究方向**：[Iterative Query Refinement through Closed Loop Feedback](https://lacuna.tiptreesystems.com/direction/iterative-query-refinement/rdr_9224bbce3b414dad80020785e20a5b3f)

> When humans search for information, they rarely expect a perfect answer from a single [query]…

**含义：一次查询命中不了，就该根据反馈改查询——这是检索领域的共识方向。**

**我们的现状正好相反**：`buildSearchQueries` 只压缩原话，**一次成型，没有反馈**。

---

# 四、还有一条间接支撑：AutoGuide

**AutoGuide（arXiv:2403.08978，前面查灵枢时读过）**：

> 可以从**对比轨迹**（同一任务中成功和失败尝试的**配对**）中提炼出有价值的知识

**它做的是"从失败中提炼 guideline"，我们做的是"从失败中提炼检索词"。**

**共同点：失败信息是有价值的输入，不该丢掉。**

---

# 五、诚实分级

| 命题 | 证据强度 | 说明 |
|---|---|---|
| **不管需不需要都检索，会损害能力** | **E1** | Self-RAG 摘要明确 |
| **反思应该参与检索决策** | **E1** | Self-RAG 的 reflection token |
| **查询该按需重写、不是一次成型** | **E2** | 成熟方向，但我拿不到具体论文全文（ACM 付费） |
| **从失败信息里能提炼有用信号** | **E1** | AutoGuide |
| **「用 diagnosis 生成检索词」本身** | **E3** | **这是我们自己的做法，没有论文直接验证** |

**所以 LRN-13 整体标 E2**（有相邻强证据，但具体实现是工程判断）。

---

# 六、一个我们要认的差距

**Self-RAG 的 reflection token 是训练出来的，我们是 prompt 出来的。**

**含义**：

- 它能让模型**自己判断**"这条检索结果够不够用"
- 我们只能**用外部信号**（相似度、命中数、诊断字段）**模拟**这个判断

**所以我们的 LRN-13 一定不如 Self-RAG 那种训练出来的方案准。**

**但我们不能训练（只能调 API）——所以这是"在约束下能拿到的最好做法"。**

**这条要写进文档，不能吹成"我们做了 Self-RAG"。**

---

# 七、设计要改一处

**原来我写的是**：

```
从 diagnosis/wrong/原话三处提关键词，拼 2 条查询
```

**照着 Self-RAG 的思路，还要加一条**：

**③ 检索完之后，要判断"这次检索够不够"** —— 而不是抓了就写库。

```ts
const results = await search(queries);
// 现在的做法：pickSources → fetch → 提炼 → 写记忆
// 该补的：判断这批结果够不够
const adequacy = judgeAdequacy(results, { wrong, diagnosis });
if (adequacy === 'insufficient') {
  // 换关键词再搜一次，或者明确标记"这次没学到有用的"
  return { learned: [], note: '检索结果与错因不匹配' };
}
```

**这对应 Self-RAG 的 `IsRel` / `IsSup` token。**

**成本 +0.5 天 → LRN-13 总共 1 天。**

**而且这个判断不需要模型调用**：可以用"检索结果里有没有出现 diagnosis 的关键词"来判（确定性规则），
跟我们的"零依赖、能单测"原则一致。

---

# 八、结论

**LRN-13 从 E3 升到 E2。**

| 依据 | 强度 |
|---|---|
| Self-RAG：不顾需要都检索会损害能力（7B 超 ChatGPT） | **E1** |
| 反馈驱动查询重写是成熟方向 | E2 |
| AutoGuide：失败信息有价值 | E1 |
| **「用 diagnosis 生成检索词」是我们自己的做法** | **E3** |

**并且设计加一条**：检索完要判「够不够」，不够就明确标记没学到——**不能抓了就写库**。

**这是我们跟 Self-RAG 的最大差距**（它训练出判断力，我们只能用规则模拟）。

**但"检索策略比模型大小重要"这一点（7B 超 ChatGPT）说明这条路是对的。**
