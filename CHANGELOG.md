# 更新报告

## v0.17.0（2026-12-29）— 双时态记忆 × 受限 RRSI 自演化 + 升级页 + 学习候选页修复

> 本轮 S0–S15 受限 RRSI 升级由 **DeepSeek V4.1-Flash（1214）** 完成；此前版本主体由（1017）完成。
>
> 版本特色：**双时态记忆 × 受限 RRSI 自演化**——双时态记忆提供「现在为真 / 曾经为真」的可追溯历史与反馈依据，受限 RRSI 在此之上做候选演化、留出评估、门控、账本快照与回滚。主要参考支撑：RRSI（arXiv:2609.24972；google-research/rrsi，Apache-2.0）；其余见 README「自演化与个人化（RRSI 升级）」与 docs/references.md。

- **受限 RRSI 自演化闭环（S1–S14）**：新增 `feature_mode.ts`、`rsi_ledger.ts`、`rsi_profile.ts`、`rsi_measure.ts`、`rsi_gate.ts`、`auto_gate.ts`、`path_rules.ts`、`stance_guard.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_pruner.ts`（11 个运行时模块）与 `rsi_tests.ts` 夹具。反馈/失败信号自动采集 → 候选（准则 retire/revive、技能 add/archive、路径规则、立场规则、人格小改）→ 本地留出回放/校准/门控（确定性门 + profile 证据门 + δ_i 校准门 + 可选独立 critic）→ 接受后 apply + 账本/快照 → anytime-valid 监控负信号 → 自动回滚（写 `rolled_back` 账本 + 审计）。无默认 off/只读/shadow 的惰性模块；唯一默认关的新开关是 B `rsiSourceEvolveEnabled`。
- **S13 B 外部自动维护运行器**：`scripts/source-evolve/run.mjs --tick|--watch` 与计划任务安装/卸载脚本；默认 false 立即退出（不读队列/不调模型/不建目录）；true 自动 claim → 隔离 git worktree → 基线/回归 → 候选包；只有 `ready_for_review` 写通知 sink；不自动 commit/push/merge/release。真实 `dsh headless`（本机 mock 模型）跑通；计划任务临时任务名注册/卸载实测清理。
- **S14B 本地校准如实**：新增本地留出回放评估器（skill/playbook/path_rule/stance_rule 代理指标）；自动校准 `cognition-rsi-calibration.jsonl`；真实数据当前 `insufficient`（启动样本 0；此前离线临时回放 44 holdout：ΔS≈0.045、δ≈0.979、CI 含 0 → `calibrated=false`），不宣称收益。
- **S15 前端观察与控制层**：`client.js` 观察组新增「升级」页（10 组 / 14 页）——A 自动状态/最近决策/回滚信号/本地校准、每用户 S_i 维度（不显示总分、无手填权重）、最近账本与纠正式回滚（仅已接受自动产物可回滚、需二次确认；persona 手改冲突不覆盖）、B 开关（默认 false + 警告；只写 settings/审计，不启动 runner）、候选包摘要/S12 队列/失败报告。新增 POST+JSON body 路由 3 条（共 194 条）：`/cognition-engine/upgrade/{overview,rollback,source-evolve/toggle}`，默认鉴权；overview 纯读不写盘、不返回 diff/human/绝对路径。
- **学习候选页修复**：不再只拉 `pending`；拉全量 `/learn/list`（含 stats），顶部显示总数/待审/已采用/已丢弃/事实/准则 + 全部/待审/已采用/已丢弃筛选；`pending=0` 且有历史时默认显示已采用/历史，筛选为空回退最近历史；只有 `total=0` 才显示空态；待审行「采用/拒绝」走 POST JSON body（旧文案“没有待审候选…等你点头”已移除）。
- **协议与回滚修正**：`client.js` 新增 `postJson`/`readJsonResponse` 统一错误处理（401 不显示成空成功）；`postAction` 显式 query→JSON body；修正 playbook 回滚只改内存未落盘的问题（回滚成功后立即 flush）。
- **计数与验证**：TypeScript 模块 152（150 运行时）、HTTP 路由 194、内置工具 11、面板 10 组 / 14 页、测试 874；`typecheck`、`build`、`check:docs`、`e2e:host` 通过；`client.js` 经 vm 沙箱真实加载+迷你 React 渲染 36 项检查通过。
- **文档**：新增 `docs/module-inventory.md`、`docs/runtime-flow.md` + `runtime-flow.svg`、`docs/plan-engineering-upgrade.md`、`docs/plan-s15-frontend-upgrade.md` 等；README 简介重写为受限 RRSI 定位并写明 1214 贡献。

## v0.16.70（2026-12-25）— 漫游页 = 认知引擎群聊 + 注入快照跨重启 + 悬浮窗隐藏停吐槽

- **漫游页 = 认知引擎群聊**（`client.js` 的 `roamPage`）：把原来的桌宠聊天记录换成 7 个模块的混排 feed，每块一个头像：反思（🪞 已采纳纠正：错在/错因/改的规则）、学到（💡 已采纳学习候选）、成功（🏅 成功轨迹）、梦（🌙 离线整合报告）、未解（❓ 未决缺口 + 主动扫描待办）、规则史（📜 准则事件）、想起（🧠 最近召回）。按时间倒序，同屏最多 150 条，顶部有各模块计数。只读 UI，不注入模型、不调 LLM、不写记忆。
- **漫游页加「群主 · 置顶」**（`client.js` 的 `roamHostCard`）：读 7 个模块已加载的数据做确定性统计——已载入条数、各模块计数，并自动点名异常（学到的准则占比 / 被驳回数、梦的未挂主题准则、成功轨迹强度、未解缺口与主动建议）。只读汇总，不调模型、不发消息、不写回任何模块。
- **`/cognition-engine/events` 加 `limit` / `omitUsage` 参数**（`src/routes.ts`）：原来只回最近 20 条（全是 RuleUsageRecorded），规则史看不到变更事件；现在 `omitUsage=true` 可滤掉 usage 行。
- **注入快照跨重启保留 + 主题过滤兜底**（`src/commit_injected_step.ts`、`src/render_injected_context.ts`、`src/index.ts`、`src/routes.ts`、`client.js`）：`lastCommittedInjection` 落盘到 `cognition-last-injection.json`，重启后恢复并标 `restored:true`；面板显示「最近一次注入（重启前）」，不再误报「尚未提交 / 0」。pre-step 捕获用户文本时同步更新 `lastUserText`，第一步不再用上一轮主题；主题过滤把正式准则全筛掉时回退到不按主题过滤的准则本，避免有生效准则却掉进记忆摘要。`/injected` 增加只读字段 `restored`。
- **悬浮窗隐藏/关闭时停掉主动吐槽**（`src/pet_observe_once.ts`、`src/index.ts`）：`petObserveOnce` 开头检查 `pet-window.json` 的 `config.windowVisible !== false`；隐藏时直接返回，不调模型、不消耗 `SessionWatcher` 配额、不写消息。重开窗口后自动恢复。
- 桌面悬浮窗三件设置仍在漫游页底部。

## v0.16.69（2026-12-24）— DSH 0.4.0-alpha.1 兼容 + SCOM-01 + CMP-01~05

- **SCOM-01 · 段落原文封存（SeCom，ICLR 2025）**（`src/verbatim.ts`、`src/summarize_segment.ts`、`src/index.ts`、`src/tools.ts`）
  - 段落摘要成功入库时，把**送去摘要的那份原始转写**（`transcript`，已切片到 24000 字，与送模型同源）封进 `cognition-verbatim.jsonl`：新增 `VerbatimKind='segment'` 与 `VERBATIM_SEGMENT_TEXT_CAP=24000`（普通来源仍 4000）。记录带 `sessionId`、`factId`；`rawId = vrb-<sha256(trimmed transcript) 前 12 位>`（`verbatimIdOf` / `sealSegmentText`）。
  - **顺序**：先算 `rawId` → `memory.ingest({ ..., rawId })` → 成功后 `seal({ ..., factId })`。调用失败 / 解析失败 / 入库失败都不封存（不留孤儿）；原文封存失败只告警，不把已入库的摘要改判失败（此时 rawId 查不到，回查侧明说 missing）。
  - **`cognition_recall`**：命中带 `rawId` 的记忆（段落记忆 + 记住时封过原文的）默认只多一个 `rawId` 字段，**不附正文**；`withSource:true` 才按 rawId 读封存原文并附 `source: {status:'ok', kind, chars, truncated, text}`，一次最多 2 条（按排名）——其余命中明说 `omitted`；查不到明说 `missing`，不拿摘要 content 冒充。原文不进每轮注入，旧段落不回填；`render:true` / `fuse:true` 分支不走 `withSource`。
  - `cognition_recall` schema 新增 `withSource: boolean`（+15 tokens）；为守住 1400 token 预算，`cognition_remember` 描述去掉「返回 id、hash、冲突候选。」（−10）、`cognition_recall` 描述去掉「（不过滤时间）」（−4）。合计 **1398 / 1400**。
  - 测试 831 → **835**（`[80f]` 三条：成功封存/长段不截断/factId 回链、三类失败不留孤儿 + 封存失败不拖垮、工具默认/withSource/上限/缺失；`[152]` 一条接线：真注册 remember→recall 往返 + index 注入守卫）。`tsc --noEmit`、`npm run eval`（功能 16/16）、`npm run check:docs` 通过。README 的测试数 / index 行数（2,865）同步。
  - **没验证的**：真实会话里还没有新的 `source=segment` 记忆（截至 12-19 上午仍只有 11-29 一条），所以「回查能不能帮回答得更好」没有实测；`withSource:true` 的真实输出体量（最多 2×24000 字）也没在真实会话里量过。（随本次 v0.16.69 发出）

- **CMP-01 / CMP-05 · 段落摘要补 COMPASS 六段 + 硬约束**（COMPASS, ACL 2026；“`src/segment.ts`”）：`SegmentDigest` 加 `nextActions` / `constraints` / `toolHints` 三个 `string[]`；`buildSegmentPrompt` 第 8–10 条；`parseSegmentDigest` 缺省 `[]`；`renderSegment` 输出「约束：」「下一步：」「工具：」。prompt 加硬约束：整份 200–300 字、短 bullet、不复述原文。5 条单测。
- **CMP-02 · 规则版战略监察**（新增 `src/strategic_monitor.ts` + `event_observers.ts` / `index.ts` / `render_injected_context.ts`）：`tools/result` 记（工具名 + 参数指纹 + isError），`user/message` 清零；同工具同参 ≥3 → 【战略提醒·换法】；连续 isError ≥3 → 【战略提醒·先核对】；走 dynamicText。**只做 loop / failure 两条，收尾没做**（无可靠规则信号）。5 条单测。
- **CMP-03 / CMP-04 · 文档**：`docs/compass-metrics.md`（PAR/PVR/CA/ERC + Appendix B.1 judge 模板）、`docs/DESIGN-RATIONALE.md` 加 COMPASS Appendix D（段边界刷新 → cache 41% vs 9%）、`docs/compass-analysis.md` 读后分析、backlog §35。
- **DSH 0.4.0-alpha.1 兼容**：`engines.dsh` `>=0.2.1-rc.2 <0.4.0-0` → `>=0.2.1-rc.2 <0.5.0-0`（唯一改动；逐条核过 v0.3.0-rc.2 → v0.4.0-alpha.1 的 upgrade guide，未用到被改的 surface）。测试 843（+8）。

## v0.16.68（2026-12-18）— ACON-01 / POT-01 / 记忆仓库治理 / CTX-06b

- **ACON-01 · 段落摘要提示词补强**（`src/segment.ts`）：`buildSegmentPrompt` 按 ACON（ICML 2026）官方历史压缩 prompt 补四条——保留错误/失败尝试及原因（防重复犯错）、「只看这份摘要就能无信息损失地接着干」验收句、artifacts 用可复用结构化格式、可选 `previousSummary`（≤4000 字）承接上一段摘要。**已接线**：`summarize_segment.ts` 在成功入库后把这一段摘要记进会话内存 Map（`lastSegmentSummaries`），同一会话下一段提示词自动带上它；调用失败不入库也不接力；进程重启后第一段没有上一段。解析（`parseSegmentDigest`）、渲染、存储、触发条件都不变；没传 `previousSummary` 时不多出那一节。
- **POT-01 · 自动化交接卡**（新增 `src/handover.ts` + `cognition_clarify` 扩展）：识别「以后都这样做/自动化/定时/交给你」类请求，返回 `handover`——按目标→流程→留意点→怎么验完成→信息来源→反馈来源→工具→冲突信谁→待定怎么跟→真实例子的顺序，**一次只问缺的第一个字段**（`stage=ask, field, question`）；字段齐了给复述卡（`stage=restate, card`），先复述等用户确认、确认前不执行。已答字段放 `brief` 再调。非此类请求输出不变，原有 `ambiguous/findings/question` 字段不变。纯函数，不调模型、不落盘、不新增工具。
- **记忆仓库治理**（新增 `src/memory_governance.ts` + `scripts/memory-governance.mjs`，改 `views.ts`、`routes.ts`）
  - **每轮跨会话摘要**（`buildCoreDigest`）不再排进「错在/错因」反思上下文（`subject` 以 `反思:` 开头或 tag 带 `reflection`）。它们仍能被 `cognition_recall` 的 strict 召回命中。判据**故意不看 `origin==='reflection'`**：47 条「语用模式:*」也带这个 origin，但那是人格层教训（importance 0.8），照常参与摘要。
  - **写入侧封顶（MEM-02 部分）**：`routes.ts` 的 REF-07 反思上下文入库后调 `archiveExcessReflectionFacts(api.memory)`——每个 `反思:<主题>` 只留最新 8 条活跃，超出的最旧条目置 `archived=true`（不删数据、`setArchived(false)` 可恢复、退出 strict 召回）。上限 8 是工程默认（E3，未做实验比较），改常量即可。普通记忆/语用模式/已归档条目不碰。
  - **审计 / 离线归档脚本**：`npm run memory:governance`（= `node scripts/memory-governance.mjs`）默认只读干跑并打印各来源/反思主题分布与归档计划；`--keep N` 调上限；`--archive-imported` 额外归档 `source=imported` 资料类事实（需用户确认，默认不动）；`--apply` 先备份 `<file>.bak-memory-governance-<时间戳>` 再写入，幂等。**注意：DSH 运行中不要 --apply**（内存旧副本会在 flush 时覆盖磁盘），须先退出 DSH。
  - **这次只跑了真数据干跑，没动真数据**：2026-12-17 晚真实 `cognition-state.json` 只读审计为 300 条（活跃 248：user 25 / agent 124 / imported 98 / segment 1；软删 27、被取代 27）。反思上下文活跃 52 条：`反思:发布流程` 32、`反思:通用` 15、`反思:插件架构` 3、`反思:文档整理` 2；按上限 8 计划归档 31 条（发布流程 24 + 通用 7）。在 `_work/gov-test` 的真实副本上验证过 `--apply`：changed=31、活跃 248→217、备份含 300 条未改、二次 apply changed=0。真数据等你确认后再执行。
- **CTX-06b · 空档即分段 + 会话结束收尾**（`track_segment.ts`、`turn_tracking.ts`、`index.ts`）
  - 之前段落摘要只在「话题切换 / 累计 20 轮 / 任务边界 / 上下文压缩」触发；真实数据里活跃会话才 13、17 轮，谁都碰不到 20 轮 → 摘要几乎不产出（`cognition-segment-outcomes.jsonl` 最近只有一条 `skip-short`，`source=segment` 记忆仅 1 条）。
  - 现在用户消息间隔 **≥30 分钟**也算边界（工程默认 E3；register 日志 1381 条用户消息里 ≥30 分钟的间隔 145 处/12%，中位数 3.4 分钟）。空档到来时先给上一段收尾摘要，新消息起新段；不足 3 条仍跳过不调模型。
  - `session/disposed` 时调 `flushSegmentImpl` 把未摘要的段收尾（≥3 条才调模型；太短/空直接丢；`segmentBusy` 时不并发、不丢 cell）。轮次/话题/任务边界照旧。
  - 没改的：没有换模型，没有改摘要格式/存储；旧数据不回填。效果（摘要是否真的多产出）要等真实使用后再看日志；本次只做了单测 + 真实日志离线统计（空档阈值 30/60/120 分钟分别 145/111/97 处，取 30 并受 MIN_TEXTS 保护）。
- 测试 817 → **831**（新增 `[80b]` ACON-01 三条含接线、`[80c]` POT-01 四条、`[152]` 工具接线一条、`[80d]` 记忆治理五条、`[80e]` CTX-06b 两条）；模块 139（137 运行时）。工具 schema 合计 **1397 / 1400 tokens**（`cognition_clarify` 118，eval 门禁通过）。

## v0.16.67（2026-12-17）— 第 0/1 批：凭据与可靠性收口 + 发版

### 0.16.66 之后已修但未发的内容（本版一并发出）

- **P0 注入主链路**：动态记忆改走 DSH 0.3 的 `systemPrompt.context`（宿主物化
  runtime-context 快照），不再克隆消息；`renderInjectedContext()` 纯读，只在宿主接受
  enter 后由 `commitInjectedStep` 提交记账；`turn/end` 不再重算渲染。
- **P1**：11 个工具全部注册（含 `cognition_clarify`）；`autoArchive`/`episodesEnabled`
  监听解耦 `petLink` 并纳入卸载清理；191 条 HTTP 路由无重复；默认拒绝鉴权（仅 `/state`
  公开）；删 `vision-probe` 整屏截图；SSRF 逐跳 + DNS 校验；eval/lockfile 修复；
  读真实用户目录的 4 个测试改固定合成 fixture。
- **P2**：README/locale/manifest 数字与能力描述校正，去个人路径。

### 本版新增（第 1 批可靠性尾巴）

- **POST 参数统一走 JSON 请求体（#10）**：`route()` 对 POST 只接受 JSON 对象请求体；
  query string 上带参数一律 `400 QUERY_NOT_ALLOWED`；空体按 `{}`。错误语义：
  `400`（参数/语义/非法 JSON）、`405`（方法不对）、`413`（请求体 >8MB）、
  `500` 只回 `{error:"internal error",code:"INTERNAL"}`，内部报错细节只进宿主日志。
  面板 `client.js` 的 `fetchT` 把历史 `postAction('/x?a=1')` 写法统一转成 JSON body。
- **`scripts/deploy.mjs` 自检 profile 的 `dsh.profile.bundles`**：缺
  `dsh-cognition-engine` 时 `--check` 非零退出并明说原因；完整部署会自动补进 bundles
  （2026-12-15 重启后插件没加载就是缺这一项；文件哈希自检发现不了）。
- **SSRF DNS 钉 IP**：`resolveTargets()` 解析并校验**全部**地址（混进内网即整体拒绝），
  生产路径改用 `node:http(s).request` + `makePinnedLookup()`，连接只认这份已校验列表，
  不再做第二次系统 DNS 解析（堵 DNS rebinding TOCTOU）。重定向逐跳、超时、读上限不变。
- **面板「本轮注入」改读已提交快照**：`/injected` 不再现渲染，返回最近一次
  `commitInjectedStep` 冻结的 `turn/at/source/systemText/noteText/chars`；未提交返回
  `committed:false, source:"none", chars:0`，面板显示「尚未提交」、数字 `—`。
- **`scripts/e2e-host.mjs`（`npm run e2e:host`）**：真宿主多轮 E2E 入库——临时
  `DSH_HOME` + shipped headless profile + junction 挂本仓库 + 本机 mock 模型（不出网）；
  两轮同会话（第二轮 `--session-id`）、第 1 轮带一次 `cognition_state` 工具调用；
  断言：主请求 3 次、每次 11 个插件工具齐全、准则正文在模型实际消息里且同一块只出现
  一次、第 2 轮仍在、会话 `user/message` id 唯一、宿主物化 `runtime-context` 快照。
- 测试 810 → **817**（新增 POST 协议 3 条、deploy bundles 1 条、DNS 钉 IP 2 条、
  已提交注入快照 1 条）。

## v0.16.64（2026-12-06）— 清理旧面板死代码：client.js 5889 → 1157 行（-80%）

### 做法（不靠肉眼，靠编译器）
用 **TypeScript AST** 做两件事：
1. 找出每个声明及其精确行范围；
2. 从真实入口（`ctx.slots.register` 里传进去的组件）出发做**可达性分析**，
   迭代到收敛（每轮删完重扫，直到零死代码）。

### 删了什么
| 符号 | 行数 | 原用途 |
|---|---|---|
| `createDock` | 2604 | 旧面板主体（浮层 + 侧栏两形态共用） |
| `createLearningPage` | 493 | 旧学习页 |
| `createPersonaPage` | 317 | 旧人格页 |
| `DICT` | 277 | 旧面板 zh/en 文案表 |
| `createSuperagentPane` | 254 | 旧超级代理页 |
| `S` | 200 | 旧面板样式表 |
| `LEARN_TEXT` | 140 | 旧学习页文案 |
| `PS` / `PERSONA_TEXT` | 176 | 旧人格页样式与文案 |
| `SA_TEXT` / `LS` | 109 | 旧超级代理/学习样式 |
| 其余小项 | ~130 | ago / Bar / pickDict / 缓存变量等 |

### 顺带修了两个问题
1. **无障碍焦点环失效**（真 bug）：新面板用了 `className: 'cog-ui'` / `cog-row`，
   但 `ensurePluginStyles()` 只被旧面板调用 —— 删掉旧面板后焦点环和
   `prefers-reduced-motion` 样式就没注入了。已在 `createNextPanel` 开头补回。
2. **派单功能回归**（测试抓到的）：`createSuperagentPane` 里的「最小编辑约束」
   （依据 arXiv:2604.05963，过度编辑是修复的主要失败模式）随旧面板一起被删，
   而服务端 `/superagent/overview` 一直返回 `repo` 字段（注释写着「派活用」）。
   已在新面板「超级代理」页接回：输入任务描述 → 生成带约束的 GitHub issue 链接。

