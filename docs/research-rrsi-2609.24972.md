# RRSI 学习记录（arXiv:2609.24972v3 + 公开仓库）

- 日期：2026-12-28
- 论文：RRSI: Regularized Recursive Self-Improvement of Agent Harnesses（v1 2026-09-21；v3 2026-10-04）
- 链接：[arXiv abs](https://arxiv.org/abs/2609.24972) · [全文 HTML v3](https://arxiv.org/html/2609.24972v3) · [代码](https://github.com/google-research/rrsi) · [项目页](https://regularized-rsi.com/)
- 作者单位：Google Cloud AI Research、UNC-Chapel Hill、Stanford、Washington University in St. Louis 等
- 公开仓库状态：README 更新于 2026-12-17，称已被 ICLR 2027 接收；Apache 2.0；不是 Google 官方支持产品
- 本地资料：`src-208`（全文 HTML 抓入资料库，抓取截到 20001 字）；已有 `src-103` 是更早的 abs 页面。本文件是全文人工学习笔记。

> 本文只记学习结果，不改插件代码。所有论文数字以原文表格/图为准；映射到本插件的部分是分析，不是论文结论。

## 1. 一句话

不限制 harness 能改什么，而是**正则化“怎么改”**：提案侧限制一次改多少、按完整历史分配信用、停滞时探索未试组件；选择侧先做泄漏 critic、再判断噪声、成本与结构修剪，只让经得起这些门的改动成为永久状态。目标是解决 harness 自我进化在有限 evolve 集上的**自适应过拟合**：evolve 分涨、换任务就掉。

## 2. 方法（正文 §3 + 附录 D）

### 2.1 形式化

- Agent 由冻结策略 π + harness H 组成（prompt、控制流、工具接口、记忆/技能文件、上下文管理）。
- 每轮：当前 H_t 在 evolve 集跑出轨迹/反馈 F_t → proposer 提候选 → 同集评估 → 选最优成为 H_{t+1}。
- 评估量：S(H;D) 平均任务奖励，C(H;D) 每轨迹 policy token 数；k 次试验估计 S_hat、C_hat。同一 evolve 集跨轮反复使用，是自适应经验优化，容易过拟合。

### 2.2 提案侧（3 个）

1. **L0 式退火更新预算**：`b_t = ceil(b_min + (b_max-b_min)/2 * (1+cos(pi t/T)))`；早期允许多个协同改动，后期收紧到 1 个可归因改动。
2. **证据感知信用分配**：记录每个已评估候选的 component、hypothesis、source diff、ΔS、ΔC、是否接受；被拒机制留作负证据，成功机制留正信用；后续提案必须参考完整历史。附录 D：每个 edit 都带 (component ℓ, hypothesis h, diff d)；打包的 edit 共享候选级测量；只有赢家 `a_i=1`。
3. **结构化探索**：连续 w 轮 `S_t - S_{t-w} <= δ` 判停滞；停滞时把部分候选名额预留（`m_draft`）给从未测过的组件。组件词表 K 固定为 9 类：prompt、control_flow、config、output_plumbing、context_mgmt、client_tool、skill、memory、subagent。

### 2.3 选择侧（4 个门 + 域护栏）

1. **Leakage screening（critic）**：在完整评估前读候选 diff（不是读提案），拒掉硬编码任务名/实体/答案/基准逻辑、空转/无操作、骗 grader、未声明捆绑、运行期记忆/技能泄漏（跨 trial 持久化任务数据）、无界重试/无限工作。通用 prompt/工具描述改进可过。代码里是通用 denylist + 域 pattern + LLM review，最多 3 次 JSON 解析；可回给 proposer 最多 5 轮修复。
2. **噪声调整下限**：进化前重复评估不变 H0 估噪声带 δ；任何候选需 `S' >= S* - δ`，防止沿一串“小到像噪声”的退步下坡。
3. **复杂度感知接受（Ridge/L2 类比）**：ΔS>δ 时需 `ΔC <= β0 + β1*ΔS`（相对 token 成本增长）；ΔS<=δ 时不用此式，用 `w_s*ΔS - w_c*ΔC + w_n*ν > 0`，其中 ν 是候选首次引入的结构组件数（只有 client_tool/skill/memory/subagent 算；coding 设 w_s=0，即噪声带内纯分数上涨不给信用）。
4. **结构修剪（Lasso/L1 类比）**：`g_t(ℓ)=max{ΔS_i : component=ℓ, t-t_i<=n_prune}`；`g_t(ℓ)<=0` 的组件列为 prune targets，proposer 被要求删掉。不是“太小/太贵”的筛选，那是前面的门。
5. **域护栏**：非补偿性条件（如工程域 valid-rate 下降/无提交上升）一起 AND；任一不过不可接受；无合格候选则保持 H_t。

### 2.4 代码落地（读过的核心文件）

- `rrsi/schedule.py`：`edit_budget` 余弦退火；`rrsi/config.py`：默认 T=20, k=2, m=2, b_min=1, b_max=4, w=3, m_draft=1, n_prune=4, delta_z=2.0。
- `rrsi/history.py`：JSONL 一行一 edit；`tried()`、`yield_g()`、`prune_set()`、`accepted_edits()`、`render()`、`stall_flag()`、`exploration()`。
- `rrsi/critic.py`：`precheck()` 正则 + `review()` LLM；STRICT JSON `{verdict,reasons,risk_notes}`。
- `rrsi/components.py`：K/K_STR 词表、`normalize()` 按 diff 证据纠正 component 标签、`novelty()`。
- `rrsi/selection.py`：`cost_rule()`、`judge()`、`select_round()`；纯函数。
- `rrsi/calibrate.py`：δ = z × 空差异标准差；多次基线评估或对基线 trial 做 bootstrap；`read_delta()`。
- `rrsi/propose.py`：proposer 在 git worktree 原地改 harness，`done(edits=[...])` 校验预算/保留探索名额/标签；预算/标签不合规会被退回而不是接受。
- `rrsi/loop.py`：`round()` 流程 = 分析失败轨迹 → 预算/停滞/探索/修剪指令 → 生成 m=2 候选（各 worktree 分支）→ critic+修复 → smoke → 并行评估 → selection → 赢家 fast-forward 分支 → 写 frontier/history。
- `domains/{coding,workspace,eng}/`：三个 Domain adapter + 起始 harness + `SKILL.md`/`PATTERNS.md`/`rrsi.json`；`domains/workspace/rrsi.json` 等。
- CLI：`python3 rrsi.py --domain <coding|workspace|eng> smoke|baseline|run|status`；也可 `readjudicate`/`reevaluate`；测试 `python3 -m pytest tests`。
- **没跑过端到端**：本机未装 Python 环境/Vertex AI 凭据/benchmark 容器与数据集；本次是读代码与配置，不宣称复现。仓库依赖 Python≥3.10、`anthropic[vertex]`；论文实验 policy/proposer/analyst/critic 均为 Claude Opus 4.8（Vertex AI），Harvey LAB judge 为 Gemini 3.5 Flash。

## 3. 图表（全部 4 图 + 9 表都核对）

### 图

- **Figure 1**：(a) evolve split 相对增益 vs OOD held-out 相对增益（agentic workspace）；RRSI 点约 (evolve +1.2%, OOD +10%)，Meta-Harness 约 (+4.0%, +2.3%)，Unregularized 约 (+3.9%, +1.8%)，HarnessX 约 (+2.7%, 0%)，AHE 约 (+1.5%, -1.4%)，TTHE 约 (+1.8%, -4.2%)；1:1 虚线以上才算同比例迁移。(b) SWE-bench Verified OOD：H0 82.0 / 四个基线均值 82.3 / RRSI 83.8。(c) Agentic workspace OOD 均值（JobBench、GDPval、APEX-Agents）：39.7 / 39.4 / 43.6。(d) Frontier-Eng OOD：17.7 / 17.9 / 22.0。
- **Figure 2**：RRSI 总览。提案侧 A 退火更新稀疏、B 证据感知信用分配、C 结构化探索；选择侧 D 泄漏筛选、E 噪声调整下限、F 复杂度感知接受、G 结构修剪；中间 H'~P_reg、H_{t+1}=最佳可接受候选，否则保留 H_t。
- **Figure 3**：九个 split 的柱状对比（H0 灰、RRSI evolve 浅蓝、RRSI 未见 split 深蓝）：Terminal-Bench 2.1 74.2→80.2 (+6.0)；SWE-bench Verified 82.0→83.8 (+1.8)；Harvey LAB evolve 89.4→90.5 (+1.1)；Harvey LAB ID held-out 86.9→89.2 (+2.3)；JobBench 36.0→40.7 (+4.7)；GDPval 48.8→52.3 (+3.5)；APEX-Agents 34.2→37.9 (+3.7)；EngDesign 50.0→54.9 (+4.9)；Frontier-Eng 17.7→22.0 (+4.3)。
- **Figure 4**：(a) policy tokens/trial vs OOD Avg：H0 1.56M/39.7；RRSI 2.42M/43.6；Meta-Harness ~2.7M/40.6；HarnessX ~2.95M/39.7；AHE 3.82M/39.2；TTHE 2.5M/38.0；阴影区为 RRSI 支配（更多 token 且更差）。(b) 每 trial 步数：AHE 34.6、HarnessX 29.5、Meta-Harness 28.7、TTHE 27.3、RRSI 26.3、H0 21.2。

### 表

- **Table 1**（主结果，Harvey LAB 及 agentic OOD）：Harvey evolve H0 89.4 / RRSI 90.5；ID held-out 86.9→89.2；JobBench 36.0→40.7；GDPval 48.8→52.3；APEX-Agents 34.2→37.9。上一最佳 Meta-Harness evolve 93.0 但 OOD 平均只 +0.9；TTHE OOD 低于 H0。
- **Table 2**（消融，agentic workspace）：H0 89.4/86.9/39.7/1.56M；无正则进化 92.8/88.9/40.3/3.80M；去提案侧正则 90.7/88.8/41.9/2.69M；去接受侧正则 91.5/88.7/41.0/3.59M；RRSI 90.5/89.2/43.6/2.42M。OOD Avg 为 JobBench+GDPval+APEX 均值；tokens 为每 trial 百万 policy tokens。
- **Table 3**（策略鲁棒性，coding）：Claude Opus 4.8：Terminal-Bench 74.2→80.2 (+6.0)，SWE-bench Verified 82.0→83.8 (+1.8)；Gemini 3.5 Flash：64.6→78.7 (+14.1)，SWE-bench Verified 76.8→79.0 (+2.2)。
- **Table 4**（跨模型迁移，Terminal-Bench 2.1）：Gemini 3.5 Flash 搜索策略 64.6→78.7 (+14.1)；换从未参与搜索的 Gemini 3.1 Flash Lite 11.2→14.6 (+3.4)。
- **Table 5**（超参）：coding/workspace/eng：T=20/20/40，k=2/2/4，δ=0.017/0.004/0.020，b_min=1/1/1，b_max=4/3/4，w=3/3/3，m_draft=1/1/1，n_prune=4/4/5，β0=0.10/0.10/0.15，β1=44.5/35.4/24.4。
- **Table 6**（按任务配对 bootstrap，10,000 次重采样，95% CI）：各增益 CI 不含 0（例如 Terminal +6.0 [+4.3,+9.3]；SWE +1.8 [+1.1,+4.0]；JobBench +4.7 [+2.9,+7.4]；Frontier-Eng +4.3 [+1.1,+12.1]）。
- **Table 7**（独立重复两次搜索）：两轮均所有 split 提升、无回归；OOD 均值 43.6 vs 43.7；最大差异 1.8 分（Terminal-Bench evolve），其余 ≤0.6；Harvey LAB evolve 90.5/90.8，ID held-out 89.2/88.8；Frontier 22.0/22.0。
- **Table 8**（定性案例）：Coding R0-A 加“完成前验证审计 + 长任务非阻塞轮询” +3.93 被接受；R0-B 类似但 +1.69 分/+26.1% 成本被 cost rule 拒；R8-B -2.81 分虽省 13.6% 成本仍被 floor 拒；Engineering R2 对 “workdir must be an existing directory” 加有界恢复提示，122/244→128/244，+1.6% tokens 接受。
- **Table 9**（最终 harness 对比，Harvey）：Meta-Harness 730 词固定工作法，复述评分 rubric，evolve 最高但 OOD +0.9；TTHE 约 8,500 词协议块、其中约 1,000 词只适用 redline 体裁，OOD -1.7；RRSI 20 轮 32 个评估候选只接受 4 个 edit，都是 generic 的 pre-finalize 检查（覆盖/深度复检 + 三个 stdlib 探针读回交付物指出缺失），不含 rubric/领域词汇，可迁移到其他 benchmark。

### 读数注意（原文内部的小不一致）

- 摘要写 “up to 6.0 points … up to 4.3 points OOD”；README/Figure 3 的具体值是 6.0 和 4.3。
- 摘要/README 写 “30% fewer policy tokens than the unregularized evolution”；Table 2 数字是 3.80M→2.42M（约 36.3% 更少），项目页写 “−36% tokens”。它是**相对无正则进化**，不是相对未进化的 H0（H0 是 1.56M，RRSI 比 H0 多约 55%）。引用时不要写成“比不进化还省 token”。
- 代码/论文多次强调 L0/L1/L2 只是类比，不是优化对应范数惩罚目标；别把 RRSI 说成数学上加了 L0/L1/L2 loss。

## 4. 对本插件的映射（分析，不是论文验证）

1. **最贴合的对象是“自动学习/技能蒸馏/准则修订/人格慢沉淀”的升级过程，不是产品功能开关 auto**：RRSI 的前提是有可重复测量的 S（通过率/rubric 分）和 C（policy tokens），且候选是代码 diff。我们目前没有稳定的本地 S，也没法直接跑 8 个 benchmark；先别搬公式。
2. **可借的机制**（若要立项）：
   - 每个自动生成的技能/准则候选记录：component（prompt/记忆/技能/准则…）、hypothesis、diff/旧新文本、测量（用户是否改稿/是否纠正/是否复现成功）、成本（token/时间）——对应我们现有 `success_traces`/`playbook-events` 的增强版。
   - **critic 先行**：自动采纳前先筛“只对本次任务有效/硬编码具体数据/把任务答案写进记忆/空转/无界循环”；我们已有 `admission` 的敏感/注入/权威检查，但缺 benchmark-specific / 任务特化检查；可做“自动生成的技能/准则”专用 critic（规则优先，LLM 仅辅助）。
   - **pruner**：自动生成的 skill/规则按最近窗口 `g_t<=0` 标为候选删除；必须保留人工来源和可回滚，不删用户手写内容；目前技能只增不减（MAX_SKILLS=30 硬上限），这是与 RRSI 最接近的缺口（旧的 ledger 也提到过）。
   - **噪声下限/成本门**：只有“近期增益 > 本地噪声带”且 token/时间增长可接受才接受；我们的阈值（0.2 余弦、0.3 语用、8 条准则等）是工程值，没有 δ；要做得先有真实对照/重复测量。
   - **提案预算退火/结构化探索**：每次只允许少量独立改动（便于归因），停滞时探索未试模块——可作为后续自动进化批次的设计约束；现阶段插件连 S 都缺，不是优先级 1。
3. **不直接搬**：Python + Vertex AI + benchmark harness + git worktrees；且论文的 30% token 节省是相对无正则进化（见上），RRSI 仍比 H0 多花约 55% policy tokens；不能对用户说“加了它更省 token”。
4. **如果以后写进升级方案**：应作为“自动生成的技能/准则的 critic + pruner + 测量台账”一条独立想法，先补 `s`（本地可复算评分）再做；不要把它说成已验证能提升本插件。当前用户口径只到“学习论文和公开项目”，未要求入升级想法。

## 5. 未读/未做

- 未逐行读 `domains/*/adapter.py`、`third_party/*` 的完整实现与所有 prompt 明细；读了 README、核心 `rrsi/*.py`（schedule/selection/history/critic/components/config/calibrate/loop/propose 的关键路径）及三个域 `rrsi.json`、部分 SKILL/PATTERNS。项目页的 evolution explorer 交互数据未逐条点开。
- 未安装/未运行项目；未复现实验；未读论文 References 的 600 行（只读正文/附录/图表）。

---

**后续**：个人化 S_i 与“避免跑偏”的论文支撑核查见 [research-personal-rsi-guardrails.md](research-personal-rsi-guardrails.md)（2026-12-28）。

**再后续**：零依赖本地替换方案逐项对标（GEPA / ACE / SkillWeaver / LongMemEval / Zep / CriticGPT / confidence sequences / Hyperband / Pareto 修剪）见 [research-zero-dep-better-alternatives.md](research-zero-dep-better-alternatives.md)（2026-12-28）。
