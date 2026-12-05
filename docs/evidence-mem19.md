# MEM-19 的支撑：为什么必须存原文

> 现状：`ingest()` 存的是**提炼后的事实**，原文随即丢掉。
> 后果：想回查「当时到底怎么说的」→ 没了；摘要写歪了 → 无从核对。

---

# 一、最直接的一条：溯源在写入时就被销毁了

## BPMA（Bitemporal Provenance Memory Architecture, Zenodo）

> `they treat memory as a **mutable cache of extracted facts**, so **provenance is
> destroyed at write time** and history is destroyed at update time`

**这句话精确描述了我们的现状**：

```ts
ingest({ content: '电压等级查名单，不再靠水印', subject: '照片文档' })
//         ↑ 这是提炼后的结论
//           用户原话「电压等级在这个文件里，这次站名之前加上电压等级」没了
```

**「可变的事实缓存」= provenance 在写入那一刻就没了。**

---

# 二、做法：存原文 + 指针

## Verbatim（项目）

> `Verbatim never generates memory content - it stores **verbatim source text, derives
> claims with pointers to exact spans**`
>
> `reports degraded lanes honestly instead of silently serving weaker results`

**「存原文，从原文派生声明，带指向精确片段的指针」**——这就是我们的 `rawId`：

```
记忆（提炼后的事实）  ──rawId──▶  原文（verbatim）
   mem-xxx                          vrb-<hash前12位>
```

**多条记忆可以指同一段原文**（一个规定被拆成三条事实是常态），所以按 hash 去重。

## dual-mem（我们的资料库 `[src-35]`）—— 分层蓝图

> `system1 与 dual 的每次写入共享一个流程: **保留 L0 原文** → 生成候选 → JEV 批量裁决
> → 追加版本并链接历史`
>
> | 层 | 保存内容 |
> |---|---|
> | **L0_RAW** | **原始来源证据** |
> | L1_FACT | 显式事实、独立事件、明确意图 |
> | L2_PROFILE | 用户身份、状态、画像维度 |
> | L3_DERIVED | 跨证据模式、推导、摘要 |
>
> `所有 reconcile **保留原文与版本**，通过 is_latest 区分当前表示。`

**L0_RAW 是基础层**，L1 事实从它派生。**不是「留个备份」，是证据链的根。**

---

# 三、一条硬约束：摘要不能冒充原话

## Personal Understanding（项目）

> `📉 **Summary debt accounting** — legacy material that lost its source is labeled`
>
> `**Verbatim fidelity first — no summary ever poses as the user's words**`

**「摘要是债」**——它在提示词里替用户说话，但那不是用户说的。

**所以 `renderVerbatimCitation(undefined)` 必须明确说「无原文」**，
不能拿记忆的 `content` 充当用户原话。

**这一条用测试钉住了**：`assert.equal(text.includes('用户原话'), false)`，没有原文时不能假装有。

---

# 四、为什么原文不常驻上下文

## From Verbatim to Gist（ACL 2026）

> `the agent initiates reasoning at the abstract Symbolic Schema (gist). Only when
> **decision uncertainty is high** does the system progressively "drill down" to the
> Episodic Stream and Sensory Buffer, retrieving fine-grained perceptual traces (verbatim)`

**平时用 gist，不确定时才 drill down。**

## lost in compaction（Zenodo）

> `The bottleneck is **attention capacity, not compression quality**: keywords survive
> summarization but the LLM cannot retrieve them, and **adding more preserved summaries
> dilutes attention rather than helping**`

**不能靠「更好的摘要」解决**——瓶颈是注意力。**加更多摘要反而稀释注意力。**

所以原文**不进注入**，只在 `?factId=` 查的时候取。

---

# 五、还有一条：摘要必然丢信息

## Deeper Can Be Better（NeurIPS 2026）

> `Language model memory systems often summarize a history in stages before seeing the
> question they will answer. **Summarization order can determine which facts summaries
> retain**`
>
> `summaries retain account identifiers but omit their restrictions`

