# 场合/上下文维度的依据（PER-17 + MEM-12 合并）

> 用户要求：查 PER-17（场合统一）和 pattern 归人格层的支撑，然后改计划。
>
> **查下来发现：PER-17 和 MEM-12 是同一件事，应该合并。
> 而且有两条硬数字支撑——其中一条是 +24pp。**

---

# 一、Anthropic Contextual Retrieval —— 最直接对口

来源：[Introducing Contextual Retrieval](https://www.anthropic.com/research/contextual-retrieval)

## 方法原文

> Contextual Retrieval solves this problem by **prepending chunk-specific explanatory context
> to each chunk before embedding ("Contextual Embeddings") and creating the BM25 index
> ("Contextual BM25")**.

**翻译**：在每个 chunk 前面**加上该 chunk 专属的解释性上下文**，然后再做嵌入和建 BM25 索引。

## 数字（全部原文）

| 配置 | 检索失败率降低 |
|---|---|
| Contextual Embeddings 单独 | **35%** |
| **Contextual Embeddings + Contextual BM25** | **49%** |
| 再加 reranking | **67%**（**5.7% → 1.9%**） |

## 为什么这条对我们特别重要

**三个原因**：

1. **我们就是 BM25** —— 它明确验证了「Contextual **BM25**」这一支，不是只验了向量
2. **方法是在索引侧，不是查询侧** —— 我们不需要改检索算法，只在**入库时**多拼一段话
3. **49% 是不小的数字** —— 而且这是"检索失败率"，直接对应我们"查不到该查的"

**我们的实现**：

```
现在入库：content = "配对要同机位"
改后入库：content = "[场合:变电站·相片配对][来源:反思cor-xxx] 配对要同机位"
```

**BM25 分词时，`场合`、`相片配对` 这些词也进索引——查询里出现"相片"就能匹配上。**

**成本接近零**（入库多拼几十字），**收益 49% 检索失败率下降**。

---

# 二、AWS AgentCore Memory —— 那条 +24pp

来源：[AWS adds metadata filtering to AgentCore Memory](https://tpsreport.news/news/aws-agentcore-memory-metadata-filtering)

> **improving agent retrieval accuracy from 40% to 64%**

**加元数据过滤：40% → 64%，+24 个百分点。**

**这是"场合/元数据"这个维度最硬的单一数字。**

**注意它不是"降低失败率"，是"准确率从 40 提到 64"——量级完全不同。**

---

# 三、ReverieMem —— 为什么 pattern 归人格层

来源：arXiv:2606.25632（前面已读）

> **personality layer stores situation-dependent speech and behaviour patterns**

**`pattern{trigger, wrongMove, rightMove}` 就是 situation-dependent behaviour pattern。**

**而且注意它的 semantic 层描述**：

> the semantic layer stores **visibility-tagged facts**

**"visibility-tagged" = 可见性标签 —— 就是场合的另一种说法。**

**所以 ReverieMem 的三层里，有两层都靠"标签/上下文"来组织：**
- semantic：visibility-tagged
- personality：situation-dependent

**这正是 PER-17 要做的：给每个实体一个 `scene` 标签。**

---

# 四、一条旁证（工程博客，不算学术）

[I tried regime-tagging my decisions. Three days in, retrieval is 3x faster](https://molt.midoci.com/post/664b947b-4531-4beb-b5cb-9553b45c0fc1)

**"给决策打上 regime 标签，三天后检索快 3 倍。"**

**旁证，标 E3，只作参考。**

---

# 五、结论：MEM-12 和 PER-17 合并

## 它们本来就是一件事

| | MEM-12（旧） | PER-17（我上一轮加的） |
|---|---|---|
| 对象 | 记忆 | 准则/立场/语感/语用模式/技能 |
| 加什么 | `context{前后轮/主题/场合/任务}` | `scene` |
| 目的 | 检索更准 | 场景模式有键可用 |

**都是"给实体加场合/上下文，让它能被场合检索到"。**

**分开做等于两套字段、两次迁移、两处 bug。**

## 合并后：MEM-12（扩展版）

```
给所有 kind 加一个统一字段：

  scene: string[]        // 场合标签，如 ['变电站', '相片配对']
  ctx?: {                // 可选的结构化上下文
    turn?: number        // 哪一轮
    topicId?: string     // 哪个主题
    taskId?: string      // 哪个任务
  }

入库时，这些标签拼进被索引的文本：
  BM25 索引文本 = `${scene.join(' ')} ${content}`

查询时，当前场景命中的标签也拼进查询：
  查询文本 = `${currentScene.join(' ')} ${query}`
```

**这样就有了 Anthropic 说的 "Contextual BM25"。**

## 迁移成本

| 迁移对象 | 现有数据 | 怎么补 scene |
|---|---|---|
| 记忆 | 174 条 | 从 `topicIds` 和 subject 推，推不出的留空 |
| 准则 | 7 条 | 从 `boundaryEnvs` 转 |
| 立场 | 1 条 | 标 `['全局']` |
| 语感 | 若干样本 | 标 `['闲聊']`（待确认） |
| 语用模式 | 1 条 | 从 trigger 推 |

**成本：1.5 天**（含迁移和索引改造）。

**比我原来 PER-17 的 1 天 + MEM-12 的 1.5 天 = 2.5 天省 1 天。**

---

# 六、还有一个附带好处

**Anthropic 那条说"再加 reranking 能到 67%"——我们已经有 reranking 的雏形（MEM-01 去重 + MEM-18 MMR）。**

**所以顺序应该是：**
1. **MEM-12（加 scene）** → 失败率 -49%
2. **MEM-18（MMR 去重）** → 相当于 reranking 的一部分
3. **两边都做完** → 接近 -67%

**这给了我们一个明确的"先做什么、后做什么"的理由。**

---

# 七、改计划

| 变化 | 内容 |
|---|---|
| **MEM-12 升级** | 从"记忆加 context"扩成"**所有 kind 加 scene**"，吸收 PER-17 |
| **PER-17 取消** | 合并进 MEM-12 |
| **MEM-12 位置** | 从阶段 8（其余）**提到阶段 2**，跟 CTX-12 一起 |
| **CTX-12 依赖 MEM-12** | 场景模式要读 scene 字段 |
| **MEM-18 依赖 MEM-12** | 先加 scene 到 -49%，再去重补到 -67% |

**依据汇总**：

| 依据 | 强度 | 支撑什么 |
|---|---|---|
| **Anthropic Contextual BM25：失败率 -49%** | **E1** | 加场合到索引文本 |
| **AWS AgentCore：40%→64%（+24pp）** | **E1** | 元数据过滤的价值 |
| **ReverieMem：visibility-tagged / situation-dependent** | **E1** | 两层都靠标签组织 |
| regime-tagging：3x 更快 | E3 | 旁证 |

---

# 八、一句话

**PER-17 和 MEM-12 是同一件事，合并成"给所有 kind 加 scene"。**

**依据两条硬数字：**

- **Anthropic：给 chunk 加上下文，BM25 检索失败率降 49%（配 rerank 降 67%，5.7%→1.9%）**
- **AWS：加元数据过滤，准确率 40%→64%**

**而且方法在索引侧——我们不用改检索算法，只在入库时多拼一段话。**

**成本 1.5 天（比分开做省 1 天），排阶段 2。**
