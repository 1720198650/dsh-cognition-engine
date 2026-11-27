# 升级计划 v7（从 v6 到本轮的全面重排）

> 2026-11-24。**本文取代 v6。**
>
> v6 之后发生了三件事，改变了排序：
> 1. **完成了 M0-M3**（12 项，其中 3 项真实环境验证）
> 2. **调研了 dsh-purge 系列**（4 项数据生命周期）
> 3. **用户指出定位错误**——「我们是认知引擎，不是记忆引擎」，
>    于是查了 DSH 的 Service 目录，**发现六个漏用的官方能力**，其中 `ToolCallKind` 正好补上审批二元的缺口

---

# 一、已经做完的（12 项）

| id | 事项 | 验证状态 |
|---|---|---|
| **OPS-01** | 备份/恢复（31 文件 672 KB gzip） | ✅ **真实数据验证** |
| **MOD-02** | 注入归因 + LRN-15 喂嫌疑准则给反思 | ✅ **已验证**（corrected 1→2） |
| **MOD-11** | 隐式弱正信号 `implicitOk`（3 抵 1 缓冲） | ✅ **已验证**（字段在跑） |
| **REF-09** | 反思 prompt 加「别把一次当永久偏好」 | 🔄 prompt 已改，待真实纠正 |
| **LRN-11+13** | 纠正时先查自己，别再抓回反向资料 | 🔄 代码完成，待真实纠正 |
| **CTX-10** | 检测上下文压缩（骤降 ≥40% 且 >4000 字） | 🔄 待真实压缩 |
| **CTX-06** | 段落摘要 + links + 四字段 | 🔄 待 20 轮/话题切换 |
| **CTX-11** | 压缩时抢救没摘要的段落 | 🔄 待真实压缩 |
| **CTX-08** | 新会话带项目认知索引（只读结构化摘要） | 🔄 待首条段落摘要 |
| **CTX-02** | 注入拆稳定段/动态段，走 hidden note | ✅ **已验证**（noteChars 402） |
| **MEM-12** | 记忆加 `scene` 场景标签（B 级前置） | ✅ 完成 |
| **CTX-12** | 干活时不再注入语感 | ✅ **已验证**（语感段消失） |

---

# 二、v6 之后新增的（10 项）

## dsh-purge 调研出的（4 项，全是 E1）

| id | 事项 | 成本 | 现在的病 |
|---|---|---|---|
| **CLN-05** | 日志裁剪（保留最近 N 天/条，`pending` 行不删） | 0.5 | `injection.jsonl` **3476 行 / 599.5 KB 只涨不减** |
| **CLN-06** | 级联清理（会话删了清派生数据） | 1 | 删了一半 |
| **CLN-07** | 真删记忆（从 state.json 物理移除，删前备份） | 1 | 软删 ≠ 真删 |
| **CLN-08** | 脱敏（jsonl 里密钥替换） | 1 | 预防性 |

## 定位纠正后查出的（6 项）

| id | 事项 | 成本 | 依据 |
|---|---|---|---|
| **BUDGET-03** | 推理档位从 `off` 抬起来 | 0.5 | **E1**：SABER / Thinking Inertia |
| **GUARD-01** | admission 从「拒绝」改「修复优先」 | 1 | **E1**：RAIL Guard 断 49.1% vs 修 86.6% |
| **GUARD-02** | `AdmissionRules` 暴露配置（安全项不给开关） | 0.5 | **E1**：SafeHarbor + CACM |
| **GUARD-03** | `ToolCallKind` 分级 + 走官方 `tools.guard` | 1 | **E1**：补 `ask`/`never` 二元 |
| **GUARD-04** | `tools.restrict` 按场景限工具 | 0.5 | E3 契约 |
| **TOOLS-01** | `tools.register(when)` 条件注册 | 0.5 | E3 |

---

# 三、v7 排位

## M4 · 止血（2 天）★ 全是有 E1 反证的现存缺陷

| 顺序 | id | 事项 | 成本 | 为什么排这么前 |
|---|---|---|---|---|
| 1 | **BUDGET-03** | 推理档位 `off` → 判定类 `high`、抽取类 `low` | 0.5 | **每时每刻影响所有模型调用**；SABER 说直接禁用推理会「severe drop in performance」 |
| 2 | **GUARD-01** | admission 拒绝 → 修复优先 | 1 | **数据正在丢**：检到密钥就整条拒绝，密钥还在原话里 |
| 3 | **CLN-05** | 日志裁剪 | 0.5 | **599 KB 只涨不减**，且不碰记忆和准则，风险最低 |

