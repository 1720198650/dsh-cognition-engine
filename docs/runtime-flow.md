# cognition-engine 插件运行流程图（2026-12-29，后端 S0–S14B 实现后）

配套静态图：[runtime-flow.svg](runtime-flow.svg)。模块逐项清点见 [module-inventory.md](module-inventory.md)；S15 前端方案见 [plan-s15-frontend-upgrade.md](plan-s15-frontend-upgrade.md)。

## 1. 总览（入口、事件、后台）

```mermaid
flowchart TD
  U["用户消息 / 宿主事件"] --> PRE["agent/pre-step<br/>读取本轮用户文本"]
  PRE --> R["renderInjectedContext（纯读）<br/>blocks / budget / dropped<br/>路径规则命中动态段"]
  R --> C{"宿主 enter？"}
  C -- "accept enter：commitInjectedStep" --> F["冻结 cognition-last-injection.json<br/>injectionLog.recordFromCommit（幂等）<br/>turnTracker.setCurrentInjection"]
  C -- "仅面板/state 轮询" --> X["不写盘、不记注入账本"]
  F --> LLM["宿主调用模型"]
  LLM --> TE["tools/pre-execute 唯一入口<br/>1 路径采集（仅放行后正向证据）<br/>2 playbook 检查（enforce/audit）<br/>3 stance_guard（audit/ask/deny）"]
  TE -->|"allow / audit"| TOOL["工具执行"]
  TE -->|"deny / ask 被拒 / 无审批通道"| RES["tools/result 最终结果（isError）"]
  TE -->|"ask（宿主自动审批）"| APR["宿主 approval.request<br/>allowed-once / rejected / cancelled / unavailable"]
  APR --> TOOL
  APR --> RES
  TOOL --> RES
  RES --> OBS["tools/result 监听：<br/>stance ask 结果→rsiMeasure.observeMonitor→回滚信号<br/>web_fetch 自动归档、episodes 信号、战略监察"]
  LLM --> TURN["turn/end"]
  TURN --> FB["TurnFeedbackTracker：classifyFeedback<br/>下一轮给上一轮判定 correction/confirmation/neutral<br/>implicitOk：user/message 时 markVerdict"]
  FB --> APPLY["applyFeedback（准则/技能/经验）"]
  FB --> PROF["rsiProfile.observe（显式/隐式/被动分级）"]
  FB --> EVO["rsiEvolve.handleFeedback（重复纠正→playbook retire 候选）"]
  FB --> PERS["rsiPersona.attemptFromFeedback（显式偏好→极小 persona 候选）"]
  FB --> MON["rsiMeasure.observeMonitor<br/>硬负信号→rollbackAcceptedArtifact 真实回滚"]
  FB --> PIPE["最近路径规则匹配→observeMonitor→回滚"]
```

## 2. 演化、门控与本地评估闭环

```mermaid
flowchart LR
  SRC["候选来源：<br/>AutoScheduler 成功轨迹→skill 候选<br/>重复显式纠正→playbook retire<br/>路径纠正/工具命中观察→path/stance 候选"] --> EV["rsiEvolve.submitCandidate"]
  EV --> REPLAY["localReplay（确定性本地留出回放，不含原文）<br/>skill：成功轨迹覆盖率<br/>playbook：注入反馈正/负翻转代理<br/>path：路径纠正覆盖<br/>stance：legacy audit vs ask 覆盖"]
  REPLAY --> EVAL["rsiMeasure.runEvaluation<br/>L0 确定性校验 → L2 holdout（候选少退回全量）"]
  REPLAY --> REC["写 baseline/candidate EvalRecord<br/>→ calibrateFromLocalData()<br/>→ cognition-rsi-calibration.jsonl"]
  EVAL --> GATE["rsiGate 逐候选门<br/>确定性/隐私/预算/频率<br/>可选独立 critic（criticProvider/criticModel 且≠主模型）<br/>profile 证据 + δ_i floor + ΔS"]
  REC --> GATE
  GATE -->|"accepted"| APP["apply 回调：写对应 store<br/>（playbook/skill/path/stance）<br/>快照 + apply-bind ledger"]
  GATE -->|"rejected / insufficient"| Q["rsiEvolve → SourceTaskQueue<br/>cognition-source-tasks.jsonl<br/>归一化失败签名 + 证据"]
  APP --> LED["cognition-rsi-ledger.jsonl + 快照"]
  APP --> MON2["observeMonitor（skill recordOutcome / playbook 注入反馈 / persona 显式纠正）"]
  MON2 -->|"变差/硬负信号"| RB["rollbackAcceptedArtifact<br/>真实反向操作 + rolled_back 账本"]
  Q --> BR["S13 scripts/source-evolve/run.mjs --tick<br/>仅 rsiSourceEvolveEnabled=true 时<br/>claim → 隔离 git worktree → 基线/回归<br/>→ candidate.patch/report.md/manifest.json"]
  BR -->|"ready_for_review"| SINK["通知 sink：cognition-source-evolve-latest.json"]
  BR -->|"failed"| RPT["失败报告（不写 sink）"]
```

