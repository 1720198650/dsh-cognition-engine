# 引用文献与项目清单

> 本文件收录插件源码注释中引用的全部论文与项目，按 arXiv 编号排序。
> 共 `115` 条（按「论文 × 模块」计）。

| arXiv / DOI | 名称 | 用在哪个模块 | 它支撑了什么 |
|---|---|---|---|
| `2302.12173` | (未标注名字) | `extract.ts` | 依据：间接提示注入（Greshake et al., arXiv:2302.12173）；AgentDojo（arXiv:2406.13352） |
| `2305.16291` | Voyager | `bandit.ts` | **Voyager（arXiv:2305.16291）**：技能库的价值是 |
| `2305.16291` | (未标注名字) | `index.ts` | 依据 Voyager（arXiv:2305.16291）：`an ever-growing skill library ... for storing |
| `2308.10144` | ExpeL | `contrast.ts` | **ExpeL（arXiv:2308.10144）**：经验要含成功与失败。只有单模式学习时， |
| `2308.10144` | (未标注名字) | `episode.ts` | ExpeL（AAAI 2024, arXiv:2308.10144）： |
| `2310.11511` | (未标注名字) | `index.ts` | Self-RAG（arXiv:2310.11511）的 ISREL：先判「本地这条 d 对问题 x 是否 relevant」。 |
| `2310.11511` | Self-RAG | `lookup_route.ts` | **Self-RAG（arXiv:2310.11511，ICLR 2024）**： |
| `2403.08978` | (未标注名字) | `index.ts` | 结构依据 AutoGuide（arXiv:2403.08978）：guideline 要「遵循条件结构、 |
| `2404.13076` | (未标注名字) | `playbook.ts` | 模型自评普遍偏向自己（arXiv:2404.13076）；无参照判官打的是「像不像对」而不是「对不对」 |
| `2405.14831` | (未标注名字) | `memory.ts` | `personalized PageRank` 做单步多跳，见 arXiv:2405.14831）。 |
| `2406.13352` | (未标注名字) | `extract.ts` | 依据：间接提示注入（Greshake et al., arXiv:2302.12173）；AgentDojo（arXiv:2406.13352） |
| `2408.08631` | (未标注名字) | `index.ts` | 支撑：arXiv:2408.08631（摘要原文）——role-playing prompts |
| `2410.07137` | Cheating Automatic LLM Benchmarks | `cpe.ts` | 依据：ICLR 2025 Oral《Cheating Automatic LLM Benchmarks》(arXiv:2410.07137)—— |
| `2501.13956` | (未标注名字) | `memory.ts` | 对应 Zep/Graphiti 给旧边打 t_invalid 时记录失效原因的做法（arXiv:2501.13956）。 |
| `2501.19393` | s1 | `correction.ts` | **正面** s1（arXiv:2501.19393）：`appending "Wait" multiple times … leads the model |
| `2502.12110` | (未标注名字) | `memory.ts` | 依据 arXiv:2502.12110（A-MEM，NeurIPS 2025）： |
| `2504.19413` | (未标注名字) | `inbox.ts` | - Mem0（arXiv:2504.19413）：写入用显式操作 **ADD / UPDATE / DELETE / NOOP**—— |
| `2505.06120` | LLMs Get Lost In Multi-Turn Conversation | `assumptions.ts` | 依据：arXiv:2505.06120《LLMs Get Lost In Multi-Turn Conversation》—— |
| `2505.06120` | (未标注名字) | `index.ts` | 依据 arXiv:2505.06120：模型走错方向后不会自己回头，得靠外部信号打断。 |
| `2506.04210` | Mirage | `correction.ts` | **反证** Mirage（arXiv:2506.04210, NeurIPS 2025）：`accuracy on GSM8K drops sharply |
| `2506.04210` | (未标注名字) | `index.ts` | 依据 Mirage（arXiv:2506.04210, NeurIPS 2025）： |
| `2506.04210` | 依据 Mirage | `usage.ts` | **这是「预算不够」的唯一硬信号。** 依据 Mirage（arXiv:2506.04210）： |
| `2506.04210` | 但 Mirage | `usage.ts` | **但 Mirage（arXiv:2506.04210, NeurIPS 2025）给了强反面证据**： |
| `2508.03341` | (未标注名字) | `episode.ts` | - Nemori（arXiv:2508.03341）：`extract facts every turn produces noisy, redundant stores` |
| `2508.07742` | 规则式冲突优先级 | `conflict.ts` | **规则式冲突优先级（arXiv:2508.07742）**： |
| `2510.01171` | (未标注名字) | `reflection.ts` | 语言化采样（Verbalized Sampling, arXiv:2510.01171）：先给 3 条候选批判并各自标概率，\n// 再取概率最高的那条展开。免训练、成本只多一点，但能明显减少「只挑最顺的一种反驳」。\n |
| `2511.23092` | (未标注名字) | `playbook.ts` | 证据：自评与奖励耦合会诱发 wireheading（arXiv:2511.23092）； |
| `2512.10696` | (未标注名字) | `episode.ts` | ReMe（arXiv:2512.10696）： |
| `2512.16962` | (未标注名字) | `episode.ts` | MemoryGraft（arXiv:2512.16962）：被投毒的**程序性记忆**会当作「过去成功经验」被复用， |
| `2602.01532` | PRISM | `correction.ts` | **PRISM（arXiv:2602.01532）**：把「要不要主动介入」当成**成本敏感决策**—— |
| `2602.01532` | (未标注名字) | `proactive.ts` | 依据 PRISM（arXiv:2602.01532）的 slow-margin 消融： |
| `2602.05892` | (未标注名字) | `cpe.ts` | - ContextBench（arXiv:2602.05892）：`Agents often inspect gold-relevant code but |
| `2602.16943` | Mind the GAP | `index.ts` | **Mind the GAP（arXiv:2602.16943）**：加强约束确实有效—— |
| `2602.17913` | (未标注名字) | `index.ts` | TierMem（arXiv:2602.17913）把根因叫 **write-before-query barrier**： |
| `2602.22302` | (未标注名字) | `index.ts` | 依据 Agent Behavioral Contracts（arXiv:2602.22302）： |
| `2602.22302` | Agent Behavioral Contracts | `self_check.ts` | **Agent Behavioral Contracts（arXiv:2602.22302）**： |
| `2603.02473` | Diagnosing Retrieval vs Utilization | `episode_recall.ts` | - **Diagnosing Retrieval vs Utilization（arXiv:2603.02473）**：`retrieval method is the |
| `2603.11768` | (未标注名字) | `wiki_incremental.ts` | - SSGM（arXiv:2603.11768）：反复全量摘要会语义漂移 → 所以只做 patch。 |
| `2603.25620` | (未标注名字) | `persona_drift.ts` | **PICON**（arXiv:2603.25620）： |
| `2604.07894` | TSUBASA | `persona.ts` | **TSUBASA（arXiv:2604.07894）** 说清了这个能力的产品价值： |
| `2604.21505` | (未标注名字) | `ambiguity.ts` | 依据：arXiv:2604.21505《Clarity Is Not Assumed: Understanding LLM-Based Code Generation |
| `2604.21748` | (未标注名字) | `event_memory.ts` | ACL 2026 Short Papers, pp.122–146（arXiv:2604.21748）。 |
| `2605.05704` | (未标注名字) | `index.ts` | 依据 SafeHarbor（arXiv:2605.05704）：静态规则会 `over-refusal of benign |
| `2605.10064` | MAGE | `bandit.ts` | **MAGE（arXiv:2605.10064，NeurIPS 2026）**： |
| `2605.10064` | (未标注名字) | `playbook.ts` | 依据 MAGE（arXiv:2605.10064）式 (1) 的 `λ > 0`，但**具体值是我们的**： |
| `2605.16650` | SKG-Eval | `conflict.ts` | **SKG-Eval（arXiv:2605.16650）**： |
| `2605.20173` | (未标注名字) | `episode_store.ts` | arXiv:2605.20173（Runtime Architecture Patterns）点名了一个 failure mode——**replay divergence**： |
| `2605.21997` | The Log is the Agent | `episode_store.ts` | - **The Log is the Agent（arXiv:2605.21997）**：`The append-only event log is the source of |
| `2605.25971` | (未标注名字) | `proactive_scan.ts` | 投递决策（ProAct arXiv:2605.25971 式 3.4 的 d_z）。 |
| `2605.25971` | ProAct | `proactive_scan.ts` | 依据：ProAct（arXiv:2605.25971）式 3.2 |
| `2605.26778` | ：《The Attribution Blind Spot》 | `cpe.ts` | **诚实边界**：《The Attribution Blind Spot》（arXiv:2605.26778）明确说 |
| `2606.14068` | GAMA-Bench | `bias_audit.ts` | **GAMA-Bench（arXiv:2606.14068）**原文： |
| `2606.14068` | 来源：GAMA-Bench | `bias_audit.ts` | **来源：GAMA-Bench（arXiv:2606.14068）**—— |
| `2606.14068` | (未标注名字) | `bias_audit.ts` | '五维度借自 GAMA-Bench 的性别偏差研究（arXiv:2606.14068），' + |
| `2606.14589` | (未标注名字) | `read_failure.ts` | **arXiv:2606.14589《When Errors Become Narratives: A Longitudinal Taxonomy of Silent |
| `2606.17591` | (未标注名字) | `correction.ts` | 依据 Insights Governance（arXiv:2606.17591）：evidence 层要回哺 rules 层， |
| `2606.27669` | DiscoBench | `correction.ts` | **DiscoBench（arXiv:2606.27669）** 三条结论： |
| `2606.27669` | (未标注名字) | `correction.ts` | 依据 DiscoBench（arXiv:2606.27669）：`ambiguity detection and effective |
| `2607.05904` | (未标注名字) | `playbook.ts` | （arXiv:2607.05904）。所以自报只作为线索展示，决策只认外部信号。 |
| `2607.16215` | RAIL Guard | `admission.ts` | - **RAIL Guard（arXiv:2607.16215）**：阻断重试只有 **49.1%** 收敛， |
| `2607.28576` | (未标注名字) | `reflection.ts` | （arXiv:2607.28576 里 Reflexion 在小模型上从未触发过一次重试）； |
| `2608.01149` | PATH-Bench | `contrast.ts` | **PATH-Bench（arXiv:2608.01149）**：`strong transfer does not ensure retention`—— |
| `2608.01149` | (未标注名字) | `task_memory.ts` | ## 依据（PATH-Bench, arXiv:2608.01149） |
| `2608.28623` | (未标注名字) | `index.ts` | 依据 arXiv:2608.28623：谄媚 = 同意用户胜过证据，裸断言就能让模型 57.91% 屈服； |
| `2608.28623` | 谄媚研究 | `memory.ts` | **谄媚研究（arXiv:2608.28623）**：`sycophancy, the tendency of a model to agree |
| `2609.20474` | (未标注名字) | `episode.ts` | "How Do Agent Harnesses Create Value?"（arXiv:2609.20474）实测： |
| `2609.22120` | Success Leaves Detours | `success_trace.ts` | - **Success Leaves Detours（arXiv:2609.22120）**：成功轨迹里也有 |
| `2609.36414` | (未标注名字) | `index.ts` | 软删的数据还在磁盘上。arXiv:2609.36414（DeLLM）明确说 |
| `2609.37725` | CLM | `context_note.ts` | **CLM（arXiv:2609.37725）**：`treating the context as a file and allowing the model |
| `2609.37725` | (未标注名字) | `index.ts` | - CLM（arXiv:2609.37725）`prefix-reuse FLOPs`：trajectory-wide 的 decode/prefill/re-prefill 成本。 |
| `2610.02002` | Mem++ | `entity_extract.ts` | **Mem++（arXiv:2610.02002）**： |
| `2610.05732` | Provenance-Aware Cascading Memory Invalidation | `memory.ts` | **arXiv:2610.05732《Provenance-Aware Cascading Memory Invalidation》**： |
| `2610.05732` | (未标注名字) | `memory.ts` | arXiv:2610.05732：不做级联 → 受影响召回降到 0.00、过期内容留在上下文。 |
| `2610.06522` | 《Anatomy of LLM Sycophancy》 | `memory.ts` | **《Anatomy of LLM Sycophancy》（arXiv:2610.06522）**： |
| `2610.31307` | Subgoal-aware | `skill.ts` | **Subgoal-aware（arXiv:2610.31307）**：技能的步骤粒度应该是 |
| `2610.31307` | Subgoal-aware Memory Graph | `success_trace.ts` | - **Subgoal-aware Memory Graph（arXiv:2610.31307）**：粒度依据—— |
| `2610.33605` | Retrieval Failure Versus Generation Failure | `cpe.ts` | - 《Retrieval Failure Versus Generation Failure》（arXiv:2610.33605）： |
| `2610.34425` | CTXAgent | `context_note.ts` | **CTXAgent（arXiv:2610.34425）**：`curate_context (drop=[{id, note}])` — |
| `2610.34491` | (未标注名字) | `effort.ts` | （arXiv:2610.34491）——三个发现，决定了「不拉满」： |
| `2610.34491` | What Effort Level Should I Choose? | `index.ts` | - **What Effort Level Should I Choose?（arXiv:2610.34491）**：更高的 effort 会让 |
| `2610.36308` | (未标注名字) | `event_memory.ts` | 上限照 RET-10 的教训定（CMI, arXiv:2610.36308：证据从 64 扩到 512 tokens， |
| `2610.36991` | SpectRAG | `entity_inject.ts` | **SpectRAG（arXiv:2610.36991）**： |
| `2611.05306` | (未标注名字) | `brief.ts` | 结构依据：arXiv:2611.05306 附录 A — 好的压缩不是摘要历史，而是为下一步执行挑的简报： |
| `2611.11560` | (未标注名字) | `correction.ts` | 依据 LiveAsset（arXiv:2611.11560）：意图资产要能判断"何时适用"。 |
| `2611.11929` | (未标注名字) | `sources.ts` | SoMem（arXiv:2611.11929）的要点：**Source 只追加、永不修改**； |
| `2611.13457` | (未标注名字) | `index.ts` | 这也是 Coco（arXiv:2611.13457）的做法：把高频观察压成紧凑结构化表示。 |
| `2611.29062` | (未标注名字) | `recall_guidance.ts` | 依据 HyperHarness（arXiv:2611.29062）把检索拆成两段： |