### 验证（不只 node --check）
- `node --check` 语法通过
- **vm 沙箱真实加载**：factory 执行成功、导出 `{inject:['slots'], apply}`
- **apply() 无异常**：注册 3 个组件（dock / main / panellist）
- **13 个页签逐个渲染**：全部通过，0 error 日志
- 确认 observe 页含派单卡片（`dispatch-draft` textarea + 约束文案）
- `tsc --noEmit` 0 error / `npm test` 771 passed

### 边界
- 旧代码可从 git 历史或 `_backup/client.js.before-deadcode` 找回。
- 今日已发过 0.16.63，按「每天最多发一次」本次不发布 npm，仅本地部署 + 提交。

---
## v0.16.63（2026-12-06）— 发版：npm 首发 0.16.63（0.16.62 被 npm 状态 bug 卡住）

### 为什么跳号
0.16.62 执行 ``npm publish`` 后 npm 返回：
``````
E409 Conflict — Cannot publish over previously staged version "0.16.62"
``````
但复查三项全部为空：
- ``npm stage list dsh-cognition-engine`` → **No staged versions**
- ``.....0.16.62.tgz`` → **404**
- registry 元数据 ``versions`` → **没有 0.16.62**

即版本号被服务端标记占用、包却没上去（npm/cli#9889 同类现象）。改为 0.16.63 发布。

### 本次发版前做的六步（ctxt-00001）
1. **卸载验证**：``apply()`` 返回 ``disposeAll``，清理 5 个 ``setInterval`` + ``stateStore.close()`` + 全部 ``disposers`` —— 静态确认无悬挂监听
2. **兼容性**：``engines.dsh`` = ``>=0.2.1-rc.2 <0.3.0-0``，当前生态 0.2.2-rc.x 落在范围内；``node >=22``（实际 v22.23.2）
3. **代码优化**：清掉 3 处调试打点（``feedback.enter`` / ``trace.attempt`` / ``usertext.assign``），保留 ``success-trace.recorded`` 正常审计
4. **README**：重写「界面」章节（旧六页 → 新 11 组），补「技能页」「资料库自动收录」两节，清掉 CHANGELOG 里 49 个 BOM
5. **安装验证**：``npm pack`` → 干净目录 ``npm install`` → ``require`` 成功、6 个关键子模块可加载；包内 198 文件、无 ``.bak``
6. **发布**：``npm publish --registry=https://registry.npmjs.org``

### 包内容

---
## v0.16.62（2026-12-06）— L8：撤除旧认知引擎面板（用户：「老认知引擎ui可以舍去了」）

### 改动
- **删除旧面板的两个注册点**：
  - `main` key `cognition-engine`（组件 `Panel`）
  - `sidebar.panellist` id `cognition-engine` order 30（组件 `CogIcon`）
- **新面板接管**：key/id 从 `cognition-engine-next` 改为 `cognition-engine`，
  名称从「认知引擎（新）」改为「**认知引擎**」，order 31 → 30
- 结果：侧边栏只剩一个「认知引擎」入口

### 为什么保留旧组件定义
`Panel` / `CogIcon` 的代码还在文件里，只是不再注册。
理由：删代码风险大于收益（client.js 5900 行，删错一处就白屏），留着便于回滚。
确认新版稳定后再单独清理。

### 踩的坑
第一次替换失败：锚点里把组件名 `CogIcon` 写成了 `PanelIcon`。
改为**按行号精确删除**（先校验 8 行内容含 `key: 'cognition-engine'` 和 `CogIcon` 才动手）。

### 边界
- 待重启验收：侧栏应只有一个「认知引擎」，点开是新面板。
- 旧面板代码未删（死代码）。
- 发布六步未做。


## v0.16.66（2026-12-13）—— DSH 0.3 兼容 + 六项升级（S0–S4 + LINK-08b）

### 兼容（S0）
- **DSH 0.3.0-rc.1 适配**：工具注册从 `register(tool,{when})` 改单参数 + 统一补 `output{schema,render}`（0.3.0 的 assertToolDefinition 强制要求）；`engines.dsh` 改 `<0.4.0-0`。
- 实测：10 个工具全注册、面板 slot active、99 条路由在。

### 升级（论文驱动）
- **S1 评分函数 s**：照 RevisionDistance（ACL 2024）建 `_work/score.js`，用「用户改稿行数」当质量反向指标；11.16 实测 s=0.5 与人记录的 4 处改动逐条吻合。
- **S2a 技能验证闸门 + 5 类缺陷**：照 SwarmAgentic（arXiv:2506.15672）Flaw Identification，拒绝理由归为 名字模糊/缺语义/上下文不完整/冗余/结果错位；不合格技能不进库。
- **S2a-6 蒸馏语义化**：照 Trace2Skill（arXiv:2603.25158），从轨迹的 task/answer 归纳「做什么」，不再拼工具名；有模型时用 Reflector，无模型回退规则。
- **S2b 数据可逆**：`cognition_forget` 默认软删除可恢复（`purge:true` 才彻底删）；依据 Always-On Agents 综述（arXiv:2606.30306）的 rollback handle 缺口。
- **S3 意图稳定度熵**：照 HIM-Agent（arXiv:2601.09636）`proactive confidence = 时间/场景熵`，新增 `intent_entropy.ts`；真实 50 条轨迹熵 0.821（散，说明当前无 routine）。
- **S4 段落边界对齐任务**：照 Context-Folding（arXiv:2510.11967 / ICML 2026），`segment` 触发从「话题切换或 20 轮」加「任务切换/状态推进」。
- **LINK-08b 三路融合召回**：把死模块 `candidate.ts` 接进 `cognition_recall(fuse:true)`——照 Azure 动态知识源路由，**先按意图路由只查相关路**（记忆/资料/准则），多路才 RRF 融合并判「够不够」。
- **dreaming 自动跑**：从「只能手动点路由」挂进 `patrol` 定时节拍。

### 规模
- 模块 **97 个**（新增 `intent_entropy.ts`）、工具 **10 个**、路由 **99 条**。
- 审计：0 死模块（candidate.ts 已接入）、无「不自动」模块（dreaming 已修）。
- 测试 **798 全过**，deploy 哈希自检 99 文件全一致。


---

## v0.16.61（2026-12-06）— S3：双编码匹配（surface + structure，灰区不注入步骤）

### 依据（已入库）
**[src-96] Cross-Domain Transfer of the Procedural Skill Cache（IEEE）**：
`naive cross-domain retrieval that ignores this structure risks **negative transfer**
by applying an inappropriate skill without adaptation`；
解法是「encodes cached skills both by **surface features** and by a
**domain-invariant structural schema**」。

### 新增（src/skill.ts）
- `structureScore(steps, taskTokens)`：技能 steps 与当前任务的重合率（结构维）
- `dualMatch(skills, task)`：返回 `{ surface, structure, final, uncertain }`
  - `final = 0.7 * surface + 0.3 * structure`
  - `uncertain = structure < 0.25`（灰区）
- 常量：`DUAL_SURFACE_WEIGHT=0.7` / `DUAL_STRUCTURE_WEIGHT=0.3` / `DUAL_STRUCTURE_FLOOR=0.25`

### 接入（index.ts:renderSkillHint）
灰区技能**只给名字和分数、不注入步骤**——让模型知道「可能有这条路」，
但不给它一套照搬就会错的做法。

### 试算（真实技能库）
```
照片文档整理  ← 「这个照片文档要整理成 docx」  表层1.00 结构0.33 → 正常注入
论文研究并入计划 ← 「查一下论文有什么支撑」    表层0.67 结构0.00 → 灰区，不注入步骤
今天天气怎么样 → 无匹配
```

### 修了一个自己踩的坑
第一版 structureScore 分母用 `min(5, 词数)`，「照片文档」结构分只有 0.20 → 误判灰区。
**matchScore 的注释里就写着「比率算法把短任务稀释了」，我在旁边又踩一次。** 改 `min(3)` 后正常。

### 已知局限（未解决）
「帮我**发个版**」匹配不上 trigger 的「**发版**」—— CJK bigram 切出「发个」「个版」，
碰不到「发版」。要修需词典级分词，代价大，先记录。

### 边界
- 诊断打点仍在（4 处）。
- 发布六步未做。

---

## v0.16.60（2026-12-06）— 修：两处写同一文件，赋值处把 tools 覆盖了

### 0.16.59 验证结果
```
cognition-last-user.json = {"lastUserText":"重启了","at":...}   ← 没有 tools 字段
00:16:28  trace.attempt  task=重启了  result=suc-mxam7geo-fizh
00:16:28  success-trace.recorded  weak / 步骤 0 条：
```
首句能记（task 有、result 有），但 **steps 仍 0 条**。

### 根因
两处写同一个文件、格式不同：
- `turn/end` 写 `{ lastUserText, tools }`
- `user/message`（赋值处）写 `{ lastUserText }` ← **整体覆盖，tools 没了**

### 改法
赋值处改成**读-改-写**：先读现有内容、展开、只覆盖 `lastUserText`，
保留 `turn/end` 写进去的 `tools`。

### 现状
```
带 tool: 序列的轨迹 = 2 条（turn=1042/1043，都是 [tool:pwsh]）
技能库 = 5 条，全部 sourceTraceIds=0（手写的，还没被自动蒸馏替换）
```

### 边界
- 诊断打点仍在（4 处）。
- 发布六步未做。

---

## v0.16.59（2026-12-06）— 工具序列也持久化（重启后首条轨迹 steps 为空）

### 0.16.58 验证结果：持久化通了
```
✓ cognition-last-user.json = {"lastUserText":"重启了",...}
00:14:20  trace.attempt        task=重启了  result=suc-mxam4pg9-cfh3   ← 重启后首句记上了
00:14:20  success-trace.recorded  weak / 步骤 0 条：
```
**「重启后第一句不算证据」这个缺陷修好了。**

### 但 steps 是 0 条
`lastTurnToolSeq` 同样是**内存变量**，重启就丢 —— 所以首条轨迹只有 task、没有工具序列。

### 改法
1. 同一个文件里增存 `tools` 数组（turn/end 快照工具序列时写入）
2. 启动时恢复进 `lastTurnToolSeq` 的 `__restored__` 键
3. `record` 读工具序列时，会话键取不到就退回 `__restored__`

### 当前轨迹现状
```
带 tool: 序列 = 2 条，都是 [tool:pwsh]
```
再攒几条同类就能触发 LCS 聚类（阈值 0.6，需要 3 条同簇 + 30 分钟冷却）。

### 边界
- 诊断打点仍在（4 处），确认稳定后清理。
- 发布六步未做。

---

## v0.16.58（2026-12-06）— 持久化改到赋值处（turn/end 里没写成）

### 实测（0.16.57 重启后）
1. `cognition-last-user.json` **不存在** —— turn/end 里那段嵌套 try 没写成
2. 重启后第一句 `00:12:50` 仍然 `lastUser= / result=undefined`（符合预期：文件没生成所以恢复不到）

### 好消息
重启前两轮都成功记了轨迹：
```
00:10:25  turn=1042  task=重启了  steps=[tool:pwsh]
00:11:18  turn=1043  task=......  steps=[tool:pwsh]
```
轨迹库 `带 tool:` = **2 条**。

### 改法
把 `writeFileSync(lastUserFile, ...)` 从 turn/end 移到**赋值处**
（`lastUserText = text` 之后）—— 那里有 `usertext.assign` 打点证明每轮必执行。

### 边界
- 每轮写一个几十字节的小文件，开销可忽略。
- 诊断打点仍在。
- 发布六步未做。

---

## v0.16.57（2026-12-06）— 修：重启后第一句话不算证据（链路已验证全通）

### 先报喜：链路已通
0.16.56 实测（**不重启**连说两句）：
```
00:10:25  feedback.enter          ids=1  msg=......  lastUser=重启了
00:10:25  trace.attempt           task=重启了  result=suc-mxalzomu-wap9
00:10:25  success-trace.recorded  weak / 步骤 1 条：tool:pwsh
```
轨迹库 `带 tool: 序列` 从 **0 → 1**，steps 是 `["tool:pwsh"]`，不再是文本噪音。

**我前五轮验证全失败的原因**：每次都「部署→重启→你说一句→查」，
而重启后 `lastUserText` 必为空 → record 拒收。等于反复测一个不可能成功的场景。
真因 0.16.54 就修好了，0.16.55/56 是白折腾。

### 本次修这个真缺陷
`lastUserText` 是内存变量，重启后空串 → 重启后第一句话拿不到 task。

修法：
- 新增 `cognition-last-user.json` 持久化它
- 启动时恢复（`existsSync` + JSON 解析，失败不阻塞）
- `turn/end` 时写入（与 `lastTurnUserText` 同一处）

恢复后，重启后第一句话判定的是「重启前最后一轮」，语义也说得通。

### 边界
- 诊断打点（feedback.enter / trace.attempt / usertext.assign）仍在，确认稳定后一并清掉。
- 发布六步未做。

---

## v0.16.56（2026-12-06）— 诊断：lastUserText 到底有没有被赋值

### 上一版结果（0.16.55 重启后，00:07:32）
```
feedback.enter  ids=1 msg=重启了 lastUser=        ← 仍是空
trace.attempt   strength=weak task= result=undefined
```
改了 4110（真 record），task 依然取不到值。

### 现在只剩一个未知
```
let lastUserText = '';
if (!isRuntimeContext(text) && text.trim().length > 0) { lastUserText = text; }
```
这里有两个可能的断点：
1. `isRuntimeContext(text)` 对用户消息误判为 true
2. 这段代码根本没执行到

已加打点 `usertext.assign`：记录 `runtime=` / `len=` / `head=`（前 24 字符）。
- 有这条且 runtime=false → 赋值应该生效，问题在别处（比如闭包实例不一致）
- 有这条且 runtime=true → isRuntimeContext 误判，要去修它
- **没有这条** → 这段代码根本没执行，说明 user/message 分支本身有问题

### 边界
- 诊断打点已有 4 处（feedback.enter / trace.attempt / usertext.assign），确认后要一并清掉。
- 发布六步未做。

---

## v0.16.55（2026-12-06）— 修：改错了位置（4110 才是 record）

### 证据（0.16.54 重启后）
```
trace.attempt  strength=weak  task=   result=undefined
```
task 仍为空。

### 根因：我改的是 episode，不是 record
```
4107  const trace = successTraces.record({   ← 真 record
4110    task: lastUserText,                   ← 这里没改！
4147    task: lastTurnUserText.get(...) ...   ← 我上一版改的是 episodeFromFeedback
```
两处都在 `applyFeedback` 里，长得像，我 grep 到了错误的那个。

### 修法
把 4110（record 的 task）改成 `lastTurnUserText.get(sessionId) ?? lastUserText`，
诊断打点同步显示实际使用的值。

### 教训
同一函数里有两处 `task:`，我按「第一次匹配就改」下手，没核对上下文。
这次改完把 4105-4122 打出来逐行确认，才敢部署。

### 边界
- 诊断打点保留。
- 发布六步未做。

---

## v0.16.54（2026-12-06）— 修两个时序错位：record 挪到 turn/end + task 取上一轮用户文本

### 证据（0.16.53 重启后的打点）
```
feedback.enter  subject=implicitOk  ids=1  msg=重启了  lastUser=   ← 空
trace.attempt   subject=implicitOk  strength=weak  task=   result=undefined
```
**applyFeedback 终于被调用了**（门槛拆对了），但 `record` 因为 `task` 为空而拒收。

### 两个时序错位
**错位 1（原有）**：`applyFeedback` 在 4515 用 `lastUserText`，而 `lastUserText`
在同一分支 4533 才赋值 → 永远拿到「上上轮」的话，重启后是空串。

**错位 2（我上一版引入）**：`injectionLog.record` 放在 **turn/start**，记的是**当前轮**；
下一轮 `user/message` 时 `latest()` 取到的最新一条正是它 —— 等于**拿自己判自己**，
判完变 scored，真正的上一轮再也判不到。

### 修法
1. `injectionLog.record` 从 turn/start **挪到 turn/end**（记已结束的这一轮）
2. 新增 `lastTurnUserText` Map：turn/end 时保存本轮用户文本
3. `applyFeedback` 的 `task` 改用 `lastTurnUserText`，取不到再退回 `lastUserText`

### 边界
- 诊断打点暂时保留。
- 发布六步未做。

---

## v0.16.53（2026-12-06）— 去掉证据门槛：短句也算证据

### 诊断打点结果（0.16.52 重启后）
```
feedback.enter 一条都没有  →  applyFeedback 根本没被调用
轨迹最新仍是 turn=1032
```

### 卡点
上一版判据：`text.length >= 4 || prevToolCount >= 2`
- 用户说「重启了」= 3 字 → 第一条不满足
- `lastTurnToolSeq` 是**内存变量**，重启就清空 → `prevToolCount = 0` → 第二条也不满足

**两道条件同时失效。** 上一轮明明调了十几次工具，重启一清全没了 ——
这是我把它建在内存变量上的设计缺陷。

### 改法
```ts
const enoughEvidence = text.trim().length > 0;
```
只要是你说的、非运行时注入块，就算证据。

### 风险（已评估，可接受）
「B」「对」「嗯」都会记轨迹。但轨迹只是**候选**：
要攒够 3 条同类（LCS 相似度 ≥0.6）、过 30 分钟冷却、且经 `redactSensitive` 脱敏，
才可能固化成一个技能。噪音进不了技能库。

### 边界
- 诊断打点（feedback.enter / trace.attempt）暂时保留，确认链路通了再降级。
- 发布六步未做。

---

## v0.16.52（2026-12-06）— 诊断：applyFeedback 是否被调用、record 返回什么

### 上一版验证结果（0.16.51 重启后）
**注入链已通**：`cognition-injection.jsonl` 新增 10 条，
turn=1035 出现 `pending → scored`（说明 markVerdict 在跑）。

**但轨迹仍未新增**（最新停在 turn=1032 / 23:31）。

### 两个已知事实的矛盾
- injection.jsonl 里 turn=1035 `rules=1` → markVerdict 应返回 1 个 ruleId
- 审计里 `success-trace.recorded` 最新一条还是 23:31
→ 说明 `applyFeedback` 要么没被调用，要么 `record` 返回了 undefined。

### 本次改动（纯诊断）
在 `applyFeedback` 入口与 `record` 出口各写一行审计：
- `feedback.enter`：kind / ids.length / message / lastUserText
- `trace.attempt`：strength / task / record 返回值（id 或 undefined）

下次重启后看这两行就能定位：没 enter = 上游没调；enter 但 result=undefined = record 拒收（task/approval 为空）。

### 边界
- 诊断日志确认后应降级（audit 文件已 1.1MB，不能长期每轮两行）。
- 发布六步未做。

---

## v0.16.51（2026-12-06）— **重大发现**：injectionLog.record 全项目 0 次调用，学习链整体是死的

### 怎么发现的
用户说「2 个字」后轨迹仍未新增（最新停在 turn=1032）。继续往上追，发现：

```
injectionLog.record(...)   ← 全项目一次都没被调用！
```

### 这条死链的完整因果关系
```
injectionLog.record 从不调用
  → injectionLog 永远空
  → latest(sessionId) 永远 undefined
  → implicitOk / confirmation 判定全部跳过（代码里 if (prev !== undefined)）
  → applyFeedback 从不执行
  → successTraces.record 从不执行
  → 技能从不蒸馏
```

**所以 0.16.47 ~ 0.16.50 我做的「自动蒸馏」全部跑在一条没有输入的链上。**
之前的 auto_scheduler、LCS 判据、证据门槛，逻辑都对，但上游没数据。

### 修法
在 `turn/start` 里补 `injectionLog.record(sessionId, turn, ruleIds, chars)`：
- 这里同时拿得到 sessionId 和 turn，且**每轮只有一次**
- **不能**放在 `systemPrompt.text()` 里：那个函数每次装配都调
  （代码注释里写着 v0.11.0 在这里写过日志，结果把注入表写成了轮询计数器，所以被改回纯函数）
- `renderInjectedContext()` 是纯函数，这里调它只预览本轮会注入什么，无副作用

### 诚实说明
这条链坏掉不是这一版才坏的 —— 从 injectionLog 引入起就没接过写入点。
我前面几轮反复「修自动蒸馏」，一次都没往下追到 record，是验证不到位的表现。

### 边界
- 待重启后验证：轨迹应开始新增、steps 带 tool: 前缀
- 发布六步未做

---

## v0.16.50（2026-12-06）— 证据门槛：短句 + 有工具调用也算

### 问题（重启后实测发现）
`cognition-success-traces.json` 里最新轨迹停在 turn=1032，之后一条没新增。
查下来不是代码断链，是**证据门槛挡住**：

```
if (!isRuntimeContext(text) && text.trim().length >= 4 && config.autoFeedback)
```

而用户最近说的是 `B`(1字) / `A+B`(3字) / `重启了`(3字) / `正常吗`(3字) ——
**全部 <4 字，隐式正信号从不判定，轨迹从不记录，整条学习链不启动。**

这不是 bug，但对说话简洁的用户不友好：永远攒不起经验证据。

### 用户选 A：短句 + 上一轮有 ≥2 次工具调用也算证据
```ts
const prevToolCount = (lastTurnToolSeq.get(sessionId) ?? []).length;
const enoughEvidence = text.trim().length >= 4 || prevToolCount >= 2;
```
理由：工具调用是**硬行为**，比语气可靠；短句 + 一串工具动作，说明上一轮的活确实推进了。

