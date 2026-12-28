# S15 前端观察与控制层升级方案（2026-12-29 已确认并实施）

日期：2026-12-29  
范围：`client.js` 单入口主从面板 + `src/routes.ts`（或 `src/views.ts` 只读视图扩展）  
2026-12-29 实施：已改 `client.js` 与后端路由/视图（`src/views.ts` 的 `buildUpgradeOverview`、`src/routes.ts` 的三个 POST 路由、`src/index.ts` 的 `rollbackFromUpgrade`/审计）。后端 S0–S14B 已完成实现与验证；S15 是完整升级的最后一关。

## 1. 依据与边界

- 工程方案：`docs/plan-engineering-upgrade.md` v0.20 §4.2 **S15 前端观察与控制层**；支撑 **E11**（HAI Guidelines：可忽略/可纠正/后果可见，G8/G9/G16 方向）、**E17**（OpenFeature 评估上下文/开关状态规范参考）、**E01**（RRSI 历史/回退边界）、**E14**（`client.js`/`routes.ts`/README 实际代码事实）、**E15**（验证约束）；详细引用见工程方案 §4.3。
- 用户约束：不引入前端框架；单入口；页面数据只读、不进模型上下文、不消耗 token；自动链路不依赖 UI 点击；无「启用 A / 确认 / 应用补丁 / 合并」按钮；B 开关默认 `false` 且是唯一新增默认关的手动开关；任何分级/状态不得退回惰性模块。
- 隐私：页面不显示 `human`（含 facts/lockedPhrases）、用户原文、原始工具参数、密钥、绝对 home 路径；只显示画像维度聚合值、证据计数/哈希引用、账本元数据、队列/候选包摘要。
- **禁止空白/误报空态（2026-12-29 用户截图追加要求）**：只要本地已有数据，页面不得显示空白或“没有候选/等你点头”式误导空态；必须先查统计与历史，再决定展示。现有「学习候选」页必须一并修复（见 §3.3）。

## 2. 现状盘点（E14 事实）

- `client.js` 单个 IIFE React 组件；**GROUPS 实际为 10 组 / 13 页**（`client.js:247-258`；原方案写的“11 页”是漏算了随收件/观察组的二级页，实施时按代码事实修正为 13 页 → 新增「升级」后 **14 页**）：
  注入、漫游、记忆、规则、经验、收件（资料库/学习候选）、观察（沉淀/人格/超级代理）、技能、高级、设置。
- 现有设置页已有真模型/本地/关闭、自动反思、思考强度等控件（`client.js:715-725`），S15 不改这些控件；反思挡位 `reflectionMode`/`reflectionEffort` 保持原样。
- 现有轮询：`fetchT('/cognition-engine/state')`、`/injected`（`client.js:301-303`）每 2 秒拉取；面板只读渲染不写账本。
- 后端新数据（均已落盘）：
  - `cognition-rsi-profile.json` / `cognition-rsi-events.jsonl`：每用户画像、分级信号（只归一化信号/哈希/引用，无原文）。
  - `cognition-rsi-ledger.jsonl` + `cognition-rsi-snapshots/`：候选/接受/拒绝/归档/回滚账本与快照。
  - `cognition-rsi-evals.jsonl` / `cognition-rsi-calibration.jsonl`：评估与本地校准；无数据/样本不足时 `insufficient`、`calibrated:false`。
  - `cognition-rsi-pruner-state.json`、`cognition-path-rules.json`、`cognition-path-observations.jsonl`、`cognition-stance-observations.jsonl`、`cognition-injection.jsonl`、`cognition-source-tasks.jsonl`、`cognition-source-attempts.jsonl`。
  - `cognition-settings.json`：`rsiSourceEvolveEnabled`（默认 false；`SettingsStore.writeRsiSourceEvolve` 已实现）。
  - `cognition-source-evolve-latest.json`：S13 仅 `ready_for_review` 写出的通知 sink；候选包 `candidate.patch`/`report.md`/`manifest.json`。
  - `cognition-audit.jsonl`：`auto_gate.decision`、`stance.ask_outcome`、`rsi.rollback_signal`、`rsi.rollback` 等审计（原因可见）。
