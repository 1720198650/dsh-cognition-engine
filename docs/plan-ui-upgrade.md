# 认知引擎前端界面升级想法（与下次前端升级一起做）

日期：2026-12-29  
状态：**想法记录，暂不实施**。用户要求「不必删，可以记一下升级想法，下次升级前端一起升级了」。本文件保留为后续 `client.js` 前端/插件面板改版的输入；**本轮不改插件面板、`client.js`、README、路由或版本号**。  
与另一份计划的区别：本次用户真正要改的是 GitHub 上的 **README 项目页面**，计划见 [docs/plan-readme-upgrade.md](plan-readme-upgrade.md)；本文件只管**插件运行面板的 UI（client.js）**，留待以后与前端升级一起做。

> 关系：`docs/ui-upgrade-plan.md`（2026-12-05，v3）是上一轮 UI 重构历史；本文件针对 0.17.0 现状（双时态记忆 × 受限 RRSI、S15 升级页、学习候选页修复、10 组 / 14 页）记录下一轮面板 UI 的想法，不照搬旧路由数/旧页数。

---

## 0. 一页纸结论

- 建议以后重写插件面板界面：14 个功能页已齐，但信息架构、页面密度、文案诚实性、组件一致性落后于后端能力。
- 目标形态：主题 **「双时态记忆 × 受限 RRSI 自演化」** 作为顶栏副标题和默认落地页；导航收敛为 **5 组 / 14 页**（原 `注入` 页升级为默认 `总览`，其余 13 页保留、重新归组）；不改后端自动逻辑，不引框架/构建/运行时依赖，不调模型不耗 token。
- 做法：先在 `client.js` 内补轻量设计系统/状态组件，再按「总览 → 升级/学习候选/记忆/资料库 → 其余页」改造；最后同步 README「界面」段与测试。
- 不做：不新增「启用 A / 应用补丁 / 合并 / 发布」按钮；不把页面数据接进模型；不新增外部数据库/依赖；不自动发版。
- 粗估：约 5.5–7 人日（UI-0 文案纠偏约 0.5 天；UI-1 基础+总览约 1.5 天；UI-2 核心页约 2 天；UI-3 其余页与响应式约 1.5–2 天；UI-4 验收与文档约 0.5–1 天）。

---

## 1. 依据与边界

- 现行约束：
  - 单入口 `client.js` IIFE + 宿主注入 React；不引前端框架、不加运行时依赖、不新增构建链。
  - 页面数据只走既有 HTTP 接口；不进模型上下文、不消耗 token、不调模型（升级页 `overview` 只在进入/手动刷新时 POST）。
  - POST 参数只走 JSON body（`postJson`/`readJsonResponse`；`routes.ts` 对 query 一律 `400 QUERY_NOT_ALLOWED`）；GET 保持 query。
  - **禁止空白/误报空态**（S15 追加要求）：`loading` / `error` / `total=0` / `total>0 但筛选为空` 必须区分；有数据就显示统计 + 历史/回退，不得只剩“没有待审候选”。
  - **无惰性模块**：不把页面、按钮或信息藏成默认关闭/只读占位；升级页 B 开关默认 `false` 是唯一例外，其余自动链路状态照实展示。
  - 隐私：升级页继续保持不返回 `human`、原文、原始工具参数、密钥、绝对 home 路径；其他页面改版不扩大敏感面（诊断页继续只读本地诊断；不新增原始数据 dump）。
  - 安全：所有服务端字符串用 React 文本节点渲染；不用 `dangerouslySetInnerHTML`；长文本截断 + 展开只读。
- 设计依据：HAI Guidelines（CHI 2019，DOI `10.1145/3290605.3300233`：可忽略/可纠正/后果可见）；既有 `docs/plan-s15-frontend-upgrade.md` 的只读/隐私/验收原则；`docs/ui-redesign-layout.md`、`docs/ui-upgrade-plan.md` 作为历史参考（不沿用旧数字）。

---

## 2. 现状盘点（2026-12-29 代码复核）

### 2.1 代码事实

- `client.js`：1,686 行 / 116,815 字节；单个 IIFE，`createNextPanel` 内一个 `Panel` 组件承载全部页面。
- `GROUPS`（`client.js:273-286`）：**10 组 / 14 页**：  
  `注入 injection`、`漫游 roam`、`记忆 memories`、`规则 playbook`、`经验 episodes`、`资料库 inbox`、`学习候选 learning`、`沉淀 sediment`、`人格 persona`、`超级代理 observe`、`升级 upgrade`、`技能 skills`、`诊断 advanced`、`设置 settings`。
