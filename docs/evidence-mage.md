# MAGE 深度研究（arXiv:2605.10064）

> 《MAGE: Multi-Agent Self-Evolution with Co-Evolutionary Knowledge Graphs》
> Ruiyi Yang 等（UNSW / MBZUAI），2026-10。
>
> **结论先说**：这篇跟我们的处境**完全一致**（冻结骨干 + 外部知识载体）。
> 但它最有价值的东西不是那套四子图，而是它指出的**一个结构性条件**——
> `bounded coverage gap`。对照我们的实测：**我们的覆盖差距是死锁的，4/10 条准则从未被注入过。**

---

# 一、论文做了什么

## 核心：把自我知识外化成知识图

```
EvoKG（四子图）
  G_cap   能力（capability）
  G_task  任务（task）
  G_exp   经验（experience）  ← 关键
  G_env   环境（environment）
```

**经验子图存两种互补记忆**：
- **failure memories**：强 guidance tier 写的失败纠正
- **success memories**：从冻结执行层**自己的正确推理轨迹**采集

`correct answers become future demonstrations, failures become future corrections`

## 三个状态变量共演化（同一奖励流）

1. **graph** 累积结构化经验
2. **task-level search bandit** 学检索策略
3. **skill-level routing bandit** 选推理时策略

**骨干全程冻结**——和我们的处境一样。

## 成功记忆节点的结构（附录 F）

一条 success memory 存**四个 payload 字段**：

| 字段 | 内容 |
|---|---|
| 原问题 | **逐字**（verbatim question） |
| 推理轨迹 | 冻结 learner 的原始 CoT，**有字符上限** |
| 正确答案 | 字符串 |
| **子步骤分解** | `(skill_name, step_output)` 元组，多步任务才有 |

论文原话：
> `The decomposition field is the channel that lets a future similar multi-step question
> retrieve not only "here is a question-answer pair" but "here is the full reasoning trace
> and the sub-step pattern that worked," which is what distinguishes the success-memory
> channel from ordinary few-shot exemplars.`

**这就是成功记忆区别于 few-shot 的地方**：不是 Q&A 对，是**带子步骤的推理轨迹**。

## 三种结构性保证（论文的「定理」）

| 机制 | 保证 |
|---|---|
| **append-only** 记忆增长 | 信息单调不减（information-monotonicity） |
| **round-robin** 课程 | **覆盖差距有界**（bounded coverage gap） |
| **asymmetric mastery ratchet** | 稳定性界（掌握了不容易退，退得慢） |
| task-filtered retrieval | 在这些条件下，检索基底能提升而不动参数 |

## 附录 G：零 LLM 调用的证明

> `No language model is involved in the round-robin selector, the mastery ratchet,
> the two bandits, the embedding retrieval, or the topological frontier computation.`

**所有结构化操作（轮转选择、掌握棘轮、Thompson bandit、余弦 top-K 检索）都不调 LLM。**
只有 guidance tier 写图时才调。

**这条直接验证了我们的零依赖设计**——结构化逻辑全是纯代码。

---

# 二、我们必须诚实读的一个弱点

Table 9（HotpotQA，三种指标）：

| 方法 | Judge（语义） | EM | F1 | Lenient |
|---|---|---|---|---|
| **MAGE** | **89.5** | 42.5 | 60.3 | 60.0 |
| Standalone Qwen3-8B | 84.5 | 41.5 | 56.8 | 55.5 |
| SC (N=10) | 80.5 | 39.0 | 55.0 | 53.5 |
| **8-shot CoT** | 78.5 | **55.5** | **70.5** | **74.0** |
| Reflexion | 78.5 | 38.5 | 53.2 | 52.5 |
| ReAct | 70.5 | 38.0 | 54.4 | 55.0 |

**MAGE 只在「语义 judge」这一个指标上最高（89.5 vs 84.5，+5）**，
在 EM/F1/Lenient 上**明显不如 8-shot CoT**（42.5 vs 55.5；60.3 vs 70.5）。

论文自己的解释：
> `Eight-shot CoT produces terser outputs that score highly under token-level overlap
> but that the semantic judge labels as less correct`

