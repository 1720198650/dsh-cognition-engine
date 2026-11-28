# M9-C 的支撑：三路候选融合 / 检索充分性 / 语感立场过滤

> M9-C 三项：`LRN-16`（检索后判够不够）、`LINK-07`（语感用立场过滤）、
> `LINK-08`（三路合并成单一 Candidate 管道）。

---

# 一、LINK-08：必须用 RRF，不能比原始分数

## 我们的三路分数确实不在同一尺度

| 路 | 分数来源 | 量纲 |
|---|---|---|
| 记忆 | `RecallHit.score`（BM25-ish） | **不归一化**，可能 >1 也可能很小 |
| 资料 | 切块匹配分 | 另一套算法 |
| 准则 | `score + recencyBonus` | 评分制，含加成，能到 10+ |

**直接比这三个数没有意义**——就像拿 L2 距离和 BM25 分数比大小。

## 支撑（三方一致）

**DACKAR**（项目）：
> `RRF is rank-only — it does not rely on raw similarity scores, making it **robust when
> different views return scores on incompatible scales (e.g. L2 distance vs. BM25 score)**`

**ranknexus**（项目）：
> `Reciprocal Rank Fusion (RRF) solves this by **using only rank positions, not raw scores**`

**Azure AI Search**：
> `RRF is used when two or more queries execute in parallel, such as hybrid queries and
> multiple vector queries`

## 实现

`src/candidate.ts`：

```ts
export const RRF_K = 60;   // 标准值

export function fuseRrf(groups, k = RRF_K): FusedCandidate[] {
  // fused(d) = Σ_i 1 / (k + rank_i(d))
}
```

**`rankGroup()` 负责把一路候选按 rawScore 排好并赋 1-based rank**——
因为 RRF 只信排名，输入必须已排序。

**测试钉住了核心性质**：`rawScore 0.3` 和 `rawScore 12` 的两条，如果各自都在本路 rank=1，
**融合分必须相等**。不能因为 12 > 0.3 就排前面。

## ⚠️ 但**没有接进注入主流程**

**这一点必须说清，不能让人以为已经生效。**

现状：三路是**分段渲染**的（记忆一段、资料一段、准则一段），**没有跨路比较分数的地方**，
所以**不接也不会出 bug**。

`candidate.ts` 是**为 UNIFY-01 准备的**（M10 的统一实体骨架）。
现在接反而增加复杂度。

---

# 二、LRN-16：检索后判够不够

## 支撑

**Toward Provably-Optimal Stopping Criteria for Iterative RAG**（Zenodo）：
> `no stopping policy — heuristic, learned, or otherwise — can achieve the same reliability
> with fewer expected retrieval rounds than the **SPRT rule**`
>
> `be formalized as a **sequential hypothesis test**`

**SPRT**（序贯概率比检验）是最优停止准则。

**Confidence as Control**（CMU）：
> `"when to retrieve" is best understood as a decision about the **expected value of
> non-retrieval**`
>
> `both SELF-RAG and SEAKR also belong here because their reflection or uncertainty signals
> are **reused after retrieval** to critique and prioritize external evidence`

**所以「够不够」的判断标准不是「还想不想搜」，是「不搜的代价有多大」。**

## 实现：SPRT 的工程近似

```ts
export function judgeSufficiency(query, hits, opts?): SufficiencyVerdict {
  // 1. 命中数 < 2 → 不够（样本太少，谈覆盖率没意义）
  // 2. 抽不出关键词 → 够（没法判，不编「缺什么」）
  // 3. 关键词覆盖率 ≥ 0.6 → 够
  // 4. 否则 → 不够，并列出 missing
}
```

**为什么返回 `missing` 而不只是布尔**：
调用方拿到「缺什么」才能换 query 重搜；只说「不够」它只会原地重试。
DiscoBench（`arXiv:2606.27669`）里 `DirectAsk` 只有 0.7——**反复搜而不问比直接猜还差**。

## 实现期踩的坑：中文关键词被切碎

第一版直接：

```ts
for (const m of query.matchAll(/[\u4e00-\u9fa5]{2,6}/g)) { ... }
```