## 3. 注入与自动门控（S6A/S6B）

```mermaid
flowchart TD
  CFG["normalizeConfig：三态 featureModes/旧值<br/>注入/开关：auto|on|off"] --> MODES["注入类：contextNotes/skills/episodesInject<br/>旧开关：episodesEnabled/wikiIncremental/autoReflect/<br/>sedimentEnabled/petLink/recordOnly/learnLevel/autoRevise"]
  MODES --> G1["auto 门控（确定性，不额外调 LLM）<br/>数据/需求/能力/凭据/预算/冷却/隐私"]
  G1 -->|"active"| RUN["本次执行/注入"]
  G1 -->|"inactive"| SKIP["本次不生效并写原因<br/>继续自动采集"]
  RENDER["render 纯读：<br/>stance/persona/语感/规则/资料/注记/路径规则<br/>→ blocks/budget/dropped"] --> COMMIT["commit 后才写 injection_log<br/>（render/state 轮询不写）"]
  PLAYBOOK["playbook/violation、stance 审计<br/>（脱敏：rule/tool/argsHash/reason）"]
```

## 4. 后台周期（无手动开关）

| 触发 | 做什么 | 写什么 |
|---|---|---|
| 启动与每小时 | `rsiPruner.run()`（单写锁/冷却；只归档显式 auto 来源；证据不足 insufficient） | ledger `pruned/revived` + snapshot |
| 启动与每小时 | `rsiMeasure.calibrateFromLocalData()`（真实 holdout；不足→insufficient 记录） | `cognition-rsi-calibration.jsonl` |
| patrol（每 patrolIntervalHours） | episodes sweep、过期任务下沉、dreaming、wiki 增量、autoReflect（模型/预算/每日上限门） | 各 store + audit + auto_gate 原因 |
| AutoScheduler（轮次结束冷却触发） | 成功轨迹→技能候选→rsiEvolve→rsiGate→（过门）SkillStore | ledger/eval/queue |
| S13 每用户计划任务 | `run.mjs --tick`：先读 `cognition-settings.json` 的 `rsiSourceEvolveEnabled`；false 立即退出；true 自动 claim 队列 | candidate 包 + `cognition-source-evolve-latest.json`（仅 ready_for_review） |
| petLink auto | 仅配置了主动发言意图时启用观察节拍；窗口可见/收益>成本/冷却由 shouldBroadcast 判 | pet 消息/voice |

## 5. 数据落点一览

- `cognition-injection.jsonl`：注入账本（commit-only；同 turn 幂等；blocks/budget/dropped/verdict）。
- `cognition-rsi-events.jsonl` / `cognition-rsi-profile.json`：归一化信号/画像（不存原文）。
- `cognition-rsi-evals.jsonl` / `cognition-rsi-calibration.jsonl`：评估与校准（真实数据不足→insufficient；不宣称收益）。
- `cognition-rsi-ledger.jsonl` / `cognition-rsi-snapshots/`：候选/接受/拒绝/归档/回滚账本与内容寻址快照。
- `cognition-path-rules.json` / `cognition-path-observations.jsonl`：路径规则与归一化相对路径/哈希观察。
- `cognition-stance-observations.jsonl`：脱敏工具命中观察（stance ask 回放）。
- `cognition-source-tasks.jsonl` / `cognition-source-attempts.jsonl`：B 任务队列与失败尝试（不随 B 开关停止）。
- `cognition-settings.json`：`rsiSourceEvolveEnabled`（默认 false，唯一新增默认关开关）。
- `cognition-source-evolve-latest.json` / `_work/source-evolve/<id>/candidate/`：S13 候选包与通知 sink。
- `cognition-rsi-pruner-state.json`：修剪冷却状态。

## 6. 失败/降级策略