**这三项都满足一个条件：病是现存的、有 E1 依据、改动不涉及新增功能。**

## M5 · 分级机制（2 天）

| 顺序 | id | 事项 | 成本 | 为什么 |
|---|---|---|---|---|
| 4 | **GUARD-03** | `ToolCallKind` 分级 + 官方 `tools.guard` | 1 | **补上 `approval` 只有 `ask`/`never` 的缺口** |
| 5 | **GUARD-02** | `AdmissionRules` 暴露配置 | 0.5 | 安全项不给开关 |
| 6 | **GUARD-04** | `tools.restrict` 按场景限工具 | 0.5 | 跟 `CTX-12` 的场景判定配合 |

**为什么「分级」要在「数据生命周期」前面**：
**分级是「以后不再丢数据的前提」**——没有分级，再好的清理机制也是在无差别删。

## M6 · 数据与注入卫生（3.5 天）

| 顺序 | id | 事项 | 成本 | 为什么在这个位置 |
|---|---|---|---|---|
| 7 | **OPS-05** | 注入前复核：准则必须仍 `active` 且未被 superseded，失效则不注入并记原因 | 0.5 | **跟已完成的 CLN-05 是配套的**：CLN-05 是「清掉过期的」，OPS-05 是「别注入过期的」。分开做等于跑两趟 |
| 8 | **CLN-06** | 级联清理（**先删派生、后删主体**） | 1 | |
| 9 | **CLN-07** | 真删记忆（删前自动备份） | 1 | |
| 10 | **CLN-08** | 脱敏（逐帧、备份、重读验证、失败回滚） | 1 | |

**顺序依据**（借鉴 `dsh-session-purge`）：
> `logs are deleted and verified first, then the accounting`
> `a half-deleted session never falls out of its group`

**先删派生的（日志），最后动主体（记忆）**——反过来会留下悬空。
**OPS-05 排最前**：它是「防」不是「删」，先立起防线再动删除，次序反了会在过渡期注入过期准则。

## M7 · 能查准（5.5 天）

| 顺序 | id | 事项 | 成本 | 依据 |
|---|---|---|---|---|
| 10 | **MEM-15 + MEM-17** | 建链 + 权重累加 | 1.5 | A-MEM 摘要确认；HippoRAG 摘要确认 |
| 11 | **MEM-20** | 双检索原语（时间 + 语义） | 0.5 | Deep Personalization §3.2（**全文读过**） |
| 12 | **MEM-21** | decay 命题自带（1-10） | 0.5 | 同上附录 B.2（**全文读过**） |
| 13 | **TOOLS-01** | `tools.register(when)` 条件注册 | 0.5 | E3 |
| 14 | **RET-10** | 一跳扩展（≤2 条、跳死链） | 0.5 | **E3**（CMI 约束成立，数值是我定的） |
| 15 | **LINK-05** | 召回带 anchor 原文 | 0.5 | A（审计：功能断连） |
| 16 | **MEM-18** | 跨 subject 近似去重 | 0.5 | E2（MMR 标准方法） |
| 17 | **LINK-06** | 任务↔记忆互连（SEU 选择性使用） | 1.5 | PATH-Bench 摘要确认 |

## M8 · 能学进去（8 天）

| 顺序 | id | 事项 | 成本 | 依据 |
|---|---|---|---|---|
| 18 | **LRN-11** | 三选一：本地够用/联网/先判断该搜还是该问 | 1 | Self-RAG + DiscoBench |
| 19 | **REF-08** | 引擎级「AI 不能压过用户」 | 0.5 | 谄媚 57.91% |
| 20 | **BUDGET-01** | judge 700→3000（**与 BUDGET-03 同一处**，可能合并） | 0.5 | s1：延长思考修复错误推理 |
| 21 | **LRN-17** | 语用分类 + 定向追问。**加 PRISM 的成本比**：问之前先算「问了嫌烦」(C_FA) vs 「不问做错」(C_FN)，两种情况给的追问阈值应该不同 | 1.5 | DiscoBench：检测≠澄清；**PRISM（2602.01532）成本敏感选择性干预** |
| 22 | **LRN-10** | 成功经验沉淀 + **对比证据** | 2 | ExpeL + Deep Personalization §3.3 |
| 23 | **LRN-12a** | 技能层 | 2 | Voyager |
| 24 | **BUDGET-02** | A/B：「Wait」触发复查。**参照 PRISM 的 slow margin**：不是全场加 Wait，而是只在「分数落在判定边界 ±0.1」的用例上加 | 0.5 | s1；**PRISM Table 9：δ=0.1 时 F1 +5pp 而 token 只 +6%** |
| 25 | **LRN-18** | 重复工作模式检测（只记录不执行） | 1.5 | Deep Personalization |

