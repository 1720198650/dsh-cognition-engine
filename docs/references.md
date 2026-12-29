# 引用文献与项目清单

> 本文件汇总插件源码注释里引用的论文、项目、规范与文章（主表按 arXiv 编号排序，后面是补充段）。
> 2026-12-29 核对：共 224 条记录（主表 130 + RRSI 升级补充 5 + 补齐 A 69 + 补齐 B 20），覆盖 97 个 `src/*.ts` 模块（全量 152 个）；其余 55 个模块没有外部出处，清单见文末。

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

---

## 2026-12-29 补齐：源码有出处但主表未收录的模块

> 2026-12-29 通读 `src/` 注释后补。只搬注释里已有的出处与结论，不补造编号、链接或结论；部分来源在注释里没有 arXiv/DOI 编号，按注释原样记录。

### A. 带编号或可定位出处（23 个模块，69 条）

| 来源 | 用在哪个模块 | 它支撑了什么 |
|---|---|---|
| EMNLP 2025《Principled Personas》（aclanthology 2025.emnlp-main.1364） | `ab_test.ts` | 专家人格通常只带来正向或非显著变化；模型对无关人格细节高度敏感，掉分近 30 个百分点。计划里那组「GPT-4o −0.112…」原文查不到，所以按查到的写 |
| ICML 2026《The Personality Illusion》 | `ab_test.ts` | 人格提示主要改变模型「怎么说自己」，对实际行为影响弱得多 → A/B 只统计实际输出里的关键词命中，不问模型自评 |
| Mirage（arXiv:2506.04210，NeurIPS 2025） | `call_real_model.ts` | 延伸思考超过阈值后准确率下降（overthinking）→ 按用途选推理档位（判定类 high / 抽取类 low），不一律关 |
| ACE（ICLR 2026，arXiv:2510.04618） | `distill.ts` | Reflector 输出固定 5 字段 JSON；Curator 只产候选，合并/去重/淘汰交给确定性代码 |
| Dynamic Cheatsheet（EACL 2026，arXiv:2504.07952） | `distill.ts` | DC-∅ 对照说明套话增益为零 → 提示词硬性要求携带私有信息 |
| Reflexion（NeurIPS 2023，arXiv:2303.11366） | `distill.ts` | 反思要落到「下次怎么做」，不是「这次为什么错」 |
| DiscoBench（arXiv:2606.27669） | `import_from_search.ts` | SearchThenAsk 93.4% 远高于 DirectGuess 56.5%、SearchHeavyGuess 51.9%，DirectAsk 仅 0.7% → 搜、问、直接猜三档按情况选 |
| Self-RAG（arXiv:2310.11511，ICLR 2024） | `import_from_search.ts` | ISREL：先判「本地这条 d 对问题 x 是否相关」再决定是否联网；本地预检失败照常联网 |
| Anthropic《Building effective agent automations》规则 4 | `injection_log.ts` | 结果不明时标「maybe posted」而不是当成功 → 判定失败要留痕，区分 missing / already-judged / neutral |
| Deep Personalization §3.3（对比证据） | `injection_log.ts` | 只拿错例提炼规则会模糊，要和时间相邻的认可轮次配对；只取 confirmation，不取 implicitOk |
| ExpeL（arXiv:2308.10144） | `injection_log.ts` | 经验要同时包含成功和失败；单模式学习在 HotpotQA 和 ALFWorld 表现相反 |
| ReMe（arXiv:2512.10696） | `patrol.ts` | acquire→reuse→refine 生命周期；复用 patrol 既有后台节拍，不新增定时器 |
| HELM（EMNLP 2026） | `patrol.ts` | 按 freshness 收敛过期证据 |
| When Should the Agent Speak?（TMLR） | `pet_link.ts` | intervene iff expected benefit > expected cost of interrupting；主动发言阈值是对用户注意力的判断，必须可配、不写死 |
| Coco（arXiv:2611.13457） | `pet_link.ts` | Observer Agent 把高频桌面观察压成紧凑结构化表示，再预测主动协助是否有价值 → 只看活动窗口标题、压成哈希/短名、不截图 |
| FakeToast（MIT，https://github.com/pdxcmug/FakeToast） | `pet_window_script.ts` | WPF 窗口写法：先 `[xml]$xaml` 再 `XamlReader::Load`（`XmlReader::Create` 在本机会永久挂起）；`ShowDialog()` 包进 `Dispatcher.InvokeAsync` 再等 |
| SafeHarbor（arXiv:2605.05704） | `plugin_config.ts` | 静态规则会过度拒绝正常请求，正解是上下文感知的防御规则，不是给用户一个全关的开关 → 只有 transient 准入可关，sensitive / injection / authority 固定 |
| Route, Don't Overload（NeurIPS 2026）；Unique AI 的 tool overload 评测 | `plugin_config.ts` | 对强模型，大工具集是成本问题不是准确率问题；重叠工具会掉准确率 → 该去掉的是场合无关的工具，不是简单砍数量（toolRestrict 默认 off） |
| Silent Inversion（Zenodo） | `plugin_config.ts` | 92–100% 的否定指令被静默移除；人格层是攻击面 → strictBoundaries 默认不锁是用户选择，但 warning、审计、undo 都不能省 |
| Mind the GAP（arXiv:2602.16943） | `plugin_config.ts` | 加强约束确实有效（Claude 95%、GPT-5.2 31%→73%）→ 安全提示有作用，但默认不锁仍靠其他保护补位 |
| When Should the Agent Speak?（TMLR） | `plugin_config.ts` | 主动发言阈值是对注意力的判断，校准错了就是强加打断 → 阈值可配 |
| Voyager（arXiv:2305.16291） | `plugin_config.ts` | 技能库的价值是存取复杂行为；但 Voyager 技能是可执行代码、有验证与报错通道，我们的自然语言技能只能靠用户反馈推断，所以默认关 |
| EventSocraticKG（ACL 2026） | `plugin_config.ts` | 同样 15k tokens 装事件比装实体摘要更能回答问题（8.1% 拒答 vs 14.8%）→ 实体聚合可能反而把不相关的凑一起，默认 auto、覆盖率达到 10% 才开 |
| Mem0（arXiv:2504.19413） | `plugin_config.ts` | 写入前先检索候选再让模型选操作 → conflictHintThreshold 候选冲突提示（只提示不改数据） |
| ACL 2026《Understanding LLM Performance Degradation in Multi-Instance Processing》（aclanthology 2026.acl-long.1470） | `plugin_config.ts` | 多实例处理在 20~100 条开始退化、更大规模崩塌，实例数比上下文长度更伤 → injectMaxInstances 默认 8 |
| SkillHone（EMNLP 2026 Industry） | `probes.ts` | 候选技能/准则在采纳前先在一批「练习样本」上试跑，用评估侧证据决定收不收，不是采纳后靠回滚 |
| Eternal Sunshine / DeLLM（arXiv:2609.36414） | `purge.ts` | 当前 LLM 即使声称忘了也删不掉信息；软删只是变成过期，不算删。真删要移除主数据并让派生准则失去支撑 |
| kandev《Task 05: Retire deleted sessions and purge delivery orphans》 | `purge.ts` | Purge every attributable delivery category；in bounded restartable work；block textual ID recreation until its purge finishes |
| Ethyca《Right to be forgotten》/ crewship gdpr / right-to-erasure 参考实现 | `purge.ts` | 先摸清哪些文件含 sessionId 再删；删除理由必填；级联后重读验证无残留 |
| hermes-agent | `purge.ts` | 处于活跃 turn lease 的行永不作为删除候选 |
| VERUM（The Governance Tuple，Zenodo） | `purge.ts` | 审计不变式 No deletes, no mutations, ever——删审计等于篡改历史；删除本身会追加一条审计 |
| arXiv:2408.08631（摘要原文） | `render_injected_context.ts` | role-playing prompts 会干扰 LLM 推理（llama3 在 12 个数据集里 7 个退化）→ 工程任务注入人格有害，语感只在明确闲聊时注入 |
| sepia（项目） | `render_injected_context.ts` | 人格表达与语域冲突要显式暴露并报告 Persona cost；不是过滤掉就算，要说清因为哪条规则丢了什么 |
| Anthropic《Building effective agent automations》规则 4 | `routes.ts` | 注入对账显式报 pendingStale（判定丢失），不当成功 |
| arXiv:2609.36414（DeLLM）/ MemoryOps | `routes.ts` | 软删的数据只是变成过期；真删后派生准则失去支撑；不承诺物理清盘，可保证的是「已删记忆不再影响回答」 |
| Deep Personalization 附录 B.2 / §3.3 | `routes.ts` | 短时上下文衰减为 1，长期才衰减（记忆衰减倍率）；对比证据：错例加时间相邻的对例才能得出有判据的规则 |
| StructMem（ACL 2026 §3.2） | `routes.ts` | 跨事件整合：假设作为记忆入库（perspective='relation'），走记忆生命周期，不另起一份数据 |
| CLM（arXiv:2609.37725） | `routes.ts` | prefix-reuse FLOPs：按 trajectory-wide 的 decode/prefill/re-prefill 成本估算 |
| GAMA-Bench（arXiv:2606.14068） | `routes.ts` | 用镜像对（paired gender gaps）测惩罚、共情、升级、指令与归责；这里借来生成人格偏差的镜像对并算成对差分，只做工具，不判分不下结论 |
| The Personality Illusion（ICML 2026） | `routes.ts` | A/B 只测实际输出里的关键词，不问模型「人格有用吗」 |
| Principled Personas（EMNLP 2025） | `routes.ts` | 人格效果 A/B 的预期与边界（专家人格多为正向或非显著；无关细节掉分近 30 个百分点） |
| Economic Circuit Breaker（Zenodo） | `routes.ts` | Graceful Cost-Driven Degradation：高消耗操作先让出预算给关键操作；配合 SK-QUAL-013、verdity budget_enforcer 的降级而非报错 |
| ExpeL（arXiv:2308.10144） | `routes.ts` | 抽象洞察和具体经验互补；纠正的反思上下文（场景→错法→对法）要一起入库 |
| LiveAsset（arXiv:2611.11560） | `routes.ts` | 纠正必须对照模型先前的输出才读得懂；意图资产要能判断何时适用 |
| DiscoBench（arXiv:2606.27669） | `routes.ts` | 检测和澄清是两种能力；反复搜而不问比直接猜差 → 纠正分三选一（本地够用 / 该问用户 / 才联网） |
| AutoGuide（arXiv:2403.08978） | `routes.ts` | guideline 要遵循条件结构、写清适用状态 → 反思存「场景」而不只是踩了什么坑 |
| arXiv:2608.28623（谄媚） | `routes.ts` | 谄媚 = 同意用户胜过证据，裸断言就能让模型 57.91% 屈服 → 反思留一个「用户这次说得不对」的出口，但要求可核对理由 |
| Mirage（arXiv:2506.04210，NeurIPS 2025） | `routes.ts` | 延伸思考超过阈值会退化；预算判定只在确实被 maxTokens 卡住或逼近上限时才加，不盲目加 |
| Silent Inversion | `routes.ts` | 禁令最容易在「编辑」过程中被静默删除（实测 92%~100%）→ 边界短语被删时写审计，不锁但必须可追溯 |
| ProAct（arXiv:2605.25971）式 3.2 | `session_watch.ts` | value gate S(z) ≥ θ；这里把「价值」做成随时间累积的量，因为会话活动是连续流而非离散候选 |
| Voyager（arXiv:2305.16291） | `skill_index.ts` | 技能库的价值在「存 + 取」，技能应是 temporally extended / interpretable / compositional 的结构，不是一段说明文字 |
| Vercel State of agent skills | `skill_index.ts` | skills.sh 七个月 100 万 skill / 2.8 亿安装——技能不缺，缺的是「该用哪个」和「能不能信」，所以不做批量下载 |
| COMPASS（ACL 2026，arXiv:2510.08790） | `strategic_monitor.ts` | Table 1 战略决策判例（Local Error→Persist；Global Dead-end→Pivot；Verified Solution→Conclude；Incorrect Solution→Continue）与 Table 3 去掉 Meta-Thinker 的对照；这里只做规则版 loop/failure 提示，不做收尾 |
| SeCom（ICLR 2025，arXiv:2502.05589v2） | `summarize_segment.ts` | 摘要是 gist、原文是 detail → 摘要成功后把送去摘要的原始转写封进 VerbatimStore，段落记忆带 rawId；原文只在 withSource 时取 |
| ACL 2026 最佳论文《The Imperfective Paradox in Large Language Models》(689) | `task_manager.ts` | 模型对目标导向事件系统性幻觉「已经完成」→ 完成状态必须由外部证据解锁（evidence ≥8 字） |
| Hy-Memory（L7 INTENTION） | `task_manager.ts` | 意图带有效期 expiresAt，到期未完成转 EXPIRED 并下沉成一条普通记忆 |
| pi-persistent-intelligence《Maintenance and Reinforcement》 | `tool_signals.ts` | implicit_success 由记录到的成功测试/typecheck/lint/build/校验结果确定性归因 → 工具结果就是这里的 deterministic outcome |
| "How Do Agent Harnesses Create Value?"（arXiv:2609.20474）；gbrain《Memory trust》 | `tool_signals.ts` | 只读终端校验器拦 61% 无效、误伤 17%，每 episode < 1 美分 → 工具退出码/文件这类便宜信号足够；tool_observed 是仅次于 user_confirmed 的信任层 |
| Voyager（arXiv:2305.16291） | `tools.ts` | 技能库的价值是存取可执行代码（3.3x 物品 / 15.3x 更快）；我们的技能是自然语言步骤，没有代码沙箱也没有「执行错误」反馈通道 |
| memcite | `tools.ts` | 用记忆前自动重新校验引用，过期记忆要标出来（flagged）而不是静默提供 |
| CIMA | `tools.ts` | 答案要么引用能解析到具体来源片段的标记，要么作出可追溯的弃权（traceable abstention） |
| BPMA（Zenodo） | `tools.ts` | 把记忆当可变事实缓存在写入时就销毁了出处 → 写入时封存原文（verbatim） |
| W3C PROV | `tools.ts` | 记录谁断言了这条谱系（who asserted the lineage / accountable assertion）→ assertedBy 由引擎自动填 |
| arXiv:2505.06120 | `turn_tracking.ts` | 模型走错方向后不会自己回头，得靠外部信号打断 → 用户纠正时清空假设台账 |
| LiveAsset（arXiv:2611.11560） | `turn_tracking.ts` | 读懂一次纠正要对照 agent 先前的输出和修订后的输出 → 单独存 lastAssistantTexts，不受风格开关影响 |
| Agent Behavioral Contracts（arXiv:2602.22302） | `turn_tracking.ts` | 有契约的 agent 每会话能检出 5.2–6.8 条无契约基线漏掉的软违规 → 轮末自查「说了但没做」 |
| vcsrd | `turn_tracking.ts` | the model is told what the evaluator can audit——模型知道被查什么就少违规，所以 hard 违规注入回下一轮 |
| EMNLP 2026《Popular but Wrong》(arXiv:2505.17537) | `views.ts` | 置信度与答案流行度强相关，流行不等于正确；没有 logits，用证据强度代理分档 verified / reported / inferred |
| arXiv:2611.05306 附录 A | `wiki.ts` | 好的压缩不是「忠实摘要历史」，而是「为下一步执行挑的简报」→ wiki 只写现行口径 / 该避开 / 完成判定 / 未决问题 |

