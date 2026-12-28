# 升级想法文档 · 补：研究总账（2026-12-11 夜）

> 本文档是对 `upgrade-ideas.md` 的补充。
> 起因：用户问「这个升级想法文档，包含了上次升级之后我让你看的所有论文、项目研究吗？」
> **诚实答案：不包含。** 原文档只引用了 11 条（src-137~147），而用户让我看过的是 **55 条**（src-93 起），漏了 44 条。
>
> 本文档补两块：**§9 研究总账**（55 条全列，标状态）、**§10 还没变成升级想法的候选**（这些才是真正有价值的部分）。

---

## 9. 研究总账（src-93 ~ src-147，共 55 条）

状态标记：
- **[升]** 已转化为升级想法（task-6~9）
- **[材]** 仅作素材/依据，未单独成项
- **[否]** 研究结论与我们的做法冲突，或已被证伪/撤回

### 9.1 技能与资料库机制（src-93 ~ src-98）

| id | 内容 | 状态 | 它支撑了什么 |
|---|---|---|---|
| src-93 | Voyager（arXiv:2305.16291）：skill library **存与取同等重要** | **[材]** | 我们只做了"存"——6 条技能 pulls=0，"取"这一半是死的 |
| src-94 | Vercel：skills.sh 七个月 **100 万 skill / 2.8 亿安装** | **[材]** | 我们"不做批量收集、只做索引+人工审查"的依据 |
| src-95 | Claude Agent Skills 规范：`description` ≤1024 是 auto-discovery 输入；官方自带人工审查清单 | **[材]** | `skill_index.ts` 的解析与 pending 审查 |
| src-96 | Cross-Domain Transfer（IEEE）：**只按表面特征跨域检索会负迁移**，需双编码 | **[材]** | `dualMatch` 的依据；但我们 structure 维只是词法重合，**不是论文说的 structural schema** |
| src-97 | WCAG 2.1 1.4.3 对比度（节选原文） | **[材]** | UI 颜色 token 的硬依据 |
| src-98 | skills.sh 首页 | **[材]** | 联网检索的数据源验证 |

### 9.2 轨迹聚类与流程挖掘（src-99 ~ src-102）

| id | 内容 | 状态 | 它支撑了什么 |
|---|---|---|---|
| src-99 | GraphMind（arXiv:2605.17617）：从操作轨迹提 workflow graph，含 **causal relationships** | **[材]** | 我们 LCS（保序）而非集合 Jaccard 的依据 |
| src-100 | WISE-Flow（ACL 2026）：trajectory-wise vs task-wise 两种粒度 | **[材]** | 我们走 task-wise |
| src-101 | Inducing Reasoning Primitives（arXiv:2606.02994）：从轨迹归纳**可执行原语** | **[材]** | 反面对照：我们只能存自然语言步骤 |
| src-102 | Trace clustering（process mining）：trace 是**有序**事件序列，阈值应用 silhouette 评估 | **[材]** | 我们 0.6 阈值**没在真实轨迹上评估过**（已标注为不足） |

### 9.3 RSI 全景（src-103 ~ src-118）