> **PRISM 补充（2026-11-27，arXiv:2602.01532）**：这篇的**主线公式我们不用**——
> 论文自己的消融（Table 2）显示，在 `p_need` 未校准的情况下，固定阈值 F1 80.74
> 明显高于动态阈值 70.29 和静态成本阈值 46.83。我们没做概率校准，所以
> `ProactiveGate` 继续用固定 `minScore`。
>
> **真正拿到的是两个副产品**：
> 1. **slow margin δ=0.1**（Table 9）：只在 `|score − 阈值| < 0.1` 时建议慢判断，
>    F1 +5.06pp 而 token 只 +6%（510→541）。已落地到 `ProactiveGate.needsSlowCheck`。
> 2. **成本比必须显式**：`C_FA`（误报烦人）vs `C_FN`（漏报做错）——
>    我们的 `minScore=0.6` 一直是拍的，现在至少把「为什么是 0.6」纳入可配置。
>
> 详见 `docs/evidence-prism.md`。

## M9 · 联动闭环（3 天）

| 顺序 | id | 事项 | 成本 |
|---|---|---|---|
| 26 | **LRN-16** | 检索后判够不够 | 0.5 |
| 27 | **LRN-12b** | 准则治理（用哪条/解冲突/何时弃权） | 1 |
| 28 | **LINK-07** | 语感用立场过滤 | 0.5 |
| 29 | **LINK-08** | 三路径合并成单一 Candidate 管道 | 0.5 |

## M10 · 统一、留痕与运行保障（7 天）

| 顺序 | id | 事项 | 成本 |
|---|---|---|---|
| 30 | **MEM-19** | 原文封存（verbatim） | 1 |
| 31 | **OPS-02** | 变更日志 | 0.5 |
| 32 | **OPS-06** | 每轮成本上限：撞上限 **pause 不 fail**；起始 3~5 倍正常轮次；金额用字符串、单位分。**另加 PRISM 式选择性**：边界附近才允许多花，远离边界的快速判定不受上限影响 | 0.5 |
| 33 | **UNIFY-01** | 统一实体 + **观察/命题二分图层** | 5 |

**为什么 OPS-06 放这里**：它是「长期跑起来别失控」的运行保障，跟 OPS-02 变更日志同性质（都是运维留痕），跟数据删除（M6）不是一类。

## M11 · 人格与立场可自定义（7.0 天）

> **用户 2026-11-25 要求**：「宿主立场和 persona 改成能自定义的，合并进升级计划人格部分」。
>
> **先说清现状**（查代码得出的，不是猜）：persona 已经有「人格」页签 + `propose→confirm` 两步编辑；
> stance 已经有 `list/add/remove` 三个接口且面板在用。**所以不是「从零做」，是补四处硬伤。**
>
> **一个必须先说的分歧**：`lockedPhrases` 里的「发版、推送、删数据这类不可逆的事，先问再做」
> 是我的安全底线。开放它 = 允许关掉「不可逆先问」。**我的方案是「默认锁 + 显式解锁 + 留审计 +
> 可回滚」，不是直接拆。** 如果用户要「默认不锁」，需要他明确说。

