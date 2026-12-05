# 认知引擎 UI 升级方案 v2 · 全量重构版（2026-12-05）

> 🔴 **用户 2026-12-05 决定：本次 UI 升级 = 全量重构，不复用原 UI 任何实现。**
> → 旧 `client.js` 的组件/布局/样式**全部作废、推倒重写**；§2 的现状盘点与 §7 的「逐页改造」
>   降级为「历史记录 + token 调研底稿」，不再是执行依据。
> → U1/U1b 的**颜色 token 映射 + 无障碍做法**作为新设计的**基础**保留（这些是通用正确的），
>   但代码会在新结构里重写。

> 定位：这是**设计方案**，不是实施记录。批准后再按 §9 里程碑落地。
> 决策权：用户把「选 skill、做成什么样」都交给我，本文即我的判断，附依据。

---

## 0. 一页纸（结论）

- **设计 skill**：采用 **Anthropic 官方 `frontend-design`** 一套纪律（先出 token 级计划、避开 AI 默认审美、单点 bold 其余克制、无障碍/reduced-motion 底线）。**只选这一个，不堆叠**——依据 sigmaskills 的 design-pack 调研（见 §1）。
- **一句设计目标**：**把「引擎在悄悄做什么」变成看得见的，且让人能一键管。** 现在的面板是「功能都塞进去」，升级后是「**先让你看见这一轮注入了什么**」。
- **招牌动作（唯一 bold 的一项）**：顶部一条**实时注入带（Injection Ribbon）**——按层显示「下一轮要注入的 准则 / 记忆 / 经验」，点了能看/能改/能关。
- **顺带补一个真空**：E0–E4 建好的**经验台账**现在没有任何界面，加「经验」页。
- **硬约束**（这条决定一切实现方式）：`client.js` 单文件、无构建、**不许给 `createDock` 加新 React hooks**（历史上两次白屏）；只走模块级缓存 + `setTick`。

---

## 1. 选了哪个 skill，为什么

**采用 `frontend-design`（anthropics/skills 官方）**，它的核心纪律正是我们要的：

> 先为当前 brief 写 compact 的设计 token 计划，并**对照「AI 集群审美 tell」修订，再写代码**；单点 bold、其余克制；满足响应式 / 键盘焦点 / reduced-motion。

