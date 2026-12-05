# 认知引擎 UI 功能对齐计划（parity plan）v1 · 2026-12-05

> 背景：全量重构已把新版做成「主路径可用」，但**对比旧版是半成品**——设置页大量按钮、4 个子页签、对话区（认知会话）全缺。
> 本计划目标：**逐项对齐旧版功能**，每项截图验收，齐了才撤旧面板。
> 纪律：**不喊"完成"**；任何"可撤旧/可发版"结论必须先列 ctxt-00001 六项检查状态。

---

## 1. 旧版功能全景（从 client.js 代码枚举，非记忆）

### 1.1 页签（旧 GROUPS + 隐藏）
| 组 | 子页签 | 我新版状态 |
|---|---|---|
| 漫游 | roam | ✅ 有（并加了 Enter 发送） |
| 记忆 | memories / **schemas** | memories ✅；**schemas 缺** |
| 规则 | playbook（列表 + flags + 升正/停用/恢复/晋升） | 列表 ✅；**flags/停用/恢复/晋升缺** |
| 收件 | inbox / **learning** | inbox ✅（提炼/删）；**learning 缺** |
| 观察 | **sediment / persona** / superagent | 仅 superagent 状态壳；**sediment/persona 缺** |
| 设置 | settings | **严重不全（见 1.2）** |
| （隐藏） | summary（计数总览） | 未做 |
| （新版增） | injection / episodes | 新版自有，保留 |

### 1.2 设置页：旧版有的（我新版只有「模型三档 + 清空」）
- 快照：恢复最近快照、查看审计 `/snapshots`、`/snapshot/restore`、`/audit`
- 记忆四规则开关：transient / sensitive / injection / authority → `/rules/set?<flag>=`
- 数据：清空记忆/全部 `/clear`、合并 `/consolidate`、导出 `/export`、导入 `/import?payload=`
- 真模型：三档 `/model?mode=`、autoReflect `/model?autoReflect=`、effort 强度 `/model?effort=`、provider/model 显示
- 锁定：`/lock?enabled=` + 口令 token（存 localStorage，请求带 `x-cognition-token`）

### 1.3 对话区（认知会话）—— 旧版曾有、后被删
- 旧版「输入框上方横条」（66%宽×60vh 浮层），代码注释明确「已移除」。`package.json` 仍 `inject:["@deepseek-ai/dsh-client-ui-conversation"]`。
- → 需要**重新以「轻量条」形式**回到对话区（不是当年那块笨重浮层）。

---

## 2. 目标形态 & 参考

### 2.1 对话区（认知会话）—— 决定：**A 方案（对话内轻条）**
- 挂载点：`conversation.input.dock`（输入框上方一条细条；Cordis Inspect 已确认存在）或 `conversation.chat.turnTail`。
- 内容：`本轮注入 · 准则 N · 合计 X 字` + 一个「看」按钮 → 打开侧栏面板「注入」页。
- 克制：单行、~24px 高、默认低对比，hover 才明显；绝不重演当年 66%×60vh 浮层挡视线。
- 参考：Shneiderman「overview→details」（条是 overview，点开是 details）；旧版教训（浮层挡视线）。

### 2.2 设置页重做：分组
- 复用旧版所有按钮 + 旧路由；按组分区：真模型 / 记忆规则 / 数据与快照 / 锁定与口令。
- 参考：GitHub Primer「Settings organization」（分组 + 明确标签 + 危险操作独立）；破坏性操作二次确认。
- 保留/精简：默认**全保留**（锁定+口令、persona、learning 都保留）；若你确认可砍再砍。

### 2.3 四个子页签
| 子页签 | 路由 | 形态 |
|---|---|---|
| schemas | `/detail`（schemas 数组） | 卡片列表（同记忆卡片风格） |
| learning | `/learn/list?status=pending`、`/autolearn/status`、`/learn/accept|reject` | 候选卡 + 采纳/拒绝 |
| sediment | `/sediment/log?limit=50`、`/sediment/verify` | 事件时间线 |
| persona | `/persona`、`/persona/*` | 预览 + 待审提案确认（写操作） |

---

## 3. 里程碑（每步截图验收，逐项勾）

> 每步都：node --check → 部署 → 用户刷新截图 → 勾选。**不勾不算完。**

| 步 | 内容 | 验收 |
|---|---|---|
| **P1 设置页补全** | 真模型(autoReflect/effort) + 记忆四规则 + 数据(合并/导出/导入) + 快照恢复/审计 + 锁定/口令 | 每个按钮点了有反应/正确 POST |
| **P2 子页签 schemas + learning** | 记忆→schemas；收件→learning（列表+采纳/拒绝） | 数据显、可采纳 |
| **P3 观察 sediment + persona** | 沉积时间线；人格预览+提案确认 | 数据显、确认可用 |
| **P4 规则 flags + 停用/恢复/晋升** | helpful/harmful 标记、retire/restore、晋升 | 状态真变 |
| **P5 对话区「认知会话」轻条** | `conversation.input.dock` 单行注入条 + 点开注入页 | 对话页出现、点开联动 |
| **P6 撤旧面板** | 删旧 `main`/`panellist` 注册，新面板改名「认知引擎」 | 侧栏只剩一个 |

---

## 4. 现状诚实表（本计划起点）

| 项 | 状态 |
|---|---|
| 漫游/记忆(读改删)/注入/经验/收件(提炼删)/设置(模型三档+清空) | ✅ 有（已截图验过） |
| 设置页其余 ~12 个按钮 | ❌ 缺（P1） |
| schemas / learning / sediment / persona | ❌ 缺（P2/P3） |
| 规则 flags / 停用恢复晋升 | ❌ 缺（P4） |
| 对话区认知会话 | ❌ 缺（P5） |
| 撤旧面板 | ⏸ 未做（P6，需你点头） |

---

## 5. 发布纪律（ctxt-00001，不得跳）

任何"全部完成/可撤旧/可发版"结论前，必须依次给出：
① 卸载验证 ② 兼容性检查 ③ 代码优化 ④ README 覆盖检查 ⑤ 一键安装验证 ⑥ registry 发布（`--registry=https://registry.npmjs.org`）。
**本计划各步都是本地部署（`deploy.mjs`）验证，未做 npm 发布那六项。** 若要发版，另行按六步执行。