| 顺序 | id | 事项 | 成本 | 依据 |
|---|---|---|---|---|
| 33 | **UNIFY-02** | 人格接双时态 + `origin` → `links` | 1 | 现有计划 |
| 34 | **PER-18** | **`lockedPhrases` 默认锁 + 显式解锁**：`?unlockLocked=1` 才允许改，改动进 history 可 undo，解锁动作写 audit。**解锁后要有 boundary maintenance 检查**（人格是否还守得住自己声明的范围） | 1.25 | **E1** Prompt Security Boundary：核心层/人格层边界是 `security surface`，核心层含 `Rules — Don't invent information` 且 `not user-editable` → 边界要显式化、可追溯 |
| 35 | **PER-19** | **stance 种子可配置 + 删光不复活**：加 `stanceSeeded` 落盘标记，只种一次；种子内容可由 `config.stanceSeed` 覆盖 | 0.5 | **A（审计）**：现状 `if (stance.list().length === 0)` 每次启动都种——用户删光后重启又长回来，这是 bug |
| 36 | **PER-20** | **stance 加 `update`**：`StanceStore.update(id, patch)` + `/stance/update` + 面板行内编辑 | 0.5 | **A（审计）**：现在只能删了重加，会改 id、丢 origin、打乱 `render(320)` 的截断顺序 |
| 37 | **PER-16**（升级） | 人格 snapshot / restore / drift。**drift 分两类**：global（人格/立场/边界偏移，靠 snapshot 比对）与 local（任务内累积误差，靠 anchor/verdict 链）；一致性检查要**链式连续问**，不能只比一对 | 1.5 | **E1** Runtime Priors：`two separable modes` / `System prompts eliminate global drift … They do not eliminate local drift`；**E2** PICON：`pairwise comparisons can miss contradictions`；BRIDGE：`latent state drift … diverge silently across turns` |
| 38 | **LRN-09 修正** | pattern 改存人格层 | 0.5 | 现有计划 |
| 39 | **PER-21** | **写明「宿主核心层改不了」**：DSH 的 identity / date / capability boundaries 由宿主控制，README 与设置页写清，免得用户以为「自定义人格 = 能改 DSH 的身份声明」 | 0.25 | **E1** Prompt Security Boundary：核心层 `not user-editable`，理由含 `Prevents identity spoofing`、`Prevents agents from offering actions they can't execute` |
| 40 | **PER-22**（新） | **人格偏差审计**：同一类对象用同一套框架。五维度 `punishment / empathy / escalation / instruction / blame`，镜像对照 | 1 | **E3（迁移借用）** GAMA-Bench（arXiv:2606.14068）：10 个模型一致的 `male-disadvantaging asymmetry`，跨模型家族/规模稳定；但**它测的是性别偏差，不是人格设定**，五维度是迁移 |
| 41 | **PER-23**（新） | **人格效果 A/B**：在自己模型上量「加 persona vs 不加」的准确率差，**不信自报** | 0.5 | **E1** Persona effect（EMNLP 2025）：**GPT-4o −0.112、LLaMA-3.2-1B −0.078、GPT-5 +0.065、Gemini +0.077**；Personality Illusion（ICML 2026）：`Dissociation Between Self-Reports & Behavior` |

**为什么 PER-18 排在最前**：它是用户这次要求的核心，而且它牵涉安全边界，必须先定清楚规则再动别的。
**为什么 PER-16 排在 PER-18 之后**：解锁锁定短语之后，drift 的风险才真正变大——先有回滚能力再加自由度，顺序不能反。

---

## M12 · 自动化可靠性（已关闭，项已分散处理）

> 来源：Lance Martin & CJ Avilla, *Building effective agent automations*, claude.dev, 2026-10-08。
> 6 条规则逐条对表见 `docs/evidence-anthropic-automations-and-gama.md`：
> 中了 2 个真 bug、缺 2 项、已满足 2 项。
>
> **这个里程碑不再单独存在**——4 项按「病是现存的优先」和「配套的并到一起」重排了：
>
> | id | 事项 | 现在在哪 | 状态 |
> |---|---|---|---|
> | `OPS-03` | 读失败不许报「没有」 | 已单独做完 | ✅ 不误报已验证 |
> | `OPS-04` | 记账加「尝试→确认」+ 对账 | 已单独做完 | ✅ 已验证（pendingStale 1） |
> | `OPS-05` | 注入前复核 | **并入 M6 第 7 项**（跟 CLN-05 配套） | 待做 |
> | `OPS-06` | 每轮成本上限 | **并入 M10 第 32 项**（跟 OPS-02 同性质） | 待做 |
>
> **为什么拆掉 M12**：`OPS-03`/`OPS-04` 是现存 bug，按 M4 的标准（病现存 + E1 依据 + 不新增功能）本该更靠前，
> 留在 M12 是排序错误。拆掉之后，「可靠性」不再是一个攒着的里程碑，而是一条贯穿原则：
> **每次改动都要问一句「失败了会不会静默」**。

---
## M13 · 上下文自管（CLM 借鉴，2.5 天）

> 来源：arXiv:2609.37725《Context Language Models》（Rulin Shao 等，2026-09-29）。
> 全文分析见 `docs/evidence-clm-paper.md`。
>
> **这篇直接挑战我们的架构假设**：我们是「外部 harness 算好注什么」，它说
> `giving LMs unrestricted access to manage their own context outperforms human-designed
> baselines`（The Bitter Lesson）。**CTX-02/06/10/11 全在它批评的名单里。**
>
> **但核心论证我们复现不了**——不能训练模型、零依赖、没有 Bash 通道。
> 能吸收的是三个更小的东西，**不声称达到它的 11.4%/21.5%**。

