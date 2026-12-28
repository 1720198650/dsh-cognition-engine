# 升级想法未查支撑项：补查记录（2026-12-28）

范围：`docs/plan-group-owner-persona-growth.md` 中此前标为“未查支撑/待查支撑/待查”的项目——§1–§9（人格自动慢沉淀与自动门禁）、§11（GRW-07 路径触发项目规则）、§12（GRW-08 立场工具护栏）、GRW-06/11/16 的本地阈值/校准。只补文献与项目依据；没有本地实验，不宣称效果。

## 1. §1–§9 人格自动慢沉淀（对应 §7 的 7 个问题）

| §7 问题 | 查到什么 | 对设计的结论/边界 |
|---|---|---|
| 1. 自动改写自我模型/人格是否真提升行为或能力？ | **Zheng et al. arXiv:2311.10054（Findings EMNLP 2024）**：162 个角色（6 种人际关系 × 8 个专业领域）、4 个 LLM 家族、2,410 道事实题；加 persona 整体**不提升**表现，单角色效果 largely random，自动挑最佳 persona 不比随机好。**ANCHOR（Venkit et al. arXiv:2607.28818）**：2,008 段对话、27 个人格、9 种交互日程、3 种记忆设置、4 个模型；“人格塌缩/行为漂移”普遍；轨迹准确率平均仅 **44.4%**，用户状态召回接近四选一随机；问卷保持度与实际 turn 行为不一致、对评审者敏感；没有测试配置能一致保持。 | 自动改人格**不能当能力提升**，只能作为身份/偏好/边界的慢变更；衡量必须看行为回放，不能只靠自评问卷；改人格有漂移风险，需更强门禁，先 shadow。 |
| 2. 哪些进人格，哪些进准则/技能/语用/语感/沉积？ | **CoALA（Sumers et al. arXiv:2309.02427，TMLR）**：模块化记忆组件（working/episodic/semantic/procedural）与动作空间。**SSGM（Lam et al. arXiv:2603.11768）**：记忆演化应与执行解耦，consolidation 前做一致性验证、时间衰减、动态访问控制。 | 人格=稳定身份/偏好/边界；准则/技能=程序性做法；语用=场合化教训；原始聊天、被拒候选、单次反思不入人格。分区有理论依据；是否有收益仍要本地对照。 |
| 3. “进步”用什么指标、如何避免自评循环？ | **Huang et al. arXiv:2310.01798（ICLR 2024）**：无外部反馈时，LLM 内在 self-correction 往往失败，推理表现甚至会下降。**Self-Preference Bias（Wataoka et al. arXiv:2410.21819）**：LLM judge 偏好自己熟悉/低困惑度文本。**ANCHOR**：人格 enactment、轨迹召回、evaluator 来源、部署上下文要分开，不要合成单一 stability/trust 分。 | 指标用可核对外部信号：重复纠正率、任务成功率、有害率、行为回放、漂移告警；LLM 自评只能作附加信号；人格自述与行为分开测，注明评审者来源。 |
| 4. 自动门禁阈值、成本、误杀/漏放、确定性检查与 LLM 判官分工 | **RAIL Guard arXiv:2607.16215**：闭环修复 96.9% 收敛 vs block-and-retry 49.1%；但最高收敛方法效用降 22.3%；反馈驱动自修复 86.6% 收敛、效用无显著损失（p=0.177）；**pre-tool-call evaluation 降低不安全执行 33%**（p=0.007），任务完成无影响；Transparency/Accountability/Inclusivity 等结构维度失败率 93.0%/92.8%/82.5%，需架构改动。**SafeHarbor arXiv:2605.05704（ICML 2026）**：静态 guideline 会过度拒绝；上下文感知的动态规则+层级记忆可兼顾，GPT-4o 良性效用 63.6%、有害拒答 >93%。**RRSI 2609.24972**：δ 由基线重复评估估，成本门+噪声门。**CriticGPT 2407.00215**：独立 critic 有效但会幻觉 bug。 | 确定性/可复算检查先；LLM 判官只作附加、不单独放行；优先“修复/改写后再检”（RAIL，但不取最高收敛那档的效用损失）；规则按上下文注入以免过度拒绝；样本少时门更严并 shadow；δ 不能拍脑袋，先用本地基线。 |
| 5. 防止错误反思/被拒候选进人格；旧证据过期、冲突、遗忘 | **Huang 2310.01798**（内在自纠不可靠→要有外部信号）；**SSGM 2603.11768**（consolidation 前一致性验证/时间衰减/访问控制，防语义漂移与拓扑泄漏）；**CleanRM 2610.21138**（偏好反馈有样本级噪声）；**Adaptive Personalization 2610.40930**（偏好会不确定/显式修改）；**MemoryBank 2305.10250**（时间+相对重要性遗忘）；**Zep 2501.13956**（旧事实关闭保留，双时间）。 | 被拒候选/单次反思永不入人格；入人格前过一致性/冲突检查与时间窗；旧证据衰减但保留历史；用户显式改口径覆盖旧推断；LLM 自评/自纠不算外部证据。 |
| 6. 隐私：human 块与个人信息不得自动汇总进候选/UI/日志 | **SSGM 2603.11768**：敏感上下文被固化进长期存储会形成拓扑性知识泄漏；consolidation 前动态访问控制。**Audience-Bound Persistent Memory（Liu，arXiv:2609.36373）**：记录保留原始受众，派生记录保留来源限制，分享需对每个来源有权限；每次请求（含重试/重启）重查权限与来源；10,000 条生成历史/200,000 个上下文无未授权记录，无 scope 检索为 82% 上下文含未授权；仅检索时检查或过期授权会暴露已撤回记录。 | `human` 块按“用户专属受众”隔离：不进入自动候选/摘要/UI/日志/训练；派生记忆保留来源限制；每次注入/查询重查权限与撤回；隐私门优先于自动化。该文是合成历史实验，需本地实现审计。 |
| 7. 自动写入后的可逆性、审计粒度、灰度期与回滚 | **RRSI 2609.24972**（逐 edit 历史 + git commit 可回退）；**Zep 2501.13956**（双时间/保留历史，矛盾时关闭旧事实）；**SSGM 2603.11768**（演化与执行解耦）；**HAI Guidelines CHI 2019** G8/G9/G16（可忽略/可纠正/后果可见）；**Howard et al. 1810.08240**（连续监控用 anytime-valid 区间）；RAIL Guard 反馈修复。 | 没有直接研究“人格自动回滚”的论文；工程上保留快照+审计+观察窗+自动回滚+可见日志；门禁失败保持原状；每次变更写旧值/新值/证据/回滚点；观察窗指标变差自动回退。 |