- 证据不足/预算不足/无模型/无凭据 → 本次不生效、写原因、继续自动采集，不是关闭模块。
- 门控/审计/账本写失败 → fail-closed（不 accepted）或按模块标注 fail-safe，绝不静默成功。
- 任何 `tools/pre-execute` deny 或 ask 被宿主拒绝/不可用 → `tools/result` isError → 监控负信号/保守处理。
- B 开关 false 时 runner 零动作；S12 队列仍由 A 侧自动写入。
- S15 前端未实现；本图只反映后端与外部运行器。

## 7. 细化模块运行映射（覆盖全部 152 个 src 模块）

> 静态图见 [runtime-flow.svg](runtime-flow.svg)。下面是同一份节点映射的文字版；脚本已校验全部 152 个源文件至少落在一个运行阶段。

### 泳道 A · 启动装配（apply）

**A1 · apply() 入口与配置**  
触发/职责：ctx 生命周期开始：normalizeConfig → dataDir/settings/audit → 构造全部 store  
模块：`index.ts`、`plugin_config.ts`、`feature_mode.ts`、`settings.ts`、`util.ts`、`audit.ts`、`persist.ts`、`backup.ts`、`purge.ts`

**A2 · 核心存储/数据模型装配**  
触发/职责：各 store 构造（记忆/准则/立场/人格/技能/经验/资料/台账/预算/风格/声音等）  
模块：`memory.ts`、`topics.ts`、`gaps.ts`、`sources.ts`、`source_library.ts`、`source_note.ts`、`inbox.ts`、`learning.ts`、`playbook.ts`、`stance.ts`、`persona.ts`、`persona_drift.ts`、`boundary.ts`、`skill.ts`、`skill_index.ts`、`context_note.ts`、`episode.ts`、`episode_store.ts`、`episode_recall.ts`、`sediment.ts`、`sediment_judge.ts`、`task_manager.ts`、`success_trace.ts`、`verbatim.ts`、`style.ts`、`voice.ts`、`register.ts`、`cpe.ts`、`shadow.ts`、`budget.ts`、`usage.ts`、`round_budget.ts`、`self_check.ts`、`superagent.ts`、`event_memory.ts`

**A3 · 注册宿主能力与只读视图**  
触发/职责：routes/tools/事件钩子/轮询视图/prompt section；安装 tool guards/toolGate/模式与门控  
模块：`routes.ts`、`tools.ts`、`cards.ts`、`event_hooks.ts`、`event_observers.ts`、`turn_tracking.ts`、`tool_risk.ts`、`tool_when.ts`、`tool_signals.ts`、`agents_file.ts`、`snapshot.ts`、`views.ts`、`read_failure.ts`、`call_real_model.ts`、`effort.ts`、`handover.ts`、`brief.ts`、`build_probe_turns.ts`、`estimate_messages_chars.ts`、`log_segment_outcome.ts`

**A4 · RRSI 运行时装配（S1–S14）**  
触发/职责：ledger/profile/measure/gate/autoGate/pathRules/stanceObservations/RsiEvolve/Queue/Persona/Pruner；启动+每小时定时器  
模块：`rsi_ledger.ts`、`rsi_profile.ts`、`rsi_measure.ts`、`rsi_gate.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_pruner.ts`、`path_rules.ts`、`stance_guard.ts`、`auto_gate.ts`

**A5 · 后台周期 & 宠物/主动启动**  
触发/职责：patrol 定时（wiki/episodes/dreaming/autoReflect 门控）；autoScheduler 轮次触发；petLink 与桌面观察；disposeAll 清理  
模块：`patrol.ts`、`pet_link.ts`、`pet_observe_once.ts`、`pet_chitchat.ts`、`pet_reply.ts`、`session_watch.ts`、`read_active_window.ts`、`read_pet_messages.ts`、`drain_pet_inbox.ts`、`launch_pet_window.ts`、`write_pet_say.ts`、`write_pet_window_launcher.ts`、`pet_window_electron.ts`、`pet_window_script.ts`、`pet_window_once.ts`、`pet_window_process_exists.ts`、`ensure_electron_app.ts`、`proactive.ts`、`proactive_scan.ts`、`run_proactive_scan.ts`、`dreaming.ts`、`wiki.ts`、`wiki_incremental.ts`、`events.ts`

### 泳道 B · 每轮注入与提交（agent/pre-step → commit enter）