| id | 内容 | 状态 | 关键点 |
|---|---|---|---|
| src-103 | **RRSI**（arXiv:2609.24972，Google）：harness 层 RSI 的**正则化** | **[材]★** | **最该读的一篇，见 §10.1** |
| src-104 | MetaSkill-Evolve（arXiv:2607.05297）：**两时间尺度**，快改任务技能、慢改元技能 | **[材]★** | 见 §10.2 |
| src-105 | Continual Harness（arXiv:2605.09998） | **[材]** | 在线自适应 |
| src-106 | Prime Agent（arXiv:2608.23552）：持久 IPython REPL + 递归语言模型抽象 | **[材]** | 长程框架 |
| src-107 | SIA（arXiv:2605.27276）：harness + 权重更新 | **[材]** | — |
| src-108 | HELIX（arXiv:2608.13951）：model-harness 协同进化 | **[材]** | — |
| src-109 | RSI 综述（arXiv:2607.07663）：从**有界自我精炼**到**自主自我改进** | **[材]** | 这条界线就是判断标尺 |
| src-110 | Agentic Reasoning 综述（arXiv:2601.12538，TMLR） | **[材]** | 全景 |
| src-111 | SAGE（arXiv:2512.17102，ACL 2026）：用 RL 把技能纳入学习 | **[材]** | 我们不训练，只能借思想 |
| src-112 | MetaRSI / RSI2（arXiv:2609.06396）：元递归 | **[材]** | 证据尚薄 |
| src-113 | Dream-RSI（arXiv:2609.14858）：靠演化世界做 RSI | **[材]** | — |
| src-114 | Is RSI Safe?（Conitzer, arXiv:2611.10261） | **[材]** | 安全条件 |
| src-115 | **Waiting for Gödel**（arXiv:2612.06167）：自改进 agent 真的在改进改进能力吗 | **[材]★** | 直接检验 L3，答案是"没看到" |
| src-116 | The Last AI Built by Humans（arXiv:2609.11873）：**5 级 RSI 能力栈**，70+ 项目最高只到 L3/L4 | **[材]★** | 见 §10.3 |
| src-117 | **ACE**（arXiv:2510.04618，ICLR 2026，729 引）：上下文工程 | **[材]** | 我们准则本"条目化+双向计数"的来源 |
| src-118 | Darwin Gödel Machine（arXiv:2505.22954，ICLR 2026）：**多分支版本档案**而非单条贪心路径 | **[材]★** | 见 §10.4 |

### 9.4 RSI 项目与资源（src-119 ~ src-122）

| id | 内容 | 状态 | 备注 |
|---|---|---|---|
| src-119 | RSIAgent（arXiv:2609.15364）：training-free，双盲验证 + 可演化记忆库 | **[材]** | — |
| src-120 | **dsh-rsi**：DSH 生态的 RSI 插件（自称"官方标准"实为社区） | **[材]★** | 同生态竞品，见 §10.5 |
| src-121 | PenguinHarness：9 种 RSI 算法全插件化 | **[材]** | — |
| src-122 | awesome-agent-evolution：365 个自进化仓库索引 | **[材]** | 找对照实现的入口 |

### 9.5 模型本身改自己（src-123 ~ src-129）

| id | 内容 | 状态 | 关键点 |
|---|---|---|---|
| src-123 | Language Models Can Rewrite Their Own Weights（arXiv:2611.21885） | **[材]** | 27B 自改权重，+6.6 分 |
| src-124 | **Self-WSP**（arXiv:2611.28833） | **[材]★★** | **见 §10.6，这条直接打我们** |
| src-125 | SEAL（arXiv:2506.10943，NeurIPS 2025，174 引） | **[材]★** | 灾难性遗忘 → 见 §10.7 |
| src-126 | ASI-Arch（arXiv:2507.18074）：1773 次实验发现 105 个 SOTA 架构 | **[材]** | 架构层 |
| src-127 | Self-Rewarding（arXiv:2401.10020，ICML 2024，1307 引） | **[材]** | 自评会自我膨胀 |
| src-128 | Absolute Zero（arXiv:2505.03335，NeurIPS 2025，499 引） | **[材]** | 零数据 self-play |
| src-129 | Search over Self-Edit Strategies（arXiv:2601.14532） | **[材]** | 放开固定模板 |

### 9.6 资源与更正（src-130 ~ src-134）

| id | 内容 | 状态 |
|---|---|---|
| src-130 | llm-self-improvement-papers：2332 篇论文库 | **[材]** |
| src-131 | **Datawhale 四层 RSI 标准**（中文综述） | **[材]★★ 见 §10.3** |
| src-132 | 2611.21885 作者与机构补充（11 人，UIUC） | **[材]** |
| src-133 | 2611.21885 的 7 次引用逐条（2 条自引 + 2 条质疑） | **[材]** |
| src-134 | **[更正]** 2611.21885 是 7 天不是 5 天 + 团队 11 天内至少 8 篇 | **[否]** 我的口算错误，已更正 |

### 9.7 DeepSeek 线（src-135 ~ src-136）