**§1–§9 总评**：方向（模块统合、分层沉淀、自动门禁）有理论和局部证据；**“自动改人格能提升能力”没有支撑，且有反证（人格 prompt 不提升客观任务；长程人格/行为不稳定）**。因此 GRW-01/02 方向合理；GRW-03 必须定位成“身份/边界/偏好慢变更 + 行为回放验证”，不能当能力增强；阈值只能本地标定。

## 2. §11 GRW-07 路径触发项目规则

- **产品先例**：Claude Code `.claude/rules` 的 `paths`；GitHub Copilot 的 path-specific instructions（`applyTo`）。说明路径级规则是实际存在的产品模式，但不是效果证明。
- **直接实证偏负 / 需谨慎**：
  - **Evaluating AGENTS.md（Gloaguen et al. arXiv:2602.11988v3）**：在 SWE-bench 等设置（含 LLM 生成与开发者提交的 context files）中，提供 context files **不普遍提升任务成功率**，平均推理成本 **+20% 以上**；模型确实会遵循其中的指令，但 repository overviews 无帮助；作者结论是 context files 适合非标准编码实践，任何提升性能的尝试都应严格评估后再部署。
  - **Agent Instruction Files 实证（Shanto et al. arXiv:2611.02383）**：3,387 个文件 / 1,000 个 GitHub 仓库 / 4 种格式；42.2% 的多格式仓库并存多种指令文件；386 对人工检查的对应章节中 **16.1% 指引不一致**；40.4% 文件只有一个修改事件（维护不足）；模板指导可把结构类别覆盖从 18.7% 提到 82.8%（说明结构问题，不是任务成功率）。
- **间接支持**：Lost in the Middle / Dynamic Cheatsheet / AWM 反证支持“按需、少而精注入”，但不是路径规则本身的因果证据。
- **结论**：GRW-07 的“路径触发”只是产品先例+间接依据；直接证据缺且 AGENTS.md 有负结果。保留为想法，不默认乐观；上线前必须本地 A/B：相同任务下路径规则 vs 无规则 vs 全量注入，量任务成功率、纠正率、token；同时要防多来源规则冲突（16.1% divergent）与维护腐烂。

## 3. §12 GRW-08 立场→工具护栏

