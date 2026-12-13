# 数据层可逆（S2b）

> 2026-12-13 ｜ 任务 task-4（S2b）｜ 改动：`src/memory.ts` + `src/tools.ts`
> 一句话：**不是从零造一套 undo，而是把项目里已经存在、但没接上的软删除能力接到 `cognition_forget` 上。**

---

## 1. 支撑

### 1.1 正中靶心：Always-On Agents 综述（arXiv:2606.30306）

> "none of these benchmarks scores whether the action recorded a **rollback handle**: an action with an irreversible side effect (a payment, a deletion, an external message) is treated as correct if it satisfies the task, even if the state that licensed it later proves stale or unauthorized and **the side effect cannot be traced back for repair**."

> "The return arc: **update, forget, audit, rollback** … The governance-bearing operations, those that remove state, account for its use, and **undo its effects, are progressively sparse**."

→ agent 系统普遍**缺 rollback handle**，"删除"类操作无法追溯修复。这正是 S2b 要补的。

### 1.2 实现机制：copy-on-first-write undo log（专利 US20110047195）

> "In the undo log method, when a snapshot session begins … when a particular sector of the master volume is about to be written for the first time, the content about to be overwritten is **saved to a new sector allocated in a temporary storage area called undo log**; the write is then allowed to proceed."

→ 写前存旧值的标准做法。项目里的 `.snapshots/` 就是它的实例。

### 1.3 append-only + tombstone（lsdb / system-design-patterns）

> "删除以 tombstone 表达而非原地改写"；"Corrections are new events referencing the corrected fact; they do not overwrite history."

→ 删除用标记而不物理抹除，历史可重放。项目里 `autorevise.ts` 的 `markUndone`（JSONL 追加 undone 记录）就是这个思路。

### 1.4 删除的衍生问题（IETF draft, 2026-12-01）

> "**Deleting the source record does not delete what was derived from it**, and a background job, a restored backup or a sync can bring it back."

→ 提醒：软删除只是第一层；派生数据（准则证据链、实体、摘要）也要考虑。项目里 `refreshEvidence()` 已在删后重算准则证据链，对应这一条。

---

## 2. 现状盘点：回滚能力其实已经散落 5 处

按「先检索项目内」的要求，动手前盘了一遍，发现**大部分能力已存在**：

| 位置 | 已有能力 | 用没用上 |
|---|---|---|
| `persist.ts` `JsonStateStore` | **每次覆盖前复制到 `.snapshots/`，保留 5 份；`listSnapshots()` / `restoreSnapshot()` 都在** | ⚠️ 有，但没暴露给工具/面板 |
| `memory.ts` | **`softDelete(id)` 软删除（数据保留可恢复）** | ❌ 有，但 `cognition_forget` 没用它 |
| `memory.ts` | **`restoreDeleted(id)` 恢复软删除** | ❌ 有，但没入口 |
| `agents_file.ts` | `rollback(previous)` 写前存旧内容 | ✅ 局部使用 |
| `autorevise.ts` | 先存档、再改、必标注、可回滚（`markUndone` 追加标记） | ✅ 局部使用 |
| `cpe.ts` | 变更前快照 → 跑回归 → 掉分超阈值回滚 | ✅ 局部使用 |

**实测 `.snapshots/` 真在工作**：`cognition-state.json` 有 5 份历史快照（12-12 22:41 / 12-12 17:06 / 12-11 20:08 / 12-11 19:51 / 12-09 21:46）。

### 真正的缺口

```
memory.remove()  ← cognition_forget 调的是这个 → 物理删除，facts.delete(id) 不可逆
memory.softDelete() / restoreDeleted()  ← 早就有，写着"可恢复"，但没人调
```

**所以 S2b 的实质工作不是造新机制，是把已有机制接上。**

---

## 3. 改动

### 3.1 `src/memory.ts`：补批量软删 + 回收站列表

```ts
softDeleteBySource(source)   // 按来源批量软删（可恢复）
softDeleteBySubject(subject) // 按主题批量软删（可恢复）
listDeleted()                // 回收站：列出所有软删除的事实
```

### 3.2 `src/tools.ts`：`cognition_forget` 默认可逆

| 参数 | 行为 |
|---|---|
| （默认，只给 id/source/subject） | **软删除**，数据保留、从所有召回隐藏、可恢复 |
| `purge: true` | 物理彻底删除（不可恢复），用于明确意图 |
| `restore: true` + `id` | 恢复之前软删除的一条 |

返回体加 `mode: 'soft'|'purge'`、`undoable`、以及提示怎么撤回。

---

## 4. 验证（跑出来的，不是推断）

```
写入: mem-1-085ac9 / mem-2-fda07f
删除前含A: true  (["mem-1-085ac9","mem-2-fda07f"])
softDelete=true | 软删后已隐藏: true
回收站含A: true
restoreDeleted=true | 恢复后回来了: true
物理删后没了: true | 物理删后不可恢复: true

✅ 全部断言通过：软删除可逆、物理删不可逆
```

`tsc` build exit 0。

---

## 5. 局限（诚实）

1. **软删除的数据仍占磁盘**：`cognition-state.json` 会随删除累积增长。没有自动 purge 策略——目前已删除的只占少数（state.json 429KB 里很少），但长期要有"回收站保留 N 天/条后清理"。
2. **`refreshEvidence()` 只重算准则证据链**：实体、摘要、wiki 等派生数据在软删后是否该跟着隐藏，还没逐一核对。这正是 IETF draft 说的"删源不删派生"。
3. **`.snapshots/` 是文件级、5 份、覆盖粒度**：能整体回退到某个时间点，但不知道"哪一次操作"——操作级 undo 现在只覆盖记忆删除这一条路径，其他写路径（准则升正、技能入库）还没有操作级 undo。
4. **`purge` 是真删，没有二次确认**：工具层信任调用方。若担心误用，可在面板上加确认。

---

## 6. 支撑来源

| 来源 | 用途 |
|---|---|
| Always-On Agents（arXiv:2606.30306） | rollback handle 缺失是 agent 治理的结构性缺口 |
| copy-on-first-write undo log（专利 US20110047195） | 写前存旧值的标准实现（`.snapshots/` 是其实例） |
| lsdb / system-design-patterns（append-only + tombstone） | 删除用标记不抹除，历史可重放 |
| IETF draft: Derived-Memory Provenance Erasure（2026-12-01） | 删源不删派生；删除要考虑传播 |