**中文没有空格，正则贪婪匹配**，结果：

```
「这个变电站怎么防小动物」→ ["这个变电站怎", "么防小动物"]
```

**词被切断了**，覆盖率算出来是错的。

**修**：**先删停用词，再按标点/空格切段，段内再取 2~6 字**：

```
「这个变电站怎么防小动物」→ ["变电站", "防小动物"]
```

---

# 三、LINK-07：语感用立场过滤

## 为什么必须过滤

语感样本从外部语料抓（漫游线），可能包含违反 `forbid` 的内容。
**不过滤等于引擎自己在教模型违规。**

## 支撑：sepia（项目）的做法

> `a direct conflict between a persona move and the venue register is **surfaced**...`
>
> `name both rules in the report and **leave the choice to the user**`
>
> `the conflict is reported as **Persona cost:**`

**关键不是「过滤掉就算」，是「说清因为哪条规则丢了什么」。**

**静默丢弃会让人以为语料不够，实际是被规则挡了。**

## 实现

```ts
// voice.ts
renderFiltered(maxChars, count, isBlocked?) : { text, dropped }
```

**返回 `dropped`**（每条带 `reason`），而不是静默过滤。

### 一个必须承认的错：第一版丢了「按出处去重」

`pick()` 原来的逻辑有三层：
1. `isVoiceWorthy` 过滤
2. 按 likes 排序
3. **按出处（url）去重**——「三条都来自同一个视频学到的是那个圈子的腔调」

**我第一版另写了一套选样逻辑，只保留了 1、2，丢了 3。**

**测试钉住了它**：同一个 url 三条 + 另一个 url 一条，渲染出来不能全是同一个 url 的。

修法：**给 `pick()` 加可选过滤参数**，`renderFiltered` 复用 `pick()`，不另写。

### 已接进注入流程

`index.ts` 的 `voiceText` 计算改成：

```ts
const voiceResult = voice.renderFiltered(config.voiceMaxChars, 3, (text) => {
  const v = stance.violates(text);
  return v.violates
    ? { blocked: true, reason: `违反 forbid「${v.rule?.text}」（命中「${v.word}」）` }
    : { blocked: false };
});
```

**这是本次唯一真正接线的项。**

---

# 四、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| RRF 只看排名，适合不同量纲的结果融合 | **E1** | DACKAR / ranknexus / Azure 三方一致 |
| 检索停止应该用序贯假设检验（SPRT） | **E1** | Stopping Criteria for Iterative RAG |
| 「什么时候检索」是「不检索的期望值」判断 | **E1** | Confidence as Control (CMU) |
| 人格与规则的冲突要 surfaced，不是静默丢 | **E1（项目）** | sepia |
| RRF 常数 60 | **E1** | 原论文实践值 |
| 覆盖率门槛 0.6 / 命中门槛 2 | **E3** | 工程判断，论文没给具体值 |
| 「先删停用词再切词」 | **A（实测）** | 第一版把「这个变电站怎么防小动物」切成两段错的 |

---

# 五、诚实边界

- **LINK-08 没有接进注入流程**。`candidate.ts` 提供 RRF 能力，但当前三路是分段渲染、
  没有跨路比较，所以**不接也不出 bug**。接它是 UNIFY-01（M10）的事。
- **LRN-16 没有接到任何调用点**。`judgeSufficiency` 写好了、测过了，但**没有地方在
  「检索完之后」调它**。现状是 LRN-11 在「检索之前」做三档路由，两者还没串起来。
- **LINK-07 已接线**，但**语感库现在是空的**（0 条样本），所以过滤逻辑**在真实数据上
  一次都没跑过**。它只在测试里验证过。
- **`dropped` 现在没有输出路径**——算出来了但只存在于局部变量里，
  不会写日志也不会显示在面板上。也就是说「说清丢了什么」这一步**还没真正实现给用户看**。
- 关键词覆盖率是**字符级包含判断**，`「防小动物」` 和 `「小动物」` 会被算成不同关键词，
  覆盖率会偏低。这是粗糙代理，不是语义匹配。