- 现有页面数据/接口（`client.js` 实测）：

| 页（key） | 主要接口 | 现有能力 | 现状问题（简） |
|---|---|---|---|
| 注入 `injection` | `/injected`、`/state`、`/episode/state`（3 秒轮询） | 注入带：合计字数/准则条数/稳定段/动态段、库存、看全部 | 不是总览；无 memory/学习/RRSI 摘要；轮询整页重渲染 |
| 漫游 `roam` | `/correction/list`、`/learn/list`、`/success-traces`、`/dreaming`、`/gaps`、`/proactive`、`/events`、`/retrieval/log`、`/pet-window/config/read` | 7 模块群聊 + 群主置顶 + 桌面悬浮窗控件 | 单页塞入大量 feed + 桌宠设置；“观察/群聊”定位混杂 |
| 记忆 `memories` | `/detail`、`/memory/update`、`/memory/delete` | 主从列表、编辑、删除、现行/失效徽章 | 无搜索/筛选；编辑依赖 DOM `getElementById`；无分页 |
| 规则 `playbook` | `/playbook`、`/playbook/act` | 主从列表、助益/有害/停用/恢复/升正/晋升、适用边界 | 无状态/分节筛选与搜索；无待审/弱准则快捷筛选 |
| 经验 `episodes` | `/episode/state` | 主从列表、成功/失败/可信度/生命周期 | 无筛选；信息可读性弱 |
| 资料库 `inbox` | `/sources/list`、`/sources/redistill`、`/sources/delete` | 资料列表、提炼状态、摘要、提炼/删除 | 无搜索/状态筛选；README 写“sha256 链”但页面未显示链校验 |
| 学习候选 `learning` | `/learn/list`、`/learn/accept`、`/learn/reject`（POST JSON） | 全量统计/四筛选/历史回退/待审操作（S15 已修） | 100 条卡片长列表无搜索、无 kind 筛选、无分页；按钮文案/密度可统一 |
| 沉淀 `sediment` | `/sediment/log?limit=50`、`/sediment/verify` | 最近 50 条 + 链校验 | 无事件类型/主题/时间筛选；50 条硬上限未提示 |
| 人格 `persona` | `/persona` | 只读人格渲染、字数/预算、版本 | 仍写“编辑人格在后续步骤接入（写操作需二次确认）”；后端已有 `/persona/create|propose|confirm|reject` 未接 UI |
| 超级代理 `observe` | `/superagent/overview` | 在线/暂停/未连接、运行/排队/上限、派单草稿 | 页脚仍写“沉积 / 人格子页在 R4b-2 细化。”，与独立页面矛盾 |
| 升级 `upgrade` | `/upgrade/overview`（POST JSON）、`/upgrade/rollback`、`/upgrade/source-evolve/toggle` | S15 五区块、只读、回滚二次确认、B 开关 | 单列过长；英文枚举（sufficient/insufficient/ready_for_review/mode=auto 等）与 S_i/δ_i 术语直出；无区块内锚点/筛选 |
| 技能 `skills` | `/skill-index`、`/skill-import`、`/skill-search`、`/skill-fetch`、`/skill-review` | 主从列表、审查/否决/删除、SKILL.md 导入、skills.sh 检索 | 无搜索/审查状态筛选；导入与联网检索堆在页尾长表单 |
| 诊断 `advanced` | 25 个 `/cognition-engine/*` 只读/诊断接口（`client.js` `ADV`） | 左导航 + 通用键值/原始 JSON 查看 | README 写成“22 项分维度诊断（不给总分）”，实际是 25 项通用只读诊断接口浏览器 |
| 设置 `settings` | `/state`、`/snapshots`、`/audit`、`/model`、`/rules/set`、`/consolidate`、`/import`、`/export`、`/snapshot/restore`、`/lock`、`/clear` | 真模型/思考强度/自动反思、记忆规则、快照/导入导出/合并、锁定口令、危险操作 | 分组已有，但按钮样式不统一；导出用 `window.open('/cognition-engine/export')`，上锁后可能丢 `x-cognition-token`；桌面悬浮窗控件在漫游而非设置 |

### 2.2 README「界面」段 vs 实际（过时清单）

