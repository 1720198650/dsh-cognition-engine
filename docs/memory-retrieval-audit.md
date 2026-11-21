# 记忆检索审计：怎么取的、有支撑吗、能不能溯源（2026-11-21）

---

## 一、记忆怎么取的（代码实测）

### 打分公式

```ts
score = 0.6 × BM25相似度
      + 0.2 × importance
      + 0.1 × 时间衰减
      + 0.1 × 饱和激活度   // activation / (1 + activation)
```

排序后取 top-k（默认 5），只对 `similarity ≥ 0.12` 的命中做激活度强化。

### 三个工程细节（都有注释依据）

| 细节 | 为什么这么写 |
|---|---|
| **BM25 而不是余弦** | 注释原文：前一半标题「余弦 49.7% → BM25 77.0%（**+27.3pp**）」；标题+怎么处理「76.4% → 89.2%」 |
| **k1=1.2 / b=0.5** | 「在本项目 **212 个真实章节**上网格搜索」；短文本语料长度差异小，所以 b 取低 |
| **时间权重 0.1 而不是 0.25** | 「衰减 0.25 压过重要度 0.15，结果是**新而无关压过旧而重要**，与记住的初衷相反」 |
| **激活度用 x/(1+x)** | 「Math.min(1, activation) 让召回 10 次后打分不再增长，却同时让 autoArchive 永久豁免它，两个语义在 1.0 处撞车」 |
| **IDF 只对可见候选统计** | 避免归档/过期条目污染 IDF |

---

## 二、有支撑吗

### 有支撑的部分

| 项 | 支撑 |
|---|---|
| BM25 本身 | Robertson & Zaragoza 的概率检索框架（`docs/research-bm25-retrieval.md`，331 行） |
| 中文分词 | Lucene CJKBigramFilter 同类做法 |
| 余弦 → BM25 | 我们自己在 212 章节上的实测网格搜索（+27.3pp） |
| 时间/重要性权重 | Zep/Graphiti 的时效建模（arXiv:2501.13956）同类思路 |

### 没有支撑、属于经验调整的部分

| 项 | 现状 | 问题 |
|---|---|---|
| **四个权重 0.6/0.2/0.1/0.1** | **人工调的经验值** | k1/b 有 212 章节网格搜索，**这四个权重没有**——同一个项目里，一个参数搜过、一个没搜过 |
| **排序标准** | 语义相似度 | **MeClear 的批评**：传统检索「优化语义兼容性而非下游效用」，会把过时、误导的证据带进上下文 |
| **没有 hitRate** | 不知道这条记忆过去有没有帮上忙 | 这是 MOD-01 要修的 |

**一句话**：**BM25 那层是有论文和实测的，加权那层是拍的。**

---

## 三、能不能链到原文？—— **不能，这是硬伤**

### 实测

```
记忆总数 139 条
带 anchor 的：0 条
```

### 原因：`TemporalFact` 结构里根本没有 anchor 字段

实际存的字段是：

```
id / subject / content / hash / validFrom / validTo / recordedAt
supersededAt / supersededBy / supersedeReason / tags / source
importance / scope / workspaceId / sessionId / activation
archived / lastAccessedAt / topicIds
```

**没有 `anchor`、没有 `quote`、没有原文引用。**

`source` 只有粗粒度值：`user` / `agent` / `reflection` / `import` / `unknown`
——**告诉你是「谁说的」，不告诉你「哪句话」**。

### 更刺眼的是：Anchor 接口存在，但没接上

`src/learning.ts:26`：

```ts
export interface Anchor {
  type: 'source' | 'turn' | 'tool';
  ref: string;      // 资料块 id / 回合 id / 工具调用 id
  quote: string;    // 逐字引文
}
```

**学习候选带 anchor，写进记忆时丢了。**

候选 → 记忆的转换只保留了 `content`，`anchor` 被丢弃。

---

## 四、这跟我们的卖点直接冲突

我们一直说「双时态、可回溯」。核查后准确的说法是：

| 能力 | 真的吗 |
|---|---|
| 回溯「这条被谁取代了」 | ✅ 真的（supersededBy + supersedeReason） |
| 回溯「这条是什么时候记的」 | ✅ 真的（recordedAt / validFrom） |
| **回溯「这条来自哪句话」** | ❌ **做不到** |

**「可审计」只到「何时、被谁取代」，没到「凭什么这么说」。**

而这正是 Anthropic 那篇强调的：摘要入表保真 **41/57**，逐字引用 **57/57** ——
**保真度靠的是引文，不是摘要**。我们没有引文。

---

## 五、要修的三件事

| id | 事项 | 成本 | 依据 |
|---|---|---|---|
| **MEM-09** | **`TemporalFact` 加 `anchor?: { type, ref, quote }`**，写记忆时从 learning 候选透传 | 半天 | Anthropic 41/57 vs 57/57 |
| **MEM-10** | **加接口 `/memory/:id/source`**：按 anchor 取回原文（turn 文本 / 资料块 / 工具调用） | 1 天 | 同上 + Linger「必须能搜到原始材料」 |
| **MEM-11** | 四个权重做网格搜索（像 k1/b 那样），别用拍的 | 半天 | 项目内的一致性要求 |

**MEM-09 是地基**——没有 anchor，MEM-10 无从查起。

---

## 六、一句话

**取的方式是好的（BM25 有论文、参数搜过），加权那层是拍的，溯源那层是空的。**

**「这条记忆凭什么这么说」现在答不上来——这是比检索准不准更严重的问题。**