配套它，采纳 Anthropic 那篇官方博客的结论（[Improving frontend design through Skills](https://websitemain.claude.com/blog/improving-frontend-design-through-skills)）：
> 模型无指引时**几乎总落到 Inter 字体、白底紫渐变、极简动效**——这些「安全选择」在训练数据里占主导，AI 生成物一眼可辨。→ **我们的 UI 要主动避开这套默认。**

**为什么不装一堆**（这条是反对自己「贪多」的清醒）：[sigmaskills design-pack 调研](https://github.com/djordje-stojanovic/sigmaskills/blob/955e68e0e484e6b1430a921c248564b8cc05857d/docs/research/design-pack.md) 实测：**超过约 6 个设计 skill 就是「多一个要维护的东西」**，有人叠三个仍做出同一张通用页；结论是「每个 skill 只干一件事：方向→系统→构建→看→修」。我们只需要**一件事**：把已有 token 纪律执行到位 + 一个招牌动作，所以**只取 `frontend-design` 的纪律，不引入它的代码，也不装别的**。

---

## 2. 现状盘点（client.js 实测，4688 行）

| 事实 | 数值 | 对设计意味着 |
|---|---|---|
| 已用主题 token `var(--dsw-…)` | **158 处** | 底座不差，继续走 token，别推倒 |
| 硬编码颜色 `#hex` | 20 处 | 逐个换成 token（尤其深色写死的） |
| 硬编码 `rgba()` | 14 处 | 同上；浮层尤其明显 |
| 字号 | 大量 **11px** | 偏小偏密，升级统一阶梯 |
| 页签 | 6 组 11 个子页签（漫游/记忆/规则/收件/观察/设置） | 信息架构要重排 + 补「经验」 |
| 浮层浮动面板 `widePanel` | 背景 `rgba(28,28,32,0.96)`、边框 `rgba(255,255,255,0.12)` **硬编码深色** | **浅色模式下是错的**，必须修 |
| 经验台账（E0–E4） | **零 UI**，只有 HTTP 路由 | 新增「经验」页 |

**一句话**：底座（token）在，但**浮层是深色写死的、字号太小、经验没界面、没有「看得见引擎在干嘛」的入口**。

---

## 3. 设计原则（5 条）

1. **看得见 > 猜得到**：这个插件的价值是「引擎在偷偷记/学/注入」，那 UI 首要任务是**把它摊开**。不做「设置迷宫」，做一个「一眼看到这轮吃了什么」的仪表。
2. **一个招牌，其余克制**（frontend-design）：只有「注入带」允许抢眼；其他页面统一、安静、密度合适。
3. **一律 token，浅深都测**：颜色只用 `--dsw-*`；不再新增硬编码色。浮层深色写死是反面教材。
4. **能自动的不要让人点，但**——凡是「引擎自己做了决定」的地方（注入了哪几条、为什么淘汰、为什么跳过），**必须留一处可点开看**。这是「少操作」与「可验证」的平衡。
5. **每个列表都有三态**：空 / 载入 / **出错要说清错在哪**（对齐插件「读失败不能当没有」的既有纪律），不是只写一句「空」。

---

## 4. 设计 token

### 4.1 颜色：只用这 14 个（来自 Cordis Theme Inspect，均需浅+深）

| 用途 | token |
|---|---|
| 底/层/浮层 | `--dsw-alias-bg-base` / `bg-layer-1` / `bg-layer-2` / `bg-overlay` |
| 边框 | `--dsw-alias-border-l1` / `border-l2` |
| 文字 | `--dsw-alias-label-primary` / `label-secondary` |
| 品牌/状态 | `--dsw-alias-brand-primary` / `state-success-primary` / `state-warn-primary` / `state-error-primary` / `state-idle-primary` |
| 侧栏底 | `--dsw-specific-sidebar-fill` |

**要改掉的硬编码**（照 §2）：
- `widePanel.background: rgba(28,28,32,0.96)` → `var(--dsw-alias-bg-overlay)`；`border: rgba(255,255,255,0.12)` → `var(--dsw-alias-border-l1)`；`boxShadow` 用一层低透明 `color-mix`/`rgba` 但**深浅都测**。
- 其余 20 个 `#hex` 逐个映射到上表或状态色。

### 4.2 新增尺寸尺度（当前缺失，全是散值）

| 类别 | 取值 | 用途 |
|---|---|---|
| 间距 | `4 / 8 / 12 / 16 / 24` | 统一 padding/gap |
| 圆角 | `6（控件）/ 10（卡片）/ 14（浮层）` | 现有 14 保留 |
| 字号 | `11（元信息）/ 12（正文默认）/ 13（小节标题）/ 15（页标题）/ 20（数字大字）` | 现在满屏 11 太小，正文提到 12 |
| 行高 | `16 / 18 / 20` | 对应 11/12/13 |
| 数字 | `font-variant-numeric: tabular-nums` | 计数/权重不跳动 |

> 所有尺寸写成 `S` 对象里的常量（如 `S.type.sm`），不散落。

---

## 5. 信息架构（分组 → 加「注入」与「经验」）

现状 6 组 11 子页签。升级后（**先合并入口、不动旧内容**，符合既有「分组只合并入口」做法）：

| 组 | 子页签 | 变化 |
|---|---|---|
| **注入**（新，置顶） | `injection`（实时注入带长大后的详情页） | **新增**，招牌 |
| **漫游** | `roam` | 保留 |
| **记忆** | `memories` / `schemas` | 保留，卡片化 + 出处徽章 |
| **规则** | `playbook` | 保留，加「立即升正」入口（E 前置已做后端） |
| **经验**（新） | `episodes` | **新增**：经验台账（verified/生命周期/权重） |
| **收件** | `inbox` / `learning` | 保留 |
| **观察** | `sediment` / `persona` / `superagent` | 保留 |
| **设置** | `settings` | 保留，分组折叠 |

> 「经验」页补的是 E0–E4 的真空白：现在只有 `/episode/state` 路由，人看不见。

---

## 6. 招牌设计：实时注入带（Injection Ribbon）

**这是唯一允许「bold」的一处，也是产品的灵魂。**

位置：侧边栏面板常驻顶部（一格高），以及（Phase U5）对话区 `conversation.input.dock` 放一个极简 chip。

内容（按层，横排小块）：

```
┌──────────────────────────────────────────────────────────┐
│ 本轮注入  准则 6 · 记忆摘要 5 · 经验 2      [看全部] [⏸] │
│  ▎准则 ▎记忆 ▎经验    ← 每层一个可点的色块，宽窄=占比      │
└──────────────────────────────────────────────────────────┘
```

- 数据来自已有路由 `/cognition-engine/injected`（`text / noteText / systemText / ruleCount`）。**零新增后端**。
- 点「看全部」→ 展开详情：把 `noteText`（动态段）和 `systemText`（稳定段）**分开显示**——让用户亲眼看到「稳定段每轮不变（省 cache）、动态段每轮变」这个看不见的设计。
- `[⏸]` 一键暂停注入（对应配置开关），`[看全部]` 就是我上面说的「凡引擎自己决定处留一处可点开看」。
- 视觉：三色来自 `brand-primary`（准则）+ `state-success`（记忆）+ `state-warn`（经验）；宽度按条数比例；**其余页面一律安静**，衬托它。

**为什么是它**：这是唯一「别家没有、只有我们有」的一点——把 injection 这件抽象事做成可读的仪表。避开 §1 说的「通用 AI 审美」。

---

## 7. 逐页改造（要点，不铺细节）

- **注入页**：Ribbon 全宽版 + 三块分区（准则/记忆/经验），每条可跳转到对应条目；底部两个开关（总注入、经验注入）。
- **记忆页**：列表→卡片。每卡：内容、主题、**出处徽章**（verified/仅参考/无锚）、时间、`[查/改/归档]`。顶部搜索框（走已有 recall）。
- **规则页**：卡片 + `helpful/harmful` 细条 + 状态点（active/pending/tentative）；tentative 的显示「立即升正」（后端已做）。
- **经验页（新）**：卡片显示 `问题 / 结果(success·fail) / 可信度(verified·reported·inferred) / 生命周期(active·stale·pruned) / 权重`；已验证绿点、失败灰条、被剪枝淡化折叠。空态说明「还没攒到经验——多正常用、该确认时确认」。
- **收件 / 观察 / 设置**：沿用现有结构，套新 token 与三态；设置页分组折叠（视觉/注入/学习/桌宠）。

---

## 8. 状态 / 空态 / 错误态 / 无障碍 / 动效

- **三态**：每个列表 = 空（说什么都没有 + 下一步做什么）/ 载入（骨架灰条，不用转圈抖动）/ 错（写明「读 X 失败：<原因>」，可重试）。
- **无障碍**：交互元素 `tabIndex` 可达、`aria-label`；焦点环用 `brand-primary`；对比度 ≥ 4.5:1（深浅都测）。
- **reduced-motion**：`@media (prefers-reduced-motion: reduce)` 下关掉 Ribbon 的宽度过渡。
- **动效**：只用于 Ribbon 数值变化（120ms ease）与页签切换（160ms）；不做花哨进入动画（也是避开 AI 默认审美）。

---

## 9. 约束（核对原有结构）+ 里程碑

### 9.1 硬约束（不遵守就白屏/崩）
- `client.js` **单文件、无构建**：只用 `h()` 函数式调用，纯 JS，不引 JSX/第三方 UI 库（插件零依赖）。
- **不给 `createDock` 加新 React hooks**——历史两次白屏根因。数据用**模块级缓存 + `ensureXxxPoll()` + `setTick`**（现有 `CHAT_CACHE`/`DESK_CFG_CACHE` 就是范例）。
- 两套外壳共用同一套组件：浮动 `widePanel`（现在深色写死，要修）+ 侧边栏 `sidebar.panellist`。
- 改完必须 **DSH 重启 + Ctrl+Shift+R** 才见效；`CLIENT_BUILD` 要更新便于确认加载。
- 新增入口（Phase U5 的对话 chip）走 slot `conversation.input.dock` / `conversation.chat.turnTail`（已确认存在），不硬改 shell。

### 9.2 里程碑

| 阶段 | 内容 | 验收 | 估时 |
|---|---|---|---|
| **U1** | Token 收口：20 hex + 14 rgba → 全 token；修浮层深色写死；建尺寸尺度常量 | 浅+深两色截图一致、无硬编码色残留 | 0.5d |
| **U2** | 注入带 Ribbon + 注入页（读 `/injected`，零后端） | 面板顶部常驻、点击展开、能暂停 | 1d |
| **U3** | 经验页（读 `/episode/state` + `/episode/add` 已有路由） | 列出 verified/stale/pruned，空态正确 | 0.75d |
| **U4** | 记忆/规则卡片化 + 三态 + 无障碍 + reduced-motion | 每页三态齐、键盘可操作 | 1d |
| **U5** | 对话区 chip（slot `input.dock`）+ 点开联动面板 | chip 显示「注入 N 条」，点开面板对应页 | 0.75d |

合计 ~4 天。每步独立可验收、可回退（都是纯前端，不碰数据）。

---

## 10. 诚实边界

1. **没有设计评审/用户测试**：这是按 frontend-design 纪律 + 现有 token 自拟的方案，**好不好看要你看了才算数**。
2. **只做加法不改信息**：信息架构「先合并入口、不动旧内容」，我不删你现有页签，只加「注入/经验」。
3. **浅色模式现状是坏的**（浮层深色写死）——我在 U1 修，但**修完要你自己在浅色主题下看一眼**，我只能出方案不能替你「觉得好看」。
4. **招牌注入带依赖 `/injected` 路由**，它现在返回 `systemText/noteText`——我核对过字段，但**页面实测要等实现后**。
5. 不引入任何 UI 组件库/图标库（守零依赖）；图标沿用现有内联 SVG 或文字符号。

---

## 11. skill 合规清单（frontend-design，每阶段必勾）

> 用户 2026-12-05 要求：之后升级**严格按此 skill 进行**。每阶段结束对照本表，没勾的不算完成。

| 规矩 | 做法 | 状态 |
|---|---|---|
| 先出 token 计划再写码 | §4 token/尺度表先于代码 | ✅ |
| 避开 AI 默认审美 tell | 实测 gradient=0 / animation=0 / fontFamily=inherit（不硬设 Inter） | ✅ 现状 |
| 单点 bold 其余克制 | bold=注入带（U2）；其余克制 | ◐ 待 U2 |
| 键盘焦点 | 注入 `:focus-visible` 焦点环（`.cog-ui` 作用域） | ✅ U1b |
| prefers-reduced-motion | 注入 `@media` 关过渡/动画 | ✅ U1b |
| 可访问/对比度达标 | WCAG 4.5:1；**实测受阻塞**（7401 需鉴权 URL） | ❌ 待测 |
| typography | S 核心 11→12；散落 74 处待 U4 | ◐ |
| 不堆 skill / 零依赖 | 只取一个 skill，不引 UI 库 | ✅ |

**对比度自检（拿到鉴权 URL 后在页面 console 跑）**：
```js
const g=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const rgb=s=>{const m=s.match(/[\d.]+/g);return m?m.slice(0,3).map(Number):null};
const L=c=>{const [r,gg,b]=c.map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*gg+.0722*b};
const cr=(a,b)=>{const x=L(rgb(g(a))),y=L(rgb(g(b)));const [h,l]=x>y?[x,y]:[y,x];return ((h+.05)/(l+.05)).toFixed(2)};
['label-primary','label-secondary','state-error-primary','state-success-primary','state-warn-primary','brand-primary']
 .forEach(f=>console.log(f, cr('--dsw-alias-'+f,'--dsw-alias-bg-base')));
```

---

## 12. 全量重构架构（2026-12-05 决定，执行以本节为准）

### 12.1 不变的宿主约束（不重写这些，只是必须适配）
- `client.js` 仍是插件的浏览器入口，由 DSH 加载；**无构建、React + `h`**（宿主提供），零第三方 UI 依赖。
- 数据来源走已有 HTTP 路由（`/cognition-engine/*`）与 slot 挂载点；主题 token 仍用 `--dsw-*`。
- 改完仍要 **DSH 重启 + 刷新**。

### 12.2 新版结构（从零，分层）
```
tokens      设计 token 层（颜色别名 / 字号 TY / 间距 SP / 圆角 RD / 阴影）
primitives  原子组件：Btn / Card / Badge / Tag / Empty / Skeleton / Toast / Field
shell       布局壳：Nav（分组导航）+ Panel（内容区）+ 注入带（Ribbon，招牌）
pages       每页只组合 primitives，不写裸 style
store       模块级数据缓存 + 订阅刷新（规避宿主 hook 陷阱）
```

### 12.3 设计方向（frontend-design）
- **一个招牌**：顶部**实时注入带**（准则/记忆/经验 三层，可点开看稳定段 vs 动态段）。
- **其余克制**：统一卡片密度、统一三态（空/载入/错）、统一焦点环。
- **明确避开 AI 默认审美**：不用 Inter/Roboto 硬设、不用紫渐变、不做无意义入场动画。
- **可访问为底线**：`:focus-visible`、`prefers-reduced-motion`、aria、语义 token 对（继承宿主对比度保证）。

### 12.4 落地顺序（每步可独立验收 + 截图）
| 步 | 交付 | 验收 |
|---|---|---|
| R1 | tokens + primitives + shell 骨架（空壳可跑，浅/深截图） | 渲染不崩、浅深一致 |
| R2 | 注入带（招牌）+ 注入页 | 读 /injected，展开正常 |
| R3 | 记忆 / 规则 / 经验 三页（卡片化+三态） | 数据真显、空态对 |
| R4 | 收件 / 观察 / 设置 + 无障碍扫尾 + 对比度实测 | 键盘可达、对比度达标 |

> 旧 §9.2 的 U1–U5 里程碑作废，以本表 R1–R4 为准。

---

## 13. 实测 token 与对比度约束（WCAG，2026-12-05 从 DSH 主题实测）

**方法**：从 `app.asar` 提取 `--dsw-alias-*` → `--dsw-static-*` → 真实 hex，按 WCAG 相对亮度算对比度（不是"引标准"，是"算出来的"）。

| 组合 | 浅色 | 深色 | 判定 |
|---|---|---|---|
| label-primary / bg-base | 18.90 | 17.45 | ✅ |
| label-secondary / bg-base | 5.80 | 12.11 | ✅ |
| brand-primary / bg-base | 18.90 | 17.45 | ✅（brand=中性黑白单色阶） |
| state-error / bg-base | 4.50 | 5.55 | ⚠️ 浅色临界 |
| state-success / bg-base | **2.28** | 同值（无深色变体） | ❌ |
| state-warn / bg-base | **2.15** | 同值 | ❌ |

**硬性用法规则（写进 tokens 层，违反即 bug）**：
1. **文字色只用** `label-primary` / `label-secondary`。
2. **绿 #22c55e、黄 #f59e0b 单值、对比 2.15–2.28 → 只能做填充/图标/徽章底**，上面压 label 深字或配深底；**禁止当小文字色**（旧 U1 把 #3fb950/#d29922 当文字是错的）。
3. **红 #ec1313/#f25a5a**：浅色正好 4.50 临界 → 只用于大字或图标/浅底 badge。
4. **on-brand 文字色 = `bg-base`**（brand 是近黑/近白；深色主题 brand 变近白，白字会看不见）。**旧 `ONBRAND='#fff'` 作废**——深色主题会白压白。
5. 状态色单值（success/warn）在双主题都用"**填充块 + label 文字**"形态，不做文字色反转。

---

## 14. 参考项目与原则（只借 approach；零依赖，不引代码）

| 参考 | 借什么 | 落到哪 |
|---|---|---|
| [GitHub Primer](https://github.com/knowsky404/subman/blob/7742e2c723a4d5bdd64ce1899ce0362e683420d7/DESIGN.md) | 高密度不压垮（Productive Complexity）、a11y-first 严格对比、**系统字体**、primitives 分层 | 整体密度与 token 分层（我们原配色本就 Primer 味：#3fb950/#d29922/#f85149） |
| Radix Colors | 语义别名 accent/success/warning/error | 用现成 `--dsw-alias-*` 语义别名 |
| Linear（App） | 紧凑列表 + 键盘优先 + 克制动效 | 列表页密度/焦点 |
| [Shneiderman VISM](https://hci.stanford.edu/courses/cs547/abstracts/97-98/980220-shneiderman.html) | **Overview first, zoom & filter, details-on-demand** | **注入带=overview，点开=details** |
| [Pousman & Stasko 环境信息系统](https://dlnext.acm.org/doi/epdf/10.1145/1133265.1133277) | ambient display：不打扰但可感知 | 注入带常驻、低干扰 |
| Weiser 平静技术 | 中心/边缘注意力切换 | 注入带在 periphery，异常才拉回 center |
| Tufte（data-ink / small multiples / 去 chartjunk） | 数据墨水比、按层宽窄=占比、无多余装饰 | 注入带做比例条，不加阴影/3D |

---

## 15. 信息架构 ↔ 插件挂载点（结合现有结构）

| 页 | 数据来源（**现有路由，零新增后端**） | 挂载 |
|---|---|---|
| 注入带（招牌） | `/cognition-engine/injected`（text/noteText/systemText/ruleCount） | 侧栏面板顶部常驻；（R4）`conversation.input.dock` chip |
| 注入页 | 同上（分开显示稳定段/动态段） | 面板 tab |
| 记忆 | `/cognition-engine/detail` | 面板 tab |
| 规则 | `/cognition-engine/playbook/*`（含 promote-all） | 面板 tab |
| 经验 | `/cognition-engine/episode/state` + `/add` | 面板 tab |
| 收件 / 观察 / 设置 | 各自现有路由 | 面板 tab |

> 挂载沿用旧法：注册一个 `sidebar.panellist` 面板 + 内部 tab（R4 再评估往 `conversation.input.dock` 放常驻 chip）。**不 patch 宿主 slot 结构**。

> **状态**：方案已按"全量重构 + 实测约束 + 参考原则"完善。R1 可开工。