| id | 内容 | 状态 | 关键点 |
|---|---|---|---|
| src-135 | DeepSeek 官方**无 RSI 论文**，但有 DSec 沙箱（arXiv:2609.22978，每天 300 万沙箱）+ V4 架构 | **[材]** | 修的是 RSI 的**地基** |
| src-136 | 前员工：**罗福莉**（小米 MiMo-V2.6 技术报告标题直写 Self-Improvement）、**郭达雅**（入字节 Seed，但未署名 SDA 论文）、DeepSeek+北大 Cordis 可组合性论文 | **[材]** | 罗福莉那条最硬 |

### 9.8 已转化为升级想法的（src-137 ~ src-147）

| id | 内容 | 对应 |
|---|---|---|
| src-137 | Cordis 时空可组合性（arXiv:2608.25512） | **task-6** 数据层可逆 |
| src-138 | Context-Folding（arXiv:2510.11967） | **task-7** 上下文折叠 |
| src-139 | PersonalAlign / HIM-Agent（ACL 2026） | **task-8** 分层意图记忆 |
| src-140 | Mem²Evolve（ACL 2026） | **task-9** 资产验证 |
| src-141 | MemEvolve | **task-9** |
| src-142 | MiniMax Code（项目） | **task-9** 验收口径 |
| src-143 | AOCI-CODE（项目） | **task-9** 注入层 |
| src-144 | MiniMax 技术报告（arXiv:2612.13801） | **task-9** Table 2 决策规则 |
| src-145 | AOCI S 字段纪律 | **task-9** S 双问 |
| src-146 | Mem²Evolve 图表精读 | **task-9** |
| src-147 | MemEvolve 图表精读 | **task-9** |

---

## 10. 还没变成升级想法的候选（★ 这些才是有价值的）

上面 44 条里，有 8 个点**应该变成升级想法但还没有**。按价值排：

### 10.1 ★★★ RRSI 的正则化三件套（src-103）

**问题**：harness 层 RSI 会**过拟合训练任务** —— in-distribution 涨、OOD 掉。

**RRSI 的三个约束**：

| 机制 | 做什么 |
|---|---|
| **时间退火预算** | 限制一个候选能打包多少个改动（越往后越收紧） |
| **critic** | 筛掉"benchmark 特定"的提案 |
| **pruner** | 删掉太小、太贵、或**已失效**的改动 |

**效果**：8 个 benchmark +6.0 分，OOD 上 +4.3 分，**且 harness 少用 30% policy token**。

**对我们的意义**：我们的技能蒸馏**正在过拟合**——只看最近 20 条轨迹、只看当前工具序列相似度。没有 critic（不判断"这条技能是不是只对这几个任务有效"），没有 pruner（技能只增不减，MAX_SKILLS=30 是硬上限而非质量淘汰）。

**这应该成为 task-9 的第 5 项**。

> 2026-12-28 全文补读（正文 + 附录 + 4 图 + 9 表 + 公开仓库核心代码），完整笔记见 [research-rrsi-2609.24972.md](research-rrsi-2609.24972.md)。修正旧摘要的几处：① 不止“三件套”，是**提案侧 3 项**（退火编辑预算、证据感知信用分配、停滞时结构化探索）+ **选择侧 4 项**（critic 泄漏筛选、噪声下限、成本门/带内规则、结构修剪）再加域护栏；② pruner 删的是**近期窗口内没有正增益的已测组件**，“太小/太贵”由噪声带和成本门负责；③ “省 30% token”是相对**无正则进化**（3.80M→2.42M，约 36%），不是相对未进化的 H0（1.56M，RRSI 反而多约 55%）；④ 论文的 L0/L1/L2 只是类比，不是优化范数惩罚。

### 10.2 ★★ MetaSkill-Evolve 的两时间尺度（src-104）

**洞见**：现有自我改进大多是**非递归**的——只改"做什么的技能"，不改"怎么改进"的过程本身。

它做两个时间尺度：
- **快尺度**：改任务技能（我们从轨迹蒸馏技能，属于这一层）
- **慢尺度**：改**元技能**（改进程序本身）

**对我们的意义**：我们的 `distill.ts`（记忆→准则）和 `auto_scheduler.ts`（轨迹→技能）是两套**写死**的程序。没有任何机制让"怎么蒸馏"本身被改进。

