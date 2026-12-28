# cognition-engine 模块清点（2026-12-29）

总计 **152** 个 src `.ts` 文件：原 140 个（含 test/eval 与 index 拆分模块）+ 本轮升级新增 12 个（11 个运行时模块 + `rsi_tests.ts` 夹具测试）。

说明：下方按职责分组列全；同一文件在多个组出现时以「其他/入口拆分子模块」补齐，保证清点无遗漏。

| 组 | 模块数 |
|---|---:|
| 入口、配置与基础设施 | 14 |
| 注入、账本与上下文 | 20 |
| 记忆、检索与知识 | 26 |
| 准则、立场、人格、技能与演化 | 23 |
| 反馈、反思、学习与主动 | 19 |
| 事件、轮次、工具与护栏 | 7 |
| 宠物与桌面联动 | 16 |
| 路由、评测与测试 | 7 |
| 其他/入口拆分子模块 | 20 |

## 入口、配置与基础设施（14）

| 文件 | 职责摘要 |
|---|---|
| `index.ts` | cognition-engine 的 DSH（Cordis）插件总入口 |
| `plugin_config.ts` | 由 index 拆出的实现模块（plugin_config） |
| `settings.ts` | 少量运行时可改的设置（目前只有注入方式） |
| `persist.ts` | 原子 JSON 快照存储 |
| `util.ts` | 通用工具：dataDir/路径解析、文件操作、消息与文本处理等 |
| `audit.ts` | 追加式审计日志 |
| `backup.ts` | 记忆数据的备份与恢复（M0 / OPS-01）。 |
| `purge.ts` | 按会话清掉我们自己的派生数据（CLN-06）。 |
| `feature_mode.ts` | 三态功能开关（S1） |
| `auto_gate.ts` | 自动门控（S6A 注入门控 + S6B 逐功能 auto 门控 + 注入预算结构） |
| `rsi_ledger.ts` | 候选/编辑演进账本 + 不可变 artifact 快照（S2） |
| `rsi_profile.ts` | 每用户 profile 与自动信号（S3） |
| `rsi_measure.ts` | 个人 S_i 评估、留出、δ_i 估计与校准（S4/S14B） |
| `rsi_gate.ts` | 分层 critic 与逐候选门控（S5） |

## 注入、账本与上下文（20）

| 文件 | 职责摘要 |
|---|---|
| `render_injected_context.ts` | 由 index 拆出的实现模块（render_injected_context） |
| `commit_injected_step.ts` | 由 index 拆出的实现模块（commit_injected_step） |
| `injection_log.ts` | 注入快照 + 反馈识别 + 轮次跟踪 |
| `assumptions.ts` | 「假设台账」：抓住模型自己下的、用户还没确认的假设 |
| `context_note.ts` | 模型自己的 context 注记（CTX-13）。 |
| `entity_inject.ts` | 按实体聚合注入段（UNIFY-01 / D4）。 |
| `entity_extract.ts` | 从记忆内容里**粗抽**实体名（UNIFY-01 / D3）。 |
| `contrast.ts` | LRN-10：对比证据（错例 + 时间相邻的对例） |
| `segment.ts` | 段落摘要（CTX-06）。 |
| `summarize_segment.ts` | 由 index 拆出的实现模块（summarize_segment） |
| `track_segment.ts` | 由 index 拆出的实现模块（track_segment） |
| `build_probe_turns.ts` | 由 index 拆出的实现模块（build_probe_turns） |
| `brief.ts` | 任务简报生成器（P5，确定性版） |
| `read_failure.ts` | 读失败的显式标记（OPS-03）。 |
| `recall_guidance.ts` | 召回结果的「解读层」（2026-12-01） |
| `estimate_messages_chars.ts` | 由 index 拆出的实现模块（estimate_messages_chars） |
| `cards.ts` | dshGo 原生工具卡 |
| `record_last_user.ts` | 由 index 拆出的实现模块（record_last_user） |
| `snapshot.ts` | 由 index 拆出的实现模块（snapshot） |
| `views.ts` | 页面用的只读视图 |

## 记忆、检索与知识（26）

