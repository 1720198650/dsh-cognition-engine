# 零依赖本地替换方案：逐项查“有没有更好的做法”

- 日期：2026-12-28
- 问题：上一轮把 RRSI 的 8 个环节逐个替换成零依赖本地做法；再查论文/项目，看有没有比我们的替换方案更好的办法。
- 结论：**有，而且多数比“照 RRSI 改成小号版”更贴合我们的场景**。优先借：**GEPA（Pareto + 语言反思）**、**ACE（增量 playbook 防上下文坍缩）**、**LongMemEval（评估维度）**、**Zep/Graphiti（双时间账本）**、**CriticGPT（独立 critic，规则/验证优先）**、**time-uniform confidence sequence（连续监控不用固定 δ 硬切）**、**Hyperband（多保真早停）**、**Pareto 修剪（避免单标量误杀）**。
- 边界：这些是不同场景的证据；**没有一篇直接验证“本插件上 artifact-level RRSI”**，不能把它们的数字当我们的收益。

## 逐项对照

| # | 上一轮替换方案 | 更好的做法/项目 | 原文证据（摘要/数字） | 我们该怎么改 |
|---|---|---|---|---|
| 1 | 只演化数据产物（准则/技能/人格提案/注记） | **GEPA**（Genetic-Pareto）：对 prompt/上下文做语言反思进化，Pareto 前沿保留互补候选；**ACE**：把上下文当 evolving playbook，用结构化增量更新防坍缩；**SkillWeaver**：技能先实践、验证、固化成可复用 API | GEPA：六任务平均超 GRPO 6%、最多 20%，rollout 少至 1/35；超 MIPROv2 10%+；ICLR 2026 Oral，代码 github.com/gepa-ai/gepa。ACE：agent +10.6%、finance +8.6%，无标注也可借执行反馈；ICLR 2026。SkillWeaver：WebArena / 真实网站相对成功率 +31.8% / +39.8% | **别只做“RRSI 的数据版”**：准则/人格/注记用 ACE 式逐条增改 + 计数；prompt/技能候选走 GEPA 式反思 + Pareto（多目标，适合每用户 S_i）；技能尽量带可验证的样例/执行检查，学 SkillWeaver 的 practice 环节 |
| 2 | 用现有 llmProvider/llmModel 或纯规则，离线跑 | **规则/执行验证优先，LLM critic 独立于生成器**；学 **CriticGPT** 的“critic 只审查、不生产”，并保留人类复核/多模型复核 | CriticGPT（arXiv:2407.00215）：在自然出现的 LLM 代码错误上，模型 critique 63% 情况优于人类 critique、抓到更多 bug；但会**幻觉 bug**，人机团队抓到数量相近而幻觉更少。Self-Preference Bias（2410.21819）：LLM 偏爱自己熟悉/低困惑度文本 | 继续零依赖：不训练 critic；把现有路由里不同模型/不同提示当独立 critic，**能跑测试/校验就先跑**，LLM 只做语义筛；高风险自动变更留人工抽检；别让生成者给自己打最终分 |
| 3 | 本地真实任务集（改稿 diff、发版六步、重复纠正、成功轨迹）+ held-out | **LongMemEval** 的五维长期记忆评估：信息抽取、多会话推理、**时序推理、知识更新、拒答（abstention）**；个人化评估可再用 LaMP/PersonalLLM 思路 | LongMemEval（arXiv:2410.10813，ICLR 2025）：500 题；商用助手/长上下文 LLM 在持续交互上准确率下降约 30%；代码 github.com/xiaowu0162/LongMemEval | 保留用户真实任务为主 S_i；把 LongMemEval 五维当本地测试设计清单，补上“知识更新/时序/该拒答”的 smoke；不要拿公共 benchmark 当个人 S_i 的替代 |
| 4 | 原子写、快照、回滚、审计；每个候选存旧值/新值/假设/结果；撤销读快照 | **append-only 账本 + 不可变快照**：不是二选一，账本是事实源、快照负责恢复、派生索引可重建；学 **Zep/Graphiti 双时间**（何时为真/何时得知） | Zep（arXiv:2501.13956）：Graphiti 保留 historical relationships；DMR 94.8% vs MemGPT 93.4%，LongMemEval 最高 +18.5%、延迟降 90%；项目页称每条事实保留“何时为真/何时学到”两条时间线；旧事实被矛盾时关闭但保留 | 不引入 DB/Git worktree：新增 `cognition-evolve-ledger.jsonl`（一行一候选/一 edit，只追加），快照+sha256 做恢复，索引可重建；把“旧事实关闭但不删”推广到自动生成的准则/技能，用户手写内容不动 |
| 5 | 确定性规则先，可选 LLM critic；拒任务特化/硬编码/空转/诱导自评/污染记忆/无界循环 | **验证优先（executable tests/replay）→ 独立 LLM critic → 高风险人工/多模型抽检**；critique 要指出 diff 中的具体证据并可弃权 | CriticGPT（同上）：critic 能抓更多 bug 但会编造 bug；人机团队更好。RRSI critic 的六类拒因可沿用（读 diff、不读提案） | 把 critic 分成两层：A 确定性（不可变检查、schema、预算、禁止词、泄漏/污染规则，永远先跑）；B 独立 LLM（只出“理由+证据片段+风险等级”，无最终否决权）；B 不通过只进候选记录，不直接改生产数据；最终验收仍靠留出评估 S_i |
| 6 | δ 由同基线重复测量得出；成本 token/时间超预算不接纳 | 固定 δ 适合离线一轮评审；**连续监控/反复看结果**改用 **time-uniform confidence sequences**（随时看都有效的区间）+ 多目标 Pareto 约束（别把多个目标硬折成一个成本门） | Howard et al.（arXiv:1810.08240，Ann. Statist. 2021）：confidence sequence 在无界时间范围上一致有效，宽度趋于 0，非渐近；支持任意停时。代价是小样本区间会很宽、门很难开 | 先保留 RRSI 式 δ 做离线门；若做长期自动门，改用/并存 anytime-valid 界（简单经验 Bernstein 界起步），**样本少就保持 shadow、不放开**；成本门只作硬预算，不用“分数涨一点就多花钱”的自动换算了事 |
| 7 | 每轮少量改动（退火），停滞时轮换没试过的组件；只离线 | **Hyperband / successive halving 多保真评估**：便宜阶段先淘汰差的，再给幸存者更多评估预算；探索用现有 Thompson sampling/contextual bandit；候选池用 Pareto 前沿保留互补者 | Hyperband（arXiv:1603.06560，JMLR 2018）：自适应资源分配+早停，作为纯探索无限臂 bandit；相比 Bayesian optimization 在深度学习/核方法整套问题上最高一个数量级加速 | 零依赖实现两级：规则+crtitic+1–2 个代表性任务做 cheap screen，只有幸存者上完整本地评估；探索名额用现有 Thompson 采样，不照搬 RRSI 固定 m_draft；别把所有候选都全量评估烧 token |
| 8 | 自动生成的技能/规则近期无正收益 → 归档（软删除可恢复）；用户手写永不动 | **多目标 Pareto 修剪**：只在所有目标上被支配才淘汰，保留“更慢但更准”之类互补者；ACE 的增量/计数与 **MemoryBank 遗忘曲线**（时间+相对重要性）可作参考 | GEPA：保留 Pareto frontier、组合互补 lessons；ACE：bullet 计数 + 增量更新避免 context collapse；MemoryBank（arXiv:2305.10250）：按时间流逝 + 记忆相对重要性遗忘/强化 | 单标量 `g_t<=0` 会误杀在个人 S_i 某维度有价值的技能/准则；改为**Pareto 支配才归档**（至少保留一个维度不劣），并保留人工来源条目不淘汰；记忆事实的衰减可用时间+重要性，但别照搬 Ebbinghaus 常数 |