按 Datawhale 的四层标准（见 10.3），这就是**卡在 L1/L2、上不到 L3** 的原因。

### 10.3 ★★★ 四层 RSI 标准 —— 我们到底在哪一层（src-131 / src-116）

Datawhale 综述给出的四层标准（`src-131`）：

| 层级 | 名称 | 可观察判据 | 2026 状态 |
|---|---|---|---|
| L1 | 持久改进 | 变化写入权重/记忆/harness/流程 | ✅ 多处出现 |
| L2 | **有界 RSI** | 边界内 **propose–eval–accept** 多轮 | ✅ 部分自报 |
| L3 | 递归增益（ignition） | 新版**更会设计下一轮改进** | ⚠️ **无充分公开证据** |
| L4 | 稳健可控 | 隐藏评测泛化 + 对齐审计 | — |

`src-116`（The Last AI Built by Humans）的 5 级框架把 Anthropic、DeepSeek、字节、腾讯等 **70+ 项目全映射进去**，结论：

> **全部公开项目最高只到 L3/L4，没有任何系统达到 L5（元改进）。大量"自改进"Agent 本质仍是执行人类预设的优化流程。**

**自测**：我们的技能蒸馏在 L2 的判据是"propose–eval–accept 多轮"。
- propose ✅（聚类产出候选）
- **eval ❌（完全没有验证）**
- accept ✅（直接入库，但没有 eval 就谈不上 accept）

**结论：我们连 L2 都不完整，只能算 L1（变化写入了记忆/技能文件）。**

这个判断该写进 README 的诚实边界——**我们不说自己在做 RSI**。

### 10.4 ★★ DGM 的多分支版本档案（src-118）

**洞见**：Gödel machine 要求"可证明有益才自改"（太严，做不到）；DGM 放宽为**开放式演化**，但保留一个关键结构：

> 维护**多分支版本档案**，而不是单条贪心路径 —— 给未来的自改进留 stepping stone。

**效果**：SWE-bench 20.0% → 50.0%，Polyglot 14.2% → 30.7%。

**对我们的意义**：我们的技能蒸馏是**单条贪心路径**——攒够 3 条就固化一条，固化了就不再回头。没有"保留多个版本、让未来的证据选择"。

这正好和 `task-6`（数据层可逆）呼应：**可逆 = 能回到旧版本**。但光可逆不够，还要"并存多个版本"。

### 10.5 ★★ dsh-rsi 的回执与回滚（src-120）

同生态竞品（`wakeupnotfound/dsh-rsi`）的关键设计：

- verify 后写 `verification_receipt`：`target_hash = sha256(normalize(target))` + 时间戳签名
- 维护 `.rsi/.last_receipt` 指针
- 按 DSH Bundle 规范拆 4 个可独立启停的组件

另一个同生态项目（`Bert0000000000/dsh-rsi`）：采纳前必须**冒烟 + 可回滚**。

**对我们的意义**：我们的准则升正 / 技能蒸馏**没有任何回滚闸门**。`task-6` 解决的是"能不能退"，但**没有"退之前先冒烟"这一步**。

### 10.6 ★★★ Self-WSP 的自认限制 —— 这条直接打我们（src-124）

论文作者自己写的（原文引用）：

> "We find many cases of genuine self-improvement... **The model shows little understanding of the edits it makes, and WSP driven by random search sometimes performs comparably.**"

翻译：**模型几乎不理解自己做的编辑，随机搜索驱动的权重编程有时表现相当。**

**对我们的意义**：这是对我们"自动蒸馏"最直接的警告。

我们的技能蒸馏是**程序按 LCS 相似度聚类** —— 连模型参与都没有，比论文说的"随机搜索"更机械。所以：

> **我们产出的技能，本质上可能等价于随机挑选的几条工具序列。**

这不是推测，是被 §0 那条真实技能佐证的：`pwsh→job_output→dsh_browser_open`，名字是工具名拼接、doneWhen 是循环论证。

### 10.7 ★★ SEAL 的灾难性遗忘 + SEAL++ 的验收回滚（src-125）