**摘要顺序不同，保留的事实就不同。** 这意味着**任何摘要都是信息损失**，
原文是唯一的补偿手段。

---

# 六、实现

## 数据

```ts
// memory.ts
export interface TemporalFact {
  // ...
  rawId?: string;   // MEM-19，可选
}

// verbatim.ts
export interface VerbatimRecord {
  id: string;        // vrb-<hash 前 12 位>
  at: number;
  kind: 'user' | 'assistant' | 'tool' | 'manual';
  text: string;      // 已截断到 4000 字
  hash: string;      // **截断前**的 sha256（去重用）
  factIds: string[]; // 引用这段原文的记忆
  sessionId?: string;
  turn?: number;
}
```

## 存储

单独文件 `cognition-verbatim.jsonl`，**不塞进 `cognition-state.json`**
（那会让 state 膨胀到几 MB、每次全读）。

**上限 500 条**，超出按最旧淘汰——原文是「取证材料」，不是「资产」。

## 封存时机

`cognition_remember` 的 `execute` 里，`ingest` 之前：

```ts
const explicitVerbatim = optionalString(input, 'verbatim');
const sealed = deps.sealVerbatim?.({
  text: explicitVerbatim ?? text,
  kind: explicitVerbatim === undefined ? 'manual' : 'user',
  sessionId: agentId,
});
// ingest({ ..., rawId: sealed })
```

**新增 `verbatim` 参数**：模型可以显式传「用户原话」，不传就封 `text` 本身。

## 查询入口

```
GET /cognition-engine/verbatim/get?id=vrb-xxx      按原文 id 取
GET /cognition-engine/verbatim/get?factId=mem-xx   按记忆 id 反查
GET /cognition-engine/verbatim/stats               统计
```

**为什么要有这个路由**：原文的唯一价值就是「能核对」。
存了却查不到，等于没存——这正是 Personal Understanding 说的 summary debt。

---

# 七、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 把记忆当可变事实缓存会销毁溯源 | **E1** | BPMA 原文 |
| 应该存原文 + 指向精确片段的指针 | **E1（项目）** | Verbatim |
| 分层记忆应保留 L0 原始证据 | **E1（项目）** | dual-mem `[src-35]` |
| **摘要绝不能冒充用户原话** | **E1（项目）** | Personal Understanding |
| 丢了来源的材料要标记出来 | **E1（项目）** | Personal Understanding（summary debt） |
| 平时用 gist，不确定时才 drill down 到 verbatim | **E1** | From Verbatim to Gist |
| 摘要必然丢信息（顺序决定保留什么） | **E1** | Deeper Can Be Better |
| 增加更多摘要反而稀释注意力 | **E1** | lost in compaction |
| 上限 500 条 / 单条 4000 字 | **E3** | 工程判断，论文没给 |

---

# 八、诚实边界

- **`text` 封的是「模型准备写进记忆的那段」，不是用户原话。**
  工具拿不到「用户原话 ↔ 这条记忆」的确定映射（模型可能把三句话提炼成一条）。
  真要存用户原话，模型得显式传 `verbatim` 参数——**它会不会传，未知**。
- **老记忆（0.15.0 之前）没有 `rawId`**，查原文会返回「无原文」。这是诚实的，
  但不能因此认为「那些记忆没有出处」——只是**我们没存**。
- **没有「从原文自动派生记忆」的路径**。dual-mem 是「先存原文 → 生成候选 → 裁决」，
  我们是「模型直接写记忆 → 顺手封存一份」。**顺序反了**，所以原文不参与生成，
  只用于事后核对。
- **上限 500 条会淘汰**。被淘汰的记忆查不到原文，但 `rawId` 还指着不存在的 id——
  查询会返回「无原文」，不会报错。**这是有意的降级，不是 bug。**
- **没验证「存了原文之后，纠正质量变好」**。这次的产出是「能查」，不是「变准」。
- **路由没有真实调用过**（要重启才生效），只在单元测试里验证了 store 的行为。