`README.md:507-541`（`#界面` 锚点）：

1. 分组名/页名过时：表格写「**诊断**」组；代码 `GROUPS` 组名是「**高级**」、页签 label 才是「诊断」；单成员组名在界面不显示。
2. 诊断描述错误：写「22 项分维度诊断（不给总分）」；实际 `ADV` 是 **25 项**（预算与用量 5、准则诊断 3、记忆诊断 4、学习诊断 3、资料与检索 5、其它 5），是通用只读诊断接口浏览器。
3. 注入页描述不实：写「本轮注入来源、字符预算、命中的准则」；实际注入带显示 合计字数/准则条数/稳定段/动态段/全库库存/快照时间，不显示来源。
4. 记忆页描述过时：写「来源徽章、当前/已取代」；实际徽章是 现行/已失效/已修正/已并入，未显示来源徽章。
5. 资料库描述过度承诺：写「不可变来源账本（sha256 链）」；页面只列来源、块数、提炼状态、摘要、URL、提炼/删除，不显示链校验。
6. 人格页描述与界面不符：写「人格块与字数预算」；页面只读，还写“编辑在后续步骤接入”。
7. 超级代理页遗漏过时文案：`observePage` 仍有「沉积 / 人格子页在 R4b-2 细化。」；README 也未提派单草稿。
8. 版本号式说明陈旧：`技能页（0.16.42+）`、`双编码匹配（0.16.61）`、`资料库自动收录（0.16.37+）` 等；版本沿革应归 CHANGELOG。
9. 缺少真实页数/总览/入口说明；S15 升级页仅一句话带过。
10. 测试没有约束 README 界面描述：`scripts/check-docs.mjs` 只查模块/路由/工具/测试数/链接，界面段写错不会报错。

### 2.3 真实界面问题（从 `client.js` + 真实 GUI 实测归纳）

- 信息架构平铺：14 入口排左 rail；10 组里 8 组只有 1 页（组名不可见），学习候选在“收件”、升级在“观察”、技能独立一组、经验/规则分开。
- 版面浪费与长度失控：只有 5 页用主从两列，其余单列卡片；升级页 5 大区块单列长页；学习候选最多 100 条卡片；漫游 feed 上限 150 条；宽屏留白，窄屏无专门响应式规则（仅 focus-visible / reduced-motion 两条 CSS）。
- 组件不统一：`Btn`/`miniBtn`/`toneBtn`/`danger`/`linkBtn` 并存；大量内联 style；`Empty()` 同时用于 loading/空/错误；错误多靠 toast 4.2 秒消失；刷新只覆盖少数页；无统一 `aria-live`（只有 toast `role=status`）。
- 文案不诚实/技术词外露：`mode=auto`、`sufficient/insufficient`、`ready_for_review`、`candidateId`、`patchHash`、`δ_i`、`ΔS` 直接露出；旧占位文案“R4b-2 细化”“后续步骤接入”留在页面上。
- 交互缺口：记忆/规则/资料库/技能无搜索筛选；编辑记忆用 DOM id 取输入值；导出用 `window.open` 可能丢鉴权头；诊断页 25 个接口平铺在一个下拉导航里。

---

## 3. 设计目标与原则

1. 版本特色第一眼可见：顶栏显示「认知引擎」+ 副标题「双时态记忆 × 受限 RRSI 自演化」；总览用两行说明双时态（何时为真/为何作废）与受限 RRSI（在这份历史与反馈上做候选、留出评估、门控与回滚）的关系；不把 RRSI 说成完整自我改进，不宣称收益。
2. 先看结论再看明细：每页顶部 1–4 个统计/状态块；列表/详情通过展开或主从展示；长解释折叠进“说明”。
3. 一个页面回答一个问题：总览=引擎现在怎么样；记忆=记住了什么；资料/学习=外部输入如何变成知识；规则/技能/经验=行为资产；升级=自动闭环是否在运行、校准是否通过、改了什么、能否回滚；设置=运行时开关与数据管理。
4. 状态诚实：数字带口径/时间；`insufficient`、未校准、B 关闭、无记录都写原因；不编造费用；有数据就显示统计与历史，不误报空态。
5. 一致而不喧闹：只用 DSH 主题语义 token；品牌色只做单一强调；状态同时用文字+色彩；避免堆卡片和渐变。
6. 可操作、可撤销、可追溯：危险动作两步确认（统一 `ConfirmButton`）；失败显示原因并可重试；不把失败当空。