- **协议事实与实施口径（2026-12-29 修正）**：
  - `routes.ts` 已强制 POST 参数只能走 JSON 请求体；带 query string 的 POST 返回 `400 QUERY_NOT_ALLOWED`（`routes.ts:127-141`；测试 `[155]` 亦规定 POST 参数从 JSON body 读，query 一律 400）。
  - 现有 `client.js` 的 `postAction` 调用方仍把参数拼在 query 上（如 `/cognition-engine/model?autoReflect=...`），但 `fetchT` 内已有 `normalizePost` 把 POST query 转成 JSON body 并抹掉查询串（现有测试覆盖）——**实测不会 400**；原方案“按钮会失败”的判断已按代码事实修正。
  - 工程方案 v0.20 S15 行写“新路由全 POST+query string”与上述仓库现状冲突。
  - **已采用**：S15 一律采用仓库现行协议——**POST + JSON 请求体**（经 `route(..., { method:'POST' })`；参数名与原 query 兼容映射由路由层把 JSON body 字段映射到 params）；不按 old query 方案实现。实施时已把 `postAction` 显式改成 query→JSON body，并新增 `postJson`/`readJsonResponse`；工程方案 S15 行已同步改为“POST+JSON body”。

## 3. 页面设计

### 3.1 信息架构

在 `GROUPS` 的「观察」组末尾新增一页：`['upgrade', '升级']`（归入「观察」组；现有 13 页 → **14 页**；不新增顶级组）。页面只读，进入页/手动刷新时调用 POST overview；不改变自动链路、不触发模型。

### 3.2 五个区块

1. **A 自动状态与最近决策**
   - 画像门状态：`profileSummary.gate`（sufficient/insufficient）、证据计数、各可靠性分级的事件计数（来自 profile summary/events 聚合，不展示原文）。
   - 最近 auto 门控决策：从审计日志过滤 `auto_gate.decision`（最近 ≤50 条）：feature、mode（auto/on/off）、active/inactive、reason、at；只读展示。
   - 最近触发/成本：显示已有审计原因；无精确 token 成本时明确“无费用记录”，不编造数字。
   - 回滚信号/最近回滚：过滤 `rsi.rollback_signal`/`rsi.rollback`（最近 ≤50 条）。
   - 无记录时明确空态：“暂无自动决策记录（继续自动采集中）”。

2. **每用户 S_i 维度/证据**
   - 显示 `profile.dimensions`：id/label、weight、confidence、evidenceCount、uncertain；**不显示总分**，不提供手填权重/手动标注入口。
   - evidenceRefs 只显示哈希/引用短串（≤30 字），不显示原文；`human` 不读。
   - 说明：证据不足 `insufficient` 是当前状态，不是关闭。

3. **最近账本与回滚**
   - 展示 `rsiLedger.readAll()` 最近 ≤50 条：at、candidateId、component、artifactType、targetId、action、verdict（accepted/rejected/pruned/revived/rolled_back/shadow）、reasons、deltaS/S/C（有则显示）、evidenceRefs（截断/哈希）、snapshotId（有则显示）。
   - 不默认展示 `diff` 全文（可能含自动产物文本；页面不需要，避免泄露/过长）。
   - **回滚操作**（可纠正，不是启用步骤）：仅对已接受的自动产物（有 `targetId` 且 artifactType ∈ playbook/skill/path_rule/stance_rule/persona）显示「回滚」按钮；点击调用 `POST /cognition-engine/upgrade/rollback`（JSON body：`{artifactId}` 或 `{candidateId}`）；回显结果/冲突原因（例如 persona 用户手改 afterHash 不一致时显示「不覆盖用户编辑，无法自动回滚」）。无 eligible 条目时显示原因并禁用。
   - 不提供“启用 A / 确认 / 应用补丁 / 合并”按钮；回滚只执行既有 `rollbackAcceptedArtifact` 的纠正动作，写审计/账本。

4. **B 外部自动维护**
   - `rsiSourceEvolveEnabled` 开关：默认 **false**，带警告文案（开启后外部计划任务会消费队列并调用宿主 headless agent；关闭后 runner 零动作，S12 队列仍由 A 侧自动写入）。切换调用 `POST /cognition-engine/upgrade/source-evolve/toggle`（JSON body `{enabled:boolean}`）；写 `cognition-settings.json`，写审计；UI 只显示结果，不启动 runner。
   - 最新候选：读取 `cognition-source-evolve-latest.json`（仅 ready_for_review 存在）；显示 taskId、candidateState、changedFiles、baseCommit、patchHash、时间；链接/只读展示 manifestPath/reportPath（服务端校验路径在允许根内，页面不执行文件读写）。
   - 队列摘要：从 `cognition-source-tasks.jsonl` 汇总各状态计数与最近 ≤20 任务（dedupKey/component/failureSignature/priority/attempts/expiresAt/lastError/resultRef）；`origin` 应为 auto。
   - 失败报告：队列 `failed/rejected/expired` 且有 `resultRef` 时列出失败原因/报告路径（不写通知 sink、不显示为“可合并”）。
   - 空态：B 关闭时显示“开关关闭：外部 runner 零动作；队列仍可由 A 侧自动生成”；无候选/无队列分别说明。
   - 无「运行 runner / 建任务 / 应用补丁 / 合并 / 发布」按钮。

