# 引用文献与项目清单

> 本文件收录插件源码注释中引用的全部论文与项目，按 arXiv 编号排序。
> 共 `87` 条（按「论文 × 模块」计）。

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