---

## 项目（非论文）

以下开源项目的设计被直接借鉴：

| 项目 | 借鉴了什么 |
|---|---|
| Anthropic Agent Skills | SKILL.md 规范、description 作为 auto-discovery 输入、人工审查清单 |
| Voyager (TMLR 2024) | skill library 的存与取、技能的可组合性 |
| skills.sh | 技能目录与检索（160 万 skill 的生态现状） |
| Cordis | DSH 插件运行时（Service / Event / Slot） |
| SoMem | 来源账本（Source 层）的不可变设计 |
| memoripy | 记忆准入判定（admission） |
| lm-evaluation-harness / SWE-bench / Inspect / promptfoo | 评测原则（eval） |
| tufte-viz | 数据墨水比、去 chartjunk |
| GitHub Primer | 产品级高密度信息设计 |
| W3C Design Tokens | 三层 token 结构 |

<!-- v0.16.66 新增引用（本次升级批次 S0–S4 + LINK-08b） -->
| `2510.11967` | Context-Folding | `segment.ts` | 摘要对齐子任务边界、效用实现后再压缩（ICML 2026） |
| `2506.15672` | SwarmAgentic | `auto_scheduler.ts` | 缺陷分类学（Flaw Identification）：名字模糊/缺语义/上下文不完整/冗余/结果错位 |
| `2603.25158` | Trace2Skill | `auto_scheduler.ts` | 多条轨迹「归纳」成声明式技能，不是复述单条（ACL 2026 EMNLP） |
| `2601.09636` | PersonalAlign / HIM-Agent | `intent_entropy.ts` | 分层意图 moment/preference/routine；proactive confidence = 时间/场景熵，边界 0.6（ACL 2026） |
| `2604.10923` | Mem²Evolve | `auto_scheduler.ts` | 资产必须过 Self-Correction Loop 才入库；消融：去 Tool Creation −10.28（ACL 2026） |
| `2512.18746` | MemEvolve | `skill.ts` | 记忆架构四组件 Encode/Store/Retrieve/Manage；现有记忆系统不能稳定交付收益 |
| `2606.04465` | SePO | `_work/score.js` | Task=数据集+确定性评分函数 s；TextGrad/MetaSPO 都低于手写 Manual-CoT |
| `2608.25512` | A Programming Paradigm for Spatiotemporal Composability（Cordis） | `persist.ts` | 时间可组合性：组件移除完整撤销副作用（北大+DeepSeek-AI） |
| `2611.01386` | Zep Agent Skills | `auto_scheduler.ts` | Reflector+Curator 两角色，只用已验证轨迹，准入闸门 |
| `2611.40028` | Certifying That an Agent Skill Helps | `auto_scheduler.ts` | 技能准入用「有/无技能」配对 + 统计检验 |
| `2612.13801` | MiniMax Code: Harness Engineering for Agent Efficiency | `client.js` | 三层效率 Token/Attention/Leverage；少 57% token 达同等质量 |
| `2607.02577` | Benchmarking the Benchmarks (Validity Audit) | `_work/score.js` | 确定性评分 brittle state matching，18.5% 评估器与人类不一致 |
| `2606.30306` | Always-On Agents 综述 | `memory.ts` | agent 系统普遍缺 rollback handle，删除类副作用无法追溯修复 |
| `2604.07911` | DACS（Dynamic Attentional Context Scoping） | `segment.ts` | Registry/Focus 双模式上下文隔离 |
| `2508.01600` | CLASS (Contrastive Learning via Action Sequence Supervision) | `skill.ts` | 用 DTW 识别相似动作序列作弱监督 |
| —（ACL 2024 Findings） | RevisionDistance | `_work/score.js` | 用户编辑距离 = 文本质量的反向指标 |
| —（SIGIR 2009, pp.758-759） | Reciprocal Rank Fusion（Cormack/Clarke/Buettcher） | `candidate.ts` | 多路排名融合，rank-only，robust across incompatible score scales |
| —（微软官方文档） | Azure 动态知识源路由 | `candidate.ts` | 先分类意图只查相关源，避免浪费算力 + 无关噪声 |
| —（EMNLP 2026 findings 2026） | ORDER: Task-Conditioned Routing for RAG | `candidate.ts` | 异构 query 需不同 source-selection strategies |
| —（WWW 2026） | Learning to Route: Rule-Driven Hybrid-Source RAG | `candidate.ts` | 规则驱动的多源路由框架 |
| —（Zenodo 18557554） | Cross-Source Fusion for Heterogeneous AI Memory | `candidate.ts` | Mem0/MemGPT/Zep 要么让 LLM 选源、要么返回未排序拼接 |
| —（EMNLP 2026 findings 343） | HALT: Verification-Aware Stopping for RAG | `candidate.ts` | 停止按「证据覆盖」而非生成器置信度 |
| —（Zenodo 23437805） | When Is Enough Evidence Enough? | `candidate.ts` | 充分性判断 + 停止规则的实证（500 HotpotQA + 500 MuSiQue） |
| —（NeurIPS 2025 DL4C） | shed / Lindenbauer et al. | `segment.ts` | 工具输出占上下文增长 84%，却是价值最低的 token |
| —（ACL 2026 long.1252） | PACE | `segment.ts` | 压力自适应压缩，按需优于固定轮次 |
| —（EMNLP 2026 findings 1331） | SSF: Structured Strategy Folding | `segment.ts` | 折叠成可执行符号状态而非自然语言摘要 |
| —（专利 CN120630745A） | 智能家居习惯建模 | `intent_entropy.ts` | habit strength = frequency × (1-熵) × 时长比（独立印证稳定度=1-熵） |
| —（专利 CN115488881A） | 人机共享自治遥操作 | `skill.ts` | DTW 解决「轨迹速度/点数不同无法逐点比」 |
| ICML 2026（PMLR 306:55321–55375；arXiv:2510.00615v2） | ACON: Optimizing Context Compression for Long-horizon LLM Agents | `segment.ts` | 历史/观测分开压；失败对照更新压缩指南；保留错误与失败尝试、PR、critical_refs（分析见 docs/acon-poteto-analysis.md） |
| X @poteto 2026-11-18（`2123159537016533493`） | Automate Anything with Grok Bot | `ambiguity.ts` / `skill.ts` / `gaps.ts` | 目标≠流程；先复述待确认再动手；一次一问；验证判据/信息来源/反馈来源（结构，无实验数据） |
| ICLR 2025（arXiv:2502.05589v2） | SeCom: On Memory Construction and Retrieval for Personalized Conversational Agents | `track_segment.ts` / `memory.ts` / `verbatim.ts` | 段级记忆优于单轮/整会话/摘要式；段原文直接检索、不摘要；检索前用 LLMLingua-2 去冗余当去噪；反思式分段 rubric（分析见 docs/secom-analysis.md） |
| ACL 2026 Long（pp.3360–3380；doi 10.18653/v1/2026.acl-long.152；arXiv:2510.08790） | COMPASS: Enhancing Agent Long-Horizon Reasoning with Evolving Context | `segment.ts` | 上下文简报六段模板（Next Actions 等）；Meta-Thinker 四判例（Persist/Pivot/Verify/Terminate）；段边界刷新→cache hit 41% vs 9%（分析见 docs/compass-analysis.md） |