- **SEAL**（NeurIPS 2025，174 引）：模型生成 self-edit → SFT 改自己权重。但**反复自改会灾难性遗忘**。
- **SEAL++**（IEEE）：加 persistent LoRA + replay + adapter 级 EWC + **acceptance testing + rollback**。

**对我们的意义**：我们的准则本和技能库**只增不减**（`MAX_SKILLS=30` 是硬上限，不是质量淘汰）。这和"灾难性遗忘"是同一类问题的两面：
- 遗忘 = 新知识覆盖旧知识
- 只增不减 = 旧知识占满预算，新知识挤不进来

**我们没有淘汰机制。** `pruner`（RRSI）和 `Skill Pruning`（SkillWeaver，MemEvolve Table 1 里唯一有 Manage 的几个之一）都是这个。

### 10.8 ★ 一句该刻在墙上的话（src-115 引 Lin et al.）

> **much apparent self-evolution in LM agents is lucky resampling**

（LM agent 里很多表面的自我进化只是**运气好的重采样**）

**对我们的意义**：做任何"技能蒸馏有效"的实验，必须带 **best-of-N 和"无技能库"两个对照**。否则涨的分可能只是多试了几次。

我们从来没做过这种对照。

---

## 11. 研究给出的"不能做什么"（负面清单）

这些比正面建议更有约束力：

| 不能做 | 依据 |
|---|---|
| **不能自称在做 RSI** | 四层标准（src-131）：我们连 L2 都不完整；70+ 项目最高只到 L3/L4（src-116） |
| **不能用"程序生成 + 模型润色"来产 F/R/A/S** | AOCI 硬禁令（src-145） |
| **不能用集合相似度代替序列相似度** | GraphMind 的 causal relationships（src-99）+ process mining 的有序 trace（src-102） |
| **不能只按关键词跨域检索技能** | 负迁移警告（src-96）——我们做了双编码，但 structure 维只是词法重合，**不达标** |
| **不能把"多试几次碰对了"当成自我进化** | lucky resampling（src-115 引 Lin et al.） |
| **不能写不确定的准则** | AOCI：错的 S 比缺的 S 更有害（src-145） |
| **不能指望记忆既提质量又提速度** | MemEvolve Table 3：分数最高但延迟 +37%（src-147） |
| **不能把论文的绝对数字当自己的** | 全部论文底座是 GPT-5/M4/M3.1-Flash，我们不是 |

---

## 12. 建议：把 §10 的 8 个点并进 task-9

| 点 | 并入 task-9 的第几项 |
|---|---|
| 10.1 RRSI 正则化三件套 | **新增第 5 项**：技能蒸馏的 critic + pruner |
| 10.3 四层标准自测 | **新增第 6 项**：README 诚实边界（不说自己在做 RSI） |
| 10.7 淘汰机制 | 并入第 5 项（pruner） |
| 10.4 DGM 多分支档案 | 并入 `task-6`（可逆 → 并存多版本） |
| 10.5 回执与回滚 | 并入 `task-6`（退之前先冒烟） |
| 10.2 两时间尺度 | 记入 task-9 的"可选探索"（成本高） |
| 10.6 Self-WSP 警告 | **写进 task-9 第 1 项的前提**：验证闸门的存在理由 |
| 10.8 对照实验 | 写进 task-9 的验收要求 |

---

## 13. 诚实标注

- 本文档的 55 条清单是从资料库 `/sources/list` 实际拉出来的，不是回忆。
- **原 `upgrade-ideas.md` 漏了 44 条**，这是事实，不是"没来得及整理"——我上一轮就该核对。
- §10 的 8 个点里，**10.1/10.3/10.6 是我读完原文后认为最该变成升级想法的三条**，其余 5 条价值递减。
- `src-114`（Is RSI Safe?）和 `src-113`（Dream-RSI）我读了摘要但**没读出对插件具体可用的东西**，所以只列在总账里、没进 §10。这是"读了但没用上"，不是"没读"。
- `src-101`（Inducing Reasoning Primitives）和 `src-105`（Continual Harness）同理——读了，没找到对我们可直接落地的点。
- **`src-97`（WCAG）和 `src-98`（skills.sh 首页）是 UI 和联网检索的依据，不属于升级想法范畴**，但列在总账里保持完整。