**读法**：MAGE 的优势**依赖于「语义 judge 认为它更对」这个评价器**。
如果 judge 有偏（比如偏好更长、更 elaborated 的答案），结论就不稳。

**我们连 judge 都没有**（我们的 judge 是用户本人）。所以：
- **不能搬「+5 分」这个数字**
- 能搬的是**机制**，不是效果

---

# 三、对我们最有价值的东西：它指出了我们的一个死锁

## 论文的条件

`bounded coverage gap for the round-robin curriculum`——
**轮流课程**保证「每条知识都有机会被覆盖、被检验」，差距**有界**。

## 我们的实测（这才是重点）

查 `cognition-injection.jsonl` 里 499 轮真实注入记录：

| 准则 | 被注入次数 |
|---|---|
| ctxt-00005 / 00002 / 00001 | **460** |
| ctxt-00003 | 452 |
| ctxt-00008 | 267 |
| ctxt-00004 | 127 |
| ctxt-00010 | 6 |
| **ctxt-00006** 前后照片同机位 | **0** |
| **ctxt-00007** 子代理互斥路径 | **0** |
| **ctxt-00009** 发版清理范围 | **0** |
| **ctxt-00011** 标题前缀用实际房间名 | **0** |

**10 条准则里 4 条从没被注入过**，其中 ctxt-00006 / ctxt-00011 是照片文档工作的
高价值准则——**等于白存**。

## 根因是一个正反馈死锁

`renderDetailed()` 的逻辑（playbook.ts:1521）：

```ts
const list = group.list.sort((a, b) => score(b) - score(a));  // 固定按分数排序
for (const entry of list) {
  if (total >= this.maxEntries) break;   // 数量上限，尾部直接砍掉
```

而 `score` 来自 `effectiveScore()`，依赖 usage 记录（appliedGood/appliedBad）。于是：

```
从没被注入 → 没有 usage 记录 → 分数最低 → 排在最后
           → 被 maxEntries 截掉 → 永远不注入 → 分数永远低
```

**这不是「差距大」，是「死锁」。** MAGE 说的 bounded 是「差距有上限」，
我们的是「底部永远为 0」。

---

# 四、能拿的 / 不能拿的

## 能拿

| 项 | 内容 | 等级 |
|---|---|---|
| **覆盖轮转** | 每轮预留名额给「最近最少被注入」的条目，打破死锁 | **E1**（bounded coverage gap）+ **A**（我们有实测死锁） |
| **成功记忆带子步骤分解** | success memory 存 `(skill_name, step_output)`，不是 Q&A 对 | **E1**（附录 F 原文） |
| **skill-level routing bandit** | 按技能维度路由推理策略，Thompson bandit，**零 LLM 调用** | **E1**（附录 G） |
| **四子图分法** | cap / task / exp / env | **E2**（结构合理，但我们的 UNIFY-01 已有骨架） |
| **零 LLM 结构化操作** | 轮转/棘轮/bandit 都可纯代码实现 | **E1**（附录 G 明确） |

## 不能拿

| 不拿 | 为什么 |
|---|---|
| 「+5 judge 分」这个数字 | 只在语义 judge 上赢，EM/F1 输给 8-shot CoT；我们没有那个 judge |
| 四子图全套 | 需要建图数据库和拓扑计算，我们是纯 JSON；UNIFY-01 已有更轻的骨架 |
| teacher/learner 双层 | 我们只有一个模型，没有「强 teacher tier」 |
| append-only 保证 | 我们**故意**有 supersede/删除（数据卫生要求），照搬会跟 CLN-06/07 冲突 |

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| round-robin 能保证覆盖差距**有界** | **E1** | MAGE 定理 + 附录 A |
| 我们的覆盖差距是**死锁**（不是有界） | **A（审计）** | 499 轮实测：460 次 vs 0 次 |
| 成功记忆要带子步骤分解才有别于 few-shot | **E1** | 附录 F 原文 |
| skill-level routing bandit 有效 | **E1** | 主结果 + 消融（但受 judge 问题影响） |
| 结构化操作不需要 LLM | **E1** | 附录 G 明确列举 |
| 我们的 mastery ratchet 已符合 asymmetric | **A** | 代码：bad≥3 且 > good 才降级 |
| MAGE 的绝对提升我们能复现 | **❌ 不能声称** | judge 依赖 + 我们没有那个评价器 |