---

## RRSI 升级批次补充引用（S0–S15，2026-12-28/29）

| 来源 | 用在哪个模块 | 它支撑了什么 / 边界 |
|---|---|---|
| `2609.24972` RRSI: Regularized Recursive Self-Improvement of Agent Harnesses（[arXiv](https://arxiv.org/abs/2609.24972v3) · [google-research/rrsi](https://github.com/google-research/rrsi)，Apache-2.0） | `rsi_ledger.ts` / `rsi_profile.ts` / `rsi_measure.ts` / `rsi_gate.ts` / `rsi_evolve.ts` / `rsi_persona.ts` / `rsi_pruner.ts` | 机制方向：反馈驱动候选、留出评估、δ 噪声下限、成本/频率门、anytime-valid 监控与回滚、受限演化边界。只借机制，未复制代码；本插件为零依赖 TS 本地实现；论文结果不是本插件收益证据 |
| `2410.10813` LongMemEval（ICLR 2025） | `rsi_measure.ts` | 五维个人化评估模板（信息抽取/多会话推理/时序推理/知识更新/拒答）；只作本地夹具模板，官方 GPT-4o judge benchmark 不进门控 |
| `1603.06560` Hyperband（JMLR） | `rsi_measure.ts` | 多保真评估调度方向（L0/L1/L2 回退）；不是接受/回滚收益证明 |
| OpenFeature 规范（https://openfeature.dev/） | `client.js` / `feature_mode.ts` | 开关状态/评估上下文规范参考；非运行时依赖 |
| HAI Guidelines（CHI 2019，DOI 10.1145/3290605.3300233） | `client.js`（升级页） | 可忽略/可纠正/后果可见的界面方向；非后端校准证据 |