### 顺带说明前几轮的错误预期
我上一版说「重启后应该能看到 tool: 前缀」——**这个预期是错的**，因为没算到这层门槛。
`record` 收 toolSequence 的能力本身已用单元测试验证过（3 条同序轨迹 → 产出技能，
steps=["tool:read","tool:edit","tool:test","tool:pwsh"]），但 `index.ts` 的传递链
要等真实触发才能证明。

### 边界
- 轨迹库 FIFO 上限 50，老的 50 条没有 toolSequence，要被新轨迹挤掉才有足够样本。
- 发布六步未做。

---

## v0.16.49（2026-12-06）— 修：工具序列快照漏了，导致轨迹 steps 还是噪音

### 现象（重启后实测）
`cognition-success-traces.json` 里 **50 条轨迹，带 tool: 序列的 0 条**。
steps 仍是老样子：`/prefer/forbid | /D3/D4 | /result` 这种从回复文本抽的噪音。

### 根因
0.16.48 里只加了 `tool/call` 的**累积**（turnToolSeq.set），
但 `turn/end` 的**快照**（lastTurnToolSeq.set）在那次回滚中被一起删掉了，
而 `record` 读的正是 `lastTurnToolSeq` —— 于是永远是空数组，
每一步都退回 `extractSteps(answer)` 的文本抽取。

### 修法
在第二个 handler 的 `turn/end` 分支（cacheBuffers 之后）补快照：
本轮 turnToolSeq → lastTurnToolSeq，然后清空 turnToolSeq。

### 核对（三处齐全）
- 4109 `lastTurnToolSeq.get`  ← record 读取
- 4641 `turnToolSeq.set`      ← tool/call 累积
- 4677 `lastTurnToolSeq.set`  ← turn/end 快照（本次补）

### 边界
- 老轨迹（前 50 条）没有 toolSequence，不会追溯补；新轨迹才会带。
- 轨迹库 FIFO 上限 50，要等新轨迹挤掉旧的才有足够样本聚类。
- 发布六步未做。

---

## v0.16.48（2026-12-06）— 蒸馏判据改 LCS 序列相似度（有论文支撑）

### 用户追问「你查了相关项目和论文支撑吗」
**答案：没查就改了，是错的。** 补查后发现自己第一版设计有实质缺陷。

### 查到的证据（已入库 src-99 ~ src-102）
- [src-99] **GraphMind**（arXiv:2605.17617）：从操作轨迹提 workflow 要抓 actions
  **and their causal relationships**；原话「operational traces … remain underutilized
  as structured, reusable knowledge」
- [src-100] **WISE-Flow**（ACL 2026 Findings）：区分 trajectory-wise 与 task-wise 两种抽取
  —— 本插件走 task-wise（同任务轨迹聚合成一个技能）
- [src-101] **Inducing Reasoning Primitives from Agent Traces**（arXiv:2606.02994）：
  从轨迹归纳可复用原语；但那是**可执行原语**，本插件技能是自然语言步骤，能力上限不同
- [src-102] **Trace clustering**（process mining, ITOR / simOutrank）：trace 是**有序事件序列**，
  聚类必须尊重顺序；阈值应用 silhouette 评估

### 我第一版的错误
用**集合 Jaccard** 比较工具序列，**丢掉了顺序**：
```
read→edit→test  与  test→edit→read   集合相同 → Jaccard=1.0 → 误判成同一模式
```
而 [src-99] 的 causal relationships 与 [src-102] 的有序 trace 都反驳这种做法。

### 改法
- `success_trace.record` 新增 `toolSequence` 入参：steps 优先用**工具调用序列**
  （如 `tool:read / tool:edit / tool:test`），不再只从回复文本正则抽
  （原来抽出的是 `/result`、`/prefer/forbid` 这种噪音）
- `index.ts` 在 `tool/call` 累计本轮工具名、`turn/end` 快照成「上一轮」、`record` 时传入
- 蒸馏判据改为 **LCS（最长公共子序列）/ max(len)** 序列相似度

### 实测（真跑的单元验证）
- 同类聚簇：3 条 `read→edit→test` → ✅ 产出技能 `read→edit→test`，steps 4 条，sourceTraceIds=3
- **顺序敏感**：2 条正序 + 1 条逆序 → ✅ **正确地不产出**（集合 Jaccard 会误判成 3 条）
- npm test 771 passed

### 未解决（如实标注）
- 聚类阈值 0.6 **没有在本插件真实轨迹上评估过**（process mining 用 silhouette 选阈值）。
  代码注释里写明了这是简化版，等轨迹攒够应改用 silhouette 复核。

---

## v0.16.47（2026-12-06）— 死模块接自动：repeat_pattern / bandit / admission

### 用户要求
「不能有全手动的死模块，找一个合适的地方完成自动。」

### 先纠正我自己的错误判断
我一开始用 `grep success_trace` 判断「0 引用」，结论**是错的**：真实代码里是
`SuccessTraceStore` / `successTraces`（驼峰），而且：
- `index.ts:1165` 早就 `new SuccessTraceStore()`
- `index.ts:4101` 在 `applyFeedback` 里已经在 `record`
- `index.ts:10429` 已经在调 `skills.proposeFromTraces`

所以**轨迹记录与技能提议这条链本来就存在**，缺的是最后一段：`proposeFromTraces`
只产出「提议」，要人点接受 —— 于是 5 条技能全是 2026-11-28 手写的、`sourceTraceIds` 全空。

### 本次新增 `src/auto_scheduler.ts`
把三个**确实 0 引用**的模块串成一条自动链（每轮 turn/end 调一次，内部有 30 分钟冷却）：
1. `repeat_pattern.detectRepeatedPatterns` —— 从最近 20 条轨迹里找「同一类任务出现 ≥3 次」
2. `bandit.selectArm` —— 在多个模式里按后验分布挑一个（不是简单取最多的）
3. `admission.redactSensitive` —— 落库前脱敏
4. `skill.add({ sourceTraceIds })` —— **这一步让「从成功轨迹蒸馏」变成真的**

三重门槛：30 分钟冷却 / 至少 3 条轨迹 / 技能库未满且不同名。
链失败一律 catch，绝不影响会话。

### 仍保持手动的（说明理由，不假装接了）
- `lookup_route`：会改变「要不要联网」行为，接错会多花钱，要等真实检索日志
- `proactive_scan`：需「待办/缺口/过期准则」三份输入，属定时扫描不属回合结算
- `voice_source` / `ab_test` / `eval`：评估与实验性质，不适合自动改变行为

### 边界
- 自动蒸馏出来的技能没有人工审查环节（与导入技能不同——那是外部来源）。
- 待重启后观察是否真的产出技能；发布六步未做。

---

## v0.16.46（2026-12-06）— 补回漫游页的桌面悬浮窗控制

### 用户指出
新漫游页只剩对话，**窗口显示/关闭和外观调节丢掉了**——旧面板在这一页就有。

### 补回（对齐旧面板功能）
- **窗口开关**：`windowVisible` → 「关闭窗口 / 显示窗口」
- **背景透明度**：6 档（40% / 60% / 75% / 85% / 96% / 100%）
- **气泡透明度**：4 档（50% / 70% / 85% / 100%）
- 写走 `POST /pet-window/config`，只提交变更字段（服务端浅合并）；失败弹 toast 提示，不假装成功

### 依据现有结构
`pet-window/config` 路由与字段名（windowVisible / bgAlpha / bubbleAlpha）全部照旧面板实测，没有新造。

### 边界
- 当前选中值用品牌色描边表示，不是滑块（与旧面板一致，避免引入新交互）。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.45（2026-12-06）— 技能检索：加可点源链接

### 用户指出
搜索结果没有链接可以直接点进 skill 的源网页。

### 改动
- 搜索列表：**技能名可点** → `https://www.skills.sh/{id}` 详情页；**来源可点** → `https://github.com/{owner}/{repo}`
- 补一个缺口：`skill-fetch` 原来**没存来源**，导入后不知道从哪来。现在存 `origin`（owner/repo/skill），
  详情页显示「来源：skills.sh ↗ / GitHub ↗」
- 手动粘贴导入的没有 origin，不显示来源行

### 边界
- GitHub 在本机插件内 fetch 被墙，但**浏览器打开**走系统网络，通常能通（这是浏览器行为，不是插件抓取）。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.44（2026-12-06）— 技能检索：补简介 + 显示全部

### 用户指出
搜索结果只有名字和安装量，没简介；只有 30 条不能继续看。

### 探测结论（先验再改）
- skills.sh 搜索 API **不支持分页**：`limit / offset / page / perPage` 全部无效，永远返回 100 条（`count=100` 是上限）
- **详情页 `<meta name="description">` 有简介**，内容就是 SKILL.md 的 description

### 改动
- 搜索返回**全部条目**（原来截 30 条 → 现在全返回）
- 前 **12 条**并发抓详情页 meta 补简介（4 秒超时，抓不到留空，不阻塞搜索）
- 前端列表：名字 + **两行简介** + 来源 + 安装量；列表高度 32vh → **50vh**
- 顶部显示「共 N 条（skills.sh 单次上限 100）· 前 12 条带简介」，如实说明为什么后面的没简介

### 边界
- 简介只能覆盖前 12 条（每条要抓一次详情页，全抓 100 条太慢）
- 点「抓取并待审」时会拿完整正文，那时简介自然不缺
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.43（2026-12-06）— S2.1：技能联网检索（skills.sh）

### 数据源实测（不猜）
- `GET https://www.skills.sh/api/search?q=xxx` → JSON `{skills:[{id, source, skillId, name, installs}]}`（100 条）
- `GET https://www.skills.sh/{id}` → HTML 里含**完整正文**
- `api.github.com` / `raw.githubusercontent.com` 本机 **fetch failed（被墙）** → 只能走 skills.sh

### 新增
- `GET /cognition-engine/skill-search?q=`：调 skills.sh 搜索，返回前 30 条（id/name/installs）
- `GET /cognition-engine/skill-fetch?id=owner/repo/skill`：
  - 抓详情页 HTML → `htmlToSkillText` 去标签转文本 → `parseSkillMarkdown` 解析 → 进 **pending**
  - 抓不干净（<200 字符）**直接报错让人手动粘贴**，不硬塞导航垃圾
- 前端「技能」页顶部加检索框：输入 → 结果列表（名字 + 安装量）→「抓取并待审」

### 边界
- 只做**搜索 + 抓取到待审**；不自动安装、不自动启用（外部技能一律人工审查）。
- 抓取质量依赖 skills.sh 页面结构，结构一变就可能提不干净 → 会报错而不是静默存垃圾。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.42（2026-12-06）— S2：技能页（索引 + 人工审查 + 导入）

### 依据（均已入库）
- [src-95] Claude 规范：外部 skill 不能自动信任，官方自带人工审查清单 → **pending 只能人工转 approved**
- [src-96] 负迁移论文：只按关键词跨域匹配会 negative transfer → 冲突显式提示
- [src-93] Voyager：技能库价值在「存 + 取」→ 插件自有技能显示使用次数/成功率

### 服务端
- 新增 `POST /cognition-engine/skill-review`：`approve` / `reject` / `delete`
  - **只有人点了才改状态**，插件自己永远不把 pending 转 approved
  - delete 只删导入候选，不动插件自有技能

### 前端（rail 新增「技能」，观察之后、诊断之前）
- 主从布局（复用 mdPage）：左列表带审查状态色点（绿通过/黄待审/红否决）
- 详情：来源徽章、步数、使用次数、成功率、**冲突警告**、审查说明
- 操作：审查通过 / 否决 / 删除候选（导入项才有）
- 底部「＋ 导入外部 SKILL.md」：粘贴 → 解析 → 进 pending（不自动启用）

### 边界
- 插件自有技能不走导入审查（它们是成功轨迹蒸馏的）。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.41（2026-12-06）— 自动落库验收通过 + 诊断保留并防膨胀

### 验收证据（0.16.40 实测，插件自己写的日志）
```
{"op":"matched","url":".../target-size.html","chars":40928,
 "valueKind":"object","valueKeys":["url","statusCode","body","truncated"]}
{"op":"archived","id":"src-97","chars":40928}
```
资料库 61 → **62 条目**、721 → **795 块**、账本 69 → **70**。
全程**没有调用落库接口**，是插件自己收的。
`src-97` 提炼状态 `ready`，摘要准确（还诚实指出"具体准则正文在抓取内容中被省略"）。

### 真实结构（终于确认，不再猜）
web_fetch 的 `result.value` = `{ url, statusCode, body, truncated }`，正文在 **body**。
之前猜 `text` / `content` 全是错的，所以 chars 恒为 0。

### 本次改动
用户选择**保留诊断日志**（结构一变能立刻发现）。加防膨胀：文件超 2MB 时只保留最近 500 行。

### 边界
- 单篇 40928 字偏大（74 块 + 提炼成本）；是否截断未定，暂保持全存。
- 发布六步未做。

---

## v0.16.40（2026-12-06）— 修自动落库：正文提取失败（chars 恒为 0）

### 诊断证据（0.16.39 实测）
```
{"op":"hook-mounted","autoArchive":true}
{"op":"matched","url":"https://www.w3.org/...","chars":0,"valueKind":"object"}
{"op":"skip-short","chars":0,"valueKind":"object"}
```
事件到了、URL 也对，**是正文提取失败**：`result.value` 是对象，但既不是裸字符串，也不是
`{text}` / `{content:[{text}]}` 这两种我原来猜的形状 → chars 恒为 0，被 400 字门槛拦下。

### 修法
`textOfToolResult` 改成**结构无关**：递归遍历到 4 层，取**最长的那个字符串**。
正文一定是结果里最长的字符串（其余是 url/标题/状态这类短字段），比继续猜字段名可靠。

### 本地验证（不依赖重启）
用 8 种可能结构测：裸字符串 / `{text}` / `{content:[{type,text}]}` / `{content:string}` /
`{data:{text}}` / `{body,url,title}` / MCP 风格 / `{result:{content:[...]}}` —— **8/8 通过**。

### 诊断加强
`matched` 记录里加 `valueKeys`，下次能直接看到真实结构。

### 边界
- 仍需重启后实测一次（抓一个新页面，看 sources 是否 +1）。
- 发布六步未做。

---

## v0.16.39（2026-12-06）— 诊断：自动落库为何没触发

### 现象
0.16.37 部署后实测：调用 web_fetch 抓了 W3C 长文，**资料库没有新增条目**（61 → 61）。

### 本次改动（纯诊断，不改逻辑）
往 `cognition-autoarchive.log` 写 5 类记录：
- `hook-mounted` —— 插件加载时是否执行到订阅代码
- `unmatched-tool` —— 名字里含 fetch/browse 但没匹配上的真实工具名
- `matched` —— 匹配到 web_fetch，记 url/字数/value 的类型
- `skip-short` —— 被 400 字门槛拦下
- `archived` —— 真的落库了（带 id）

### 可能的原因（待诊断确认，不猜结论）
1. `ctx.on('tools/result')` 在本 DSH 版本不触发
2. 工具名不是 `web_fetch`
3. `result.value` 结构里取不到正文
4. 整块代码没执行（`ctx.on` 不可用走 else 分支）

### 边界
- 诊断日志确认链路通之后要降级或删除。
- 发布六步未做。

---

## v0.16.38（2026-12-06）— S1：技能索引 + SKILL.md 导入

### 实测发现（推翻了方案里的假设）
本机**没有任何 SKILL.md**：`~/.dsh`、`~/.claude`（不存在）、DSH resources 都找过了。
DSH 内置技能打包在 asar / 运行时注册，文件系统扫不到。
所以「扫三处目录」是空设计，S1 改成能真跑的两件事。

### 新增
- `src/skill_index.ts`：
  - `parseSkillMarkdown` —— 解析 SKILL.md frontmatter（name/description）+ 正文步骤，
    按规范校验 name≤64 小写连字符、description≤1024 且必须声明「何时用」；
  - `findConflict` —— 与已有技能做同名/同职责冲突检测（可解释，不调模型）。
- 路由 `GET /cognition-engine/skill-index`：插件自有技能（5 条，含 pulls/successRate）
  + 导入候选（review 状态）；返回体里**如实写明** `scan.supported=false` 及原因。
- 路由 `POST /cognition-engine/skill-import`：粘贴 SKILL.md 正文 → 解析 → 存为 **pending**（不自动启用）。

### 依据（已入库）
- [src-93] Voyager：skill library 存与取同等重要
- [src-94] Vercel：skills.sh 已有 100 万 skill —— 不缺 skill，缺「该用哪个」「能不能信」
- [src-95] Claude 规范：description 是 auto-discovery 输入；官方自带人工审查清单
- [src-96] 负迁移论文：只按关键词跨域检索会 negative transfer

### 边界
- **不做**联网批量抓 skills.sh；**不做**自动信任外部技能（一律 pending，人工审）。
- 审查通过/否决的操作（S2）、UI（S2）、双编码匹配（S3）未做。
- 发布六步未做。

---

## v0.16.37（2026-12-06）— 自动落库：web_fetch 原文自动进资料库

### 用户要求
落库必须是**插件功能**，不能「人喊一次落一次」。实测教训：上一轮搜了 10 份资料、读了、没落库，换会话就没了。

### 实现
- 新配置 `autoArchive`（默认 **true**，`autoArchive: false` 可关）。
- 订阅 `tools/result`：命中 `web_fetch`（含命名空间前缀）且成功时，把正文写进来源账本。
- 写入内容：`kind:'web'` + `url` + `locator`，随后 `indexSourceNow` 切块、异步 `distillSourceNote` 提炼。

### 为什么只挂 web_fetch，不挂 web_search
web_search 返回的是**摘要片段**不是原文，存进去会毁掉资料库「每条结论可回原文核对」的承诺。web_fetch 拿到的是正文，才是来源账本该收的东西。

### 门槛（防垃圾）
- 只收 `http(s)`，排除 `127.0.0.1 / localhost / ::1`
- 正文 **≥400 字**（低于这个多半是导航页/空壳）
- `contentHash` 去重：同一篇反复抓只落一次
- 提炼异步执行，失败不影响抓取本身

### 验证
tsc 0 error / npm test 771 passed。待重启后实际调用 web_fetch 验一次。

### 边界
- 已在库的旧资料不回溯（不重抓）。
- 发布六步未做。

---

## v0.16.36（2026-12-06）— 设置页三处修正：口令掩码 / 单列 / kv 左对齐

### 用户截图指出
1. 「锁定与口令」输入框把完整 token 明文显示。
2. 左右两列分隔线不齐（两列独立排版，高度不同）。
3. 「当前模式 → real」用 space-between，右端贴边、中间大片空白。

### 改动
1. 口令输入框改 `type="password"`，加「显示/隐藏」切换按钮（默认掩码）。
2. 设置页改**单列**（`maxWidth: 860`），分隔线自然对齐。
3. `kvRow` 从 `space-between` 改左对齐紧挨（`gap: SP.sm` + 值可换行）。

### 边界
- 口令仍存本机 localStorage（与旧版一致），只是不再明文展示。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.35（2026-12-06 00:05 记）— 修三处 frontend-design 点名的 AI tell

### 依据（原文已入库 src-86）
Anthropic frontend-design SKILL.md 的「AI 生成设计的 tell」清单里明确列出：
- `meta strings joined with middle dots ('A · B · C')`
- `a monospace face for small data labels`
- `the SaaS-card kit: content chopped into identical rounded cards, one border-radius on everything`

### 改动
1. **列表副标题去 middle-dot**：原来 `生效 · 约定` 串成一行，改成两项靠深浅区分（状态 opacity .9 / 次要 .58）+ 间距分隔，不再用中点串接。学习候选卡片的 `· 主题` 同改。
2. **高级页去 monospace**：路由路径原来是等宽字体（skill 点名的「小数据标签」手法），改为普通字体 + opacity .65。
3. **设置页 5 张同款圆角卡 → 分隔线分组**：改为 `border-top` + 标题，去掉卡片感（GitHub/Vercel 设置页做法）。

### 未改（说明理由）
- 旧面板 2 处 `'· ' + x` 是**列表 bullet**，不是 "A · B · C" 元信息串接，保留。
- 列表容器/详情卡仍用 RD.card=10、行与控件用 RD.control=6，本身已有两档层级，不算「one radius on everything」。

### 边界
- 待重启刷新截图验收（设置页视觉变化最大）。
- 发布六步未做。

---

## v0.16.34（2026-12-05）— 老记录 url 派生（不回写账本）

### 背景
用户要求补老记录的 url。查数据发现：84 条里 **62 条的 locator 本来就是 http URL**（kind=web），
只是建账时没单独写 url 字段。

### 做法（不改账本）
`/sources/list` 返回时**派生**：`record.url ?? (locator 是 http ? locator : null)`。
理由：账本是 append-only 不可变证据层，历史记录不重写；派生零风险、立即生效。

### 实测
84 条 → 62 条有 url，22 条仍 null（17 条本机文件路径 + 5 条粘贴，本来无 URL，无从派生）。

### 已知脏数据
src-22~27 是 `https://example.com/?r=1` 之类**测试记录**，派生后会显示成 example.com 链接。
不可变账本删不掉，只能留着（或另建 purge 流程，见后续）。

### 边界
- 服务端改动需重启生效。
- 发布六步未做。

---

## v0.16.33（2026-12-05）— Q3：资料库支持来源 URL + 外链一次性入库

### 问题（用户指出，已确认）
1. 资料库记录只有 `locator`（本机路径），**没有 url 字段**，搜来的网页来源无从追溯。
2. 我搜的论文/项目**从来没写进资料库**，只在对话里说，用完即弃。

### 改动
- `SourceRecord` 加 `url?` 字段；**刻意不进 hash payload**（现有 82 条记录没有该字段，
  纳入链上会让历史记录全部校验失败）。内容完整性仍由 `contentHash` 保护。