---

# 六、MAGE-01 实现记录（含我两次诊断错误）

## 第一次错：我以为瓶颈是 maxEntries

`renderDetailed()` 里有两个上限，我一眼认定是条数上限：

```ts
if (lines.length >= this.maxPerSection) break;   // 每组最多 N 条
if (total >= this.maxEntries) break;             // 总数上限
```

试了三版（组内提权 / 绕过 maxEntries / 组重排），**全部无效，已回退**。

查了实际值：

```
maxEntries    = 12   ← 比 eligible 的 4 条还大，**根本不是瓶颈**
maxChars      = 700  ← 字符预算只够 4 条，这才是真瓶颈
maxPerSection = 5
```

**三版改动都打在永远触发不了的条件上。**

## 第二次错（更严重）：我以为存在「死锁」

我统计 499 轮注入记录，看到：

```
ctxt-00005/02/01: 460 次    ctxt-00008: 267 次
ctxt-00003:       452 次    ctxt-00004: 127 次
ctxt-00010: 6 次   ctxt-00006/07/09/11: 0 次
```

于是判定「10 条准则 4 条从没被注入 → 死锁」。

**但这个统计口径是错的。** 查每条被排除的真实原因：

| 条目 | 状态 | 为什么不注入 |
|---|---|---|
| ctxt-00006 | rejected + orphaned | 已否决 + 证据链断 |
| ctxt-00007 | rejected | 已否决 |
| ctxt-00008 | retired | 已退场 |
| ctxt-00009 | pending | 等待审核，本就不该进 |
| ctxt-00010 | **tentative** | 弱准则（等二次印证） |
| ctxt-00011 | **tentative** | 同上 |

**每一条都有正当理由。** 真正 eligible（active + 非 tentative + 非 orphaned）的只有 **4 条**，
而 `maxChars=700` **正好装得下这 4 条**：

```
eligible 数: 4   实际注入数: 4   是否全覆盖: true
```

**覆盖是完整的。没有死锁。**

我把「设计上就不该注入的条目」算成「被饿死的条目」，这是把正常行为当缺陷。

## 但机制仍然有价值：它是「潜在」死锁的预防

压力测试：

```
当前 4 条渲染长度 = 596 字（预算 700，剩余 104）
一条准则的典型渲染长度 ≈ 150 字
```

**一旦第 5 条 eligible 准则出现，剩下 104 字装不下第 5 条 → 真的会有一条被永久饿死。**
而准则只会越学越多（每次纠正都可能新增一条）。

所以 MAGE-01 的正确定位是：**不是修现存缺陷，是给「准则增长到 5 条以上」提前装保险。**

## 实现（按 MAGE 式 1，但语义做了反转）

MAGE 的公式：

```
s(t) = n_fail(t) + λ·(k − k_last(t)),  λ > 0
```

- `n_fail` 是失败次数（越多越该补）
- `k_last` 是**持久化**的上次选中迭代
- 定理 2 的关键：冷门条目隔 g 轮后 `s ≥ λg`，只要 `λg` 超过热门上限就必被选中

**语义反转**：我们的 `effectiveScore` 是「越好分越高」（越高越该用），方向相反，
所以不能照搬 `+λ·recency` 做「失败优先」。

我们只用 recency 做一件事：**保证久未注入的条目有机会被检验**，不追求压倒高价值条目。

| 项 | 值 | 依据 |
|---|---|---|
| `RECENCY_LAMBDA` | 0.4 | E3：我们的 score 区间约 [-3, 13]，0.4 时隔 10 轮 +4，够追平 legacy=3 |
| `RECENCY_BONUS_CAP` | 4 | 必须有上限，否则隔 100 轮 +40 会把高价值准则全挤掉 |
| 判据 | `helpful + harmful === 0` **不再使用** | 改用持久化的 `lastInjectedTurn`（MAGE 的 `k_last`） |