5. **现有设置页反思挡位**
   - 保持原样（不迁移、不改控件）；可在升级页给链接提示“反思挡位在设置页”。

### 3.3 现有「学习候选」页修复（S15 必须，不再空白/误报空态）

**现状与证据（2026-12-29 截图 + 真实数据）**：

- 页面只拉 `/cognition-engine/learn/list?status=pending`（`client.js:385, 550, 997-1016`），空态文案“没有待审候选。资料库提炼出的新知识会先排在这里等你点头。”；
- 但真实 `%USERPROFILE%\.dsh\cognition-engine\cognition-learning.json` 已有 **195 条**：accepted 133（fact 113、rule 20）、rejected 62（rule）、pending 0；最近一条 accepted 是 2026-12-28 20:19。`autoAccept` 默认 true，`autoAcceptPending()` 在资料提炼完成后与纠正链产出后立即消费 pending，所以 pending 常为 0，但历史数据大量存在；
- 现有页面把“pending=0”显示成整页空态，属于**误报空态/信息丢失**；另外 pending 行上的「采用/拒绝」按钮用的 `postAction` 仍拼 query，会被路由 `QUERY_NOT_ALLOWED` 拒绝（与 §2 协议冲突同源）。

**S15 改造要求**：

1. **默认不再只看 pending**：
   - 页面顶部显示统计：`总数 / 待审 / 已采用 / 已丢弃 / 事实 / 准则`（来自 `/cognition-engine/learn/list` 返回的 `stats`）；
   - 提供分页/筛选标签：**全部 / 待审 / 已采用 / 已丢弃**（或至少「待审」「历史」两段）；默认规则：`pending > 0` 可默认待审；`pending === 0` 且 `total > 0` 时默认显示「已采用/历史」并给出“当前无待审（自动采用 X / 已丢弃 Y）”提示，绝不显示整页空白或“等你点头（pending=0 时）”。
2. **每行展示完整信息**：
   - 待审：内容、kind、scope（关于你/世界知识）、置信度、subject、锚引文、可疑标记；操作「采用/拒绝」只对待审显示，且改为 **POST JSON body**（`{id, boundary?, reason?}`），不再用 query；
   - 已采用：状态、`acceptedRef`（memory/rule id）、时间、来源/锚摘要；不提供再次采用；
   - 已丢弃：状态、`note/reason`、时间、原候选内容摘要；不显示成“未生效”空白。
   - 列表有上限（如最近 100 条/页），但顶部统计是全量；超限显示“仅显示最近 N 条”。
3. **空态只在真正无数据时出现**：
   - `total === 0` 才显示“还没有学习候选”；文案说明自动来源（资料库提炼/纠正链自动产生，`autoAccept` 默认自动采用），并提示可在资料库/对话纠正后自动出现；
   - `pending === 0 && total > 0` 必须显示历史与统计（如“待审 0；已采用 133；已丢弃 62（自动采用默认开启）”）；
   - 读取失败/无权限分别显示错误原因，不显示成空成功。
4. **数据接口**：沿用现有 GET `/cognition-engine/learn/list`（无 `status` 返回全部 + stats；`status=pending|accepted|rejected` 可过滤）；若全量过大，服务端增加可选的 `limit/offset`（上限 200），不改变既有字段；不要为了页面新增手动录入/手动建候选。
5. **验收**：以真实 fixtures 测三种状态：①`pending=0, accepted>0, rejected>0` → 页面必须出现统计与历史，截图不得是空白页；②`pending>0` → 待审操作可点且 JSON body 成功变更状态；③`total=0` → 才显示空态说明。修复后 `client.js` 其他页面同样遵守“有数据不空白”的底线。

