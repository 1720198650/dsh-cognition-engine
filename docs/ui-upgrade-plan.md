# 认知引擎 UI 升级计划 v3（重设计·重排版·功能对齐）· 2026-12-05

> 用户要求：完全遵守 skill、参照优秀项目/论文、**参照插件现有完整结构**，重新设计+重新排版，出升级计划。
> 本文件是**总计划**，取代/汇总前两版（`ui-parity-plan.md` 功能对齐、`ui-redesign-layout.md` 排版草案）。
> 纪律：不喊"完成"；"可撤旧/可发版"前必须列 ctxt-00001 六项检查。

---

## 0. 一页纸

- **结构事实**：服务端注册 **98 条 `/cognition-engine/*` 路由**；客户端只有 2 个挂载（侧栏 main 面板 + 图标）。旧面板用了其中约 40 条，**大量高级能力（影子准则/检索评测/预算/用量/做梦/缺口/逐字/风格/立场/CPE…）根本没有 UI**。
- **排版问题**：面板铺满全宽，内容挤左半单列，右侧空白。
- **新设计**：**左竖 rail 导航 + 右内容（dashboard / 主从两列 / 设置分组双列 / 对话轻条）**，响应式三档。
- **范围决策**：核心页必做；高级能力收进「**高级**」折叠区（按需，不铺满）；纯内部路由不做 UI。
- **不动**：服务端路由、注入引擎、存储——只重做客户端展示层。

---

## 1. 插件完整结构盘点

### 1.1 服务端路由（98 条，按域分组；● 核心UI ◐ 高级UI ○ 内部）

**A. 状态/注入/预算（仪表盘+注入页）**
● /state ● /injected ● /injection/recent ● /injection/reconcile ● /events ● /session-watch ● /cross-event/state ● /settings/inject-mode ● /rules
◐ /budget /budget/pause /budget/resume /budget/signals /usage /usage/budget /cache/stats

**B. 记忆（记忆页 + 主从详情）**
● /state(memories) ● /detail(客户端) ◐ /memory/orphans /memory/repair /memory/source /verbatim/get /verbatim/stats /recall/by-time /repeat-patterns /gaps ◐ /topics /topics/add|archive|assign
（写：/memory/update /memory/delete /memory/supersede — 客户端已用）

**C. 规则/准则（规则页）**
● /playbook ● /playbook/probe(写) ◐ /rules /success-traces ◐ /shadow /shadow/add|promote|reject|record|sweep（影子准则） ◐ /correction/list|check（自我纠正）

**D. 经验/学习（经验页 + 收件·学习）**
● /episode/state ● /learn/list /learn/check(写) ● /autolearn/status ◐ /autorevise/list /research/list ◐ /proactive /proactive/adopt|dismiss|phase|rule|rule/remove|scan

**E. 收件/资料库（收件页）**
● /sources/list /sources/search ● /inbox/list /inbox/views ● /fetch/whitelist ◐ /sources/notes /sources/verify /wiki /wiki/list ○ /sources/redistill|delete（客户端已用）

**F. 观察/自检/高级（观察页）**
● /sediment/log /sediment/verify ◐ /sediment/perspective /sediment/selfcheck ● /persona ● /superagent/overview /superagent/tickets ◐ /tickets /tickets/stage|update ◐ /cpe + /cpe/baseline|check|thresholds|freeze|unfreeze ◐ /style /style/baseline ◐ /retrieval + /retrieval/candidates|case|case/remove|evaluate|log ◐ /dreaming /dreaming/run ◐ /audit/dimensions ◐ /capability-boundaries

**G. 设置/运维（设置页）**
● /model(客户端) /lock(客户端) /clear(客户端) /consolidate(客户端) /export /import(客户端) ● /snapshots ◐ /snapshot/restore /backup/list ○ /register /register/label /agents-sync ○ /voice/list /stance/list /electron-probe /vision-probe

**H. 桌宠**
● /pet-chat /pet-chat/send(客户端) ● /pet-window/config

> 统计：● 核心 ≈ 30 条（做进主页面）；◐ 高级 ≈ 35 条（收进「高级」折叠/诊断）；○ 内部/运维 ≈ 其余（不做 UI 或仅按钮触发）。

### 1.2 客户端可挂载 slot（Cordis Inspect 确认存在）
- `main`（keyed，侧栏面板主体）、`sidebar.panellist`（侧栏图标）
- 对话区：`conversation.input.dock`、`conversation.chat.turnTail`、`conversation.session.header.actions`、`conversation.header.leading`
- 其它：`settings.section`、`shell.overlay`

### 1.3 现状（诚实）
- 新版做了：注入 / 漫游 / 记忆(读改删) / 经验 / 收件(读+提炼删) / 观察(仅 superagent 壳) / 设置(仅模型三档+清空) / 列表单列。
- 缺：设置 ~12 按钮、schemas / learning / sediment / persona、规则 flags+停用恢复晋升、**对话区认知会话**、以及 1.1 里大量 ◐ 高级能力。

---

## 2. 重排版设计（frontend-design 纪律）