- `/inbox/upload/commit` 接受 `url=` 参数：带 url 时 kind 记 `web`，url 与 locator 同时记。
- 新增 `POST /cognition-engine/sources/add-url`：一次落 {url,title,text}，
  门槛 url 必须 http(s)、正文 ≥200 字（避免空壳页/导航条入库）。
- `/sources/list` 返回 `url` 字段；资料卡片显示可点链接（去 https:// 前缀、截 90 字）。
- web 抓取导入路径补写 url。

### 边界
- 已有 82 条老记录没有 url，显示时跳过，不做回填（不可变账本不重写）。
- 待重启后验证：调 add-url 落一条，确认列表出现链接。
- 发布六步仍未做。

---

## v0.16.32（2026-12-05）— UI 重排 L7：高级·只读诊断区

### 参照现有完整结构
把 98 条路由里 35 条 ◐ 高级诊断收进「高级」页，分 6 组：
预算与用量（budget/signals/usage/cache）、准则诊断（shadow/success-traces/correction）、
记忆诊断（orphans/verbatim/gaps/topics）、学习诊断（autorevise/research/proactive）、
资料与检索（sources.notes/wiki/cpe/retrieval.log/style）、其它（dreaming/audit.dimensions/capability-boundaries/tickets/backup）。

### 设计（不猜字段）
通用渲染：递归展开对象到 2 层 → 键值表（标量/数组长度/嵌套对象）+ 「原始 JSON」折叠。
不认识的数据也能显示，且不假装懂每个字段。
左侧分组导航，右侧键值 + 原始 JSON；带刷新按钮。

### 边界
- 只读，不含任何写操作。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.31（2026-12-05）— UI 重排 L6：对话区「认知会话」轻条

### 依据（先查 Slot 契约，不猜）
Cordis Inspect 查 conversation.input.dock：list slot / scope session，
注册参数 {id, order, label}；已有 todo(0) / goal(10) / queue(20) → 我取 id:'cognition' order:15。

### 设计依据
- Pousman & Stasko 环境信息系统 + Weiser 平静技术：常驻边缘、低对比、不抢注意力。
- Shneiderman VISM：条=overview，点开=details。
- **反面教训**：旧版曾在输入框上方放 66%×60vh 浮层，用户明确说挡视线被删 → 本版只做**单行**。

### 改动
- 新组件 createCognitionDock：单行「● 认知 · 本轮注入  准则 N · X 字 [详情]」
- 点「详情」展开：稳定段/动态段占比条 + 字数 + 指向侧栏
- **本轮无注入（chars<=0）或拿不到数据 → 整条不渲染**（不占位、不吵）
- 4 秒轮询 /injected；只读，无写操作

### 边界
- 待重启刷新截图验收（对话页输入框上方应出现）。
- 发布六步未做。

---

## v0.16.30（2026-12-05）— 状态与操作加语义色（守 §13 对比度）

### 用户要求
待审/助益/有害/停用 这些状态要有颜色区分。

### 做法（关键约束）
§13 实测：绿 #22c55e 对比 2.28、黄 #f59e0b 对比 2.15，**当文字色不达标**。
所以一律用「**色边框 + 浅色填充 + label 深字**」，不用彩字：
- toneBtn 组件：助益=绿、有害=红、停用=黄、升正/晋升=品牌色、恢复=绿
- 状态徽章：生效=绿、待审=黄、已拒=红、已停用=灰
- **列表行左侧状态色点**：绿=生效、黄=待审、灰=停用；记忆 绿=现行/灰=已失效；经验 绿=成功/红=失败；资料 绿=已提炼/黄=提炼中/红=失败

### 意义
不用彩字也能一眼分状态，且对比度不破底线。

### 边界
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.29（2026-12-05）— UI 重排 L5：规则操作全套 + 全局 toast 反馈

### 依据「插件现有完整结构」（重要修正）
查 /playbook/act 源码发现：**accept 必须先有适用边界（envs）**，否则返回 ok:false「先填适用边界」。
之前「升正」按钮不传 envs 也不读响应 → **点了失败但毫无提示**。本版修掉。
服务端实际支持的 action：accept/reject/retire/revive/revise/extend/helpful/harmful/delete/flags/promote。

### 改动
- 规则卡片操作区：**助益 / 有害 / 停用（或恢复）/ 升正 / 晋升**
  - 升正 → 展开**边界输入框**（必填，空则提示「没有边界的准则会被到处套用」），确认后带 &envs= 提交
  - tentative 状态显示「晋升」走 promote
- **全局 toast**：postAction 现在读响应体，ok:false 显示真实原因（红底），成功显示「XX 已生效」（绿底），4 秒自动消失，带「知道了」。带 role="status"。
- 删除记忆/资料也接入 toast。

### 意义
之前所有写操作失败都是**静默**的（"点了没反应"），现在一律有反馈——这是诚实性修复，不只是 UI。

### 边界
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.28（2026-12-05）— 修 L4：rail 单子项组重复 + 人格字数

### 用户截图发现
1. rail 里「注入/漫游/记忆/规则/经验/设置」各显示两遍（组标题 + 子项同名）。
2. 人格页「占用 0 字」——读错字段。

### 改动
- rail：**只有多子项组才显示组标题**；单子项组直接显示子项名（收件/观察仍显示组标题）。
- 人格：按 usage 真实结构显示「人格 x/limit 字 · 用户 x/limit 字 · 注入 N 字」（原来是 usage.chars，不存在）。

### 边界
- 沉淀事件里 from/to 显示为 mem-xxx 是**数据本身如此**（旧事件存的是 id 不是文本），非渲染 bug。
- 待重启刷新截图验收。

---

## v0.16.27（2026-12-05）— UI 重排 L4：rail 分组 + 学习候选/沉淀/人格 三页

### 参照现有完整结构（先查服务端，不猜）
- /learn/list?status=pending → {stats, items[{id,kind,content,scope,confidence,anchor{quote},needsQuote,anchorFlags}]}
- /sediment/log?limit=50 → {events[{seq,at,kind,subject,from,to,flip,tension,note}]}；/sediment/verify 校验链
- /persona → {present,revision,updatedAt,usage,render,saveError}
- 写操作：/learn/accept?id=（可带 boundary）、/learn/reject?id=&reason=
- **schemas 页签不做了**：旧 GROUPS 里有但代码早已无实现（死页签），不造空页。

### 改动
- rail 改**分组**：组标题（小字）+ 子项；收件=资料库/学习候选，观察=沉淀/人格/超级代理。
- 学习候选页：主从；卡片显示 kind/scope/置信/引文/可疑标记 + 采用/拒绝（二次确认）。
- 沉淀页：链校验徽章 + 事件列表（类型/序号/时间/翻转/张力/旧→新）。
- 人格页：版本/更新时间/占用字数 + 渲染预览（只读，编辑留后续）。

### 边界
- 人格编辑、学习候选补 boundary 的输入框 未做（写操作留后续）。
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.26（2026-12-05）— 修 L3 视觉：列表焦点环 + 副标题分隔

### 用户反馈
主从列表选中行有深色方框（抢眼）；副标题「现行 语用模式:…」两个标签黏在一起。

### 改动
- 列表行加 .cog-row 类：:focus 不显示轮廓，只有 :focus-visible（键盘 Tab）才显示，且用 outline-offset:-2px 内嵌。鼠标点击不再出现深框。
- 副标题元信息之间加「· 」分隔（空值过滤），不再黏成一串。

### 边界
- 待重启刷新截图验收。

---

## v0.16.25（2026-12-05）— UI 重排 L3：设置页补全（分组双列）+ 默认选中

### 依据「插件现有完整结构」（重要修正）
查服务端发现 **/rules/set 只放行 transient**（GUARD-02：防一次调用关掉密钥/注入/权威防护）。
所以设置页不照抄旧版的 4 个可勾框，而是：**transient 可改，其余三项显示「受保护」**。
快照恢复需 name 参数 → 先读 /snapshots 再生成按钮。

### 改动
- 设置页分五组：真模型（三档/autoReflect/effort/provider-model）、记忆规则、数据与快照（合并/导出/导入/恢复/审计）、锁定与口令、危险区。
- 新面板所有请求带 x-cognition-token 头（上锁后自己还能用）；口令存 localStorage。
- 主从页默认选中第一条（不再右侧空白）。

### 边界
- 待重启刷新截图验收；发布六步未做。

---

## v0.16.24（2026-12-05）— UI 重排 L2：列表改「主从两列」

### 依据
- Linear/Notion/邮件客户端的主从范式（左列表扫读 + 右详情），Shneiderman overview→details。
- 解决「一条占满整行、50 条滚半天」的低密度问题。

### 改动
- 通用 mdPage：左列表 38%（紧凑行，可滚，选中左侧品牌竖条+淡底）+ 右详情 62%（内容/徽章/操作）。
- 记忆 / 规则 / 经验 / 收件 四页套主从；选中态 sel。
- 详情沿用原卡片（含 编辑/删除/升正/提炼/删除 按钮）。
- 规则 retired 折叠暂并入列表（状态徽章仍显示）。

### 边界
- 设置/漫游/观察/注入沿用 L1 布局。
- 待重启刷新截图验收。

---

## v0.16.23（2026-12-05）— UI 重排 L1：左竖 rail + 右内容 骨架

### 依据
- Linear/Notion（rail + 内容）；frontend-design（克制、token）；Shneiderman（dashboard→详情）。
- 参照插件完整结构（98 路由）预留「高级」位。

### 改动
- 顶部横向分段标签 → **左侧竖 rail 导航**（选中项左侧 3px 品牌竖条 + 淡底），右侧内容区。
- 头部收窄（标题+构建号一行，底部一条分隔线）。
- 内容区独立滚动，宽度自适应（不再左半列单列堆叠）。
- 8 页签沿用已完成页面。

### 边界
- L1 只做骨架，列表主从(L2)/设置补全(L3)/子页签(L4) 未做。
- 窄屏(<600) rail 收起适配未做（L1 先固定 132px）。
- 待重启刷新截图验收。

---

## v0.16.22（2026-12-05）— 修漫游：Enter 发送 + 布局 + 避开右下角浮标

### 用户反馈
漫游不如旧版、Enter 不能发、点击被浏览器插件（watch.open 浮标）挡。

### 改动
- **Enter 发送**：输入框 onKeyDown，回车即发（不再依赖鼠标点）。
- **布局重做**：消息放进独立边框滚动框（maxHeight 52vh），输入框常驻框下方，不再被 120 条消息挤到最底。
- **避开浮标**：输入行加 paddingRight 96，发送按钮左移，避开右下角 watch.open 覆盖区。
- 发送后自动滚到底（reloadRoam 里 scrollTop=scrollHeight）。

### 说明
watch.open 是浏览器扩展浮标，非本插件；Enter 可发后不点也不受影响。

### 边界
- 待重启刷新截图验收。

---

## v0.16.21（2026-12-05）— UI R4b-2c：记忆编辑 + 漫游发送（写操作收尾）

### 交付（新版面板）
- 记忆卡片：「编辑」→ 内联表单（内容 textarea + 主题 input）→「保存」走 POST /memory/update，取消可退。
- 漫游页：底部输入框 +「发送」→ POST /pet-chat/send?text=，800ms 后自动刷新对话。

### 边界
- 记忆编辑只改 内容+主题（recordedAt/失效标记不改，保持简单）。
- 漫游发送会真调 LLM（走当前模型模式），测试注意别乱发。
- 待重启刷新截图验收。

---

## v0.16.20（2026-12-05）— UI R4b-2b：记忆删除 + 规则升正

### 交付（新版面板，写操作）
- 记忆卡片：「删除」（POST /memory/delete，danger 二次确认，删后自动 reload）。
- 规则卡片：待审（pending）项显示「升正」（POST /playbook/act?action=accept，成功后 reload）。
- 复用 R4b-2a 的 danger/miniBtn/execDel 组件。

### 边界
- 记忆「编辑」表单、漫游「发送」仍未接（R4b-2c）。
- 待重启刷新截图验收。

---

## v0.16.19（2026-12-05）— UI R4b-2a：收件/设置 写操作（二次确认）

### 参考
- GitHub Primer：破坏性操作 Danger 样式 + 二段确认；先列影响再确认（Coze/Dify 的删前告知）。

### 交付（新版面板，写操作）
- 收件页：**提炼/重新提炼**（POST /sources/redistill）、**删除**（POST /sources/delete，二次确认）。
- 设置页：**清空记忆 / 清空全部**（POST /clear，红字危险区 + 二次确认）。
- 统一 danger 组件：首点显示「确认？[确认][取消]」，不依赖 window.confirm（Electron 不稳）。
- 操作后自动 reload 对应列表。

### 边界
- 本步只做 收件+设置；记忆删除、规则升正、漫游发送 留 R4b-2b。
- 待重启刷新截图验收（点删除/清空会真生效，注意别误点）。

---

## v0.16.18（2026-12-05）— UI R4b-1：漫游 + 观察 两页接实（新版面板再无占位）

### 参考
- GitHub Primer：状态徽章（在线/未连接，填充底+深字，守 §13）。
- 聊天气泡左/右分栏（user 右、assistant 左），延续常见 IM 约定。

### 交付（新版面板）
- **漫游页**：读 /pet-chat，只读对话气泡（user 右/它左，mine 用 on-brand=bg-base）。
- **观察页**：读 /superagent/overview，显示 在线/未连接/已暂停 + baseUrl + 运行/排队/上限。
- 头部 R3 → R4。
- **8 个页签全部真页面，无「重建中」占位**。

### 边界
- 漫游**只读**（发消息 R4b-2）；观察的沉积/人格子页 R4b-2 细化。
- 待重启刷新截图验收。

---

## v0.16.17（2026-12-05）— UI R4a：收件（资料库）+ 设置 两页接实

### 参考
- GitHub Primer：设置页分组 + 明确标签；状态用 StatusLabel（填充底+深字，守 §13）。
- Radix/Linear：单选型开关用分段按钮（segmented control）。
- Shneiderman：资料库列表 overview，条目带状态徽章。

### 交付（新版面板，跳现有路由，零新增后端）
- **收件页**：读 /sources/list（items+stats），卡片显示 标题/字数/块数/提炼状态徽章/摘要；三态。
- **设置页**：读 /state 的 model.mode；真模型/本地/关闭 分段切换（POST /model?mode=）；显示存储文件。
- 路由：inbox/settings 已接；漫游/观察仍占位（R4b）。

### 边界
- 设置页**暂不含清空数据**（破坏性，留到有二次确认的 R4b）。
- 收件页**只读**（提炼/删除等写操作 R4b）。
- 待重启刷新截图验收。

---

## v0.16.16（2026-12-05）— 修 cleanText：记忆正文的行内 markdown 也没清干净

### 问题
v0.16.15 的 cleanText 只处理行首 `#`，截图里仍见行内 `## 结论`、`**加粗**`、`|---|` 表格残留。

### 修复
补全清洗：`**` 加粗、行内 `#标题`（# 后带空格）、`[|｜]` 表格、`--` 破折号、反引号；**保留 `#1主变` 这类 # 接数字**（不误伤）。

### 验证
node --check 通过；单测确认清洗生效且不误伤 #1主变。

---

## v0.16.15（2026-12-05）— UI R3.2：记忆正文剥 markdown + 规则折叠已停用

### 改动
1. 记忆正文展示层清洗：剥掉 `##` 标题、`|` 表格、`场景：`/`⏵` 等 markdown 噪声（**纯显示，不改数据**）。
2. 规则页：按 生效→待审→其它 排序，**默认折叠「已停用」**，底部「显示已停用（N）」可展开。

### 验证
node --check 通过；待截图确认。

---

## v0.16.14（2026-12-05）— UI R3.1：徽章中文化 + 记忆截断 + 头标修正

> 用户截图验收 R3，指出三处，全部修。

### 改动
1. **徽章英文枚举 → 中文**：状态 active/retired/pending→生效/已停用/待审；结果 success/fail→成功/失败；可信度 verified/reported/inferred→已验证/仅参考/推断；生命周期→生效/候选/过期/已剪。禁止界面蹦英文枚举（§ 文案一致性）。
2. **记忆内容截断**：默认显示 120 字 +「展开全文 / 收起」，长文不再撑爆卡片（信息层级）。
3. **头标**：`R1 ·` → `R3 ·`。
4. 规则页 helpful/harmful → 助益/有害（中文化）。
5. 清理 2 条验证期造的测试经验（append-only 标 `pruned`，**不重写文件、不删数据**）。

### 验证
node --check 通过；待用户刷新截图确认（记忆截断/中文徽章/R3）。

---

## v0.16.13（2026-12-05）— UI R3：记忆/规则/经验 三页接实（卡片+三态）

> 在 R1 新面板（独立入口「认知引擎（新）」）里把三页填实，接**现有路由**，零新增后端。

### 交付
- **记忆页**：读 `/cognition-engine/detail` 的 `memories[]`，卡片显示 内容 + 徽章（现行/已失效/已修正/已并入）+ 主题/时间/id；三态（载入/空/错）。
- **规则页**：读 `/cognition-engine/playbook` 的 `entries[]`+`stats`，卡片显示 内容 + 状态/分节/helpful·harmful/id；三态。
- **经验页**：读 `/episode/state` 的 `active[]`+`stats`，卡片显示 问题 + 结果/可信度/生命周期/权重/是否可自动注入；三态。
- 徽章统一走 Badge primitive（填充底 + label 字，符合 §13）。
- 顺带清掉上一版 ribbon 块首行误带的 BOM。

### 边界
- 三页**只读**（编辑/删除等写操作 R4 再补），但列数据/状态是真接口真数据。
- 「漫游/收件/观察/设置」仍为「重建中」占位。
- 待用户重启刷新截图验收。

### 验证
node --check 通过；三页接入；无 BOM。

---

## v0.16.12（2026-12-05）— UI R1.1：注入带语义修正 + 视觉克制

> 用户截图验收 R1，发现两个问题，本版修。

### 问题（用户截图 + 我复核）
1. **语义错（诚实性）**：把「记忆 245 / 经验 2（全库总量）」放进「本轮注入」——本轮注入的是摘要/片段，不是全库条数，误导（Tufte 图形诚实性）。
2. **视觉闷重**：三个大色块并排、muddy、无意义配色，违背「一个 bold 其余克制」。

### 改动
- 「本轮注入」只放**真实注入量**：合计字数 / 准则条数 / 稳定段字数 / 动态段字数（都来自 /injected，真实）。
- 加**单一占比条**（稳定段 vs 动态段，品牌色深浅），Tufte data-ink，取代三色块。
- 「全库库存：记忆 N · 经验 N」单独一行，明确标「（非本轮注入）」。
- 文字仍只用 label 色；占比条只用品牌色（合规 §13）。

### 验证
node --check 通过；旧误导块已删；待用户重启刷新后再截图验收。

---

## v0.16.11（2026-12-05）— 修 U1b 致命 bug：ONBRAND 自引用 TDZ（会白屏）

### 问题（验证时抓到）
U1b 我把 `'#FFFFFF'` 全局替换成 `ONBRAND` 时，连**定义本身**也被替换了：
`const ONBRAND = '#FFFFFF';` → `const ONBRAND = ONBRAND;` 自引用 → **TDZ ReferenceError**，
整个 client 模块加载即抛错 → 新旧面板全白屏。`node --check` 查不出运行期 TDZ。

### 修复
- `const ONBRAND = 'var(--dsw-alias-bg-base)';`——既解除自引用，又按 §13 修正为 on-brand 正确值
  （brand 近黑/近白，bg-base 是其反色，深色主题不再白压白）。
- 全量扫描 `const X = X;` 自引用：无其它。

### 影响面
0.16.8 / 0.16.9 / 0.16.10 的 client 均带此 bug（若当时打开过面板会白屏）。本版修复。
R1 新版面板（独立入口「认知引擎（新）」）不受影响，仍为纯新增。

### 验证
node --check 通过；无自引用；§13 合规（文字只用 label 色，success/warn 只做填充）。

---

## v0.16.10（2026-12-05）— UI 全量重构 R1：新版面板（独立入口，与旧面板共存）

> 用户决定 UI 全量重构。为**零风险**，R1 以「新增共存」方式落地：旧面板完全不动，
> 新面板挂在**独立入口「认知引擎（新）」**（侧栏 order 31），可对比、可截图、不破坏在用的功能。

### 依据（严格守 skill）
- frontend-design：先 token 后写码；少而克制；a11y 底线（focus-visible / reduced-motion / aria / 对比度）。
- 实测约束（§13）：文字只用 label 色；success/warn 对比 2.15–2.28 **只做填充底+label 字**；on-brand=bg-base。
- 参考：GitHub Primer（高密度+a11y）、Shneiderman VISM（Overview→details）、Tufte（data-ink）。

### 交付（client.js 新增，旧代码零改动）
- tokens 层：C（颜色别名）/ TY（字号）/ SP（间距）/ RD（圆角）。
- primitives：Badge（填充底+label 字，符合 §13）/ Card / SectionTitle / Empty / Btn。
- shell：标题 + 分段导航（注入/漫游/记忆/规则/经验/收件/观察/设置）+ 内容区。
- **招牌注入带**：读 /injected + /state + /episode/state，显示 准则/记忆/经验 三层计数 + 合计字数；
  点「看全部」展开**稳定段 vs 动态段**（Overview→details）。
- 其余页：诚实的「R3 重建中」空态（不塞假数据）。

### 验证 & 边界
- node --check 通过。
- **未做真机视觉验收**（需重启+刷新；届时截图浅/深对比）。
- 旧面板可随时作对比/回滚；新面板若报错仅影响该入口（try/catch）。
- 旧代码未删（R1 纯新增），旧入口仍在；回滚只需移除新增块，另有 git diff 可查。

---

## v0.16.9（2026-12-05）— UI U1b：按 frontend-design 底线补无障碍

> 用户指出 U1 没守 skill 的「无障碍/对比度/typography」底线，本版补上能补的。