**既有页面全局底线（S15 验收逐页过一遍）**：任何页面的空态必须由全量统计/明确查询结果支撑；当 `total>0` 而筛选结果为空（pending=0 等）时，显示统计 + 最近历史 + 筛选切换，不得只剩一句“没有待审候选”。

## 4. 后端 API 契约（S15 实施时）

所有新路由沿用 `route(path, handler, { method: 'POST' })` 默认鉴权（`lockToken` 有设置时要求 token，沿用 `requireAuth`/显式锁；不要 `public: true`）；**参数只从 JSON 请求体读，禁止 query string**；响应 JSON，错误走既有 `HttpError`/错误格式；不调模型、不写用户源数据（rollback/toggle 除外）。

### 4.1 `POST /cognition-engine/upgrade/overview`

请求体：`{}`（或可选 `{limit?: number}`，服务端上限 50）。
响应（建议形状，按实际 store API 适配）：

```json
{
  "profile": { "userId": "...", "gate": "sufficient|insufficient", "evidenceCount": 0, "explicitCount": 0, "dimensions": [ ... ], "tierCounts": { ... } },
  "calibration": { "calibrated": false, "fixtureOnly": false, "sampleCount": 0, "estimate": null, "delta": null, "ciWidth": null, "insufficientReason": "...", "method": "...", "at": 0 } | null,
  "decisions": [ { "at": 0, "feature": "...", "active": false, "mode": "auto", "detail": "..." } ],
  "ledger": [ { "at": 0, "candidateId": "...", "component": "...", "artifactType": "...", "targetId": "...", "action": "...", "verdict": "...", "reasons": ["..."], "deltaS": 0, "S": 0, "C": 0, "evidence": ["..."], "snapshotId": "..." } ],
  "rollbacks": [ ... ],
  "sourceEvolve": {
    "enabled": false,
    "latest": { ...sink/manifest summary... } | null,
    "queue": { "counts": { "pending": 0, "claimed": 0, "completed": 0, "failed": 0, "rejected": 0, "expired": 0 }, "recent": [ ... ] },
    "candidates": [ { "taskId": "...", "candidateState": "ready_for_review|failed|...", "changedFiles": [], "baseCommit": "...", "testsBaseline": true, "testsAfter": true, "failureReason": "" } ]
  }
}
```

- 只读：不 append 账本/审计/事件、不写 settings、不调 `runEvaluation`。
- 数据源由后端纯读：`RsiProfileStore.summary()/readProfile()`、`RsiMeasure.readCalibration()` 最新记录、`RsiLedger.readAll().slice(-50)`、`InjectionLog`/审计文件按 op 过滤、`SettingsStore.read()`、队列 JSONL（容错坏行）、sink 文件、允许的 candidate manifest；坏文件/缺失返回空/原因，不 500。
- 不读/不写 `human`、不读 persona/human 块；`evidence` 只保留哈希/引用；`diff` 不返回。

### 4.2 `POST /cognition-engine/upgrade/rollback`

请求体：`{ "artifactId"?: string, "candidateId"?: string }`（至少一个；artifactId 指 targetId；若传 candidateId 则由 ledger 找对应 targetId）。
行为：调用既有 `rollbackAcceptedArtifact` 的同一套适配器（playbook/skill/path_rule/stance_rule/persona），只对已接受自动产物生效；persona 校验 afterHash 冲突则不覆盖并返回冲突原因；写 `rolled_back` 账本 + 审计。
响应：`{ "rolledBack": boolean, "artifactType"?: string, "candidateId"?: string, "reason": string }`。
失败/无 eligible：400 或 `{rolledBack:false, reason}`（页面展示原因）；鉴权失败 401；不读请求体以外参数。

### 4.3 `POST /cognition-engine/upgrade/source-evolve/toggle`

请求体：`{ "enabled": boolean }`（严格布尔；缺省/非布尔 400）。
行为：`settings.writeRsiSourceEvolve(enabled)`；写审计 `upgrade.source_evolve.toggle`；**不启动 runner、不建计划任务、不调模型**；返回 `{ "enabled": boolean, "note": "..." }`。
默认 false：首次读取 settings 不存在时返回 false；不因页面打开而自动开启。

## 5. 前端实现约束