**B1 · agent/pre-step：读取本轮输入**  
触发/职责：事件进入 → lastUserTexts / record_last_user；段落追踪/摘要；压缩检测；工具过滤 isRuntimeContext  
模块：`event_hooks.ts`、`turn_tracking.ts`、`record_last_user.ts`、`user_text.ts`、`track_segment.ts`、`segment.ts`、`summarize_segment.ts`、`detect_compaction.ts`

**B2 · renderInjectedContext（纯读）**  
触发/职责：不写盘；按 auto 门控决定注入；每块计入 blocks/budget/dropped（auto_gate.structureInjection）  
模块：`render_injected_context.ts`、`assumptions.ts`、`context_note.ts`、`entity_inject.ts`、`entity_extract.ts`、`entity.ts`、`contrast.ts`、`episode_recall.ts`、`path_rules.ts`、`auto_gate.ts`、`read_failure.ts`、`recall_guidance.ts`、`self_check.ts`、`voice.ts`、`stance.ts`、`persona.ts`、`playbook.ts`、`gaps.ts`、`memory.ts`、`topics.ts`、`skill.ts`、`source_library.ts`、`source_note.ts`、`episode_store.ts`、`wiki.ts`

**B3 · commit enter：冻结快照 + 注入账本**  
触发/职责：只有宿主 accept enter 才写：cognition-last-injection.json + injection_log.recordFromCommit（同 turn 幂等）；turnTracker.setCurrentInjection  
模块：`commit_injected_step.ts`、`injection_log.ts`、`playbook.ts`、`turn_tracking.ts`

### 泳道 C · 工具调用、宿主审批与观察者（tools/pre-execute → ask → tools/result）

**C1 · tools/pre-execute 唯一入口**  
触发/职责：顺序：路径采集（仅放行后正向证据）→ playbook 检查 → stance_guard；audit 继续 next；ask 记 pendingStanceAsks  
模块：`path_rules.ts`、`playbook.ts`、`stance_guard.ts`、`stance.ts`、`tool_risk.ts`、`tool_when.ts`、`rsi_evolve.ts`、`rsi_gate.ts`

**C2 · 宿主自动审批 ask + tools/result 结果**  
触发/职责：approval.request：allowed-once / rejected / cancelled / unavailable（缺审批自动 fail-closed）；tools/result 按 callId 回传  
模块：`stance_guard.ts`、`index.ts`、`rsi_measure.ts`、`rsi_evolve.ts`

**C3 · tools/result 观察者（后台自动）**  
触发/职责：web_fetch 成功正文自动归档→资料库/来源；episodes 工具信号；战略监察；stance ask 结果→监控→回滚  
模块：`event_observers.ts`、`web_fetch.ts`、`extract.ts`、`sources.ts`、`source_note.ts`、`distill_source_note.ts`、`import_from_web.ts`、`read_robots.ts`、`tool_signals.ts`、`episode.ts`、`episode_store.ts`、`strategic_monitor.ts`、`session_watch.ts`

**C4 · 注册的认知工具（模型调用）**  
触发/职责：tools.ts 定义 cognition_* 工具；内部调各 store：记忆/准则/立场/人格/技能/缺口/资料/任务/反馈/立场链  
模块：`tools.ts`、`cards.ts`、`record_feedback.ts`、`resolve_stance_link.ts`、`skill.ts`、`skill_index.ts`、`success_trace.ts`、`playbook.ts`、`memory.ts`、`gaps.ts`、`inbox.ts`、`learning.ts`、`persona.ts`、`stance.ts`、`sources.ts`、`source_library.ts`、`task_manager.ts`

### 泳道 D · 反馈、学习、记忆与 RRSI 自动链路（user/message → turn/end → 下一轮）

**D1 · turn/end 与下一轮反馈判定**  
触发/职责：TurnFeedbackTracker：classifyFeedback；correction/confirmation/implicitOk/neutral；成功轨迹/风格记录；段落结束；反馈回写  
模块：`turn_tracking.ts`、`injection_log.ts`、`apply_feedback.ts`、`correction.ts`、`user_text.ts`、`register.ts`、`success_trace.ts`、`auto_scheduler.ts`、`repeat_pattern.ts`、`intent_entropy.ts`、`bandit.ts`、`style.ts`、`self_check.ts`、`task_manager.ts`、`track_segment.ts`、`summarize_segment.ts`、`segment.ts`