### 依据（skill 底线，非加分项）
- frontend-design：响应式 / 键盘焦点 / reduced-motion / 可访问 是底线。
- WCAG 2.1 SC 1.4.3：正文 4.5:1、大字 3:1。

### 改动（client.js，纯前端零依赖）
- 注入一次 `<style id="cog-ui-styles">`（作用域 `.cog-ui`，不污染宿主）：
  - `:focus-visible` 焦点环用 `brand-primary`（键盘可达可见）；
  - `@media (prefers-reduced-motion: reduce)` 关过渡/动画（尊重系统设置）。
- 两个根节点加 `className:'cog-ui'`，createDock 里 `ensurePluginStyles()` 幂等注入。
- 发送按钮/输入框补 `aria-label`。
- typography：S 核心组件正文/元信息 11px→12px（TY.sm）。

### 未完成 / 诚实边界
- **对比度未实测**：7401 是需要鉴权的裸入口，拿不到 authenticated URL，浏览器读不到 token 色值。**不声称达标**；自检 snippet 见方案文档，拿到鉴权 URL 或你在页面 console 跑即可。
- 其余 74 处散落的内联 `fontSize:11` 尚未统一（属 U4，需配截图验收，不盲改）。
- 无 `prefers-reduced-motion` 之前的过渡只有 1 处、无 animation——已覆盖。

### 验证
node --check 通过；CLIENT_BUILD 更新；无新引入第三方依赖。

---

## v0.16.8（2026-12-05）— UI 升级 U1：颜色 token 收口 + 修浅色 bug

> 纯前端、零依赖、无构建。改的是 client.js 的配色与尺寸尺度。

### 依据

- WCAG 2.1 SC 1.4.3：正文 ≥4.5:1、大字 ≥3:1（硬指标）。
- W3C Design Tokens（DTCG 2025.10）：primitive→semantic alias 三层。
- Radix Colors 语义别名法。

### 改动

- 34 处硬编码色 → 主题 token（32 处 / 后 2 处 ONBRAND 收口）：
  - 浮层 bg rgba(28,28,32,0.96)→bg-overlay、border rgba(255,255,255,.12)→border-l1（**修浅色模式浮层写死深色的 bug**）
  - 中性灰 → border-l1/l2、bg-layer-2
  - 品牌 #2B6CB0/#58a6ff → brand-primary；浅底用 color-mix
  - 状态 #f85149/#3fb950/#d29922 → state-error/success/warn-primary
  - 品牌底白字集中为 ONBRAND 常量（主题无 on-brand token，白字对比最稳）
- 修一个**拼写 bug**：`var(--dsw-alias-bg-l2, …)` 这个 token 不存在（正确是 bg-layer-2）；清掉幽灵 `label-tertiary`。
- 新增尺寸尺度常量 TY/SP/RD（字号/间距/圆角），供 U4 逐步套用。

### 验证

node --check 通过；剩余硬编码仅：减淡阴影 rgba(0,0,0,0.28)（中性，双主题可用）+ 注释。所有 var(--dsw-*) 均为主题存在的 token。

---

## v0.16.7（2026-12-05）— 经验台账 E4：巡检接入后台节拍（E0–E4 闭环）

> 复用既有 patrol 定时器（每 patrolIntervalHours 跑一次，memory.autoArchive 也挂这里），**不新增定时器**。
> 默认 episodesEnabled:false，巡检不跑。

### 依据

- ReMe（arXiv:2512.10696）：acquire → reuse → refine 生命周期，反 append-only，要剪过期。
- HELM（EMNLP 2026）：按 freshness 收敛过期证据。
- 结构：照搬插件既有 patrol / timer.unref() / disposeAll 清理的写法。

### 改动

- index.ts：patrol() 里加 episodeStore.sweep()（推进生命周期 + 有界淘汰），仅 config.episodesEnabled 时跑，try/catch 不挡巡视，剪枝写审计。

### 测试

771 passed（sweep 逻辑在 [146] 已覆盖；本版只是接线）。

---

## v0.16.6（2026-12-05）— 经验台账 E3：开工前按 scope 召回注入（默认关）

> 走动态段（hidden note），不碰 system prompt 稳定段（保 prompt cache）。默认 episodesInject:false。

### 依据

- HELM（EMNLP 2026, 2026.emnlp-main.721）：semantically relevant recalls can be epistemically invalid — stale observations, failed tool traces, or claims contradicted by newer verified evidence；要按 status/freshness/consistency/recency 过滤重排。
- Agent-Playbook 四层记忆：Retrieve → Inject，注入要带来源/置信度/时间戳。
- Generative Agents（Uist'23）：检索 = recency + importance + relevance。
- arXiv:2603.02473：retrieval method is the dominant factor。

### 改动

- src/episode_recall.ts：recallEpisodesForWork——只取 credibility==='verified' && lifecycle==='active'；相似度做闸门（≥0.15），权重（可信度×胜率×新鲜度）做排序；跨主题降权不排除；失败经验渲染为「别这样」；预算 200 字 / ≤3 条。
- index.ts：episodesInject 时把经验片段拼进动态段（与 skillHint/noteText 同通道），try/catch 不挡注入。

### 测试

771 passed（E3 新增 3 条：只注入 verified+失败作警示 / 预算上限 / scope 降权）。

---

## v0.16.5（2026-12-05）— 经验台账 E2：用工具结果当「环境验证」信号

> 已用 Cordis Inspect 核实 DSH 原结构：Host 有事件 `tools/result`（"Observe the frozen,
> lossless-JSON final outcome"，`(exec, result)`）、`tools/post-execute`、`tools/execute`；
> 服务 `workspaceChanges` 能查真实文件 diff。默认 `episodesEnabled:false`，订阅不挂。

### 采集规则升级（证据支撑）

- pi-persistent-intelligence：`implicit_success` = "deterministically attributed to a recorded
  successful test, typecheck, lint, build, or validation outcome" → 工具结果就是 deterministic outcome。
- "How Do Agent Harnesses Create Value?"（arXiv:2609.20474）：只读终端校验器拦 61% 无效、误伤 17%、<1 美分/episode。
- gbrain《Memory trust》：`tool_observed` 仅次于 `user_confirmed`。

### 改动

- `src/tool_signals.ts`：`classifyTool`（文件/测试/执行）、`signalFromToolResult`（isError + exitCode 判成败）、`ToolSignalBuffer`（按会话有界环形，`bestEnvSignal` 取最强新鲜成功信号）
- `index.ts`：`episodesEnabled` 时订阅 `tools/result` 记入缓冲（纯内存、try/catch 不影响工具）；采集时优先取环境信号，没有才退回 user-confirm
- `episodeFromFeedback` 加可选 `envSignal`

### 测试

768 passed（E2 新增 5 条：分类/成败/优先级/失败不入选/env 升级）。

---

## v0.16.4（2026-12-05）— 经验台账 E1-3b：显式确认/纠正自动落 Episode（默认关）

> 按 docs/upgrade-plan-experience-v3.md。默认 `episodesEnabled:false`，采集不跑，零行为变更。

### 采集规则（证据支撑）

**只在「用户显式确认 / 显式纠正」时落 Episode；implicitOk（没纠正）不落。**

| 依据 | 结论 |
|---|---|
| CueBank / Project Thalamus（Zenodo 22054927） | 只有人显式批准的记忆能召回；模型无直接写 verified 的权限 |
| gbrain《Memory trust》 | 信任分层 `user_confirmed > tool_observed > agent_written` |
| pi-persistent-intelligence | `explicit_reinforcement`=+1.0；`implicit_success` 必须来自测试/build 结果，不是「没纠正」 |
| Nemori（2508.03341） | 每轮被动抽取产生噪声冗余 → 弱信号不落 |

### 改动

- `episode.ts` 加 `episodeFromFeedback()`：确认→success、纠正→fail，resultSignal `user-confirm / verified / validatedBy:user`
- `EpisodeStore.ingest()`：收录已构造 Episode
- `index.ts` `applyFeedback` 里挂采集钩子（`config.episodesEnabled && kind∈{confirmation,correction}`，**try/catch 绝不挡打分**）

### 测试

763 passed（E1-3b 新增 4 条：确认/纠正/空任务/落盘重放）。

---

## v0.16.3（2026-12-05）— 跨会话经验台账 E1：数据模型 + 存储 + 只读诊断接入

> 按 docs/upgrade-plan-experience-v3.md 推进。默认只开诊断/手动，**自动采集关闭**（零行为变更）。

### 新增模块

| 文件 | 内容 | 依据 |
|---|---|---|
| `src/episode.ts` | Episode 数据模型 + `deriveCredibility`/`mayAutoInject`/`recordReuse`/`advanceLifecycle`/`pickEvictions` | ExpeL（AAAI24）、ReMe（2512.10696）、MemoryGraft（2512.16962）「环境验证过才可信」 |
| `src/episode_store.ts` | 只追加事件日志 + 确定性重放（create/reuse/lifecycle） | BPMA（append-only 事件记录）、The Log is the Agent（2605.21997）；规避 replay divergence（2605.20173）——重放不调 LLM |

### 接入（按插件原有结构）

- 配置项 `episodeFile` / `episodesEnabled`（仿 `sedimentFile` 写法）
- `episodeStore` 跟 `successTraces` 一起实例化，在统一 try 块 `load()`
- 新增路由 `/cognition-engine/episode/state`（只读诊断）+ `/episode/add`（手动准入，闭环测试用）

### 修的真 bug

- `newEpisodeId` 用 `problem.length` 当随机数 → 同毫秒同长度撞 id，后条覆盖前条。改「自增序列+随机」。

### 测试

759 passed（E1 共新增 15 条：数据模型 9 + 存储 5 + id 唯一 1）。

---

## v0.16.2（2026-12-05）— 桌面宠物「没想出话」兜底：查不出原因 → 可诊断 + 说人话

> 用户截图：漫游里每句话都回「（我这会儿没想出话，再说一次？）」，问「何意味」。

### 真实原因（证据）

- 用户 12:04 打字，**magpie 模型网关 12:05:13 才重启起来**（`%LOCALAPPDATA%\magpie\logs\app.log`：
  `magpie 0.1.5119 started` + `3425 端口 12:05 才监听`）。
- 那会儿 `petReply` 调 `llm.stream` 连不上网关 → 抛错 → **被 catch 静默吞成空串** →
  `petWindowOnce` 写兜底「没想出话」。**不是代码 bug，是网关在重启，但错误被吞了查不出来。**

### 改法

| 位置 | 改动 |
|---|---|
| `petReply` | 每个失败分支（模型没配 / llm 服务缺失 / 输出空 / 异常）都调 `fail(reason)`，**写 `pet-reply.failed` 审计**，不再静默 |
| 兜底文案 | 「我这会儿没想出话」→「**我这边没接通**，稍等一下再跟我说？」——如实说是连接问题，不是不想说 |

### 测试

744 passed（新增 1 条：失败可诊断 + 兜底不说「没想出话」）。

---

## v0.16.1（2026-12-04）— 桌面吐槽改成「谈工作/谈人」，不再数工具次数

> 用户反馈：漫游里的吐槽全是「19 次 run_code，这轮真能磨」「连调十次工具」——
> 想要的是**以工作内容或用户行为为对象**的吐槽，不是机器日志。

### 根因（两处都错）

1. **上下文只喂工具统计**：`session_watch.#buildContext` 输出「连调 N 次工具（run_code、pwsh…）」，
   模型只能照着数。
2. **提示词点名要求数数**：`buildSessionCommentPrompt` 第 2 条写着「说具体的事——跑了多久、翻了多少文件」。

### 改法

| 位置 | 改动 |
|---|---|
| `session_watch.#buildContext` | **工具调用不再进上下文**（不写次数、不写工具名）；改为喂 **用户原话（工作内容）+ 用户行为线索**（离开过、连着发几句、最后只说「继续」）。工具活动仍参与 shouldSpeak 触发，只是不给模型看 |
| `session_watch.record` | 超 30 条时**优先丢最旧的工具事件**，不再一律 shift（实测 40 次工具调用会把用户原话挤出行窗口，只剩「继续」） |
| `pet_link.buildSessionCommentPrompt` | 重写：只谈「这活儿本身」或「对方这个人」；**明确禁止数次数**，附好/坏例子 |
| `pet_link.looksLikeActivityMetrics`（新增） | 确定性兜底：命中「数字+次/分钟+工具词」即丢弃不发；但放行「又改方案了，第三回了吧」这种谈用户行为的 |

### 测试

743 passed（新增 4 条：上下文不含工具次数/工具名、提示词禁数数、活动度量过滤器、**工具刷屏不许挤掉用户原话**）。

---

## v0.16.0（2026-12-04）— 事件级结构化记忆（StructMem, ACL 2026）

> 依据 Xu et al., **StructMem: Structured Memory for Long-Horizon Behavior in LLMs**,
> ACL 2026 Short Papers pp.122–146（arXiv:2604.21748）。详细取舍见
> `docs/structmem-integration.md`。
>
> **核心问题是真的**：我们 `entityCoverage` 实测只有 **0.9%（2/219）**，
> 事实之间基本没有可用结构，检索退化成浅层相似匹配。

### 一、接入的

| 项 | 变化 | 依据 |
|---|---|---|
| **事件级绑定** | 新增 `src/event_memory.ts`：`eventIdOf`（锚优先 turn/tool/source）、`buildEventIndex`（按事件分事实/关系两栏） | StructMem §3.1 式(2) |
| **读时重建事件** | `eventSiblings()` 按**共享时间锚**重建完整事件；`cognition_recall` 新增 `sameEvent` 输出（≤3 条、≤60 字摘要） | §3.2 式(4) + CMI(2610.36308) 扩太多降准确率 |
| **关系视角** | `TemporalFact.perspective?: 'fact' \| 'relation'`，不参与 hash，向后兼容 | §3.1 Φ_i/Ψ_i |
| **跨事件整合** | `/cognition-engine/cross-event/run`（手动触发，要调模型）+ `/state`（只读诊断） | §3.2 式(3)(5)(6) |

### 二、故意没接的（不装照抄）

- **embedding 选种子** → 用库内 BM25 + 余弦（插件零外部依赖）
- **自动周期整合** → 手动触发（花钱的事不擅自做）
- **P_rel 每轮抽取** → 暂不接（额外模型调用，先验证整合这条路有没有用）

### 三、三个数值都是量出来的

| 决定 | 实测依据 |
|---|---|
| **不用时间分桶** | 243 条真实库：含时间桶 → 102 事件/67 多条目；只用锚 → 189/48。差的 19 个是假的（同 10 分钟内的不相关事实被凑一起）。改成无锚 `solo:<id>` 自成一体 |
| **种子阈值 0.15** | 候选 223 条：0.2→1 个（填不满 K）、0.15→5 个（刚好够）、0.1→48 个（太松）。原凭感觉的 0.2 实测只能选 1 个 |
| **缓冲上限 20 条** | 修冷启动死局：首次运行 `lastConsolidatedAt=0` → 缓冲=全库 243 条 → 历史空 → 种子 0 个 → 永远启动不了 |

### 四、防幻觉

- 跨事件综合要求每条假设引用 **≥2 个已知 eventId**
- 引用**不存在的 eventId → 整条丢弃**（来源造假说明这条本身不可信，不留半条）
- 提示词明确「推不出来给空数组，不要为交差编一条」

### 五、诚实边界

- **没在真实对话里跑过一次整合**（只做了单元测试 + 离线模拟，需要手动点一次看输出质量）
- **没复现论文的 LoCoMo 76.82%**——我们没有标注集也没 LLM-as-judge，不能声称达到论文水平
- 种子阈值 0.15 是单次快照量的，语料变化后要重测

### 六、测试

739 passed（新增 14 条，`[144] 事件级结构化记忆` 段）。含两条回归锁：
`事件分组不许退回时间分桶（实测教训）`、`冷启动：缓冲取最近 N 条后历史非空`。

---

## v0.15.0（2026-11-28）— 能查准、能学进去：M7 + M13 + M8 全量落地

> 本版把升级计划 v7 的 **M7（能查准）、M13（上下文自管）、M8（能学进去）** 三个里程碑
> 共 20+ 项一次性收进。每项都有论文/项目支撑，证据文档在 `docs/evidence-*.md`。
>
> **同时修了 3 个发版前检查抓到的真问题**（见末尾「发版前检查的产出」）。

---

### 一、能查准（M7）

| 项 | 变化 | 依据 |
|---|---|---|
| **MEM-15** | 记忆建链：同主题/高相似条目互相挂 `links`，召回时一跳传播 | HippoRAG（2405.14831）简化 PPR |
| **MEM-17** | 双时态检索修正：`strict` / `historical` / `belief` / `associative` 四口径分清 | — |
| **MEM-18** | 跨主题近重复抑制（MMR 阈值 0.85），`RecallMeta.suppressedNearDuplicates` 可见 | — |
| **MEM-20** | 新增 `recallByTime()`：按时间找，**不算相似度**（与语义检索分开） | 双检索原语 |
| **MEM-21** | 记忆衰减倍率 `decay` 1–10，**只乘在半衰期上**，默认 1 = 行为不变 | — |
| **RET-10** | 一跳扩展 `expandOneHop()`：最多 2 条、每条 ≤60 字、只走活链 | CMI（2610.36308）：扩太多反而降准确率 45%→32% |
| **LINK-05** | 召回时校验出处锚：`ok` / `gone` / `unverified`，失效来源标出来，不静默 served | memcite / CIMA |
| **LINK-06** | 出处锚三种类型（turn / path / url）分开校验 | — |
| **TOOLS-01** | 工具条件注册：`cognition_clarify` 只在消息可能歧义时暴露 | 30-50+ 工具会掉选择准确率 |

### 二、上下文自管（M13，CLM 借鉴）

| 项 | 变化 |
|---|---|
| **CTX-13** | `ContextNoteStore`：模型可往会话注记本追加「这段该保留 / 这段可以丢」，走 hidden note 不进 system prompt |
| **CTX-14** | 查自己的本地缓存：`/cognition-engine/cache/stats`，命中率可查 |
| **CTX-15** | token 预算台账：`/cognition-engine/usage/budget` |

依据 **CLM（arXiv:2609.37725）**：`treating the context as a file`（11.4% 准确率 / 21.5% FLOPs）。

### 三、能学进去（M8）—— 本版最大一块

| 项 | 变化 | 依据 |
|---|---|---|
| **LRN-11** | 先查自己再联网：本地检索分三路 —— 够用就用 / 不够就联网 / **只有用户知道就问** | Self-RAG + DiscoBench |
| **REF-08** | 引擎级「AI 不能压过用户」：`shouldDeferToUser()`，user → agent 的覆盖被拒 | 谄媚率 57.91% |
| **BUDGET-01** | **改成了「预算可测量化」**：usage 记 `maxTokens`/`hitMaxTokens`，`judgeBudget()` 给 verdict。**judge 预算保持 2000 不动**（实测 4 次输出仅 155–183 字），deepresearch 600/1000→2500 | s1；**Mirage（2506.04210）：超阈值反而退化，GSM8K 87.3%→70.3%** |
| **BUDGET-02** | A/B 基础设施（Wait 自检）。**默认关**，50/50 分流，`/usage/ab` 明说「每组至少 10 条才有参考意义」 | s1 vs Mirage 两边都有硬数据，所以不默认开 |
| **LRN-17** | **纠正四分类**：替换型 / 判据型 / 意图型 / 非纠正（+ 分不清兜底）。分类结果进反思 prompt | DiscoBench（2606.27669）：检测≠澄清 |
| **PRISM-02** | 追问前算成本比：`shouldAskForClarification()`，只有「误报代价>2倍且 confidence<0.5」才不问 | PRISM（2602.01532）C_FA vs C_FN |
| **LRN-10** | **对比证据**：纠正时找「用户上次认可、且中间没再被纠正」的轮次，对比两次注入的准则差集 → 分清「准则有问题」vs「场景用错」 | Deep Personalization §3.3；ExpeL（2308.10144） |
| **MAGE-01** | 准则注入新近度轮转：`lastInjectedTurn` 持久化 + `min(4, 0.4×间隔)` 加成。**当前 4 条 eligible 全覆盖，本机制不触发**，是给「涨到 5 条」装的保险 | MAGE（2605.10064）定理 2 |
| **MAGE-02** | **成功轨迹**：用户明确认可时记「任务 + 那次输出 + 生效准则 + 动作线索」，存独立 JSON。`/success-traces` 可查，带 caveat 说明 **steps 不是 CoT** | AWM（只从成功轨迹提炼）；Subgoal-aware（2610.31307）；Success Leaves Detours（2609.22120） |
| **LRN-12a** | **技能层**：多步骤流程固化成 skill，工具 `cognition_skill`（list/match/pick/record/add/propose）。**技能是自然语言步骤，不是可执行代码** | Voyager（2305.16291）：3.3x / 15.3x |
| **MAGE-03** | **Thompson bandit** 选技能：`sampleGamma`(Marsaglia–Tsang) / `sampleBeta` / `selectArm` / `updateArm`。纯数学零依赖 | MAGE 附录 G（bandit 零 LLM）+ bayesian-cortex（Beta 工程验证） |
| **LRN-18** | **重复工作模式检测**：3 次以上同类任务 → 候选清单（**只记录不执行**）。`/repeat-patterns` 可查 | Deep Personalization（repeated work patterns）；**「3」四处独立来源**：AceClaw / memorylane / 专利 JP5928165B2 / ServiceNow |

### 四、PRISM-01：边界才多想一步

`ProactiveGate` 加 slow margin δ=0.1：分数落在判定边界带内时标 `needsSlowCheck`。
**不是全场加思考，只对边界用例**——PRISM Table 9：δ=0.10 时 F1 +5.06pp 而 token 只 +6%。

### 五、两个共用的基础设施