- 单入口 `client.js` 内新增页面渲染函数（沿用现有 `h()`/卡片/`Badge`/`miniBtn`/`hint` 样式与配色），不引框架/构建链。
- 新页面数据获取用 `postJson`（`fetchT(path, { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body) })`），**禁止 query string**。同时修正现有 `postAction`：改为 POST JSON body（把原 query 参数转换为 JSON 字段；已有 handler 依赖路由层 body→params 映射，兼容不变），并逐一回归现有按钮/测试；这是 S15 必须顺带修掉的现存问题。
- 页面只在进入/手动刷新时拉 overview（避免与 `/state` 轮询叠加）；overview 不自动改变任何状态。
- 所有来自服务端的字符串渲染必须由 React 文本节点转义；禁止 `dangerouslySetInnerHTML`；长 reason/manifest 字段截断并保留 title 或展开只读；错误/401/空数据分别显示，不把异常显示为空成功。
- 不显示任何“启用 A/确认/应用补丁/合并/发布”按钮；不显示总分；不提供手填证据/权重。
- 新增页面不进入模型上下文、不消耗 token、页面轮询不写账本（overview 纯读）。
- 「学习候选」既有页按 §3.3 修复：pending=0 但有历史时必须显示已采用/已丢弃统计与列表；采用/拒绝按钮改 POST JSON body；禁止误报空白。

## 6. 验收与测试（S15 实施后）

1. 后端路由测试（在 `src/test.ts` 追加/复用 harness）：
   - 三个新路由：未上锁默认行为、上锁后无 token 401、带正确 token 200；
   - POST 带 query string 一律 `400 QUERY_NOT_ALLOWED`（符合既有测试 `[155]`）；JSON body 正常；
   - overview 纯读：调用前后相关文件 mtime/内容不变；不新增 audit/ledger 行；不调用模型；
   - toggle：默认 false；写 settings；`writeRsiSourceEvolve(false/true)`；非布尔 400；
   - rollback：eligible accepted auto 条目成功写 `rolled_back` 并执行反向动作；无 eligible 返回原因；persona afterHash 冲突不覆盖用户手改；不读 human；
   - 隐私：response 不含 `human` 文本/原始参数/密钥/绝对 home 路径；evidence 只含哈希/引用；
   - 坏 JSON/缺失数据文件：overview 返回空/原因，不 500。
2. 前端验收：
   - 新增「升级」页存在，现有 10 组/11 页不回归，总 12 页；导航/样式一致；
   - 无数据/门 insufficient/校准 insufficient/B 关闭/无队列 分别显示明确空态与原因；XSS/长文本/特殊字符安全；截图或 e2e 验收；
   - 现有按钮在 postAction 改 JSON body 后回归（至少 model/settings/clear/import 等既有 POST 路径）。
   - **学习候选页专项**（截图页）：用真实/夹具数据断言 `pending=0, accepted=133, rejected=62` 时页面显示统计与历史，不显示“没有待审候选/等你点头”的空白页；total=0 才允许空态；待审采用/拒绝按钮 JSON body 生效。
3. 回归门禁：`npm run typecheck`、`npm test`、`npm run build`、`npm run check:docs`、`npm run e2e:host` 全绿；README 更新模块/测试/路由/面板页清单与已知限制；不提交/推送/发版，除非用户另行发版指令（走 `ctxt-00001` 六步）。
4. 文档同步：本方案确认后实施；工程方案 S15 行的“POST+query string”建议同步修订为“POST+JSON body”（与 routes.ts 与测试 `[155]` 一致）；本方案不改变 S14B 未校准/insufficient 如实显示原则。

## 7. 实施顺序（已实施）

1. 后端：`views.ts` 增只读 `buildUpgradeOverview()`（或等价） + `routes.ts` 三个 POST 路由 + 测试（含 auth/纯读/隐私/坏数据）。
2. 前端：`client.js` 新增「升级」页 + 修正「学习候选」页（§3.3：统计/历史/筛选、默认不空白、按钮 JSON body）+ `postJson`/修正 `postAction` + 全页空态/错误/安全展示。
3. 回归与验收：单测/构建/check-docs/e2e/真实入口点检；README/方案文档同步；未获用户发版指令不提交推送发布。

## 8. 明确不做

- 不做“启用 A / 手动确认 / 申请应用补丁 / 合并 / 发布”按钮；A 自动链路与 S0–S14B 后端不改；
- 不新增手动建任务/手动录入数据入口；B 开关只写 `cognition-settings.json`，外部 runner 仍由每用户计划任务按开关自行 tick；
- 不改反思挡位现有控件与语义；不引入前端框架/外部数据库/运行时依赖。