### 2.1 骨架：左竖 rail + 右内容
```
┌──────────────────────────────────────────────────────────┐
│ 认知引擎                                     R4·build      │
├─────────┬────────────────────────────────────────────────┤
│●注入    │  <内容区：dashboard / 主从 / 网格>              │
│ 漫游    │                                                │
│ 记忆    │                                                │
│ 规则    │                                                │
│ 经验    │                                                │
│ 收件    │                                                │
│ 观察    │                                                │
│ 高级    │  ← 高级能力折叠入口（◐ 路由收这）               │
│ 设置    │                                                │
└─────────┴────────────────────────────────────────────────┘
 rail≈140px；选中项左侧 3px 品牌竖条 + 略亮底；图标用内联 SVG
```

### 2.2 各页版式
- **注入(dashboard)**：顶部 4 格 stat（合计字数/准则/稳定段/动态段）+ 单一占比条 + 「看全部」→稳定/动态两段（Shneiderman overview→details）；下方 3 列卡片网格放「最近注入 injection/recent」。
- **记忆/规则/经验/收件**：**主从两列**（左列表 40% 可滚 + 搜索，右详情 60% 放内容/徽章/编辑删除）。
- **观察**：标签卡网格（superagent 状态 / sediment 时间线 / persona 预览）+「高级」里挂 cpe/style/retrieval 等只读诊断。
- **设置**：分组双列（真模型 / 记忆规则 / 数据与快照 / 锁定口令 / 危险红区）。
- **漫游**：整列 chat（消息滚动框 + 输入常驻 + Enter）。
- **对话区认知会话**：`conversation.input.dock` 单行轻条 `本轮注入·准则N·X字 ▸看`（~24px，低对比）。

### 2.3 响应式（skill 底线）
- ≥900：rail + 主从/网格；600–900：rail 窄图标 + 单列；<600：rail 变顶部横滚标签 + 主从叠单列。焦点环/reduced-motion/aria 沿用。

---

## 3. 页面 ↔ 能力映射（确保不漏）

| 页 | 主路由（●） | 高级折叠（◐） |
|---|---|---|
| 注入 | state/injected/injection.recent/settings.inject-mode | budget/usage/cache |
| 记忆 | detail/memory.update.delete | orphans/repair/verbatim/recall.by-time/gaps/topics/schemas |
| 规则 | playbook/playbook.probe | rules/success-traces/shadow/correction |
| 经验 | episode.state | learn/autolearn/autorevise/research/proactive |
| 收件 | sources.list/search/inbox.list/views/fetch.whitelist | sources.notes/verify/wiki |
| 观察 | sediment.log/verify/persona/superagent | cpe/style/retrieval/dreaming/audit.dimensions/capability-boundaries |
| 设置 | model/lock/clear/consolidate/export/import/snapshots | backup.list/register |
| 漫游 | pet-chat | pet-window.config |

---

## 4. 参考（项目 + 论文/原则）

- **项目**：Linear/Notion（rail+主从+密集列表）、GitHub Primer（密度/分组/危险操作/状态标签）、Radix Colors（语义别名）。
- **原则/论文**：Shneiderman《The Eyes Have It》Visual Information-Seeking Mantra（Overview first→zoom/filter→details-on-demand，直接决定 dashboard→详情）；Pousman & Stasko《A Taxonomy of Ambient Information Systems》（对话区轻条=ambient 不打扰）；Tufte（data-ink/去 chartjunk）；Weiser 平静技术（对话轻条在边缘）。
- **skill**：frontend-design（token-first、避开 AI 默认审美、单点 bold 其余克制、a11y 底线）。前两版文档 `ui-parity-plan.md`、`ui-redesign-layout.md` 的细化保留。

---

## 5. 里程碑（合并「重排 + 补全」，每步 node --check→部署→截图→勾）

| 步 | 内容 | 验收 |
|---|---|---|
| **L1** | 骨架重排：左 rail + 内容区 + 注入 dashboard（接已完成 8 页） | 排版不再左半空白、浅深都对 |
| **L2** | 列表主从：记忆/规则/经验/收件 | 左列表右详情、编辑删除在详情 |
| **L3** | 设置分组双列 + 补全 ~12 按钮（真模型 autoReflect/effort、四规则、合并导出导入、快照/审计、锁定口令） | 每按钮有效 |
| **L4** | 子页签 schemas / learning / sediment / persona | 数据显、可操作 |
| **L5** | 规则 flags + 停用/恢复/晋升 | 状态真变 |
| **L6** | 对话区认知会话轻条（conversation.input.dock） | 对话页出现并联动 |
| **L7** | 「高级」折叠区挂 ◐ 只读诊断 | 路由能读 |
| **L8** | 撤旧面板（需用户点头） | 侧栏只剩一个 |

---

## 6. 诚实边界 + 发布纪律

- 重排动整个面板骨架，风险 > 加按钮；每步你截图验收。
- 98 条路由中 ◐ 高级的 35 条**这轮只做只读挂载**，不做复杂写交互（避免又铺一堆按钮）。
- 发布六步（卸载验证/兼容性/代码优化/README/一键安装/registry）**均未做**；撤旧或发版前逐项列状态，绝不空喊"完成"。