---

## 4. 目标信息架构（推荐：5 组 / 14 页）

保留全部 14 个功能页，将「注入」升级为默认「总览」（原注入带 + 新增摘要；原 `injection` 数据与“看全部”能力不丢）。其余页 key 不变。

| 组 | 页（key） | 职责 | 主要数据 / 操作 |
|---|---|---|---|
| （顶） | **总览** `overview`（替代原 `injection` 默认位置） | 注入带 + 双时态库存 + 学习候选 + RRSI 自动状态/校准摘要；快捷跳转 | `/injected`、`/state`、`/episode/state`、`/learn/list`、`/upgrade/overview`（进入/刷新才 POST）；保留“看全部” |
| **记忆与知识** | 记忆 `memories` | 双时态事实：现行/已取代/归档/主题/时间，编辑删除 | `/detail`、`/memory/update`、`/memory/delete` |
| | 资料库 `inbox` | 外部来源：状态、块数、摘要、主题、URL；提炼/删除 | `/sources/list`、`/sources/redistill`、`/sources/delete` |
| | 学习候选 `learning` | 资料/纠正提炼的候选：统计、四筛选、历史、待审采用/拒绝 | `/learn/list`、`/learn/accept`、`/learn/reject`（POST JSON） |
| **规则与技能** | 规则 `playbook` | 准则本：生效/待审/弱准则/停用；助益/有害/停用/恢复/升正/晋升 | `/playbook`、`/playbook/act` |
| | 技能 `skills` | 技能索引、审查、SKILL.md 导入、skills.sh 检索 | `/skill-index`、`/skill-import`、`/skill-search`、`/skill-fetch`、`/skill-review` |
| | 经验 `episodes` | 跨会话成功/失败经验台账 | `/episode/state` |
| **观察与演化** | 升级 `upgrade` | 受限 RRSI 自动闭环：状态/校准、画像维度、账本、回滚、B 开关、候选包/队列 | `/upgrade/overview`、`/upgrade/rollback`、`/upgrade/source-evolve/toggle` |
| | 人格 `persona` | 人格块、版本、字数/预算；只读（是否加编辑见待确认） | `/persona`（编辑可选：`/persona/propose|confirm|reject`） |
| | 超级代理 `observe` | dsh-superagent 状态/派单草稿 | `/superagent/overview` |
| | 沉淀 `sediment` | 记忆改写/推翻事件 + 链校验 | `/sediment/log?limit=50`、`/sediment/verify` |
| | 漫游 `roam` | 认知引擎群聊 feed（7 模块）+ 群主置顶 | 现有只读接口；不调模型 |
| **系统** | 诊断 `advanced` | 25 项只读诊断接口浏览器 | `/budget` 等 `ADV` 列表 |
| | 设置 `settings` | 真模型/思考强度/自动反思、记忆规则、数据与快照、锁定口令、危险操作；建议吸收桌面悬浮窗控件（见待确认） | `/state`、`/snapshots`、`/audit`、`/model`、`/rules/set`、`/consolidate`、`/import`、`/export`、`/snapshot/restore`、`/lock`、`/clear` |

- 计数：10 组 / 14 页 → **5 组 / 14 页**；默认页“注入”→“总览”；建议有分组就显示小标题。
- 迁移：推荐新 key `overview`；如保守可取 key 不变只改 label + 加入摘要区。

---

## 5. 设计系统（在 `client.js` 内轻量实现）

- 样式：扩展现有 `ensurePluginStyles()` 注入 `<style>`，新增 `.cog-*` 类（hover/active/disabled/focus/响应式/滚动条），保留 `.cog-ui` 作用域与 `prefers-reduced-motion`；减少内联样式。响应式：`<=1100px` 内容收窄；`<=820px` rail 变顶部横向滚动；`<=640px` 主从上下、网格单列；触控高度 ≥28px。
- 组件：`PageHeader`、`SectionCard`/`KeyValue`/`Disclosure`/`StatTile`、`Badge(text,tone)`、`Button(kind)`（primary/secondary/ghost/danger/disabled）、`Toolbar`（搜索/筛选/计数/刷新）、`MasterDetail`、`ConfirmButton`、状态组件 `LoadingBlock`/`ErrorBlock`/`EmptyBlock({kind:'noData'|'filtered'|'unavailable'})`/`NoticeBanner`。所有页面必须明确选状态，禁止 `Empty` 混用。
- 文案/枚举：中文优先；必须保留的英文技术词用“中文（English）”；升级页加“术语说明”折叠块解释 S_i、δ_i、ΔS、A/B；数字口径随值展示。
- 排版：保留字号阶 11/12/13/15/20 与间距阶 4/8/12/16/24；内容最大宽度约 1180px 居中，栅格 `repeat(auto-fit,minmax(220px,1fr))`；长文本折叠可展开。
- 图标：保留轻量内联 SVG；群聊头像 emoji 可保留。