| 顺序 | id | 事项 | 成本 | 依据 |
|---|---|---|---|---|
| 46 | **CTX-14** | **prefix-reuse 成本核算**：用 usage 里的 `cacheReadTokens`/`cacheWriteTokens` 算出注入导致的 re-prefill 占比，把 CTX-02 的直觉变成可核对的数 | 0.5 | CLM `prefix-reuse FLOPs`：`trajectory-wide inference costs of decoding, prefilling, and re-prefilling` |
| 47 | **CTX-15** | **CPE 加「归属」维度**：区分「模型没看到」（context 管理问题）与「看到了但推理错」（推理问题） | 0.5 | CLM `ContextBench decouples context management from reasoning and knowledge` |
| 48 | **CTX-13** | **`cognition_context` 工具**：模型可读自己的 context 注记、尾部追加「保留/可丢」标记、显式重写注记段。**只允许尾部追加，禁止中间编辑** | 1.5 | CLM `context as file` + `re-prefilling after in-the-middle edits`（中间编辑毁缓存） |

**排序理由**：CTX-14（纯测量、零风险）→ CTX-15（评估）→ CTX-13（工具，改动最大）。
**为什么单开 M13**：这是唯一一组「挑战架构假设」的改动，性质跟能力增强不同——
其他里程碑是「加功能」，这个是「重新分配控制权」。

---

# 四、总表

| 里程碑 | 内容 | 天数 | 状态 |
|---|---|---|---|
| ~~M0-M3~~ | ~~止损 / 治理 / 压缩接上 / 场合场景~~ | ~~12.2~~ | ✅ 已完成 |
| **M4** | 止血（`BUDGET-03` `GUARD-01` `CLN-05`） | 2 | ✅ **已完成** |
| **M5** | 分级机制（`GUARD-03` `GUARD-02` `GUARD-04`） | 2 | ✅ **已完成** |
| — | `OPS-03` 读失败不许报「没有」 | 0.5 | ✅ 已完成 |
| — | `OPS-04` 判定悬挂可见 | 1 | ✅ 已完成 |
| **M6** | 数据与注入卫生（`OPS-05` `CLN-06` `CLN-07` `CLN-08`） | 3.5 | ✅ **已完成** |
| **M7** | 能查准 | 5.5 | 🔄 **进行中**（`MEM-15/17` `MEM-20` 已完成，剩 3.5） |
| **M8** | 能学进去 | 8 | ⬜ 剩余 |
| **M9** | 联动闭环 | 3 | ⬜ 剩余 |
| **M10** | 统一、留痕与运行保障（`MEM-19` `OPS-02` `OPS-06` `UNIFY-01`） | 7 | ⬜ 剩余 |
| **M11** | 人格与立场可自定义 | 7 | ⬜ 剩余 |
| **M13** | 上下文自管（CLM 借鉴：`CTX-14` `CTX-15` `CTX-13`） | 2.5 | ⬜ 新增 |
| **M12** | 自动化可靠性 | — | **已关闭**（`OPS-03/04` 已完成；`OPS-05` 并入 M6；`OPS-06` 并入 M10） |

**已完成 11 天；剩余 31 天；v7 总计 42 天。**

---
# 五、v6 → v7 的四个排序变化

| 变化 | v6 | v7 | 理由 |
|---|---|---|---|
| **新增 M4 止血** | — | 2 天 | 三项都是有 E1 反证的**现存缺陷**，比新增能力紧急 |
| **新增 M5 分级** | — | 2 天 | 分级是「以后不再丢数据」的前提 |
| **新增 M6 数据与注入卫生** | — | 3.5 天 | 数据在涨、删不干净；`OPS-05` 跟 `CLN-05` 配套 |
| **原 M4-M8 顺延** | M4-M8 | M7-M11 | 能力增强让位于止血 |

**核心判断**：**v6 排的是「怎么变强」，v7 先排「怎么别在变强路上流血」。**

---

# 六、为什么 M4 只放三项

**因为这三项同时满足**：
1. **病是现存的**（不是「做了会更好」）
2. **有 E1 依据**（不是工程直觉）
3. **不新增功能**（只是把错的改对）

**其他新项（GUARD-04 / TOOLS-01）虽然也小，但它们是「新增能力」，不是「纠正错误」——所以放 M5/M7。**

---

# 七、如果只能做三件事

| 优先级 | 事项 | 成本 | 覆盖 |
|---|---|---|---|
| 1 | **BUDGET-03 推理档位** | 0.5 | 所有模型调用的质量 |
| 2 | **GUARD-01 修复优先** | 1 | 数据不再白丢 |
| 3 | **CLN-05 日志裁剪** | 0.5 | 磁盘不再无限涨 |

**合计 2 天。**