| 文件 | 职责摘要 |
|---|---|
| `memory.ts` | TemporalMemoryStore |
| `entity.ts` | 实体层（UNIFY-01 / D1） |
| `topics.ts` | 主题注册表 |
| `candidate.ts` | 三路候选统一 + RRF 融合 + 检索充分性判断（M9-C） |
| `conflict.ts` | 判断两条记忆到底是不是「真冲突」（M9-B / CONF-01~03） |
| `sources.ts` | 不可变来源账本（照 SoMem 的 Source 层） |
| `source_library.ts` | 资料库：把贴进来的长文变成「可查的知识」，而不是「一条巨长记忆」。 |
| `source_note.ts` | 从一条来源里提炼「讲什么 + 几条可复用结论」。 |
| `wiki.ts` | 主题 wiki（P1「附注版」） |
| `wiki_incremental.ts` | wiki 增量维护（P1-shadow） |
| `learning.ts` | L3 学习三候选：事实 / 准则 / 技能，全部必须带外部锚。 |
| `inbox.ts` | 候选材料收件箱（L0，不联网） |
| `extract.ts` | 外部文本抽取（L1） |
| `import_from_web.ts` | 由 index 拆出的实现模块（import_from_web） |
| `import_from_search.ts` | 由 index 拆出的实现模块（import_from_search） |
| `collect_scan_source.ts` | 由 index 拆出的实现模块（collect_scan_source） |
| `web_fetch.ts` | L2 白名单抓取（唯一会主动联网的模块）。 |
| `verbatim.ts` | 原文封存（MEM-19） |
| `gaps.ts` | 知识缺口（「我不知道」的登记簿） |
| `task_memory.ts` | LINK-06：任务 ↔ 记忆互连（SEU 选择性使用）。 |
| `memory_governance.ts` | 记忆仓库治理（2026-12-17）。 |
| `retrieval.ts` | 检索度量（S8） |
| `event_memory.ts` | 事件级结构化记忆（StructMem，ACL 2026） |
| `admission.ts` | 记忆准入策略 |
| `ambiguity.ts` | 开工前的歧义检查 |
| `style.ts` | 风格指纹 + 语域分桶（S4） |

## 准则、立场、人格、技能与演化（23）

| 文件 | 职责摘要 |
|---|---|
| `playbook.ts` | 准则本（Playbook） |
| `stance.ts` | 立场层：项目目标 + 判据（goal / prefer / forbid）。 |
| `stance_guard.ts` | 立场 → 工具护栏（S8） |
| `persona.ts` | 轻人格块（S3） |
| `persona_drift.ts` | 人格快照与偏移检测（PER-16） |
| `boundary.ts` | 边界维护检查（PER-18 的 boundary maintenance）。 |
| `skill.ts` | 技能层（LRN-12a） |
| `skill_index.ts` | 技能索引与 SKILL.md 导入 |
| `auto_scheduler.ts` | 把「有但没人调」的模块挂到自动触发点 |
| `success_trace.ts` | 成功轨迹（MAGE-02） |
| `repeat_pattern.ts` | 重复任务模式检测（结合意图熵） |
| `intent_entropy.ts` | 意图稳定度熵（S3 分层意图记忆的核心度量） |
| `bandit.ts` | Thompson sampling（MAGE-03） |
| `cpe.ts` | CPE 回归闸门（S5） |
| `shadow.ts` | shadow 试运行（S6） |
| `probes.ts` | 准入前试跑（P4-2，practice probes） |
| `rsi_evolve.ts` | 反馈驱动演化（S9）+ B 源码任务队列（S12，集成在 rsi_evolve/rsi_gate 中，不新增模块） |
| `rsi_pruner.ts` | 自动产物软归档（S11） |
| `rsi_persona.ts` | PersonaStore 内部自动入口（S10） |
| `path_rules.ts` | 路径触发规则（S7） |
| `events.ts` | 准则事件日志（轻量事件溯源） |
| `notlearn.ts` | 「八类不学」过滤器（S6） |
| `autorevise.ts` | 自动修订的"安全内核"：先存档、再改、必标注、可回滚。 |

## 反馈、反思、学习与主动（19）

| 文件 | 职责摘要 |
|---|---|
| `apply_feedback.ts` | 由 index 拆出的实现模块（apply_feedback） |
| `correction.ts` | 「你觉得不对」的识别（自动学习链的扳机）。 |
| `autolearn.ts` | 「工作 → 你觉得不对 → 反思 → 自动联网学习 → 解决问题」的确定性零件。 |
| `lookup_route.ts` | LRN-11：先查自己，再决定联网还是问人。 |
| `deepresearch.ts` | 「深研」：像子代理调研那样学，而不是把一篇资料压成摘要。 |
| `distill.ts` | 准则蒸馏 |
| `distill_source_note.ts` | 由 index 拆出的实现模块（distill_source_note） |
| `run_distill.ts` | 由 index 拆出的实现模块（run_distill） |
| `run_deep_research.ts` | 由 index 拆出的实现模块（run_deep_research） |
| `dreaming.ts` | 离线整合（dreaming）第一版：纯规则，不调模型 |
| `reflection.ts` | DialecticalReflectionEngine |
| `budget.ts` | 学习预算 + 五条停止信号（S6） |
| `round_budget.ts` | 每轮成本上限 + 选择性花（OPS-06 / PRISM-04） |
| `usage.ts` | 用量账本（成本看板） |
| `effort.ts` | 按用途挑推理档位（BUDGET-03）。 |
| `proactive.ts` | 主动发言闸门（默认不做） |
| `proactive_scan.ts` | 主动闸门接火（S7） |
| `run_proactive_scan.ts` | 由 index 拆出的实现模块（run_proactive_scan） |
| `patrol.ts` | 由 index 拆出的实现模块（patrol） |

