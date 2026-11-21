# 人格包方案：容器 + 归属 + 偏移（2026-11-21）

> 用户三个想法：① 做成人格包 ② 把准则归到人格下面 ③ 工作之后通过现象学人格偏移。
> 已查支撑，结论：**①②有成熟项目支撑，可以做；③我们已判弱支撑并默认关，不建议借这次复活。**

---

## 一、支撑清单

### 人格包 / 人格切换（成熟项目）

| 项目 | 做法 | 能借鉴什么 |
|---|---|---|
| **Flowly Multi-Persona Workflow** | 一个 slash command 在 work / personal / coaching 之间切，**同一个 agent、不同 system prompt** | 切换是"换一段 prompt"，不是换模型 |
| **Letta multi-persona switching** | agent 在不同人格配置间切换 | 人格配置是对象，可命名、可切换 |
| **OpenClaw Multi-Channel Persona Routing** | 按频道零代码路由人格（md 文件规则） | 路由可以声明式（按场景/频道） |

### 准则归属人格（关键论点）

**Agentic Control Plane 原文**：

> **A persona is a named policy.**

「人格是一个被命名的策略」——这句话直接支撑「准则归到人格下面」：
准则不是独立的东西，是**这个人格的一部分策略**。

### 人格级边界

**Persona-Level Guardrails**：人格级护栏——边界属于人格，不是全局。

### 现象学偏移（我们自己的研究）

`docs/upgrade-plan-persona-phenomenology.md` 里核实过的材料：
- **ARPM**（[arXiv:2605.14802](https://arxiv.org/abs/2605.14802)）《A Heterogeneous Temporal Memory Governance Framework for Long-Term LLM Persona Consistency》
- Project Sue（Zenodo 22022948）、Melissa（Zenodo 18333447）、Temporal Skew（PhilPapers）、Robodiment（PhilPapers）

**但**：`audit-evidence.md` 已经把我们的四维（retention/caution/openness/attachment）判为**弱支撑**，
且 0.14.0 已**默认关闭**。观察期到 11-25 大概率不达标。

---

## 二、方案：三层统一成一个容器

```
人格包 Persona Pack
├─ 人格文本（身份 / 不变 / 硬边界）   ← 用户注入，不动
├─ 准则集（这个包做事的方式）         ← 归到包下
├─ 立场（这个包的目标与判据）         ← 归到包下
├─ 语感（这个包说话的方式）           ← 归到包下
└─ 四维偏置（这个包随经历漂移的方向） ← 暂不启用
```

### 数据结构

```ts
interface PersonaPack {
  id: string;            // 'work' | 'chat' | 'project-a'
  name: string;
  personaFile: string;   // 该包的人格文本
  createdAt: number;
}

// 各库加一个字段
playbook[].packIds: string[];   // 一条准则可属于多个包
stance[].packIds: string[];
voice[].packIds: string[];
```

**用数组而不是单值**：一条准则（"发版前跑真实入口"）应该同时属于所有干活的包，
不该为每个包复制一份。这是**避免"跨人格经验不共享"**的关键设计。

### 注入规则

```
当前激活包 = 'work'
注入 = 人格文本('work') + 准则(packIds 含 'work') + 立场(含 'work') + 语感(含 'work')
```

**没打包的条目 → 属于「全局」，所有包都注入**（向后兼容：现有内容不用迁移）。

### 切换

```
POST /persona/switch?pack=chat
```

切换后下一条注入就生效（`render()` 每次重读，不用重启）。

---

## 三、三个必须提前想清楚的问题

### 问题 1：准则归包后，跨人格的经验会不会丢？

**会，如果按单值 packId 设计。**

例子：在 'work' 包里学到「改完要真跑一遍」，切到 'chat' 包后这条不注入，
结果在聊天里又犯同样的错。

**解法**：`packIds: string[]` + 全局兜底。
- 通用准则（不打包）= 全局，所有包注入；
- 专用准则（只属 'work'）= 只在 work 用。

**判据**：这条准则涉及具体项目的约定吗？
- 是 → 打给那个包
- 否（是"怎么做事"的通用原则）→ 全局

### 问题 2：四维偏移是包内还是全局？

**建议：全局 + 包内微调。**

| 方案 | 后果 |
|---|---|
| 四维包内独立 | 每个包各长各的，**数据分裂**，样本更少，更难验证 |
| 四维全局共享 | 所有包共享成长，**但工作习惯会渗进闲聊人格** |
| **全局基础 + 包内偏移** | 基础偏置全局演进，包内只做小幅调整 |

**但这条路我们判弱支撑，`sediment` 已默认关。**
**建议：这次不碰四维**，人格包先做①②。

### 问题 3：包多了怎么管理？

**Holon 的教训**：工具/配置面越大，agent 越笨（25 技能 = 8k~15k tokens 工具声明）。

**建议上限：3~5 个包**。超过就要问「为什么需要这么多」。

---

## 四、分阶段

| 阶段 | 做什么 | 成本 | 支撑 |
|---|---|---|---|
| **P0** | 人格包容器：`PersonaPack` + `packIds` 字段 + 切换接口 + 注入按包过滤 | 1 天 | Flowly / Letta / OpenClaw |
| **P1** | 准则 / 立场 / 语感加 `packIds`（数组，支持全局兜底） | 1 天 | 「A persona is a named policy」 |
| **P2** | 面板：包列表 + 切换按钮 + 每条内容显示所属包 | 半天 | —（UI 延后，可后做） |
| **暂缓** | 四维偏移并入包 | — | 弱支撑 + 已关 + 观察期大概率不达标 |

**P0 + P1 合计 2 天。**

---

## 五、一句话

**你要的三件事，其实是一件事的三层：容器（包）、归属（准则归包）、演化（偏移）。**
**前两层有成熟项目支撑，可以做；第三层我们自己判过弱支撑，不该借着"合并进人格包"复活。**

**先让准则归到人格下面——这样"切换人格改变工作方式"才是真的。**
