# OPS-02 的支撑：变更日志要记「旧值」

> 现状：`audit` 已经有 6 种 op（`remember` / `forget` / `update` / `delete` / `restore`），
> 但**只记 hash 和 subject，不记旧值**。
>
> 0.15.0 发版时踩过：`restore()` 缺 `supersededAt`，记忆**静默消失**——
> strict 召回不到，`all()` 还看得到，**没有任何报错**。
> 如果有旧值，就能查「它什么时候变的、变成什么」。

---

# 一、最直接的一条：覆盖前先记旧值

## breadcrumbs（项目）

> `**Log the prior value before an overwrite, in the same call.** Six lines in store_fact()
> turn a **destructive write into a supersession with a trace**, and they **belong beside
> the assignment rather than in a wrapper a caller can skip**.`

**三条可执行的要求**：

1. **覆盖前**抓旧值
2. **同一个调用里**做（不是事后补）
3. **写在赋值旁边**，不放调用方可能跳过的 wrapper

**第 3 条决定了实现位置**：

```
❌ 错：在 index.ts 里包一层 recordMutation()
   → 别的调用路径绕过去就没了

✅ 对：挂在 TemporalMemoryStore 的 emit 里
   → 所有变更都经过它，绕不过
```

**我们本来就是这样做的**（`memory.ts` 的 `emit` → `index.ts` 的 `onEvent` → `audit.append`），
**只是没记旧值**。所以 OPS-02 是补字段，不是新建机制。

---

# 二、为什么「每次变更都要 journal」

## TencentDB Agent Memory（项目）

> `**Every mutation is journalled.** memory_audit takes one append-only row per L1/L2/L3
> update or delete, carrying the record id ... **All five mutating handlers write one,
> and nothing in the tree deletes from the table.**`

**两个要点**：
1. **所有**变更处理器都要写（`All five mutating handlers`）
2. **谁也不许从表里删**（`nothing deletes from the table`）

**第 2 条对应我们的 `AuditLog`**：它是 append-only 的，只有轮转（`.1`），没有删除。

## IETF Agent Audit Trail（draft）

> `o **Append-only plane**: An immutable log store`
>
> `o recommends that **agent keys not be authorised to tombstone their own records**`

**「agent 不该有权删除自己的记录」**——我们的审计日志是引擎写的，模型碰不到。
这条已经满足。

---

# 三、可追溯的定义

## The Governance Tuple（Zenodo）

> `An outcome O is **traceable if the complete causal path from a root intent to O can be
> reconstructed from the audit record**`

**「可追溯」不是「有日志」，是「因果路径能重建」。**

**验证方式（实测）**：

```
[remember] 发布窗口   after:  {preview:"发布窗口：周三"}
[remember] 发布窗口   before: {preview:"发布窗口：周三"}
                     after:  {preview:"发布窗口：周五"}
                     reason: 用户改期
[delete]   发布窗口   before: {preview:"发布窗口：周三"}
```

**从这三条能重建**：「原本是周三 → 被周五取代（理由：用户改期）→ 周三那条被删除」。

**没有 before 就做不到**——只能看到「存过周五」「删过一条」，不知道删的是哪个。

---

# 四、一个必须调和的约束

`audit.ts` 原来的注释：

```ts
/** 内容指纹，不存原文，避免审计日志变成第二份记忆库。 */
hash?: string;
```

**审计日志刻意不存原文**——这个设计是对的，否则 `cognition-audit.jsonl` 会变成
第二份记忆库，而且体积失控。

**但 breadcrumbs 要求「记旧值」。**

## 调和方案：只存 hash + 前 60 字

```ts
before?: { hash?: string; subject?: string; preview?: string };
after?:  { hash?: string; subject?: string; preview?: string };
```

**分工**：

| 文件 | 存什么 | 用途 |
|---|---|---|
| `cognition-verbatim.jsonl`（MEM-19） | **全文** | 取证，回查原话 |
| `cognition-audit.jsonl`（OPS-02） | **hash + 前 60 字** | 追溯，知道「变更前后是什么」 |

**两者互补，不重复。**

**一条测试钉住了它**：`preview` 长度必须 ≤ 60。

---

# 五、实现

## 改了三个 emit

| 事件 | 加了什么 |
|---|---|
| `remember` | `before`（取代时）+ `after` + `reason` |
| `delete` | `before` |
| `update` | `before` + `after` |

## 一个踩过的坑

第一版 `remember` 用的是 `autoSuperseded`（只在**自动取代**时有值），
结果**显式传 `supersedes` 时不记 before**——而显式取代恰恰是最常见的手工操作。

改成 `effectiveSupersedes`（覆盖两种取代方式）。

**这个坑很典型**：两个变量名字很像，语义差一点，测试立刻抓到。

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 覆盖前要记旧值，同一调用内 | **E1（项目）** | breadcrumbs |
| 要写进核心函数，不能放可跳过的 wrapper | **E1（项目）** | breadcrumbs |
| 每次变更都要 journal | **E1（项目）** | TencentDB Agent Memory |
| append-only 不可变 | **E1（标准）** | IETF Agent Audit Trail |
| agent 不该有权删自己的记录 | **E1（标准）** | IETF |
| 可追溯 = 因果路径能重建 | **E1** | The Governance Tuple |
| 只留溯源不做摘要 | **E1（项目）** | bernstein |
| preview 取 60 字 | **E3** | 工程判断，论文没给 |
| audit 存摘要、verbatim 存全文 | **E3** | 我们的分工设计 |

---

# 七、诚实边界

- **老日志没有 `before`**（0.15.0 之前的记录）。查历史时那些事件仍然是「只知道变了，不知道变成什么」。
- **`restore` / `forget` / `consolidate` 事件还没补 before**。
  这次只改了 `remember` / `delete` / `update`——因为它们是最常发生的三个。
  `forget` 是硬删除（`remove()`），`restore` 从备份恢复，场景少，留着以后补。
- **`preview` 只有 60 字**，长条目看不出全貌。要全文得走 `verbatim` 查——
  但**只有 MEM-19 之后写入的才有原文**，更早的没有。
- **没有「按时间查某条记忆的完整变更史」的查询接口**。
  日志在文件里，能 `grep`，但没有方便的路由。
- **没验证「有了 before 之后排查问题更快」**——这次产出是「能查」，不是「变快」。