## 事件、轮次、工具与护栏（7）

| 文件 | 职责摘要 |
|---|---|
| `event_hooks.ts` | 由 index 拆出的实现模块（event_hooks） |
| `event_observers.ts` | 由 index 拆出的实现模块（event_observers） |
| `turn_tracking.ts` | 由 index 拆出的实现模块（turn_tracking） |
| `tools.ts` | 七个工具的定义 |
| `tool_risk.ts` | 工具调用风险分级（GUARD-03）。 |
| `tool_when.ts` | TOOLS-01：条件注册的判据。 |
| `tool_signals.ts` | 工具结果 → 环境信号（E2） |

## 宠物与桌面联动（16）

| 文件 | 职责摘要 |
|---|---|
| `pet_link.ts` | 跟 dsh-pet 的联动（LINK-PET） |
| `pet_chitchat.ts` | 由 index 拆出的实现模块（pet_chitchat） |
| `pet_observe_once.ts` | 由 index 拆出的实现模块（pet_observe_once） |
| `pet_reply.ts` | 由 index 拆出的实现模块（pet_reply） |
| `pet_window_electron.ts` | 桌面对话悬浮窗的 Electron 源码（内联）。 |
| `pet_window_once.ts` | 由 index 拆出的实现模块（pet_window_once） |
| `pet_window_process_exists.ts` | 由 index 拆出的实现模块（pet_window_process_exists） |
| `pet_window_script.ts` | WPF 桌面对话窗的脚本正文（内联） |
| `session_watch.ts` | 会话活动观察 + 说话频率调度（2026-12-01） |
| `read_active_window.ts` | 由 index 拆出的实现模块（read_active_window） |
| `read_pet_messages.ts` | 由 index 拆出的实现模块（read_pet_messages） |
| `drain_pet_inbox.ts` | 由 index 拆出的实现模块（drain_pet_inbox） |
| `launch_pet_window.ts` | 由 index 拆出的实现模块（launch_pet_window） |
| `write_pet_say.ts` | 由 index 拆出的实现模块（write_pet_say） |
| `write_pet_window_launcher.ts` | 由 index 拆出的实现模块（write_pet_window_launcher） |
| `ensure_electron_app.ts` | 由 index 拆出的实现模块（ensure_electron_app） |

## 路由、评测与测试（7）

| 文件 | 职责摘要 |
|---|---|
| `routes.ts` | 由 index 拆出的实现模块（routes） |
| `eval.ts` | 评测台 |
| `test.ts` | 单元测试入口（含宿主契约/路由/注入/基础模块回归；加载 rsi_tests 清单） |
| `rsi_tests.ts` | S14A 新增模块的确定性夹具/自动触发测试 |
| `ab_test.ts` | 人格效果 A/B（PER-23） |
| `bias_audit.ts` | 人格偏差审计工具（PER-22） |
| `log_segment_outcome.ts` | 由 index 拆出的实现模块（log_segment_outcome） |

## 其他/入口拆分子模块（20）

| 文件 | 职责摘要 |
|---|---|
| `agents_file.ts` | 把「人格 + 准则本」同步进 `$DSH_HOME/AGENTS.md` 的受控块 |
| `call_real_model.ts` | 由 index 拆出的实现模块（call_real_model） |
| `detect_compaction.ts` | 由 index 拆出的实现模块（detect_compaction） |
| `episode.ts` | 跨会话经验台账：Episode 数据模型（E1 第一步） |
| `episode_recall.ts` | 经验召回（E3）：开工前按 scope + 相似度取经验，渲染成注入片段 |
| `episode_store.ts` | 跨会话经验台账的存储层（E1-2） |
| `handover.ts` | 自动化交接卡（POT-01）。 |
| `read_robots.ts` | 由 index 拆出的实现模块（read_robots） |
| `record_feedback.ts` | 由 index 拆出的实现模块（record_feedback） |
| `register.ts` | 场合判定（干活 / 闲聊） |
| `resolve_stance_link.ts` | 由 index 拆出的实现模块（resolve_stance_link） |
| `sediment.ts` | 沉积层（Step 1：落盘 + 校验） |
| `sediment_judge.ts` | 语义判定层（M1） |
| `self_check.ts` | 自查：从回复里找「说了但没做」的证据（新项） |
| `strategic_monitor.ts` | 规则版「战略监察」（CMP-02，COMPASS, ACL 2026, arXiv:2510.08790） |
| `superagent.ts` | 与 dsh-superagent 的只读对接 |
| `task_manager.ts` | LongHorizonTaskManager |
| `user_text.ts` | 「这真的是用户说的话吗」的过滤 |
| `voice.ts` | 语感层：从公开讨论里学「怎么说」，不学「说什么」。 |
| `voice_source.ts` | 从 B 站公开接口取评论作为语感样本。 |