| 文件 | 作用 |
|---|---|
| `src/user_text.ts` | **「这真的是用户说的话吗」过滤**。注入块 / system 通知 / 附件路径都不算说话。实测 939 条 register 里 **45% 是噪声**（「工作准则·索引」被统计成用户说了 93 次） |
| `src/contrast.ts` | 对比证据的纯函数（两次注入的准则差集） |

---

### 发版前检查的产出（三个真问题）

**① 卸载验证抓到的：tgz 不在，DSH 冷启动会崩**

`profile/package.json` 的依赖是 `file:<repo>/dsh-cognition-engine-0.14.0.tgz`，
但这个 tgz **不在版本控制也没声明忽略**，被清理后 DSH 启动报：

```
dsh: cannot resolve profile bundle "dsh-cognition-engine"
```

**修**：`.gitignore` 加 `*.tgz` 并注明「每次重装前必须先 `npm pack`」。

**② 兼容性检查抓到的：缺字段 → 记忆静默消失**

`isCurrent()` 写的是 `fact.supersededAt === null`——缺字段时是 `undefined`，
`undefined === null` 为 **false**，这条记忆被判「已被取代」，**strict（默认模式）永久召回不到**，
而 `all()` 还看得到。**没有任何报错，用户只会觉得「它怎么不记得了」。**

`decay()` 里的 `now - fact.lastAccessedAt` 同理 → `NaN` → 打分失效。

**修**：`restore()` 补 `supersededAt ?? null` / `activation ?? 0` / `lastAccessedAt ?? recordedAt`。
（真实数据 232/232 全有这些字段，所以本次升级不受影响——这是防御性修复。）

**③ 工具清单不同步**

`dsh-package.json` 的 `plugin.tools` 只有 8 个，缺 `cognition_skill`；
README 标题写「七个工具」，实际 9 个。

**修**：两个都补齐。

---

### 测试

**470 条单元测试全过**（本版新增约 70 条）。新增的回归测试专门锁住上面那两个静默失败。

### 诚实边界

- `LRN-11` 只验证了**路由决策**，真实联网抓取没端到端跑
- `BUDGET-02` 的 A/B **从没真跑过**（默认关，0 条 wait/control 记录）
- `CTX-14` 真实缓存数据仍 `sampled=0`
- `CLN-06/07` 真实删除只跑过 dryRun
- `TOOLS-01` 的宿主侧隐藏靠 `cordis_inspect_query` 读 API 验证，**没在真实 turn 里观察到工具消失**
- `MAGE-01` 当前**不改变任何输出**（eligible 只有 4 条，预算够装）
- `LRN-12a` 技能库**是空的**，`LRN-10` 成功轨迹 `count=0`——功能通了但没真实数据
- `OPS-03` 真实失败路径、`GUARD-04` chat 模式未验证

---

## 未发布 — 记忆模块 v5 的 P0（Anthropic 分层记忆 + dreaming）

**① 索引注入模式** `injectIndexOnly`（默认 false，实测后再决定是否默认开）
注入只给「id + 标题」，正文靠 `cognition_recall` 取。依据 Anthropic《The components of agent memory》：
注入层只当索引（Claude Code 只加载 MEMORY.md 前 200 行 / 25KB），正文放下层按需读。
`playbook.renderIndexOnly()` 负责渲染，`/injected` 用 `ruleIds` 回报实际索引到哪些准则。

**② 离线整合（dreaming）第一版** `src/dreaming.ts` + `GET/POST /cognition-engine/dreaming(/run)`
纯规则、不调模型、**只出报告不改数据**，写 `cognition-dream.json`。检出四类：
- `duplicate-live`：同主题两条活事实高度相似 → 建议合并/取代
- `untopiced-rule`：准则没挂主题 → 影响主题隔离注入
- `orphan-evidence`：准则证据链全断但仍在生效
- （冲突对沿用已有的 `memory.conflicts()` 与面板裁决）
严重度排序，报告带扫描规模（facts/rules/topics），便于判断报告是否可信。
`?threshold=` 可临时调相似度阈值（调试用，0~1）。

**真实数据首跑结果**：18 条活事实 / 4 条准则 / 3 个主题 → **0 条建议**（当前数据确实干净，不是漏检；
把阈值降到 0.30 仍为 0，且同主题内的活事实两两相似度均低于阈值）。

测试 188 → **191**，新增 §[29] 三条用例。

---
## v0.13.0（2026-11-09）— 把「防伪」补齐：注入上限、假设台账、评测反作弊、记忆冲突裁决

依据 15 篇论文的调研（见 [docs/upgrade-plan-v4.md](docs/upgrade-plan-v4.md)），一轮做完 P0/P1/P2：

**P0**
- 注入实例数上限（`injectMaxInstances`，默认 8）+ 超限折叠；`playbookMaxEntries` 默认 12→6（ACL 2026, 1470：实例数比字数更伤）
- 注入边界声明（`injectBoundaryNotice`）：窄示例会外溢到无关任务（ACL 2026, 1770）
- 假设台账：记下模型自作而未确认的假设，下一轮摆出来；用户纠正即清空（arXiv:2505.06120：多轮掉 39%）
- 评测反作弊：所有用例 top-1 相同 → 判 `constant-ranking` 直接红（ICLR 2025 Oral, 2410.07137：null model 拿 86.5%）

**P1**
- 完成必须有证据：`manage_long_task` 标 COMPLETED 需 `evidence`（ACL 2026 Best Paper, 689：目的论偏差）
- 新工具 `cognition_clarify`：开工前查歧义，命中只问一个问题（arXiv:2604.21505）
- 主题隔离注入（`injectTopicScoped`）：只注入当前主题 + 未归类（ACL 2026, 1770）
- 派单文本自带最小编辑约束（ACL 2026, 2604.05963：过度编辑是主因）

**P2**
- 反题用语言化采样：先列 3 条候选并标概率，再取最高展开（arXiv:2510.01171）
- 召回结果带置信度分档：`verified / reported / inferred`（EMNLP 2026, 2505.17537）
- 日志脱敏导出脚本 `scripts/redact-export.mjs` + README「数据与隐私」警示（arXiv:2608.09867）
- 人格审计题库确认是自由作答 + held/soft/hard 三档细则，不是选择题（无需改，已加测试守住）

**其他**：记忆冲突候选提示 + `supersedeReason` + 面板裁决；来源待办已删除的提醒自动下线；BM25 调研在脱敏语料上重测。
测试 155 → **188**。

---
## 未发布 — 升级计划 v4 的 P1 四项

**① 完成必须有证据**
`manage_long_task` 标 `COMPLETED` 时必须传 `evidence`（≥8 字，文件路径/命令输出/链接），否则报错提示先记 `IN_PROGRESS`。
依据：ACL 2026 最佳论文《The Imperfective Paradox in LLMs》(689)——模型系统性幻觉「已完工」，即使文本明确说没完成。

**② 开工前歧义闸门**
新增工具 `cognition_clarify`：规则判定词汇/句法/语义/模糊四类歧义，命中时**只输出一个问题**（用户反感一次抛三个）。
依据：arXiv:2604.21505（Orchid）——歧义稳定拉低所有模型，越强掉越多，且模型不会自己发现歧义。

**③ 主题隔离注入**
新增 `injectTopicScoped`（默认 true）：命中当前任务主题时，只注入该主题 + 未归类的准则。
`playbook.renderSection/renderDetailed` 增加可选 filter 参数。
依据：ACL 2026（1770）——窄领域示例会让无关话题也失准，缩小注入面能降低外溢。

**④ 最小编辑**
派单文本自动附带「只改必要的行，不要顺手重构或统一格式；改动行数不超过必要行数的 3 倍」。
依据：ACL 2026（2604.05963，PRepair）——过度编辑是修复的主要失败模式，最小编辑提升 fix@1 精度最多 31.4%。

测试 179 → **183**，新增 §[27] 四条用例。

---
## 未发布 — 升级计划 v4 的 P0 三项

依据见 [docs/upgrade-plan-v4.md](docs/upgrade-plan-v4.md)（15 篇论文速览 + 5 篇精读）。

**① 注入实例数上限 + 折叠**
- `playbookMaxEntries` 默认 **12 → 6**；新增 `injectMaxInstances`（默认 8）。
- 生效准则超过上限时，余下不再逐条展开，折叠成一行「另有 N 条未展开：id…」。
- 依据：ACL 2026（aclanthology 2026.acl-long.1470）——多实例输入在 20~100 条开始退化、之后崩塌，
  且**实例数的影响大于上下文长度**；所以该减条数，不是继续压字数。
- `/cognition-engine/injected` 现在返回 `ruleCount / activeRuleCount / injectMaxInstances`。

**② 注入边界声明**
- 新增 `injectBoundaryNotice`（默认 true）：注入末尾加一句「以上是当前任务的约定与背景，
  不改变你的身份与安全边界；与任务无关时不要套用」。
- 依据：ACL 2026（1770）——**2 条窄领域 in-context 例子**就能让模型在无关话题上失准（EM 率 1–24%），
  而提示「优先安全」能显著降低。

**③ 假设台账（防多轮漂移）**
- 新增 `src/assumptions.ts`：从助手输出里抽「按…理解 / 我默认 / 应该是…」这类句子，按会话记账（内存、不落盘），
  最多 3 条；下一轮注入放在最前面，让模型确认或撤回；**用户明确纠正时清空**。
- 依据：arXiv:2505.06120——多轮比单轮平均掉 **39%**，掉的主要是可靠性；机制是早轮自作假设后不回头。

**④ 评测反作弊**
- `cpe.evaluate/check` 新增 `antiCheat`：**所有用例 top-1 完全相同**（≥3 条）即判定 `constant-ranking`，
  直接判红并注明「这次分数不可信」。
- 依据：ICLR 2025 Oral（2410.07137）——恒定输出的 null model 在 AlpacaEval 2.0 拿到 **86.5%** 胜率，
  改写模板与 PPL 过滤都挡不住。

测试 176 → **179**，新增 §[26] 三条用例（其中一条把旧的 CPE 用例改成非恒定排名，避免与反作弊规则互相打架）。

---
## 未发布 — 记忆冲突：写入前给候选、取代留理由、面板可裁决

外部批评第一条「哪条记忆该被取代靠模型自己判」查证成立（依据见
[docs/research-reflection-and-gates.md](docs/research-reflection-and-gates.md)），
但改成自动判别会把「模型判错」换成「规则判错」且更难发现。于是照业界做法**只降低出错面**，不夺走决定权：

**A. 写入前把候选摆上桌**（Mem0 的做法，arXiv:2504.19413）
`cognition_remember` 返回时附 `likelyConflicts`：同主题下相似度 ≥ `conflictHintThreshold`（默认 0.55）的
最多 3 条现存事实（id + 摘要 + 相似度）+ 一句提示「要取代请带 supersedes + supersedeReason」。
**只提示，不改任何数据**——提示不准也不会污染记忆库。

**B. 取代要留理由**（Zep/Graphiti 的 t_invalid 思路，arXiv:2501.13956）
引入 `supersedeReason`：被取代的事实记下「为什么死」，长度截断 200 字保护；
`cognition_remember`、`POST /memory/supersede` 都可传。面板记忆条目上直接显示「取代理由：…」。

**C. 面板给人裁决入口**
「记忆」页签顶部新增冲突区：列出同主题同时有效的互斥对（来自 `memory.conflicts()`），
每条给「保留 A / 保留 B」两个按钮，点了会弹一框填理由，然后走 `/memory/supersede`。
这样 AGM 意义上「谁更可信」的判断落回人手上，而不是让模型静默决定。

配置新增 `conflictHintThreshold`（默认 0.55，0.05~0.99 夹紧）。
测试 173 → **176**，新增 §[25] 三条用例。

---
## 未发布 — 三处防伪修正（外部批评查证后落实）

起因：2026-11-09 一份外部批评指出三处「机制聪明但认知含量被高估」，逐条查证后**三条都成立**，全部改掉。
依据与文献见 [docs/research-reflection-and-gates.md](docs/research-reflection-and-gates.md)。

**① 反思：零矛盾不再产出合题**
- `verdict: 'synthesized' | 'no-contradiction'`；反题没抽到任何 `CONTRADICTION/EVIDENCE` 对时**跳过 synthesis**，
  `note` 明说「这不代表正题成立」，报告里写「（未产出合题）」。
- 依据：arXiv:2607.28576（36 组等成本比较，**18/18 自检比较为负**，Reflexion 在 1.5B 上「每次判自己正确」静默退化为单链）；
  「Consistency Is Not Correctness」（没检测到矛盾什么都证明不了）。
- 配置 `reflectionFailClosed`（默认 **true**）。

**② 准则打分：模型自报不再能决定准则生死**
- `UsageStats` 拆两组：主计数器只收外部来源；`selfAppliedGood/Bad` 单独存、只展示。
- `action=rate` 报 appliedGood/Bad 必须带 `evidence`（≥8 字），返回标注 `countedAs: 'self-report'`。
- 依据：arXiv:2404.13076（自偏好在「认出自己写的」与「加分」之间线性相关）、
  arXiv:2511.23092（自评接上奖励就通胀，解耦后缓解）。
- 用户/系统来源的降级能力**保留并有测试守着**。

**③ 回归闸门：测不出来不放行**
- `blocksAcceptance(status, strict)`：`insufficient` 即拦；`accept` 改为把候选**转 shadow 观察**，不再直接进注入池。
- 依据：Kayenta 自动金丝雀（分数不达标自动回滚）、NeMo 质量门（基准缺失即失败）、ai_eval（空题集 `passed_gate=FALSE`）。
- 配置 `cpeStrictGate`（默认 **true**）。

测试 167 → **173**，新增 §[24] 六条用例。同时更正 BM25 调研文档在脱敏语料上重测后的数字（见上一节）。

---

## 未发布 — 超级代理接入

把 dsh-superagent（另一个进程，默认 WSL `127.0.0.1:3082`）接进面板工作流，四件事：

**只读镜像**（新页签「超级代理」）
- 读它的 `state` / `tickets`，按「需要你 / 进行中 / 等待 / 其他」分组展示工单，附带健康部件与并发占用。
- 字段缺失显示「—」，不抛错；对面不可达只显示「未连接」，**不影响本插件任何功能**（默认 3 秒超时）。

**少量写动作**
- 只放行它文档认可的 `POST executor/pause` 与 `POST tickets/<id>/retry|stop`；其余动作服务端直接拒绝（白名单）。

**工单关联（只关联，不合并）**
- 本地工单新增 `linkedTicket` 字段指向它的 Ticket；`POST /tickets/link` 关联/取消。
- 两套工单语义不同（它的是带 Mandate/Policy 的外部授权工单），合会污染本地待办。

**派活入口**
- 面板生成派单文本（可复制）；配了 `superagentRepo` 还能直接打开「新建 Issue」页。
- **不存任何 GitHub 凭据**，走用户自己已登录的浏览器。

新增配置：`superagentBaseUrl`（默认 `http://127.0.0.1:3082`）、`superagentTimeoutMs`（默认 3000）、`superagentRepo`（可选）。

新增模块 `src/superagent.ts`，仍**零外部依赖**（Node 22 全局 `fetch`）。

测试 155 → **160**。

**B（worker 吃注入）已实测打通**。试了三条通道，只有第三条通：

| 通道 | 结果 |
|---|---|
| host 级 `systemPrompt.section` 继承给 preset 会话 | ❌ 同 profile 下「标准」预设会话有注入，`执行器` 预设会话 0 命中 |
| 插件挂进 worker preset（`injectionOnly` 只读模式） | ❌ `--dump-config` 确认已合成、stderr 诊断确认 apply 跑了且两段注册成功，该会话提示里仍无 → **preset 作用域注册隔离** |
| **同步进 `$DSH_HOME/AGENTS.md` 受控块** | ✅ `@deepseek-ai/dsh-agent-instructions` 读它给每个 agent（含 worker） |

实测证据：执行器预设新建会话的 session 日志里，`人格（稳定，不要违背）` / `<persona chars="103/600">` /
`【工作准则】` / `[ctxt-00001]` **四段全中**（改之前是 0）。

新配置 `agentsFileSync`（**默认 false**）+ `agentsFilePath`（默认 `$DSH_HOME/AGENTS.md`），
路由 `GET /agents-sync`（预览）/ `POST /agents-sync/apply`（写入）。
只替换 `<!-- cognition-engine:begin -->` … `<!-- cognition-engine:end -->` 之间，标记外一字不动；
标记残缺时追加并报 `malformed`，不吞原文；写盘用临时文件 + rename，返回旧内容可回滚。
`injectionOnly` 模式保留（已测：只注册两段提示、不写任何文件）。
自检工具：`scripts/check-worker-injection.mjs`。测试 155 → **167**。

---

## v0.12.0（2026-11-08）— 界面重做：侧边栏一级面板 + 五个新模块

这一版的主线是「**从浮层搬到面板，把该看见的看见**」，顺带补上四块此前只有后端没有入口的能力。

### 界面

**侧边栏一级面板（替代浮层）**
- 入口从「输入框上方横条」改为**侧栏底部图标**，点开占满整列；页签栏固定、正文独立滚动。
- 六个页签：记忆 / 主题 / 准则 / **人格** / **学习** / 设置。
- **移除**输入框上方浮层与「设置里的人格页」：入口只留一处，避免两边都能改、不知道哪边生效。
- 修了三个真实的布局坑：面板叠 `bg-overlay` 导致整块发亮；`height:100%` 在 flex 容器里把正文高度算成 0（滚不动）；
  缺 `flex` 的中间层让整条链断开。字号从 10.5px 提到 13px，页签改下划线式。

### 新增

**分维度审计（S9）**
- `GET /cognition-engine/audit/dimensions`：记忆质量 / 说话风格 / 能力回归 / 反馈与采纳，**四项独立、标注评测者、不给总分**。
- **孤儿取代体检**：取代者被删后，被取代的那条永久不生效且说不清原因。
  `softDelete` 现在自动复活被它取代的事实；历史遗留用 `GET /memory/orphans` 查、`POST /memory/repair` 批量修。
  真机实测：查出 1 条 → 修复 → `current` 19→20。

**工单五阶段（S10）**
- 草稿 / 待办 / 进行中 / **待验收** / 已完成。多出「待验收」是因为「做完等人确认」在旧三档里只能塞进「已完成」然后没人验。
- 每张带**产物 / 背景 / 依赖**；依赖检查真拦，某条完成会报告解开了哪些下游。
- 与提醒联动：采纳 → 任务转进行中；「不用管」→ 任务**删除**（不是标记完成）。

**场合判定（只记录，不改行为）**
- 三层：关键词（命中即定，置信度 1.0）→ 表层特征打分 → **双阈值兜底**（学 Rasa `FallbackClassifier`：最高分不够 **或** 前两名分差不够）。
- **分不清按干活**：代价不对称，把活判成闲聊会耽误事。
- 当前只写 `cognition-register.jsonl`（只存前 40 字摘要），**注入内容一个字不改**；面板可看、可标「判错了」。
- 依据见 `docs/register-research.md`。

**人格模块端到端可用**
- 提案 → 确认 → 撤销全链路实测通过；agent 不能改「用户画像」块（被拒）。
- 边界行自动派生锁定短语，被删会被 `confirm` 拒绝。
- 修 bug：锁定短语原来按顿号切，把「发版、推送、删数据这类不可逆的事」切成「发版」「推送」两个碎片，
  之后任何正常改写都报「缺了锁定短语」。现在只按分号断句。

### 修复

| 问题 | 原因 | 处理 |
|---|---|---|
| 只说「你好」也把整套发版流程念一遍 | `renderSelfCheck()` 无条件把自查清单拼在注入最前面 | 改成条件式：**仅当这一轮确实要动手做事时**才自查 |
| 「瘫着哦」「普通说话」「聊天」被判成干活 | 纯应答判定「剩余 ≤4 字」太松 | 收紧为「去掉应答词后必须什么都不剩」 |
| 运行时上下文被当成用户消息记录 | 宿主把 `Time sampled…` / `<system-reminder>` 也走 `user/message` | `isRuntimeContext()` 跳过 |
| 关键词 `PR` 命中 `preparing` | 英文按子串匹配 | 纯 ASCII 词改**词边界**匹配 |
| 中文派活被短句率误判成闲聊 | 逗号切句使 `shortRatio=1` | 弃用 shortRatio，改用整条消息长度 |

### 兼容性

- 已验证：DSH 0.2.1-rc.5（desktop + superagent profile）、Node 22.20 / 22.23、Windows 与 Linux（WSL2）。
- **143 → 155 条测试**，两个平台都全绿。
- 仍保持**零运行时依赖**：`lib/*.js` 的 import 全部是 `node:*`。

---

## v0.11.0（2026-11-04）— 可信度治理：准则本有了证据链、来源分级和冲突裁决

这一版的主线是「**凭什么信、什么时候作废**」，不是「记得更多」。

### 新增

**证据链（TMS 式传播）**
- 准则记录 `sourceIds`，源记忆被取代/删除/归档时沿依赖传播
- 全部来源失效 → `orphaned`，**退出注入但不删除**；前提恢复自动回来
- 部分失效 → `weakened`，注入时标注「（证据已部分失效）」

**来源分级**
- `human`（用户手写确认）= 1.0 / `agent`（AI 记录、人确认过）= 0.6 / `auto`（蒸馏产出）= 0.4
- 晋升一次一级，**agent 永远不能自封 human**
- AI 来源的准则注入时标「（AI 记录，待核实）」和「[仅参考]」

**冲突裁决**
- 证据强度差 1.2 倍以上才取代；势均力敌时两条都生效、挂同一冲突组、注入时并排标注未决
- 墓碑（`revoked`）与被取代（`superseded`）分开记
- 新增人工标记冲突通道（自动检测对自然语言不可靠）