---

## 6. 页面改造清单（按优先级）

### P0
1. **总览 `overview`**（默认页，取代注入页）：注入带（保留快照/`restored`/字数/准则条数/稳定/动态/库存/看全部）+ 4 摘要块（记忆与经验库存；学习候选待审/已采用/已丢弃；RRSI 校准状态/样本数/原因；本轮自动门控/回滚最近一条）+ 近期动态（最近 3 条学习候选、最近 1 条账本/回滚、最近 1 次注入快照）+ 快捷跳转。进入/手动刷新取 overview，不参与 3 秒轮询；三态不误报空。
2. **升级 `upgrade`**：顶部摘要条（画像门、校准、样本数、最近决策/回滚）；页内锚点/标签切换 `状态与校准 │ 画像维度 │ 账本与回滚 │ B 外部维护`；账本 verdict 筛选/搜索目标 id，行内原因/ΔS/S/C/证据截断/快照；回滚仅已接受自动产物且两步确认；B 开关默认关闭 + 警告；候选包/队列/失败报告分块；不出现应用补丁/合并/发布按钮；英文枚举与术语中文前置。
3. **学习候选 `learning`**：顶部全量统计（总数/待审/已采用/已丢弃/事实/准则）+ tabs + 搜索（内容/主题）+ kind 筛选；卡片紧凑（内容 2–3 行 + 展开，锚引文折叠）；默认规则不变（pending>0 看待审；pending=0 且 total>0 默认已采用/历史；筛选为空回退历史并提示）；`total=0` 才真空态；采用/拒绝继续 POST JSON；初始 100 条 + 加载更多（≤300）。
4. **记忆 `memories`**：搜索（内容/主题）、状态筛选（全部/现行/已失效）、主题/主题词下拉（用现有数据 subject/主题字段聚合，不新增后端）、计数；主从列表；行显示摘要+现行/失效/已修正/已并入徽章+主题/时间；详情完整正文、元数据、来源/标签（有则显示，无则不写来源徽章）；编辑改受控表单，不依赖 DOM id；长文展开。
5. **资料库 `inbox`**：状态筛选（全部/已提炼/提炼中/失败/未提炼）+ 搜索；顶部资料数/块数；行显示标题、状态、字数/块数/主题/摘要/URL、操作；文案不口称显示 sha256 链（有校验结果可加只读徽章，否则 README 如实描述）。

### P1
6. **规则 `playbook`**：状态/分节筛选 + 搜索；保留助益/有害/停用/恢复/升正/晋升与适用边界；待审/弱准则优先排序可切换；危险动作两步确认。
7. **技能 `skills`**：审查状态筛选 + 搜索；主从详情；导入 SKILL.md 折叠面板；skills.sh 检索结果独立结果区（搜索中/无结果/错误态）；冲突警告保留；双编码分数解释放提示/折叠。
8. **经验 `episodes`**：结果/可信度/生命周期筛选 + 搜索；长描述截断展开。
9. **设置 `settings`**：分组「真模型」「记忆规则」「数据与快照」「锁定与口令」「危险操作」；统一按钮/确认；修复导出上锁鉴权（带 `x-cognition-token` 的 fetch + 下载）；反思挡位/思考强度语义不变；建议桌面悬浮窗控件移到设置（或保留漫游入口，见待确认）。
10. **诊断 `advanced`**：左导航 6 组 25 项（来自 `ADV`，README 改 25）；搜索按名称/路径过滤；右栏头部显示路径 + 刷新 + 最后刷新时间；键值/原始 JSON 折叠；无数据/错误区分。
11. **历史与辅助页**：
    - `人格 persona`：保留只读渲染与字数/预算；删除过时文案，改“只读（编辑/提案流程如启用需确认）”或按确认接 propose→confirm；
    - `超级代理 observe`：删除“沉积/人格子页在 R4b-2 细化”，保留状态+派单草稿+失败/未连接原因；
    - `沉淀 sediment`：事件类型筛选+链校验状态；50 条上限标注；
    - `漫游 roam`：保留群聊 feed/群主置顶；每条长文折叠；桌宠设置按决定迁移；
    - `注入`（若保留独立页）：只读注入快照说明与看全部。