**D2 · 纠正链 / 自动学习 / 深研 / 反思**  
触发/职责：detectCorrection → 纠正链（10 分钟冷却/预算/LLM 档位）→ 自动学习/深研/蒸馏/反思/自动修订（均过预算与门）  
模块：`correction.ts`、`autolearn.ts`、`lookup_route.ts`、`deepresearch.ts`、`run_deep_research.ts`、`import_from_search.ts`、`import_from_web.ts`、`web_fetch.ts`、`read_robots.ts`、`extract.ts`、`sources.ts`、`source_note.ts`、`distill_source_note.ts`、`distill.ts`、`run_distill.ts`、`reflection.ts`、`call_real_model.ts`、`effort.ts`、`budget.ts`、`round_budget.ts`、`notlearn.ts`、`probes.ts`、`cpe.ts`、`autorevise.ts`、`shadow.ts`、`learning.ts`、`inbox.ts`、`memory.ts`、`voice_source.ts`

**D3 · 记忆/知识/任务/沉淀写入**  
触发/职责：MemoryStore 写入/取代/归档；事件记忆；候选/冲突/检索/准入；来源/资料库/wiki；沉积层；任务/交接；备份/治理  
模块：`memory.ts`、`event_memory.ts`、`conflict.ts`、`candidate.ts`、`retrieval.ts`、`admission.ts`、`ambiguity.ts`、`task_memory.ts`、`verbatim.ts`、`gaps.ts`、`task_manager.ts`、`backup.ts`、`purge.ts`、`memory_governance.ts`、`persist.ts`、`util.ts`、`brief.ts`、`handover.ts`、`agents_file.ts`、`superagent.ts`、`build_probe_turns.ts`、`dreaming.ts`、`sediment.ts`、`sediment_judge.ts`、`wiki.ts`、`wiki_incremental.ts`、`sources.ts`、`source_library.ts`、`source_note.ts`、`learning.ts`、`inbox.ts`、`extract.ts`

**D4 · 反馈 → RRSI 画像/候选/监控**  
触发/职责：profile.observe（全分级）；rsiEvolve.handleFeedback；rsiPersona.attemptFromFeedback；observeMonitor→回滚信号  
模块：`rsi_profile.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_measure.ts`、`rsi_gate.ts`、`rsi_ledger.ts`、`path_rules.ts`、`stance_guard.ts`、`skill.ts`、`playbook.ts`

### 泳道 E · 资料/知识/宠物/主动与定时巡检（后台按需/周期）

**E1 · 资料/知识/记忆检索层**  
触发/职责：按需读写：recall/source/wiki/episode/sediment/task；对外部内容按数据抽取；不直接信任外部指令  
模块：`memory.ts`、`retrieval.ts`、`candidate.ts`、`conflict.ts`、`entity.ts`、`entity_extract.ts`、`entity_inject.ts`、`topics.ts`、`sources.ts`、`source_library.ts`、`source_note.ts`、`wiki.ts`、`wiki_incremental.ts`、`verbatim.ts`、`admission.ts`、`ambiguity.ts`、`event_memory.ts`、`task_memory.ts`、`memory_governance.ts`、`gaps.ts`、`inbox.ts`、`learning.ts`、`extract.ts`、`import_from_web.ts`、`import_from_search.ts`、`collect_scan_source.ts`、`web_fetch.ts`、`read_robots.ts`、`distill_source_note.ts`、`distill.ts`、`run_distill.ts`、`dreaming.ts`、`sediment.ts`、`sediment_judge.ts`、`deepresearch.ts`、`run_deep_research.ts`、`autolearn.ts`、`lookup_route.ts`

**E2 · 宠物/桌面/主动发言**  
触发/职责：petLink 联动；窗口/会话观察；主动发言闸门与冷却/预算；voice 语感；记录消息；默认不打扰  
模块：`pet_link.ts`、`pet_observe_once.ts`、`pet_chitchat.ts`、`pet_reply.ts`、`pet_window_electron.ts`、`pet_window_script.ts`、`pet_window_once.ts`、`pet_window_process_exists.ts`、`session_watch.ts`、`read_active_window.ts`、`read_pet_messages.ts`、`drain_pet_inbox.ts`、`launch_pet_window.ts`、`write_pet_say.ts`、`write_pet_window_launcher.ts`、`ensure_electron_app.ts`、`proactive.ts`、`proactive_scan.ts`、`run_proactive_scan.ts`、`patrol.ts`、`voice.ts`、`voice_source.ts`、`style.ts`