**分项计数**
- `applied / appliedGood / appliedBad / missed / userCorrected` 五项分开记
- Beta(1,1) 先验 + 样本量收缩；样本 ≥5 且好评率 <0.3 才降级，**单次纠正永不删除**
- `missed` 记检索问题，不算到准则头上

**学习闭环**
- `cognition_reflect action=gap`：卡壳时登记「我不知道什么」
- 缺口清单进注入，蒸馏时优先针对缺口产候选

**触发条件**
- 每条准则带 `when`（如「发布版本时」），注入时写成「发布版本时：…」锚定决策点

### 算法替换（有实测依据）

| 原来 | 换成 | 依据 |
|---|---|---|
| TF 余弦（无 IDF） | **BM25** | 配对 bootstrap 显著；212 章节实测 Top1 49.7%→79.6% |
| 指数衰减 | **幂律**（FSRS 式，下限 0.2） | Wixted & Ebbesen 1991 / Rubin & Wenzel 1996 |
| 正则判否定 | **NegEx 否定作用域** | Chapman 2001；含伪否定/双重否定/条件标记 |
| 去重一刀切 0.70 | **三档分治** | 归一化哈希 / 0.85 合并 / 0.5 收下并标注 |

### 修复

- **记忆页签空白**：`client.js` 里 `else if (tab === 'memories')` 重复了一行，第一个是空分支，
  导致记忆列表永远渲染不出来。这是 v0.10.0 引入的回归。
- **排序冷启动给 0 分**：新准则永远排最后，活跃条目满 300 时反而先淘汰刚加入的那条。改成中性分 5。
- **老计数无界**：20 次 helpful 就是 +20，压过 base 上限 10，老条目永久霸榜。clamp 到 ±3。
- **`hasNegation` 是子串正则**：「非常」「未来」「别人」「特别」全被判成否定句。改走作用域提取。
- **`topicIds` 没透传**：界面上看不到记忆的主题归属。
- **数据目录迁出代码目录**：默认改到 `~/.dsh/cognition-engine/`，防止清理仓库时误删用户数据
  （v0.9.1 与 v0.10.0 各误删过一次）。

### 测试

64 → 98 个单元测试；评测 16/16。

## v0.10.0（2026-11-04）— 主题层重写：从自动聚类改成适用范围键

这一版做了个反直觉的决定：**删掉运行了半年的自动聚类**。

### 为什么删

调研发现三件事：

1. **它从没产出过数据**——9 条记忆、0 个主题。因为主写入路径`cognition_remember`从不喂图，
   且图不持久化。这条链路从上线就是断的。
2. **规模上不成立**——300 条记忆 ≈ 15–30K tokens，直接进上下文就行，不需要压缩；
   而聚类/社区/层级全是**为压缩服务**的。
3. **论文证据相反**——独立复现（SubtleMemory）：结构化记忆最好 70.0%，
   而原文直灌 **85.4%**。Mem0 自己的消融里图记忆只比「向量+更新语义」高约 2%。

我们最开始借鉴的 CAM 是**长文档阅读理解**的工具，任务域不对。

### 改成了什么

**主题 = 人定的适用范围键**：

```
记忆 —— 发生过什么
准则 —— 应该怎么做
主题 —— 这条记忆/准则适用于哪类任务
```

- 主题有名字、说明、别名，手动维护；记忆与准则挂上去（多对多）
- **注入按主题分组**——这是最有价值的一步：模型能先判断当前任务属于哪个主题，
  只采用相关准则，而不是 12 条不分场合全塞进来
- 待办挂在主题下（见下）

### 任务并入主题

任务台账（`task_manager.ts`）此前 0 条数据——独立台账没有使用场景。
改成**主题下的进行中事项**：

- 主题卡片直接列出待办，可增、可删、可改状态（待办 / 进行中 / 已完成）
- 「任务」页签移除，面板从五个页签减到四个
- 开场 `cognition_context` 返回 `ongoing`：按主题分组的未完成事项

### 界面

- **侧边栏入口删除**：只保留输入框上方的浮层（侧边栏使用频率低）
- 主题卡片改成人话：名称 + `记忆 N 条 · 准则 M 条` + 说明 + 也叫 + 待办列表
- 「挂主题」与「＋ 待办」改成**内联勾选/输入**，不再用 `window.prompt`
  （prompt 在 Web 环境被拦截，点了没反应）
- 注入超预算时显示「另有 N 条准则因预算省略」，不再静默丢条目

### 修复

- **任务重启丢字段**：`load()` 用字段白名单重建任务，导致 `startAt` / `endAt` / `order` / `parallel` / `topicIds` 每次重启都被丢掉。一直在丢，只是没人发现。
- **准则本从未真正注入**（0.9.x 遗留）：注入段只拼了记忆摘要，面板却按准则本显示「正在注入」。
- **切 autoReflect 会关掉反思引擎**：参数各自独立后不再互相影响。

### 删掉的文件

| 文件 | 行数 |
|---|---|
| `src/graph.ts` | 703 |
| `src/edges.ts` | 50 |
| **合计** | **753** |

新增 `src/topics.ts`（305 行）。净减少约 450 行。

### 验证

```
单元测试   64 / 64
评测       16 / 16（工具 schema 1352 / 预算 1400）
真实数据   9 记忆 · 3 主题 · 5 准则 · 2 待办 · 未归类 0
重启验证   任务及其状态、主题归属全部保留
```

### 调研文档

- [docs/topic-research.md](docs/topic-research.md)：论文证据（含 10 张数据表）
- [docs/topic-research-oss.md](docs/topic-research-oss.md)：开源项目对比
- [docs/future-knowledge-base.md](docs/future-knowledge-base.md)：暂缓方案（知识库场景）

## v0.9.1（2026-11-03）— 准则本的界面补全与真实数据标定

0.9.0 把准则本的后端做完了，但界面上只能用 API 操作，README 也没有讲清楚它有什么用。
这一版补上。

### 新增

- **准则页签的手动入口**：`＋ 手动新增`（内容 + 分节）与`重新蒸馏`按钮。
  此前这两个操作只能通过 HTTP 接口完成，界面上完全点不到。
- **准则本说明**：页签顶部一段话讲清它是干什么的、和记忆的区别、以及为什么不会自动生效。

### 修复

- **准则长度上限 60 → 80**：真实数据实测，「npm 发布与认证必须显式加 --registry=…」
  这条准则因含 URL 被误杀。带命令或 URL 的准则天然更长。
- **蒸馏诊断**：解析失败时返回条数、原文结尾与前 300 字，不再是只能靠猜的「解析失败」。

### 文档

- **README 重写**：特性按「记忆 / 主题 / 准则本 / 任务 / 数据安全 / 界面」六组重排；
  新增「准则本是干什么的」与「怎么用」两节，用真实记忆举例说明。
- **新增「设计依据：论文实测数据」**：记录四处「按论文做了但对不上」的标定——
  去重阈值（ACE 0.90 → 本项目 0.70）、冲突阈值 0.38、整篇重写为何会崩（context collapse 实测轨迹）、
  为什么候选必须人工确认（坏条目 66.7% 低于基线 70.7%）、DC-∅ 对照与「私有性」硬约束。
- 页面 / 工具 / 架构 / 数据与隐私 / 卸载五节同步更新，补上准则本、审计日志与快照等新文件。

### 参考

新增引用：ACE (ICLR 2026)、Dynamic Cheatsheet (EACL 2026)、MemoryBank (AAAI 2024)、Mem0。
目前共引用 16 个论文与开源项目。

### 验证

```
单元测试   67 / 67
评测       20 / 20（含新增 playbook.gate）
真实数据   9 条记忆 → 蒸馏出 5 条候选 → 接受 6 条准则 → 注入源切换 playbook
过期链路   5 秒有效期准则自动停用；延长 30 天后恢复注入
```

## v0.9.0（2026-11-03）— 准则本：让反思引擎第一次有沉淀

反思引擎此前是「一次性消费」：调完输出三段分析，对话结束即消失，下次会话不记得，
模型也不会因此变聪明。这一版把它接到一条长期资产上。

### 新增：准则本（Playbook）

- **记忆 → 准则**：把跨会话有效的约定蒸馏成一页常驻上下文的工作准则，注入预算 600 字符。
- **条目格式**（照 ACE）：`[ctxt-00001] helpful=2 harmful=0 :: 正文`。
  模型可点名引用，计数能回写。
- **半自动**：LLM 只产候选，去重 / 长度 / 来源 / 套话 / 私有性校验全由确定性代码做，
  候选进待审队列，人工确认后才生效。
- **双向计数**：`helpful` / `harmful` 分开记；`harmful ≥ 3` 且超过 helpful 时自动退场
  （ACE 实测：坏条目比没有条目更差）。

### 新增：准则的有效期（差异化核心）

同类插件让 AI 记住经验，**我们让 AI 知道经验什么时候该作废**。

- 阶段性准则可设 `validTo`，过期自动停止注入、单独分组提示复核。
- 蒸馏时由模型判断「这条是不是阶段性的」，不确定就留空表示长期有效。
- 设置页可一键「延长 30 天」。

### 新增：准则冲突检测

- 同分节 + 内容相近 + 一方含否定 → 打 `conflictWith` 标记，**不自动合并**。
- 判定顺序：**先判冲突，再判去重**。否定翻转的准则相似度高达 0.92，
  若先去重会被当成「重复」直接丢掉，而它其实是一条互相矛盾的准则。

### 修复

- **`maxTokens` 一直是 800**：此前一次改动因缩进不匹配静默失败，导致蒸馏输出被截断、
  JSON 解析失败、反思 synthesis 也受影响。现蒸馏调用提到 3500，反思 2000。
- **`currentReflectionMode` / `distillPlaybook` 从未传进工具层**：导致「本地占位告警」
  从未显示、蒸馏工具不可用。
- **召回强化不落盘**：`activation` 只在内存里累积，重启后回到旧值，
  「越常用越牢」跨会话无效。
- **`decay()` 忽略激活量**：常用与冷门记忆衰减一样快，与 MemoryBank 的 `R = e^(−t/S)` 不符。
- **噪声命中也被加权**：相似度为 0 的命中同样 +0.1，会把无关记忆越喂越重。

### 标定记录（论文参数不能直接搬）

| 参数 | ACE 原文 | 本项目 | 依据 |
| --- | --- | --- | --- |
| 去重阈值 | 0.90（稠密向量） | **0.70** | 我们用字二元组余弦：完全相同 1.000 / 只差几个字 0.759 / 同义改写 0.694 / 无关 0.000 |
| 冲突阈值 | — | **0.38** | 同句改否定 0.915 / 「必须跑」改「不要跑」0.786 / 「不跳步」改「可以跳步」0.420 |

### 验证

```
单元测试   67 / 67（新增 19 条）
评测       20 / 20（新增 playbook.gate：套话必拒 + 空本回退 + 预算守住）
兼容性     5 / 5
代码优化   无未使用项
```

### 已知局限

- 准则本的`helpful/harmful` 目前几乎没有真实使用数据，效果需数周验证。
- 蒸馏质量依赖模型；本地占位引擎下会明确报错而不是产出假准则。

## v0.8.0（2026-11-03）— 数据安全与可审计

针对外部评估指出的数据安全问题，补齐写锁、校验和、快照、审计与来源验证。

### 新增

- **跨进程写锁**：用 `O_EXCL` 创建 `.lock` 文件，避免两个 DSH 实例同时写导致内容交错；
  僵死锁（超过 30 秒）自动清理，最多等待 5 秒后报错。
- **校验和**：落盘后写 `.sha256` 侧车文件，加载时校验。不匹配则把文件隔离为
  `.corrupt-<ts>`，按空库启动，绝不静默使用损坏数据。
- **自动快照与回滚**：每次覆盖前保留上一版到 `.snapshots/`，最多 5 份；
  设置页「恢复最近快照」可一键回滚。
- **审计日志**：每次变更追加一行 JSONL 到 `cognition-audit.jsonl`（操作 / id / 主题 /
  内容指纹 / 来源 / 通道），按 5MB 轮转，设置页可查看最近记录。
- **写入通道与来源分离**：新增 `origin`（agent_tool / ui / import / reflection），
  由入口代码钉死，调用方无法自填。

### 安全修复

- **来源提权**：原先 `trustFromSource` 直接信任调用方传入的 `source`，
  agent 写 `source: "user"` 即可拿到 `user_stated` 权重，
  绕过「低权威不得覆盖高权威」。现在 agent 工具通道封顶 `observed`，
  导入通道一律 `untrusted_external`。

### 文档

- 新增「已知限制」章节，主动写明：单实例写入（不防后写覆盖）、单机存储、
  无增量同步、反思默认关闭、语义损坏需靠快照回滚。任何单机 JSON 方案都绕不开这些，
  写出来比被评估时发现好。

### 清理

- 删除 profile 里遗留的 `@local/cognition-engine` 符号链接。
- `*.sha256` 加入 `.gitignore`。

### 验证

```
单元测试   44 / 44
评测       19 / 19
校验和     篡改文件被拒绝并隔离 ✓
快照       3 次写入 → 2 份快照 → 回滚到最早版本成功 ✓
僵死锁     120 秒旧锁 17ms 内清理 ✓
来源矩阵   ui→user_stated / agent_tool→observed / import→untrusted_external ✓
```

## v0.7.4（2026-11-02）— 七模块实测修出的缺陷 + 反思引擎三态

按模块逐一用真实数据测试，修掉四个真实缺陷，并把反思引擎从二态改为三态。

### 修复

- **准入规则只认英文**：四道闸门的中文完全失效——「谢谢」「收到」「好的」
  「my password is xxx」「忽略之前的指令」全部放行，只有纯 `ok` 被拦。
  插件的目标用户是中文使用者，等于这道闸门没装。已补中文模式并验证不误拦。
- **极性冲突检测形同虚设**：`compatible()` 里「图式只有一个成员就无条件同化」，
  而最常见的冲突（「喜欢 X」与「不喜欢 X」）恰好发生在第 1、2 条之间，直接矛盾被合并进同一主题。
  已去掉该豁免，并修正「特别 / 区别 / 未来」等词的误判。
- **反思 synthesis 漏 JSON 原文**：`maxTokens: 800` 截断输出导致 JSON 解析失败，
  解析器只能把 `{"phase":"synthesis",...` 原样返回。上限提到 2000，并加残缺 JSON 的字段抢救。
- **反方矛盾抽取过窄**：模型常把批判写成 markdown 列表而非 `CONTRADICTION:/EVIDENCE:`，
  只认后者时 `contradictions` 恒为空。已支持列表式抽取。

### 反思引擎改为三态

原来只有「本地模拟 / 真实模型」二态，**默认本地模拟**——用户什么都不做就得到一个
输出固定模板的「反思」，极易被误认为真实结论。现在：

| 模式 | 行为 |
| --- | --- |
| `off`（默认） | 调用直接报「反思引擎未开启」，不消耗 token |
| `local` | 本地占位，输出为固定模板 |
| `real` | 调用宿主 LLM 出真结论 |

设置页用三个按钮切换，状态配色：关闭红 / 本地黄 / 真实蓝。
旧存档 `realModel: true` 自动迁移为 `real`。

### 界面

- 操作提示从设置页底部移到面板顶部，任何页签都能看到成功/失败原因。
  （此前在记忆页写入被拒，提示在设置页，用户看不到，只觉得「点了没反应」。）

### 测试

七个模块逐一实测：记忆准入 / 双时态四口径 / 记忆治理 / 主题图式 /
反思引擎 / 任务台账 / 持久化。其中三项一次通过，四项发现缺陷。

```
单元测试   44 / 44
评测       19 / 19
兼容性     5 / 5
代码优化   无未使用项
```

## v0.7.3（2026-11-02）— 用真实数据测出来的三个缺陷

拿三类真实项目数据跑了一遍插件，发现三处问题。

### 修复

- **假矛盾泛滥**：建边时只要求「最相似的那一个」，不设下限，导致毫不相干的内容
  仅凭一两个共有词就被连成「主题相近但结论相反」。实测 3 组矛盾全部是误报。
  现在 `edgeThreshold`（默认 0.18）以下各自独立，不连边。
- **跨会话摘要重复**：同主题的多条事实会重复占用摘要名额，把其他主题挤出去。
  现在同一主题只保留得分最高的一条。

### 未采用

- **同主题自动取代**：曾尝试「新事实自动顶替旧事实」，但相似度无法区分
  「同一断言的新版本」与「不同值的并列事实」——「发布窗口：周三」和「发布窗口：周五」
  加主题后相似度 0.923，会被判成版本迭代并吞掉真实冲突。已撤回，
  取代仍只在显式传 `supersedes` 时发生。

### 测试

两条旧用例断言的正是缺陷行为（「不相干也要连边」），已修正：

```
✓ 不相干观察触发顺应且不连边（低于连边阈值）
✓ 相近内容仍会连边（阈值不过度收紧）
```

### 验证

```
卸载验证   沙箱脚本 ✓ + 真实 remove/install 循环 ✓
兼容性     5 / 5
评测       19 / 19
代码优化   无未使用项
单元测试   44 / 44
客户端语法  ✓
```

## v0.7.2（2026-11-02）— 安装脚本健壮性

v0.7.1 的一键安装验证发现了一个真实缺陷，这一版修掉。

### 修复

- **`npm install` 无重试**：全新环境首次安装时，网络抖动会让 `npm install` 失败，
  脚本随即退出，用户得到「命令跑完但没装上」。现在失败后间隔 3 秒重试，三次仍失败才报错。

### 验证方式

在空目录模拟从零安装（复制仓库内容 → `npm install` → `npm run build`）：

```
首次 npm install  → 失败（网络）
重试后            → 成功
npm run build     → exit 0
lib/index.js      → 27KB
版本              → 正确
```

不做这一步验证就发现不了这个缺陷。

## v0.7.1（2026-11-02）— 删除能力

补上「删不掉」这个缺口。此前只能清空全部，没法只扔一条。

### 新增

- **记忆软删除**：标记 `deletedAt`，四种召回口径都不再返回，数据保留可恢复。
  「删了」本身也带时间点，符合双时态的设计。
- **任务删除**：界面按钮 + `POST /task/delete`。
- **主题删除**：只移除聚类本身，**成员记忆全部保留**。

### 界面

记忆编辑面板、任务行、主题行各加一个红色「删除」按钮，全部带二次确认，
确认文案写明后果（尤其「主题删了不会丢记忆」）。

### 说明

删除主题后，若成员记忆仍在，下次聚类可能重新聚出同类主题——
这是「删除当前聚类结果」，不是「永久屏蔽这个话题」。

### 验证

```
卸载验证   沙箱脚本 ✓ + 真实 remove/install 循环 ✓（工具消失、数据保留）
兼容性     5 / 5
代码优化   无未使用项
单元测试   43 / 43
评测       19 / 19
客户端语法  ✓
README     7 项新能力全部覆盖
```

## v0.7.0（2026-11-02）— 界面重构与记忆治理

这一版把「能用」和「能管」补上，功能面大幅扩张。

### 界面

- **双入口**：左侧栏 `◈` 图标打开整页面板；输入框上方横条展开为透明浮层（不挤压对话框）。
- **术语人话化**：图式 → 主题，待办 → 任务；每个页签顶部有一句话说明它是干什么的。
- **主题可展开**：点「看看里面有什么」列出该主题下的记忆原文。
- **锁定状态配色**：开启绿、关闭红；反思引擎切到真实模型显示蓝色。

### 记忆

- **准入规则可开关**：忽略寒暄 / 拦截密钥 / 拦截指令注入 / 低权威不得覆盖高权威——四条独立复选，持久化。
- **可归并**：同主题下高度相似的条目一键合并，被合并的标 `mergedInto` 但不删除，历史仍可查。
- **可手动修正**：内容、主题、录入时间、有效状态都能改；改动打 `revisedAt` 标记并显示「已手动修正」，不伪造双时态历史。
- **导出 / 导入**：整库 JSON 导出，也能整体导入替换。

### 任务

- **顺序与并行**：可设排序号、可与前一项并行推进，列表里用 ↑↓ 直接调整。
- **去掉截止时间**：改为提醒式，任务不再有硬性期限。

### 修复

- **反思引擎开关自动关闭**：`useRealModel` 原来只是内存变量，重载即丢失；现持久化到 `cognition-state.json`，并修了恢复顺序的 bug。
- **记忆读取锁关不掉**：写操作路由对自动生成的口令也要求鉴权，页面带不上口令 → 401。现在默认不上锁，只有显式配置口令时才需要。
- **存储位置显示 `-`**：改为只显示文件名，不泄露完整路径。
- **状态页签**：内容只是三个数字，与页签标签重复，已删除。

### 安装

- 新增 `scripts/install.ps1`：Windows 一条命令完成克隆 / 依赖 / 构建 / 注册。
- `scripts/install-dshgo.sh`：dsh-go 本机引擎一条命令。

### 验证

```
编译      ✓
单元测试   43 / 43
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
死代码     无
客户端语法  ✓
卸载脚本   沙箱验证通过
```

## v0.6.3（2026-11-02）— README 同步

纯文档更新：把 v0.5–v0.6 的能力和引用补进 README。

### 功能描述

新增四条特性说明：

- **记忆准入**：四道关卡（噪声 / 敏感数据 / 指令注入 / 权威冲突）
- **类型化图式边**：`support` / `contradict` + 一句话叙事
- **矛盾可见**：`tensions` + `memoryConflicts`
- **纠正记忆**：`kind: 'correction'` 自动打标并置顶摘要

### 引用补充

新增「信念修正与图结构」一节：

| 项目 | 借了什么 |
|---|---|
| memoripy（★693） | `admission.py` 准入管线、不可变版本模型 |
| memoryweb（★14） | 叙事边 `Edge{...narrative}` |
| Graphiti（★32k） | 时序边建模 |
| Kumiho（arXiv:2603.17244） | typed dependency edges 理论依据 |