### B. 点名来源（无 arXiv/DOI 编号，20 个模块，20 条）

| 来源 | 用在哪个模块 | 它支撑了什么 |
|---|---|---|
| AWM；MAGE 附录 F（arXiv:2605.10064）；MeRL（Google，ICML 2019）；Noisy-TV（Zenodo 2026）；Graft（项目先例） | `apply_feedback.ts` | 只从成功轨迹提炼（AWM）；success memory 要带子步骤分解（MAGE 附录 F）；不分强弱反馈会收到虚假正反馈导致奖励黑客（MeRL、Noisy-TV）；STRONG 永远赢过 WEAK（Graft）→ confirmation 记 strong、implicitOk 记 weak，weak 不单独驱动技能生成和准则评分 |
| breadcrumbs（项目）；The Governance Tuple（Zenodo） | `audit.ts` | 覆盖前先在同一调用里记录旧值；审计记录要能重建从根意图到结果的完整因果路径 → 存变更前值 hash 加前 60 字（不存全文） |
| SkillHone（决策记录 h=(诊断, 修订, 证据, 结果)）；ACE（见 docs/l3-autorevise.md） | `autorevise.ts` | ACE 的 bullet 元数据只有 id 和 helpful/harmful；可抄的是 SkillHone 的决策记录 → 自动修订先存档、标注、可回滚 |
| Galtea Role Adherence；Wiley《Attribute-Based Policy Evaluation》；角色边界测试原则 | `boundary.ts` | 隐式冲突规则最容易被忽略 → 检查「说了但没登记」的约束；跨对话检查留给 drift；不提供「忽略某些边界」的开关（不能删困难案例提高通过率） |
| Anthropic《The components of agent memory》(2026)；Mem0 式全自动（作为风险对照） | `dreaming.ts` | 记忆四层，层间靠 dreaming 打通：对账改错、合并重复、上浮/下沉 → 第一版只检测出建议（cognition-dream.json），绝不自动改数据 |
| Hindsight（项目）；lore-weave（NFKC 依据与 ADR）；Unicode TR31；MAGE-04 四子图分法；ACL《Co-occurrence Graph-based Personal Name Alias Extraction》 | `entity.ts` | 错误合并不可恢复，默认新建实体，只有归一化后完全相同才自动合并；NFKC、casefold 近似、空白折叠；cap/task/exp/env 四类来自 MAGE-04；共现定义 |
| Dynamic Cheatsheet（DC-∅ 消融） | `eval.ts` | 同指令加空小抄相对原始基线已经能涨十几到三十个点 → playbook.gate 检查套话写不进去 |
| Linger；TierMem（arXiv:2602.17913） | `event_hooks.ts` | 新会话第一条消息带摘要索引、不动 system prompt；隐藏注记不会让 prompt cache 失效；闲置或压缩后把候选并入记忆；TierMem Phase 2 provenance escalation |
| COMPASS（Meta-Thinker 规则版，CMP-02） | `event_observers.ts` | 战略监察接入点（与 strategic_monitor.ts 同源） |
| lauren（@poteto）《Automate Anything with Grok Bot》（X 2026-11-18，2123159537016533493；结构，无实验数据） | `handover.ts` | 目标≠流程；交代六件事；一次问一个缺的字段，字段齐了先复述待确认；确认前不执行 |
| Rasa（KeywordIntentClassifier / FallbackClassifier / fallback-handoff）；InjectedBlock（strandsagents 文档） | `register.ts` | 关键词精确命中即给 1.0、不进打分；双阈值兜底；阈值抄自 Rasa 英文意图分类，中文分布未验证；只记录 |
| Deep Personalization（Coco） | `repeat_pattern.ts` | 四类隐式信号之 repeated work patterns → 该自动化；只产候选清单，不执行 |
| Economic Circuit Breaker（Zenodo）；OrcaRouter（项目）；verdity budget_enforcer（项目）；tardigrade-ai（项目）；SK-QUAL-013（项目）；PRISM Table 9（docs/evidence-prism.md） | `round_budget.ts` | 降级不是失败，高消耗操作先让出预算；整数分避免浮点误差；不算真实金额、只记调用次数和字符数；撞上限是暂停不是失败 |
| sci-rag-kit ADR（项目）；Provenance-Carrying Retrieval（Zenodo） | `stance.ts` | Provenance must be a gate, never a score → 链接校验只做准入门槛，能解析的留下、悬空的挑出来，不按溯源质量打分 |
| Docker Agent Permissions；awesome-agent-architecture；agent-action-gateway；livebook | `tool_risk.ts` | 工具按动作分三档（safe / destructive / unknown），unknown 一律当 destructive（fail-closed）；确认要点名目标并说明不可撤销 |
| Anthropic《Manage tool context》；Claude Code 官方文档；《Too Many Tools Break Mid-Size Models》（Zenodo 21274521）；Volt（Zenodo 20371211） | `tool_when.ts` | 工具定义占上下文、工具超过 30-50 个选择准确率下降；我们只有 7 个工具，远低于阈值，只在没歧义时隐藏 clarify，省一次废调用，不宣称准确率提升 |
| Memobase slots / Letta blocks / Cognee NodeSets；SubtleMemory 复现；Graphiti；docs/topic-research.md | `topics.ts` | 主题是人定的适用范围键，不做自动聚类（自动聚类在 10² 规模无证据、结构化 70% vs 原文直灌 85.4%、Graphiti 社区不可编辑、可编辑主题几乎都是人定容器） |
| sepia（项目）；研究与实测（描述带示例优于只有名字） | `voice.ts` | 人格与规则冲突要 surfaced 不是静默丢；描述换成带示例效果显著变好 → 语感给句子不给规则；学句式不学观点；≤120 字 / 3 条 |
| SoMem（arXiv:2611.11929） | `source_library.ts` | 来源账本只追加；删除只发生在派生视图（块和摘要）；长文进资料层不占每轮注入 |
| Always-On Agents 综述（arXiv:2606.30306） | `memory_governance.ts` | 持续合并会跌破无记忆基线（仅方向支撑）；每个反思主题只留最新 8 条活跃（8 是工程默认，无论文验证） |

