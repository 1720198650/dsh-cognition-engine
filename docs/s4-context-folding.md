# S4 上下文折叠：段落边界对齐任务阶段

> 2026-12-13 ｜ 任务 task-6（S4）｜ 改 `src/segment.ts` + `src/index.ts`
> 本轮完成 S4-1（段落边界对齐任务阶段）；S4-2/3 的诚实结论见 §4。

---

## 1. 支撑（历史 + 新增）

### 1.1 历史（src-138，已落库）

**Context-Folding**（arXiv:2510.11967，**已被 ICML 2026 接收**）：

> `branch(description, prompt)` 从主线程分支、用独立工作上下文完成子任务；`return(message)` 折叠分支、把 context **回滚到调用点**、只追加一条摘要；靠 **KV-cache 前缀匹配**保持推理廉价。
> 论文明确批评摘要式方法「**突然打断工作上下文和推理流**」，主张「对齐子任务边界」「**reasoning is preserved during execution and only compacted once its utility is realized**」。

### 1.2 新增支撑（本轮）

| 来源 | 关键结论 | 用在哪 |
|---|---|---|
| **shed — Context Hygiene for Agents** | **「Tool outputs 是上下文增长的 84%，却是价值最低的 token」**（Lindenbauer et al., NeurIPS 2025 DL4C，SWE-agent 实测）；~70% 时主动 condensation | 说明"压缩"必须做，且工具输出是重点 |
| **Manus 上下文管理分享** | 两大类：卸载上下文 / 压缩上下文；压缩要小心信息损失 | 定调 |
| **PACE**（ACL 2026 long.1252） | 压力自适应压缩，step 200 的 context（45.1K）≈ step 20（27.1K） | 佐证"按需压缩优于固定轮次" |
| **DACS**（arXiv:2604.07911） | 双模式：Registry（轻量摘要）/ Focus（注入全上下文） | 隔离思路 |
| **Context Lattice**（zenodo 23377916） | 原文不可变 + 确定性地址化 + **自底向上分层编号**（原层=0 层永不改） | 与我们的 append-only 账本同构 |
| **SSF**（EMNLP 2026 findings 1331） | 把推理轨迹折叠成**可执行符号状态**而非自然语言摘要（语言有损） | 另一条路线 |
| **IETF AgentContext**（draft，2026-10-24） | 不同 agent 的 context **严格隔离**，防跨 agent 污染 | branch 的隔离语义 |

## 2. 本轮实现：S4-1 段落边界对齐任务阶段

### 2.1 改了什么

原来 `index.ts` 的段落边界注释写着：

> 段落边界（**E3，我的工程判断，没有论文支撑**）：话题切换 或 累计 20 轮，取先到者。

**"没有论文支撑"现在有支撑了**——Context-Folding 正是批评这种"在任意点丢细节"的做法。

改动：
1. **`segment.ts` 新增 `isTaskBoundary(prev, now)`**（可单测的纯函数）：
   - 活跃任务**换了**（`now.id !== prev.id`）→ 边界
   - 或状态**推进了**（PENDING→IN_PROGRESS→COMPLETED）→ 边界
   - 任一 id 缺失 → 返回 false（判不了就不触发，按轮数兜底）
2. **`index.ts` 的 `trackSegment`**：
   - 新增 `currentActiveTask()`：取未完成、最近更新的那条任务（`taskManager.all()`）
   - `SegmentCell` 记录起段时的 `taskId/taskStatus`
   - 触发条件从 `topicChanged || tooManyTurns` 变成 **`topicChanged || tooManyTurns || taskBoundary`**
3. 注释补上 Context-Folding 的依据

**为什么用「任务切换/状态推进」而不是「五阶段」**：`LongTask` 实际只有三状态（PENDING/IN_PROGRESS/COMPLETED），`TicketStage`（draft/open/doing/review/done）是展示层的另一套。用真实存在的 status 变化做边界，不虚构。

### 2.2 效果

段落摘要现在会在**任务完成/切换的那一刻**触发，而不是机械地等到 20 轮或话题突变——这正是"对齐子任务边界、在效用实现后压缩"。

## 3. 验证

- `npm test` → **793 全过**，新增 4 条 S4 单测：同任务同状态不触发 / 任务切换触发 / 状态推进触发 / 缺信息不触发
- `tsc` build exit 0

## 4. S4-2 / S4-3 的诚实结论：插件做不到

| 子项 | 结论 |
|---|---|
| **S4-2 branch/return 真折叠** | **插件做不到**。折叠需要「回滚宿主对话历史 + KV-cache 回滚到 branch 点」——这两件都在**宿主模型层**，插件只操纵自己返回的文本，碰不到宿主上下文。硬做一个 `branch` 工具只会返回一句提示文字，无法真正开独立上下文。 |
| **S4-3 round_budget 区分主链路/分支 token** | **没有"分支"概念就无从区分**。同上，分支是宿主能力。 |

**能做的替代**（已部分存在）：
- 插件**自己工具的输出**可以控制（`cognition_recall` 的 `inlineChars`、`cognition_source` 的 `k` 块数）——这是"提取而非累积"的落点，属工具层，不是上下文折叠。
- `event_memory.ts` 已有的「压缩前抢救」是另一条线，与 segment 互补（segment 是段末摘要，event_memory 是压缩前抢救原文）。

## 5. 局限（诚实）

1. **只做了"触发时机"，没做"折叠"**。段落摘要仍然是"生成一段摘要替换原文"，不是 Context-Folding 的"子轨迹隔离 + 回滚"。**质量上限低于论文**。
2. **`currentActiveTask` 取"最近更新的未完成任务"**——如果同时有多个并行任务，这个启发式可能取错。任务少时不明显。
3. **单测只覆盖 `isTaskBoundary` 纯函数**；`trackSegment` 是 index.ts 内的闭包，无法单测，靠 build + 逻辑 review。**没有端到端验证"任务完成时真的触发摘要"**（需要真实会话跑起来看 `cognition-segment-outcomes.jsonl`）。
4. **84% 那个数据来自 SWE-agent**，不是我们的场景；引它是说明"工具输出是压缩重点"这个方向，不是把数字安到我们头上。

## 6. 支撑来源

| 来源 | 用途 |
|---|---|
| Context-Folding（arXiv:2510.11967 / ICML 2026） | 摘要对齐子任务边界、效用实现后再压缩 |
| shed / Lindenbauer et al.（NeurIPS 2025 DL4C） | 工具输出占 84% 上下文增长，是压缩重点 |
| Manus 上下文管理分享 | 卸载 / 压缩两大类 |
| PACE（ACL 2026） | 按需压缩优于固定轮次 |
| DACS（arXiv:2604.07911） | Registry/Focus 双模式隔离 |
| Context Lattice（zenodo） | 不可变原文 + 分层编号 |
| SSF（EMNLP 2026） | 折叠成可执行状态而非语言摘要 |
| IETF AgentContext draft | 跨 agent 上下文隔离 |
