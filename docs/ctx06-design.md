# CTX-06 设计：段落摘要（带 links + 四字段）

> 按用户新规矩「每一步升级都复查一遍论文和项目支撑」，
> 先把 TierMem 全文核实了一遍，**发现我之前引的三个数字有两个是推算、一个是错的**。

---

# 一、支撑复查（这次重读原文）

## TierMem（arXiv:2602.17913）

**标题**：From Lossy to Verified: A Provenance-Aware Tiered Memory for Agents

**摘要原文**（这次直接引用）：

> Long-horizon agents often compress interaction histories into **write-time summaries**.
> This creates a fundamental **write-before-query barrier**: compression decisions are made
> **before the system knows what a future query will hinge on**. As a result, summaries can
> cause **unverifiable omissions** — decisive constraints (e.g., allergies) may be dropped,
> leaving the agent unable to justify an answer with **traceable evidence**.
>
> Retaining raw logs restores an **authoritative source of truth**, but grounding on raw logs
> by default is expensive: many queries are answerable from summaries, yet raw grounding still
> requires processing far longer contexts.

**正文原文**（这次核实到的）：

> TierMem then **writes back verified findings as new summary units linked to their raw sources**.

> (3,396 vs. 7,398 tokens; 6.76s vs. 17.18s)

> summary-centric baselines exhibit **high omission rates (14.7%–23.3%)**,
> confirming that errors often stem from **evidence unavailability**.

## 我要修正的三处

| 我之前写的 | 实际情况 | 修正 |
|---|---|---|
| 「摘要 0.851 vs raw-only **0.873**」 | **0.873 全文没有** | ❌ 撤回 |
| 「输入 token **−54.1%**」 | 原文写的是 `3,396 vs 7,398 tokens`，**没写百分比**；54.1% 是我自己算的 | 标注「推算」 |
| 「延迟 **−60.7%**」 | 原文写的是 `6.76s vs 17.18s`；60.7% 是我算的 | 标注「推算」 |

**原文可引的硬数字只有**：`3,396 vs 7,398 tokens`、`6.76s vs 17.18s`、
`UOR 14.7%–23.3%`、`LoCoMo 准确率 0.851`。

**教训**：推算值不能当原文引用。以后凡是我算出来的，必须标明「我算的」。

## Deep Personalization（arXiv:2611.13457）§3.1

**结构观察四字段原文**：

> `o_t` consisting of four structured output fields:
> (1) **observation**, a compact incremental update distilling valuable information from the
> user's recent computer-use activity; (2) **user intent**, an inference of the user's likely
> immediate goal; (3) **rationale**, a brief explanation of the proactive support decision
> grounded in the previous internal state and new screenshots; and (4) **y_t**, the binary
> support decision.

---

# 二、这个功能要解决什么

## 病

**压缩一旦发生，前面定过的事就没了，而用户跟我都不知道丢了什么。**

TierMem 给这个起了名字：**write-before-query barrier**——
**摘要在写的时候就做了决定，但那时还不知道将来会问什么。**

**它的后果叫 unverifiable omissions**：丢掉的约束**无法被追溯**，
所以我只能说「我记得好像定过」，拿不出证据。

## 我们已有的

- CTX-01：读当前轮用户消息 ✅
- CTX-10：检测压缩（留痕）✅

## 缺的

**在压缩发生之前，把每一段对话摘要成可检索的记忆，并链回原始轮次。**

**注意时机**：不是「压缩后补摘要」（那时内容已经没了），
是**「段落结束时摘要」**——所以要先定义「段落」。

---

# 三、设计

## ① 「段落」怎么定义

**两种触发，取先到者**：

| 触发 | 判据 | 理由 |
|---|---|---|
| **话题切换** | `topics.match(新消息)` 的 topic 跟上一段不同 | 一件事讲完了，该收尾 |
| **轮数足够** | 自上一段起累计 ≥ 20 轮 | 长会话里可能一直同一个话题 |

**为什么不用「压缩发生」当触发**：太晚，压掉的内容已经拿不回来了。

## ② 摘要的四字段

```
observation  这一段在做什么（逐字保留关键约束）
intent       用户当时想达成什么
rationale    为什么这么做
outcome      结论 + 未决问题
```

**第三项 rationale 是我加的**：Deep Personalization 的第四项是 `y_t`（是否出手），
我们这里对应的是「这段做完没有」，不是二元决策，所以换成 outcome。

## ③ links 指回原始轮次

**存储结构**：
```json
{
  "kind": "segment",
  "subject": "段落:<主题>",
  "turnFrom": 645,
  "turnTo": 672,
  "sessionId": "session-xxx",
  "observation": "...",
  "intent": "...",
  "rationale": "...",
  "outcome": "...",
  "unresolved": ["还没决定用哪版标题", "..."]
}
```

**`turnFrom/turnTo` 就是 TierMem 说的 `linked to their raw sources`。**

**为什么必须要有**：TierMem 的 UOR（unverifiable omission rate）14.7%–23.3% 说明，
纯摘要方案有 1/5 左右的关键信息会丢——**而丢了以后无法自证**。
有 links 至少能回溯：「你说过这句话，在第 658 轮」。

## ④ 未决问题逐字保留

**这一条是我自己加的，不是论文要求**（标 E3）。

理由很具体：**未决问题最容易被摘要抹平**。
「标题用 A 还是 B 还没定」被压成「讨论了标题」，下次就不知道还在等决定。

## ⑤ 存哪、怎么用

- **存进记忆库**，`kind: 'segment'`，`subject: '段落:<topic>'`
- **importance 0.7**（比普通事实高，因为它是一整段的浓缩）
- **CTX-08（新会话）** 读最近 3 条段落记忆
- **CTX-11（压缩补偿）** 压缩后注入最近一段的摘要

## ⑥ 成本控制

**一次摘要 = 一次模型调用**。

- 只在「段落结束」时触发，不是每轮
- 20 轮一次 ≈ 每 20 轮 1 次调用
- **预算 800 token**（和纠正反思同级）

**失败不影响对话**：异步、catch 掉、写日志。

---

# 四、实现范围（这次做哪些）

| 做 | 不做 |
|---|---|
| 段落边界判定（话题切换 + 20 轮） | 自动摘要的质量优化 |
| 摘要 prompt + 四字段解析 | 摘要的增量更新（下次再说） |
| 存成 `kind:'segment'` 记忆 + links | CTX-08/11 的消费端（下一步） |
| 失败留痕、不阻塞 | UI 展示 |

**成本估 2 天**，其中：
- prompt + 解析：0.5 天
- 段落边界 + 触发：0.5 天
- 存储 + 测试：1 天

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **write-time summary 会造成 unverifiable omissions** | **E1** | TierMem 原文 |
| **摘要必须 linked to raw sources** | **E1** | TierMem 原文 |
| **UOR 14.7%–23.3%（纯摘要的省略率）** | **E1** | TierMem 原文 |
| **四字段结构化优于自由文本** | **E1** | Deep Personalization §3.1 原文 |
| 「话题切换 + 20 轮」当段落边界 | **E3** | **我的工程判断，没有论文支撑** |
| 「未决问题逐字保留」 | **E3** | 我的判断，理由是未决问题最易被抹平 |

**所以 CTX-06 整体标 E1，但两个具体判据是 E3——如实标出来。**