**关键设计**：`render` 保持纯函数，`markInjected()` 由调用方在注入后回写（同 `markVerdict` 的思路）。

## 真实验证：机制确实能破饿死

用 6 条主题不同的准则、预算 400（只装 5 条）跑 20 轮：

```
t=1  00001,00002,00003,00004,00005   ← 00006 进不来
t=2  00006,00001,00002,00003,00004   ← 00006 靠加成跃到第一
t=3  00005,00001,00002,00003,00004   ← 交替
t=4  00006,...                       ← 交替
...
20 轮覆盖: 6/6   没轮到: (无)
```

**末尾两条（00005/00006）靠新近度加成交替进入，不再有一条被永久饿死。**

## 当前状态（必须如实说）

**在真实库上这个加成不改变任何输出**——因为 eligible 只有 4 条，预算完整覆盖，
所有条目的 `lastInjectedTurn` 每轮都在更新，bonus 都是 0.4，相对顺序不变。

**它现在是一条保险，不是一条修复。**

## 分级

| 命题 | 等级 |
|---|---|
| MAGE 式 (1) 的 recency 加权能保证覆盖差距有界 | **E1**（定理 2） |
| 我们的覆盖差距**当前不存在**（4 条完全覆盖） | **A（实测）** |
| 我先前判定的「4/10 条被饿死」是**统计口径错误** | **A（实测纠正）** |
| eligible 涨到 5 条时会出现真实饿死 | **A（压力测试：剩余 104 < 150）** |
| 加了 recency 后 6 条场景 20 轮全覆盖 | **A（实测）** |
| λ=0.4 / cap=4 | **E3**（按我们的分数区间定的，论文没给数） |

---

# 七、MAGE-02 实现记录：成功轨迹（2026-11-28）

## 补查的三篇支撑（比 MAGE 更直接）

| 论文 | 关键结论 | 对我们的意义 |
|---|---|---|
| **Subgoal-aware Memory Graph**（arXiv:2610.31307） | `Single-step actions are often too fine-grained to carry meaningful semantics, since the success of an individual action does not necessarily imply progress towards the overall goal. In contrast, whole trajectories are often too coarse-grained and difficult to reuse`。子目标 = `consecutive actions sharing a single intent`。SPA-Bench **+11.11%** | **粒度依据**：不能存单步，也不能存整条 |
| **Success Leaves Detours**（arXiv:2609.22120） | 成功轨迹里有 `failures, loops, and detours`；要 `entry conditions, ordered state–action–effect steps, and completion and failure predicates`。AUC **+30.0%**、Final-3 **+40.5%** | **不能照抄整条轨迹**，要提炼 |
| **AWM（Agent Workflow Memory）** | `only induces workflows from *successful* trajectories, gated by an LM evaluator. Failed trajectories are discarded.` | **「成功也要沉淀」最直接的项目证据** |

加上原有的 MAGE 附录 F（success memory 四字段）和 ExpeL（经验含成功与失败）。

## 我们能拿到什么、拿不到什么（这是核心限制）

| 论文要的 | 我们有没有 | 原因 |
|---|---|---|
| 原任务（verbatim） | ✅ | `lastUserText` |
| 正确答案 / 输出 | ✅ | `lastAssistantTexts`（≤4000 字） |
| **完整 CoT 推理过程** | ❌ **拿不到** | 没有逐轮 CoT 存档 |
| `(skill_name, step_output)` 真子步骤 | ❌ 拿不到 | 同上 |
| 弱子步骤（动作线索） | ⚠️ **规则抽取** | 见下 |
| 入口条件 / 完成谓词 | ⚠️ 部分 | 可从准则的 boundaryEnvs 推，本期没接 |

**结论：我们只能做到论文要求的「一半」。** 这个必须写在代码注释和接口返回里，
否则以后有人会把 `steps` 当 CoT 用。

## 实现

新增 `src/success_trace.ts`（零依赖、纯 JSON 单文件）：