- **RAIL Guard（arXiv:2607.16215）**：pre-tool-call evaluation 降不安全执行 33%（p=0.007），对任务完成无影响；反馈驱动自修复 86.6% 收敛且无显著效用损失；但最高收敛方法效用降 22.3%；结构维度需架构性措施。→ 支持“动作前门 + 修复反馈”，不要只做阻断；警惕效用代价。
- **Progent（arXiv:2504.11703）**：把权限写成覆盖工具名与参数的符号规则；每个工具调用用**确定性过程**检查，按最小权限；LLM 生成初始策略并在执行中提议更新，每次更新经 SMT 判定为收缩（自动应用）或扩张（需显式批准），保持单调约束；AgentDojo/ASB 上降低攻击成功率且保持效用。→ 比简单关键词匹配更好：结构化规则（工具/参数/状态），确定性检查；**规则扩张必须用户批准**，收缩可自动。
- **SafeHarbor（arXiv:2605.05704，ICML 2026）**：静态 guideline 易过度拒绝；上下文感知规则 + 层级记忆动态注入，training-free、plug-and-play；GPT-4o 良性效用 63.6%、有害拒答 >93%。→ 规则按场合/上下文动态注入，别一刀切全禁；有过度拒绝指标。
- **AgentSpec（arXiv:2503.18666，ICSE 2026）**：运行时约束 DSL（trigger/predicate/enforcement），代码 agent 场景阻止 >90% 不安全执行、具身任务消除危险动作、AV 100% 合规，毫秒级开销；LLM 生成规则的 precision 95.56%/recall 70.96%（具身）。→ 可零依赖实现轻量规则 schema+确定性执行；LLM 可提议规则但不能单独当保证。
- **本地依据**：`docs/guardrail-configurability.md` 已记录 RAIL/SafeHarbor/CACM；DSH `tools/pre-execute` 支持 allow/deny/cancel/ask。**边界**：这些论文测的是 agent 内容/工具调用安全（不同场景），非我们插件、非个人立场；数字不能搬运；立场不要变成全禁，需 audit/soft/ask/deny 分级 + 过度拒绝监控。

## 4. GRW-06 / GRW-11 / GRW-16 的阈值/校准

- **没有论文给出本插件阈值数字**；能查到的是方法：
  - RRSI：δ 由重复评估不变基线估计（空差异分布），成本门 β0/β1 由本地 evolve 集选且不调 held-out；
  - Howard et al. 1810.08240：连续监控用 time-uniform confidence sequence，随时看都有效，小样本区间更宽（更保守）；
  - Hyperband 1603.06560：多保真早停分配评估预算；
  - RRSI Table 6/7：按任务配对 bootstrap + 独立重复搜索验证稳定性。
- **状态**：方法支撑已查；具体数值/触发率只能本地数据基线后标定；不能把论文的 δ=0.017/0.004/0.020 搬到本插件。

## 5. 总边界

- 没有任何本轮论文证明“本插件的人格自动慢沉淀、路径规则、立场护栏”有效；有支持也有明确反证/负结果（尤其人格 prompt 与 AGENTS.md）。
- 2026-12-28 多篇为预印本（ANCHOR、SSGM、Audience-Bound、AGENTS.md、Instruction Files、RAIL Guard 等）；引用按摘要原文，不假装同行评审全部通过。
- 不含本地实现/本地对照；下一步仍是先测量（GRW-12）再门控。

## 参考（2026-12-28 核对摘要）

- Zheng et al. Personas in system prompts: https://arxiv.org/abs/2311.10054
- ANCHOR persona collapse/drift: https://arxiv.org/abs/2607.28818
- LLMs Cannot Self-Correct Reasoning Yet: https://arxiv.org/abs/2310.01798
- CoALA: https://arxiv.org/abs/2309.02427
- SSGM memory governance: https://arxiv.org/abs/2603.11768
- Audience-Bound Persistent Memory: https://arxiv.org/abs/2609.36373
- RAIL Guard: https://arxiv.org/abs/2607.16215
- SafeHarbor: https://arxiv.org/abs/2605.05704
- Progent: https://arxiv.org/abs/2504.11703
- AgentSpec: https://arxiv.org/abs/2503.18666
- Evaluating AGENTS.md: https://arxiv.org/abs/2602.11988
- Agent Instruction Files empirical: https://arxiv.org/abs/2611.02383
- Claude Code rules（产品先例）: https://code.claude.com/docs/en/memory.md
- 其余：RRSI 2609.24972、CriticGPT 2407.00215、Self-Preference Bias 2410.21819、CleanRM 2610.21138、MemoryBank 2305.10250、Zep 2501.13956、Adaptive Personalization 2610.40930、HAI Guidelines CHI 2019 DOI 10.1145/3290605.3300233、Howard 1810.08240、Hyperband 1603.06560