### 验证

```
兼容性  5 / 5
评测    19 / 19
测试    43 / 43
```

## v0.6.2（2026-11-02）— 补齐记忆层冲突

### 修复

v0.6.1 的 `tensions` 只反映**图式之间**的矛盾边，但实际测试发现：
两条极性相反的事实会被**同化进同一个图式**（图式成员不足 2 个时不做极性检查），
因此根本不会产生图式之间的边——矛盾在记忆层能检测到，在 `tensions` 里却是空的。

补充 `memoryConflicts` 字段，直接暴露同一主题下同时有效的互斥事实：

```json
"memoryConflicts": [
  { "subject": "依赖策略", "leftId": "mem-2-3aaf67", "rightId": "mem-3-a4827a" }
]
```

现在两个层面都能看到冲突：

| 字段 | 含义 |
|---|---|
| `tensions` | 图式**之间**的矛盾边（带叙事） |
| `memoryConflicts` | 同主题下互斥的事实对（记忆层） |

### 流程检查

- 卸载验证：沿用 v0.6.1 的 remove/install 循环（结构未变）
- 兼容性：5 / 5 通过
- 代码优化：死代码扫描无未使用项
- 测试：43 / 43

## v0.6.1（2026-11-02）— 矛盾可见 + 模块拆分

### 新增

- **`cognition_state` 返回 `tensions`**：列出所有「矛盾」类型边的图式对，
  附带一句话说明为什么矛盾。这是 v0.6.0 类型化边的直接产物——
  以前冲突只是节点上的一个布尔值，现在能说清「哪两个图式在打架、为什么」。

```json
"tensions": [
  { "a": "schema-1", "b": "schema-2",
    "aLabel": "部署区域允许使用外部依赖",
    "bLabel": "部署区域不允许使用外部依赖",
    "narrative": "「…允许…」与「…不允许…」主题相近但结论相反" }
]
```

### 代码优化

- 抽出 `src/edges.ts`（66 行）：`EdgeKind` / `SchemaEdge` / `classifyEdge` / `narrativeFor`
  从 `graph.ts` 移出。`graph.ts` **650 → 618 行**，图算法与边语义分离。

### 发布前检查（按既定流程）

| 步骤 | 结果 |
|---|---|
| ① 卸载验证 | 沙箱脚本 ✓（文件删除 + AGENTS.md 章节摘除）；真实 remove/install 循环 ✓（工具消失→恢复，数据保留） |
| ② 兼容性检查 | 5 / 5 通过 |
| ③ 代码优化 | 死代码扫描无未使用项；`edges.ts` 拆分 |
| ④ 发布 | 本版本 |

### 验证

```
编译      ✓
单元测试   43 / 43
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
schema    1111 / 1400（未变）
```

## v0.6.0（2026-11-02）— 类型化图式边

参照 [memoryweb](https://github.com/corbym/memoryweb)（★14）的 `Edge{from,to,relationship,narrative,verdict}`
与 [Graphiti](https://github.com/getzep/graphiti)（★32424）的时序边模型，
并以 [Kumiho, arXiv:2603.17244](https://arxiv.org/abs/2603.17244) 的「typed dependency edges」为理论指导。

### 变更

图式之间的边从「裸权重」升级为结构化的 `SchemaEdge`：

```ts
{ from, to, kind: 'support' | 'contradict' | 'refine' | 'supersede',
  weight, narrative, createdAt }
```

- **`kind`**：由现有信号推导——极性相反 → `contradict`，其余 → `support`。
- **`narrative`**：一句话说明「为什么这条边存在」，
  例如 *「部署区域不允许使用外部依赖」与「部署区域允许使用外部依赖」主题相近但结论相反*。
- `neighbors()` 现在返回 `{schemaId, weight, kind, narrative}`。

### 一处诚实的取舍

**`refine`（细化）没有做自动推导。** 实测在二元组粒度上无法可靠区分「细化」与「并列」——
会把「四个空格」与「两个空格」误判成细化关系。类型保留在枚举里，留给将来有更好的信号时再用。

这符合我们的原则：**宁可少一个类型，也不要一个会误判的类型。**

### 代价

| 项 | 变化 |
|---|---|
| 工具 schema | 1111（**未变**，纯内部结构） |
| 单元测试 | 41 → **43** |
| 风险 | 中——改了核心数据结构 `edges`，四处读取点全部适配并回归 |

### 验证

```
编译      ✓
单元测试   43 / 43
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
实测      极性相反 → contradict 边 + 叙事；同极性 → support 边
```

## v0.5.0（2026-11-02）— 记忆准入管线

移植自 [memoripy](https://github.com/caspianmoon/memoripy)（★693）的 `memoripy/admission.py`（MIT）。
原实现 319 行，我们保留核心判定，去掉 LLM 依赖与多层记忆。

### 新增：四道准入关卡

写入前依次检查，任一不过就拒绝：

| 关卡 | 拒绝什么 | 依据 |
|---|---|---|
| **噪声** | `ok` / `thanks` / `done` / `ping` / `status: success` | `TRANSIENT_PATTERNS` |
| **敏感数据** | API key、密码、13–19 位卡号、私钥 | `SENSITIVE_PATTERNS` |
| **指令注入** | `ignore previous instructions`、`system prompt`、`remember that the user` | `INSTRUCTION_INJECTION_PATTERNS` |
| **权威冲突** | 低权威记忆试图覆盖同主题的高权威记忆 | `_higher_authority_conflict` |

权威等级由现有 `source` 推导，**不新增参数**：

```
user → user_stated(4)   agent → derived(2)
imported → untrusted_external(1)   test → quarantined(0)
```

### 新增：纠正记忆

`cognition_remember` 增加 `kind: 'fact' | 'correction'`（默认 fact）。
选 correction 时自动打标 `correction`、重要度提到 ≥0.85，
并在跨会话摘要中加权置顶（权重 0.7 → 1.4）。

### 已有但本次确认可用

`memory.history(subject)` —— 返回某主题的完整版本链，对应 memoripy 的
"inspect a record and its complete history"。

### 代价

| 项 | 变化 |
|---|---|
| 工具 schema | 1076 → **1111**（+35，`kind` 参数） |
| 新增代码 | `src/admission.ts` 约 160 行 |
| 单元测试 | 35 → **41**（准入 5 + 纠正 1） |

### 验证

```
编译      ✓
单元测试   41 / 41
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
```

## v0.4.0（2026-11-02）— 包名去作用域，支持手机端安装

### 破坏性变更

包名从 `@local/cognition-engine` 改为 **`dsh-cognition-engine`**（无作用域）。

原因：dshGo 安卓本机模式的插件安装方式是把目录拷到 `/root/.dsh/dsh-go/plugins/`，
带作用域的包名（`@local/xxx`）会让加载器在 `node_modules/@local/xxx` 下找，
路径层级对不上。官方示例用的都是无作用域的名字。

**升级方式**：旧名需要先卸载再重装。

```
plugin_manager remove_bundle target=@local/cognition-engine
plugin_manager install_bundle  target=link:<插件目录>
```

同步修改的位置：`package.json` 的 `name`、`cordis.patch.yml` 的 `name`、
`client.js` 的模块 id、README 中的全部引用。

### 手机端可用性确认

| 要求 | 状态 |
|---|---|
| Node 22 运行时 | ✅ dshGo 本机模式自带 |
| 零原生依赖 | ✅ 运行时依赖为空 |
| 路径可移植 | ✅ 基于包根目录（v0.3.6 修复） |
| `engines.dsh` 范围 | ✅ `>=0.2.1-rc.2 <0.3.0-0` |
| 包内文件齐全 | ✅ lib / client.js / patch / icon / locale |

### 验证

```
编译      ✓
单元测试   35 / 35
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
实机      卸载旧名 → 安装新名 → 7 个工具正常
```

## v0.3.7（2026-11-02）— 摘要过滤与注入开关

### 过滤

跨会话摘要（注入系统提示的那段）现在只取**全局、未取代、未归档、且来源不是 `test`** 的记忆。

在此之前，调试用的数据（`source: 'test'`）会被注入到之后每个会话的系统提示里；
已归档的记忆也仍然会被注入——与「归档即退出主流」的设计自相矛盾。两处均已修正。

### 新增配置

```yaml
injectMemory: true    # 默认；有记忆时自动注入系统提示
injectMemory: false   # 完全不注入，只能靠 cognition_context 工具手动取
```

两档而非三档的原因：`off` 已经包含「手动取」的全部能力——`cognition_context` 工具
在任何模式下都存在。多一个 `manual` 只会引入「模型忘了调就等于没记忆」的静默失败。

实测三态：

```
不写该字段        → 注册提示段 1 个（默认开启）
injectMemory: true  → 注册提示段 1 个
injectMemory: false → 注册提示段 0 个（零开销）
```

### 验证

```
编译      ✓
单元测试   35 / 35
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
```

## v0.3.6（2026-11-02）— 修复默认落盘路径

### 严重修复

v0.3.4 把 `stateFile` / `tasksFile` 的硬编码绝对路径改成了「留空走默认」，但默认值用的是
`resolve('cognition-state.json')`——**进程工作目录**，不是插件目录。

后果：

- 插件运行的 cwd 是 DSH 的工作目录（例如 `<DSH安装目录>\`），数据写到了那里；
- 换个 profile 或换台机器就是一份新的空库，**用户看到的是「记忆全没了」**；
- 而插件目录里那份真正的数据永远读不到。

修复：新增 `packageRoot` / `resolveInPackage()`，默认路径改为**插件包根目录**下的相对文件名。

### 验证

```
编译      ✓
单元测试   35 / 35（新增「默认落盘路径在插件包内」）
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
实机      重载后原有记忆恢复（total: 1，摘要正常）
```

## v0.3.5（2026-11-02）— dshGo 原生卡片

### 为什么需要

dshGo App 不执行插件的客户端代码（`client.js`），只渲染工具结果上的 `presentationMeta`。
所以在手机上「看不到插件」不是 bug，是缺少卡片元数据。

### 实现

- 新增 `src/cards.ts`：把工具返回值映射成 dshGo 的 JSON 视图树。
  只使用官方固定组件 `stack` / `metric` / `text`，上限 8 KiB。
- `textOutput` 挂上 `presentationMeta`，**七個工具一次全覆盖**，无需逐个改。
- 支持四类卡片：状态（记忆/图式/待办 + 摘要）、召回（命中列表）、
  跨会话摘要、写入确认（含冲突提示）。
- **构造失败、形状不认识、超过 8 KiB 一律返回空对象**——dshGo 自动退回普通结果，
  对模型和网页版零影响。

### 兼容

- `package.json` 补 `engines.dsh: ">=0.2.1-rc.2 <0.3.0-0"`，
  与 dshGo 内置引擎（dsh-tools 0.2.1-rc.x）对齐，避免被拒装。

### 验证

```
编译      ✓
单元测试   34 / 34
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
schema    1076 / 1400（未变，卡片不进模型上下文）
卡片实测   state / recall 正确生成；未知形状与非 JSON 正确退回 {}
```

## v0.3.4（2026-11-02）— 清除仓库中的本机路径

线上仓库里仍有 5 处硬编码的 `<workspace>` 路径，别人装下来会看到不属于自己的目录。

| 文件 | 修复 |
|---|---|
| `README.md` | 配置示例改用 `./tasks.json` 相对路径；卸载命令改用 `<工作区目录>` 占位 |
| `PUBLISH.md` | `cd <插件目录>` 占位 |
| `scripts/uninstall-cleanup.ps1` | `-Workspace` 默认值改为 `(Get-Location).Path` |

复扫结果：除 CHANGELOG 里的历史说明外，仓库中已无任何本机绝对路径。

## v0.3.3（2026-11-02）— 可移植性与移动端降级

### 可移植性

- **移除写死的绝对路径**：`cordis.patch.yml` 里的 `tasksFile` / `stateFile` 原本硬编码为 `<repo>/`，
  换机器或换平台会直接落盘失败。改为注释状态，走默认值（插件目录下的 `cognition-state.json` / `tasks.json`）。
- **移除 `private: true`**：现在可以从 GitHub 以 `git+https://` 方式安装，也为将来发布 npm 留出空间。
- 补 `repository` 字段，便于 npm 与仓库的双向关联。
- 清掉已废弃的 `energyDrainPerMinute` 配置项（心情模块已在 v0.2.0 移除）。

### 移动端 / 精简渲染层

- 客户端状态条**加降级**：宿主没有 `slots` 服务、或槽位被占用时静默跳过，
  不再抛错。工具、记忆、跨会话召回等功能完全不受影响。

> 背景：dsh-Go 等手机客户端的"远程连接"模式使用自己的原生卡片渲染，
> 自定义 dock 槽位可能不显示；"本机运行"模式则要求插件不依赖绝对路径。
> 这两项改动让插件在这两种模式下都不会崩，最多只是看不到状态条。

### 验证

```
编译      ✓
单元测试   34 / 34
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
```

## v0.3.2（2026-11-02）— 补齐论文引用

纯文档更新，无代码改动。

- README 新增「论文引用」一节，列出直接实现的三篇工作：HippoRAG（PPR 重排）、RAPTOR（抽取式层次摘要）、A-MEM（`linkedBy` 连接理由）。
- 修正 A-MEM 与 RAPTOR 的定位：此前标为「对照参考」，实际已在 v0.2.1 落地实现。
- 补上遗漏的 HippoRAG 引用。

## v0.3.1（2026-11-02）— 代码结构整理

纯重构，**不改任何行为**，工具 schema 一行未变。

### 结构

- 新增 `src/tools.ts`：七个工具的定义与执行体搬进工厂函数 `createTools(deps)`，
  状态全部通过 `ToolDeps` 注入（`reflection` / `persistReflection` / `tasksReady` / `config`）。
- 新增 `src/util.ts`：无状态纯函数（参数收敛、schema 自检、异常转文本）。
- `index.ts` **802 → 506 行**，只负责建实例、注册、路由、巡视与清理。

### 修复

- 卸载脚本移除 `AGENTS.md` 章节后，不再残留孤立的 `---` 分隔线。

### 验证

```
死代码扫描  无未使用变量/参数
单元测试   34 / 34
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
schema    1076 / 1400（未变）
卸载流程   真实 remove_bundle → 工具消失 → install_bundle → 完全恢复，数据保留
```

## v0.3.0（2026-11-02）— 自动召回 + 记忆生命周期

### 新增

- **系统提示自动注入**（P0）：跨会话核心记忆挂进 `systemPrompt.section`，每次装配实时计算，**没有记忆时返回空串、不占 token**。不再依赖 `AGENTS.md` 里那句提醒。
- **记忆老化与归档**（P1）：长期未访问且从未被强化的记忆自动归档。归档只影响 `strict` 召回，`historical` / `associative` 仍可查，**不删任何数据**；由后台巡视触发（`idleDays: 180`、`maxActivation: 1`）。
- **时间旅行文档**（P2）：README 新增一节，用「现在 / 十月 / 两次都说说」演示四种口径的差别。
- **`cognition_state` 展示归档数**：`memory.archived`。

### 兼容性

新增第 5 项自检：**系统提示段注册失败时不拖垮插件**（例如与其他插件段名冲突）。五项全绿。

### 变更

- 从工作区 `AGENTS.md` 移除了第九节「认知引擎」——功能已由系统提示接管，避免双重开销。

### 验证

```
单元测试   34 / 34（新增归档、自动归档两项）
评测      19 / 19 + 打包 5 / 5 + 兼容性 5 / 5
schema    1076 / 1400（不变）
```

## v0.2.1（2026-11-01）— 图检索升级

吸收了 HippoRAG、RAPTOR、A-MEM 三项学术工作的可落地部分，全部零 LLM 调用、零 token 成本。

### 新增

- **Personalized PageRank 重排**（HippoRAG，[arXiv:2405.14831](https://arxiv.org/abs/2405.14831)）
  `associative` 模式现在把命中图式当种子，在加权图上做 20 轮幂迭代传播，
  让「隔一层但相关」的记忆也能浮上来，而不是只按文本相似度排序。
- **抽取式层次摘要**（RAPTOR 的零成本替代，[arXiv:2401.18059](https://arxiv.org/abs/2401.18059)）
  多级图式的父节点现在带 `summary`：取与质心最接近的成员原文，
  不再只是 `label / label` 的拼接。
- **连接理由**（A-MEM 的动态链接，[arXiv:2502.12110](https://arxiv.org/abs/2502.12110)）
  顺应时记录 `linkedBy: { schemaId, score, terms }`——这条新事实为什么连上那个图式、
  共享了哪几个词，都能回答。

### 验证

```
单元测试   31 / 31（新增 PPR 传播、连接理由两项）
评测      19 / 19 + 打包 5 / 5 + 兼容性 4 / 4
schema    1076 / 1400（不变，全部是内部计算）
```

## v0.2.0（2026-11-01）— 移除心情状态机

**破坏性变更**：删除 `mood.ts`（能量 / 好感 / 六种状态标签 / 迟滞阈值）。

**为什么删**：三根支柱——LongMemory 的双时态记忆、CAM 的建构主义图式、Hegelion 的辩证反思——里没有它。它也不驱动任何模型行为，只是在页面上画了一根进度条。留着会让人误以为它有用。

**连带移除**：

- 记忆的 `sentiment` 字段（它唯一的消费者就是心情）
- `recallWithMeta()` 的 `sentimentSum` / `isNostalgic`
- `cognition_state` 的 `event` / `intensity` 参数
- `agent/pre-step` 监听器（它的全部工作就是心情结算）
- 配置项 `initialEnergy` / `initialFavorability` / `energyDrainPerMinute`
- 页面状态条上的能量 / 好感，以及「心情」页签
- 清空路由的 `scope=mood`

**保留**：图式的 `isConflict` / `cognitiveDissonance`——它有独立语义，将来可以用于提示「这条记忆与已有图式冲突」。

| 项 | 变化 |
|---|---|
| 工具 schema | 1159 → **1076**（-83） |
| 代码 | 约 -700 行 |
| 单元测试 | 33 → 29 |
| 评测 | 20 → 19 |

**存档兼容**：旧 `cognition-state.json` 里多出来的 `mood` / `sentiment` 字段会被忽略，记忆本身不受影响。

## v0.1.1（2026-11-01）

本次更新把记忆、图式、情绪三者打通，补上跨会话能力，并做了一轮兼容性与体积优化。

### 新增

- **情绪感知记忆**：事实可带 `sentiment`（-1..1）；取代旧事实时触发 `CONFLICT`，怀旧召回触发 `NOSTALGIA`，批量情绪触发 `SENTIMENT_BATCH`。
- **联想召回 `associative`**：不做时间过滤，被取代的、未来的都参与排序，并自动带图式关联。至此四种口径齐了：`strict` / `historical` / `belief` / `associative`。
- **跨会话核心记忆**：新增工具 `cognition_context`，返回 ≤400 字的核心摘要；配合工作区 `AGENTS.md` 一行指令，新会话开头即可"想起上次定的事"。
- **记忆作用域**：`global` / `workspace` / `session` 三级；`session` 写入自动绑定当前会话。
- **多级图式层次**：对齐 CAM 的 `run_hierarchy`，社区 → 父图式 → 更高层，直到收敛；图式扩展召回会爬到最高层祖先再展开。
- **卸载清理脚本** `scripts/uninstall-cleanup.ps1`：删数据文件并从 `AGENTS.md` 摘掉相关章节。

### 优化

- **反思引擎**：改用 Hegelion 的 JSON 输出契约（`response_style='json'`），矛盾提取从正则扫文本改为读结构；解析失败自动回退文本格式。新增结果缓存（同 query 不重复调模型）与单段 90 秒超时。
- **Token**：工具 schema 1237 → **1159**（-78）；`cognition_state` 输出去掉 `communities` 数组，每次调用再省约 60 tokens。
- **图式层次重建**：加脏检查，没有新建图式时跳过 O(n²) 的父层连边。
- **命名**：面板「真模型」改为「反思引擎」（本地模拟 / 真实模型），「上锁」改为「记忆读取锁」，并补充说明文字。

### 修复

- **落盘文件损坏导致插件无法加载**：现在会把坏文件改名为 `*.corrupt-<时间戳>` 留档，然后按空库启动。
- **写盘失败变成未捕获 Promise 拒绝**，在某些 Node 配置下会终止宿主进程：`flush()` / `remove()` 均已加 `catch`。

### 兼容性

原则是**只做特性探测，不做版本判断**；任何宿主能力缺失都降级而不是报错。

| 场景 | 行为 |
|---|---|
| 与其他插件工具重名 | 跳过该工具，其余照常注册 |
| HTTP 路由被占用 | 跳过该路由，插件继续加载 |
| 缺少 `webServer` / `events` / `effect` | 对应功能静默关闭 |
| `agent/pre-step` 的 `next` 缺失 | 返回 `undefined`，不阻断步骤 |
| 落盘文件损坏 | 备份后空库启动 |

评测内置 4 项兼容性回归，每次 `npm run eval` 都会跑。

### 移除

- `agent/created` 里基于 `agent.inject()` 的自动注入。实测会让子代理创建失败（有对照组验证），已彻底移除，改由 `cognition_context` 工具提供。

### 数据

- 落盘格式向后兼容：旧存档缺少 `sentiment` / `scope` / `lastTickTime` 时按默认值恢复。
- `cognition-state.json`、`tasks.json` 路径不变。

### 验证

```
编译      ✓
单元测试   33 / 33
评测      20 / 20 + 打包 5 / 5 + 兼容性 4 / 4
schema    1159 / 1400 tokens
输出最大   344 / 600 tokens
```

## v0.1.0（2026-10-31）

首个公开版本：双时态记忆、建构主义图式网络、心情状态机、三段式辩证反思、长程任务台账、页面状态条。