```
SuccessTrace {
  id, at, sessionId, turn,
  task:     用户上一条消息（截断 600）
  answer:   助手那次被认可的输出（截断 600）——**不是 CoT**
  approval: 用户认可原话
  ruleIds:  当时生效的准则
  steps:    从 answer 里规则抽的动作线索（≤6 条，每条 ≤80 字）
}
```

`extractSteps()` 抽四类线索（按可信度降序）：
1. **命令**：`npm run build` / `git commit` —— 最能说明做了什么
2. **文件路径**：`src/playbook.ts` / `D:\...` —— 说明动了哪里
3. **列表项**：`- xxx` / `1. xxx` —— 说明分了几个点
4. **顺序句**：含「先…再…最后」的整句

**接线**：`applyFeedback()` 里 `kind === 'confirmation'` 时记一条。
- 只对 confirmation，不对 implicitOk——后者是「用户没纠正」的弱信号，
  拿它当成功样板会把噪声放大（跟 `classifyFeedback` 当初那个坑同源）。
- 顺手给 `TurnFeedbackHooks.onFeedback` 加了 `sessionId` 参数（原来拿不到）。

**隔离**：单独文件、单独 store，**不进记忆库也不进准则本**。
测试里有一条断言 `success_trace.ts` 不 import memory/playbook，防止以后有人图省事合并。

**接口**：`GET /cognition-engine/success-traces?limit=N`，返回里带一条 `caveat` 字段，
明写「steps 不是 CoT」。

## 实测撞到并修掉的两个 bug

1. **中文路径被截断**：`<workspace>\工作目录\...` 在「2026」处断了——
   因为路径正则用 `\w`，不含中文。改成 `[\w\u4e00-\u9fa5...]`。
   这是我们照片文档工作的常态路径，不修等于功能在我们的主场景里失效。
2. **同一条信息抽两次**：`在 src/playbook.ts 加了方法`（列表项）和
   `src/playbook.ts`（路径规则）会同时出现。加了「被包含的短条目去掉」这层。

修复后实测：
```
代码类输出 → 在 src/playbook.ts 加了 recencyBonus 方法 / index.ts 里把… / 跑 `npm run build` 通过
中文路径   → <workspace>\工作目录\11.27\2026.11.27巡检照片素材.docx / 57 张图全部配好前后对 / …
无步骤     → 0 条（不硬编）
```

## 验证

单元测试 9 条（437 总数）：
- extractSteps 抽列表项 / 命令 / 文件路径
- [回归] 中文路径不能被截断
- [回归] 短条目被长条目包含时要清掉
- 没有步骤的输出抽不到东西
- record 空任务/空认可不造垃圾
- record 存进去能读出来（含重新打开确认落盘）
- FIFO 上限
- [隔离性] 不依赖 memory/playbook
- 坏文件不阻塞

路由实测：`count=0`（还没有 confirmation 触发过），`caveat` 字段正常返回。
插件重载后健康：记忆 205 条、准则 active 6 条。

## 诚实边界

- **`steps` 不是推理轨迹**，是从最终输出抽的动作线索。真要 CoT 得在认可时调模型回看
  （`successTraceLlm` 开关，本期没做）。
- **没有验证「有了轨迹之后下次做得更好」**——那要攒长期数据。
- 当前 `count=0`：功能通了但还没有真实数据喂进来。confirmation 全库只有 7 条，
  而且都在加这个功能之前。

## 分级

| 命题 | 等级 |
|---|---|
| 成功轨迹值得沉淀（不只学失败） | **E1**（AWM 只从成功轨迹提炼；ExpeL 经验含成败） |
| 子目标粒度优于单步和整条轨迹 | **E1**（2610.31307，+11.11%） |
| 要提炼入口条件/完成谓词，不能照抄整条 | **E1**（2609.22120，+30.0%/+40.5%） |
| 我们的 `steps` 达到论文的「子步骤分解」 | **❌ 没达到**，只是动作线索（E3） |
| 规则抽取在本仓库输出上可用 | **A（实测四类输出）** |
