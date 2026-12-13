# 蒸馏语义化：让自动技能从「工具名拼接」变成「可读的流程」

> 2026-12-13 ｜ S2a 的配套（`task-9` 里那条"蒸馏语义化"）｜ 改动：`src/success_trace.ts`、`src/auto_scheduler.ts`、`src/index.ts`、`src/test.ts`

---

## 1. 问题

自动蒸馏产出的技能长这样：

```
name    : pwsh→job_output→dsh_browser_open
steps   : tool:pwsh / tool:job_output / tool:dsh_browser_open / …
doneWhen: 这类任务共走了 …, 可固化成技能
```

- 名字是**工具名拼接**，不说明"做什么"
- 步骤是**裸工具名**，模型不知道每步做什么
- doneWhen 是**生成理由**，不是完成标志

S2a 的验证闸门一上，这种技能全被拒——功能等于关死。所以必须让蒸馏本身产出有语义的东西。

## 2. 根因：语义其实早就有，被覆盖了

`success_trace.ts` 的 `extractSteps(answer)` **本来就从模型回复里抽语义步骤**（命令、路径、列表项、顺序句）——注释写着"从 answer 里抽「做了什么」"。

但 `record()` 为了修另一个问题（早期从 answer 正则抽会误匹配 `/result`、`/prefer` 等），改成**有工具序列时用 `tool:xxx` 覆盖 steps**。于是语义步骤被丢掉，蒸馏只能看到工具名。

**解法不是造新东西，是把被覆盖的语义捞回来。**

## 3. 方案：规则版 + 模型版（双档）

### 3.1 规则版（零模型，永远可用）

新增 3 个纯函数（`auto_scheduler.ts` 导出，可单测）：

| 函数 | 做什么 |
|---|---|
| `semanticStepsOf(trace)` | 取一条轨迹的语义步骤：有存的语义就用；老数据（`tool:xxx`）从 `answer` 现抽 |
| `deriveSkillSteps(traces)` | **归纳**多条轨迹：取在 ≥2 条里出现的**共识步骤**（按首现顺序）；不足则取最长一条 |
| `deriveSkillName(traces, pattern)` | 从簇内 `task` 提炼名字，清掉"请/帮我/继续"指令词与逗号后的补充说明 |
| `deriveDoneWhen(traces)` | 从 `answer` 里找含"完成/通过/全绿/零误判"的结论句；退而用 approval，再退用首句 |

**这是「归纳」不是「复述单条」**——对应 Trace2Skill 的 inductive compression：多条轨迹取共识，平滑单条轨迹的偶然性。

### 3.2 模型版 Reflector（可选，注入才启用）

`AutoSchedulerDeps` 加 `semanticize?: (input) => Promise<SemanticizeResult | null>`。
`index.ts` 用宿主的 `callRealModel` 注入一个实现：把簇内多条 `task` + `answer` 节选 + 工具序列 + 规则版草稿喂给模型，让它输出 `{name, steps, doneWhen}` 的严格 JSON。

- 失败/超时/解析不了 → 返回 null → 调度器**自动回退规则版**
- `maybeDistill()` 改为 `async`；调用处改成 `void autoScheduler.maybeDistill().then(...).catch(...)`，**后台跑、不阻塞会话**
- 蒸馏本身有 30 分钟冷却，不是每轮调模型，成本可控

这就是 Trace2Skill / Zep 的 **Reflector** 角色。

## 4. 支撑

| 来源 | 用在哪 |
|---|---|
| **Trace2Skill**（ACL 2026 EMNLP，arXiv:2603.25158） | 核心：把多条轨迹**归纳**成可迁移的声明式技能，不是复述单条；"inductive compression across many trajectories" |
| **Zep Agent Skills**（arXiv:2611.01386） | Reflector（写提案）+ Curator（查证据）两角色；只用已验证轨迹当证据；skill frontmatter 必须有 name+description |
| **Voyager**（arXiv:2305.16291） | 技能按 description 的 embedding 检索 → description（名字）必须有语义 |
| **Agent Skills 综述**（TMLR） | SKILL.md frontmatter 必填 name/description |

## 5. 验证（跑出来的）

- `npm test` → **783 全过**，其中新增 5 条语义化单测：
  - 从 task 提炼名字并清掉指令词
  - 多条轨迹取共识步骤
  - 老数据（tool:xxx）从 answer 现抽语义步骤
  - doneWhen 从 answer 抓完成句
  - name 全是工具名时回退 pattern.name
- 真实轨迹跑 `derive*` + 闸门：**✅ 通过**（名字是 task 语义、步骤是自然语言、doneWhen 是结论句）
- `tsc` build exit 0

## 6. 局限（诚实）

1. **规则版抽的是「结论要点」不一定是「操作步骤」**。`extractSteps` 从 answer 抽的是命令/路径/列表项——对"改代码"类任务，answer 里的 bullet 常是"改了什么"的说明，勉强算步骤，但不如真正的操作序列精确。**这是纯规则的上限**，模型版（Reflector）才能对齐 Trace2Skill 的原意。
2. **模型版没做离线验证**。它依赖宿主 `llm` 服务，本轮只保证 build 通过 + 失败回退规则版；实际归纳质量要等真实使用才知道。
3. **老数据依赖 answer 有内容**。answer 太短（如"完成了"）的轨迹，规则版抽不出 ≥2 步，`semSteps < 2` 会判"不固化"——这是对的（没内容就别硬造技能），但也意味着这类簇永远不会产出技能。
4. **名字从 task 截取**，可能偏长或带残留指令味（已清洗常见前缀，但不保证）。真正的名字提炼需要模型。

## 7. 和 S2a 闸门的关系

闸门是**守门员**，语义化是**让球进门**。两者配套：
- 没有语义化 → 闸门把所有自动技能拒之门外，功能死掉
- 没有闸门 → 语义化质量没保证，垃圾照样进库
- 两者一起 → 只有"讲得清做什么"的技能能进库
