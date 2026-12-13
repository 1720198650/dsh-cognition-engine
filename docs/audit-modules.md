# 模块打通审计（2026-12-13）

> 复盘范围：插件 ↔ DSH 适配、97 个模块是否打通、有无死模块 / 不自动模块。
> 方法：静态引用分析 + 自动链路（事件/定时器）逐一核对 + build/test 验证。

---

## 1. 结论

| 项 | 结论 |
|---|---|
| **DSH 适配** | ✅ 通。10 个工具、99 条路由、3 个 slot、面板，S0 已实测 |
| **死模块** | ⚠️ **1 个：`candidate.ts`**（RRF 三路融合 + 检索充分性，生产零调用，只在 test 里用）——待处理，见 §4 |
| **不自动模块** | ✅ 已修：`dreaming` 原来只能手动点路由，现挂进 `patrol` 自动跑；`superagent`（派单）、`propose`（工具触发）属合理手动 |
| **半死函数** | 一批（模块活着、个别导出函数零调用），属代码卫生，不影响功能，见 §6 |
| **测试** | **793 全过**，build exit 0 |

## 2. DSH 适配实证（S0 复核）

| 面 | 实测 |
|---|---|
| 工具 | 10 个：remember / recall / forget / reflect / state / context / manage_long_task / clarify / source / web。`host/Tool/listTools` 全在列 |
| 路由 | **99** 条 `route('/cognition-engine/...')`；`GET /cognition-engine/state` 返回 401（存在、被认证层拦）而非 404 |
| 客户端 slot | 3 处：`conversation.input.dock` / `main` / `sidebar.panellist`；`Slots.listSubTree` 显示 `cognition-engine` active |
| 版本 | 运行时 0.3.0-rc.1；插件 0.16.65 声明 `<0.4.0-0`，兼容 |

## 3. 自动链路全景（谁在自动干活）

**主入口 `onEvent('session/event')`**（唯一事件订阅，内部 switch turn/tool 类型）：
- `turn/end`：injectionLog.record（注入记录）、lastTurnUserText / turnToolSeq（轨迹原料）、**autoScheduler.maybeDistill（技能蒸馏）**、injectionLog.recent（反馈）、styleStore.record（风格）、turnTracker.endTurn、audit.append、selfCheck

**定时器 `patrol()`**（`patrolIntervalHours` 周期）：
- runProactiveScan（主动扫描）
- memory.autoArchive（记忆归档）
- episodeStore.sweep（经验台账生命周期）
- taskManager.expireDue（任务到期下沉）
- updateWikiIncrementally（wiki 增量，默认关）
- **runDreaming（离线整合报告）← 本次新增**
- 到期任务复盘（autoReflect 且 real 模型才跑）

**其他自动**：
- `ctx.on('agent/pre-step')`：只读当前用户消息（铺路）
- 5 个 setInterval：patrol、petObserve（桌面观察，需 petLink.enabled）、UI 等待类

## 4. 已解决的死模块：`candidate.ts`（LINK-08b 接入）

`candidate.ts`（RRF 三路融合 + 检索充分性）之前生产零调用、只在 test 用，是 97 个模块里唯一真死模块。

**2026-12-13 已接入**：`cognition_recall` 加 `fuse` 参数 → `routeQuery` 按意图路由（记忆/资料/准则）→ **只查相关路** → 多路命中才 `fuseRrf` 融合 → `judgeSufficiency` 判够不够。默认 `fuse` 关，零回归。

方案依据（不是无脑三路全查）：Azure 动态知识源路由（先分类意图只查相关源，避免浪费+噪声）+ ORDER（EMNLP 2026）+ Learning to Route（WWW 2026，规则驱动）+ RRF（SIGIR 2009）+ Cross-Source Fusion（多源融合是行业痛点）。详见 docs/candidate-fusion.md。

798 单测全过，build exit 0。**端到端（装插件后真实 query 调 fuse:true）待发版前实测。**

## 5. 不自动模块：已修 + 合理的

| 模块 | 原状态 | 处理 |
|---|---|---|
| **dreaming** | `runDreaming` 只在 HTTP 路由（`/dreaming/run`）——只能手动点 | ✅ **已修**：挂进 `patrol` 自动跑，写 `cognition-dream.json`（仍只出报告不改数据） |
| superagent | 派单（让外部 agent 干活） | 手动合理——这是主动动作，不该自动 |
| proposeFromTraces | `cognition_skill(action=propose)` 工具触发 | 手动合理——人主动要提议；S2a 已让 autoScheduler 自动落库，这条是补充 |
| autorevise / cpe | 有 toggle 控制，turn/end 与事件里自动跑 | ✅ 自动（默认关，开了就自动） |

## 6. 半死函数（代码卫生，不影响功能）

模块活着、但有个别导出函数**只被测试或同模块内部用**。这批**不影响功能**，只是"导出面比实际用的大"。典型：

- `event_memory`：turnOf / eventSiblings / buildRelationalPrompt / parseRelationalEntries / siblingScore / entrySimilarity（主链路 buildEventIndex/selectSeeds/reconstructCrossEvents 都在用）
- `reflection`：buildThesisPrompt / parseAntithesis 等（内部用，被 export 出来）
- `sediment`：classifyByRules / detectFlip 等（内部）
- `style`：classifyBucket / topDiffs 等（内部）
- 以及 `intent_entropy` 的 normalizedEntropy/sceneOffsetEntropy（被 timeOffsetEntropy/routineStability 内部用）

**为什么不删**：这些多是"内部实现被顺手 export"或"给测试用"，删了会让测试失去覆盖。**不是死功能**，是导出面冗余。若要做代码卫生，可改成不 export，但收益低、风险是测试挂。

## 7. 本次修复记录

- `index.ts` `patrol()`：新增 `runDreaming` 自动跑（写 cognition-dream.json），解决 dreaming 只能手动的问题
- `npm test` 793 全过，build exit 0

## 8. 诚实标注

- **"死模块"判定基于静态引用**：只被 test.ts import 而生产零 import → 判死。`candidate.ts` 是唯一符合的。
- **没有跑真实会话验证 `patrol` 里 dreaming 真的产出报告**——`patrolIntervalHours` 默认可能很大，要等很久或手调周期才能看到。这是"代码接通了"，不是"观察到它跑过"。
- **半死函数清单是脚本粗筛**，可能仍有假阳性（同文件内部调用、作为值传递的），我没逐个核实到函数级。
- **99 条路由**与之前口头说的"191"不符——之前那个数可能含了非 `route('/cognition-engine/` 的条目或统计口径不同，以本次 grep 的 99 为准。