### C. 覆盖情况与没有外部出处的模块

- 本文件合计 224 条记录（主表 130 + RRSI 升级补充 5 + A 69 + B 20），覆盖 97 个 `src/*.ts` 模块（全量 152 个：主表 54 + A 23 + B 20）。
- 其余 55 个模块没有列到外部出处。其中一部分只在注释里引用内部方案/调研文档（如 `docs/upgrade-plan-v3.md`、`docs/plan-sediment-v3.md`、`docs/l4-deepresearch.md`、`docs/persona-format-and-style-metrics.md`、`docs/research-bm25-retrieval.md`），不属于外部引用；其余是工程实现、装配、配置、桌面联动与测试。清单：
  `agents_file.ts`、`auto_gate.ts`、`autolearn.ts`、`backup.ts`、`budget.ts`、`build_probe_turns.ts`、`cards.ts`、`collect_scan_source.ts`、`commit_injected_step.ts`、`deepresearch.ts`、`detect_compaction.ts`、`distill_source_note.ts`、`drain_pet_inbox.ts`、`ensure_electron_app.ts`、`estimate_messages_chars.ts`、`events.ts`、`import_from_web.ts`、`launch_pet_window.ts`、`learning.ts`、`log_segment_outcome.ts`、`notlearn.ts`、`path_rules.ts`、`pet_chitchat.ts`、`pet_observe_once.ts`、`pet_reply.ts`、`pet_window_electron.ts`、`pet_window_once.ts`、`pet_window_process_exists.ts`、`read_active_window.ts`、`read_pet_messages.ts`、`read_robots.ts`、`record_feedback.ts`、`record_last_user.ts`、`resolve_stance_link.ts`、`retrieval.ts`、`rsi_tests.ts`、`run_deep_research.ts`、`run_distill.ts`、`run_proactive_scan.ts`、`sediment.ts`、`sediment_judge.ts`、`settings.ts`、`shadow.ts`、`snapshot.ts`、`source_note.ts`、`stance_guard.ts`、`style.ts`、`superagent.ts`、`test.ts`、`user_text.ts`、`util.ts`、`voice_source.ts`、`web_fetch.ts`、`write_pet_say.ts`、`write_pet_window_launcher.ts`。
- `test.ts` 注释里的论文编号（如 arXiv:2510.11967、arXiv:2601.09636、arXiv:2603.25158 等）对应的条目已在主表或 `auto_scheduler.ts`、`skill.ts` 等模块行中，不按测试文件单列。