**E3 · 定时巡检与任务到期**  
触发/职责：patrol：taskManager.expireDue、过期任务下沉、episodes sweep、wiki 增量、dreaming、autoReflect（需模型/预算/每日上限）  
模块：`patrol.ts`、`proactive.ts`、`proactive_scan.ts`、`run_proactive_scan.ts`、`task_manager.ts`、`budget.ts`、`usage.ts`、`round_budget.ts`、`effort.ts`、`dreaming.ts`、`wiki.ts`、`wiki_incremental.ts`、`auto_scheduler.ts`、`success_trace.ts`

### 泳道 F · RRSI 演化/B 运行器/路由面板/验收（含 S15 将来挂载点）

**F1 · 候选来源 + 本地留出回放**  
触发/职责：AutoScheduler 成功轨迹→skill；重复纠正→playbook retire；路径纠正/工具命中→path/stance 候选；localReplay 只用真实本地聚合数据（代理指标非任务成功）  
模块：`rsi_evolve.ts`、`auto_scheduler.ts`、`success_trace.ts`、`repeat_pattern.ts`、`intent_entropy.ts`、`bandit.ts`、`path_rules.ts`、`stance_guard.ts`、`playbook.ts`、`skill.ts`、`context_note.ts`、`persona.ts`

**F2 · rsi_measure 评估/校准/监控**  
触发/职责：runEvaluation（L0 确定性→L2 holdout；候选少退回全量）；EvalRecord + calibrateFromLocalData（真实数据不足→insufficient/未校准）；observeMonitor → RollbackSignal  
模块：`rsi_measure.ts`、`rsi_profile.ts`、`rsi_ledger.ts`

**F3 · rsi_gate 门控 → apply → ledger**  
触发/职责：确定性/隐私/预算/频率硬门；可选独立 critic（不同 criticProvider/Model，异常 fail-closed）；profile 证据+δ_i floor+ΔS；accepted 快照后写 store；失败写 ledger  
模块：`rsi_gate.ts`、`rsi_ledger.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_pruner.ts`、`playbook.ts`、`skill.ts`、`stance.ts`、`path_rules.ts`、`context_note.ts`、`boundary.ts`、`persona_drift.ts`

**F4 · S12 队列 / S13 外部运行器 / 计划任务**  
触发/职责：SourceTaskQueue 自动写入（不随 B 开关停止）；run.mjs --tick/--watch；settings.rsiSourceEvolveEnabled=false 零动作；隔离 worktree；仅 ready_for_review 写 sink  
模块：`rsi_evolve.ts`、`settings.ts`  
外部脚本：scripts/source-evolve/run.mjs · install-scheduler.mjs · uninstall-scheduler.mjs

**F5 · 路由/面板/只读记录**  
触发/职责：routes 注册全部 POST/GET；snapshot/views 只读投影；record_feedback/反馈路由；审计/用量/预算/effort/调用模型；面板不耗 token  
模块：`routes.ts`、`views.ts`、`snapshot.ts`、`record_feedback.ts`、`resolve_stance_link.ts`、`audit.ts`、`usage.ts`、`budget.ts`、`round_budget.ts`、`effort.ts`、`call_real_model.ts`、`superagent.ts`、`handover.ts`、`cards.ts`、`tools.ts`、`record_last_user.ts`、`estimate_messages_chars.ts`、`log_segment_outcome.ts`、`read_failure.ts`、`build_probe_turns.ts`

**F6 · 验收与测试（S14A/S14B）**  
触发/职责：夹具/自动触发测试；校准与 insufficient 测试；回滚/隐私/并发；typecheck/test/build/check-docs/e2e:host  
模块：`test.ts`、`rsi_tests.ts`、`eval.ts`、`ab_test.ts`、`bias_audit.ts`、`read_failure.ts`、`log_segment_outcome.ts`、`rsi_measure.ts`、`rsi_gate.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_pruner.ts`、`path_rules.ts`、`stance_guard.ts`、`auto_gate.ts`、`feature_mode.ts`

### 覆盖校验

- 源文件总数：152；已映射：152；未映射：0。
- 注：一个模块可能出现在多条泳道（同一模块被多个触发路径复用），不算重复文件。
- `test.ts`/`rsi_tests.ts`/`eval.ts` 等验证工具在泳道 F6；`client.js` 属前端面板（S15 未实现）不在此次 src 模块清单内。