---

## 7. README「界面」段重写（实施 UI 时同步；本轮 README 页面另见 plan-readme-upgrade）

- 首段写清主从布局+左竖 rail；5 组/14 页；默认总览；主题：双时态记忆 × 受限 RRSI 自演化。
- 新表与 `GROUPS` 一一对应：组/页/解决什么问题/主要数据来源与操作；不写不存在的能力。
- 逐条修正：诊断 25 项通用只读诊断；注入带实际指标；记忆实际徽章；资料库实际显示；人格只读/是否可编辑按实现；超级代理无 R4b-2；升级页只读区块/回滚/B 开关；学习候选统计/历史/不退空态。
- 版本沿革（0.16.42+、0.16.61、0.16.37+）移到 CHANGELOG。
- `npm run check:docs` 可增加 README 界面页数/组数与 `client.js` `GROUPS` 静态一致性校验。

---

## 8. 实施步骤与阶段

| 阶段 | 内容 | 产出/验收 | 粗估 |
|---|---|---|---|
| UI-0 文案纠偏 | 去掉两处过时占位（`observePage` R4b-2、`personaPage` 后续步骤接入）；同步 README 界面段文字（诊断 25、注入/记忆/资料库/人格描述、版本号移 CHANGELOG） | 不改布局；`npm test`/`check:docs`/`node --check client.js` 通过；真实 GUI 文案不自相矛盾 | 0.5 人日 |
| UI-1 基础设施+总览+导航 | 设计令牌/样式类；状态组件/Button/PageHeader/Toolbar；5 组/14 页 IA；`overview` 页并设默认；旧 `injection` 兼容映射 | 14 页都能打开；总览真实数据；loading/error/empty 三态区分；空数据不空白 | 1.5 人日 |
| UI-2 核心页 | 升级/学习候选/记忆/资料库改造 | 每页真实数据渲染+筛选/操作回归；学习候选三态验收；升级页只读/回滚确认/B 开关语义不变 | 2 人日 |
| UI-3 其余页+响应式 | 规则/技能/经验/设置/诊断/人格/超级代理/沉淀/漫游；窄屏 rail 横向滚动/主从堆叠；修复导出鉴权（若确认）；按用户决定迁移桌面悬浮窗/是否加人格提案编辑 | 宽屏/窄屏真实 GUI 检查；所有原按钮可用；无横向溢出；焦点/键盘可达 | 1.5–2 人日 |
| UI-4 验证与文档 | 永久化 `client.js` 渲染检查（替代一次性脚本，建议 `scripts/check-client-ui.mjs` 或测试内新增）；CUA 真实 GUI 点完 14 页/关键操作；README 界面段重写；`check:docs` 防漂移；汇总变更与边界 | `typecheck`、`npm test`（数更新）、`build`、`check:docs`、`e2e:host` 全绿；真实 GUI 点检通过；不自动发版；如发版另行确认并重走六步 | 0.5–1 人日 |

---

## 9. 验收与测试（实施后）