## 推荐采用顺序（零依赖前提）

1. **先借 LongMemEval 五维 + 个人留出任务**：没有可信评估，后面全是空转。把“知识更新、时序、拒答”补进本地验收。
2. **账本改 append-only + 快照**：一项小工程量，立刻获得可审计/可回滚/可归因，再谈自动。
3. **critic 分层**：确定性验证 → 独立 LLM critic（不同模型/prompt，带证据与弃权）；不把 CriticGPT 的 63% 当我们的数字（它是训练过的代码 critic）。
4. **准则/注记/人格提案先用 ACE 式增量；prompt/技能候选再试 GEPA 式 Pareto 反思**；技能要 executable 校验才学 SkillWeaver，不强求全变 API。
5. **门控**：离线用 RRSI 式 δ；线上连续评估用 anytime-valid 区间；预算用 Hyperband 式 two-stage，不搞全量烧钱。
6. **pruner 最后开**：Pareto 支配 + 软删除 + 用户手写永不动；先只归档自动生成、长期零正收益的。

## 诚实边界

- GEPA / ACE / SkillWeaver 的涨幅来自它们的任务和设定（prompt/agent/web），不是本插件；SkillWeaver 的 +31.8%/+39.8% 是 WebArena/真实网站相对成功率，不是记忆注入收益。
- CriticGPT 是**RLHF 训练过的代码 critic**，不是“随便换一个模型就能同效”；我们只能借“独立 critic+人类/规则复核、警惕幻觉”的设计。
- LongMemEval 是公共 benchmark，不是你的 S_i；它只提供维度清单/回归测试，不替代用户自己的改稿、纠正、回退信号。
- Zep/Graphiti 是托管图数据库架构，我们只用“账本+时序保留”的思想，不引入 DB/服务依赖。
- Hyperband 是超参搜索；借到本插件是“多保真早停”的工程类比，不是它证明了自动规则进化会变好。
- confidence sequence 保证的是**覆盖概率/随时有效**，不是“自动更好”；它会让小样本更保守、更少误放行。
- 本轮没有实现、没有跑本地实验；没有论文直接验证“零依赖 artifact-level RRSI”。

## 参考

- GEPA: https://arxiv.org/abs/2507.19457 ；代码 https://github.com/gepa-ai/gepa
- ACE: https://arxiv.org/abs/2510.04618
- SkillWeaver: https://arxiv.org/abs/2504.07079
- CriticGPT / LLM Critics Help Catch LLM Bugs: https://arxiv.org/abs/2407.00215
- Self-Preference Bias: https://arxiv.org/abs/2410.21819
- LongMemEval: https://arxiv.org/abs/2410.10813 ；代码 https://github.com/xiaowu0162/LongMemEval
- Zep: https://arxiv.org/abs/2501.13956
- Hyperband: https://arxiv.org/abs/1603.06560
- Time-uniform confidence sequences: https://arxiv.org/abs/1810.08240
- MemoryBank: https://arxiv.org/abs/2305.10250
- RRSI: https://arxiv.org/abs/2609.24972