1. 功能不丢：14 页原有指标/列表/操作逐项对照 §2.1；不因美化丢按钮/字段/空态逻辑；默认页可进（`overview`）；旧 key 若改需更新测试/记忆入口。
2. 状态真实：每页四态（loading/401或网络错误/有数据/total=0）逐一验证；`total>0` 不显示空白或误导空态；筛选为空显示统计+回退历史/重置筛选；错误带原因+重试，不把异常显示成空成功。
3. 视觉/响应式：1590×1020 与窄窗口（约 900/640px）真实 GUI 截图或可访问性树核对；rail 不挤压内容、无横向滚动条、主从窄屏堆叠、按钮可点；颜色只用语义 token；对比度/焦点环/`prefers-reduced-motion` 保留。
4. 文案/术语：中文优先；英文枚举用中文（English）或移除；旧占位文案（R4b-2、后续步骤接入）grep 为 0；升级页不出现总分、不出现“启用 A/应用补丁/合并/发布”按钮。
5. 安全/隐私：无 `dangerouslySetInnerHTML`；服务端字符串走文本节点；不新展示 `human` 原文、密钥、原始工具参数、绝对 home 路径；错误不泄露堆栈/路径；导出上锁场景验证（若改）。
6. 不耗 token：页面不新增模型调用；`overview` 只在进入/手动刷新 POST，不随 2–3 秒轮询；`/state`/`/injected`/`/episode/state` 现有轮询频率不变。
7. 自动化：`npm run typecheck`、`npm test`、`npm run build`、`npm run check:docs`、`npm run e2e:host`；新增 `client.js` 沙箱渲染/静态检查（覆盖 14 页导航、总览/升级/学习候选/记忆/资料库关键文本、空态/错误态、JSON body 按钮、禁用按钮），README 测试数同步。
8. 真实入口：CUA 打开 DSH → 认知引擎，逐页点开 14 页与关键操作（切换筛选、展开详情、刷新、危险操作取消，不点真实数据破坏动作）；记录实际结果与未验证边界。
9. 文档：README 界面段与真实 `GROUPS`/页面一致；`check:docs` 通过；发版必须用户另行指令并走 `ctxt-00001` 六步。

---

## 10. 不做的事 / 边界

- 不引入 React 以外前端框架、不引 UI 库/图标库、不加构建链、不加运行时依赖、不引外部数据库。
- 不改后端自动演化逻辑、门控语义、账本/快照/回滚适配器、注入渲染顺序、反思挡位语义。
- 不增加“启用 A / 确认 / 应用补丁 / 合并 / 发布”按钮；不在页面展示/编辑 `human` 块原文或密钥。
- 不新增需要手动触发才工作的“模块/报告/面板”；页面仍是只读+既有可控操作。
- 不自动提交/推送/发版；发版要重新走六步并需用户确认版本号。

---

## 11. 待用户确认（实施前）

1. IA 选择：是否同意推荐 **5 组 / 14 页**（总览、记忆与知识、规则与技能、观察与演化、系统），以及把「注入」升级为默认「总览」页（原注入带保留在总览内）？还是保留独立的「注入」页（6 组 / 15 页，或注入与总览二选一）？
2. 漫游页：保留为独立「群聊」页并归入「观察与演化」，还是收进总览/折叠？桌面悬浮窗控件放「设置」还是继续留「漫游」？
3. 人格页：本次只修文案保持只读，还是接已有 `/persona/propose → confirm/reject`（或 create）做提案/确认编辑？
4. 诊断页：25 项通用只读诊断保留并只做搜索/分组改造（推荐），还是改成“22 项分维度审计”旧版展示？
5. 改造范围/版本：确认是否允许只改 `client.js` + README（优先，不改后端）；若需合并总览接口或改导出鉴权，是否允许少量后端/路由适配？是否同意先实施 UI-0/UI-1 看效果再继续？
6. 验收形态：完成后是否额外提供真实 GUI 截图/可访问性检查结果文件？

---

## 12. 依据 / 引用

- 现状代码：`client.js:273-286`（`GROUPS` 10 组 / 14 页）；各页面定义（`injectionPage` 531、`memoriesPage` 670、`pbPage` 701、`episodesPage` 716、`inboxPage` 739、`settingsPage` 828、`roamPage` 984、`observePage` 1037、`learningPage` 1115、`upgPage` 1243、`sedimentPage` 1378、`personaPage` 1390、`advancedPage` 1467、`skillsPage` 1579；行号以 2026-12-29 `client.js` 为准）；`ADV` 25 项；旧占位文案 1047/1403。
- 现状文档：`README.md:507-541`（界面段）、`README.md:35-39`（规模表）、`docs/plan-s15-frontend-upgrade.md`、`docs/release-0.17.0.md`。
- 历史参考：`docs/ui-redesign-layout.md`、`docs/ui-upgrade-plan.md`（2026-12-05 v3，历史）、`docs/ui-parity-plan.md`，不沿用旧计数。
- 外部依据：HAI Guidelines（CHI 2019，DOI [10.1145/3290605.3300233](https://doi.org/10.1145/3290605.3300233)）——界面可忽略/可纠正/后果可见；仅作设计方向，不是功能收益证据。
- 用户 2026-12-29 决定：这份面板 UI 计划不删，记为升级想法，下次前端升级一起做；本次先做 README 页面（见 `docs/plan-readme-upgrade.md`）。
