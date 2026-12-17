# ACON + poteto《Automate Anything with Grok Bot》读后：能补插件什么（2026-12-17）

> **来源 1**：*ACON: Optimizing Context Compression for Long-horizon LLM Agents* — Minki Kang, Wei-Ning Chen, Dongge Han, Huseyin A Inan, Lukas Wutschitz, Yanzhi Chen, Robert Sim, Saravan Rajmohan。ICML 2026（第 43 届），PMLR 306:55321–55375。arXiv:2510.00615v2（2025-10-17）。代码 https://github.com/microsoft/acon 。读法：PMLR 摘要页 + `arxiv.org/html/2510.00615v2` 官方 HTML 转文本（152,795 字符）+ 官方仓库 16 个 prompt/配置文件下载后读了其中 5 个。
> **来源 2**：lauren（@poteto，Lauren Tan）《Automate Anything with Grok Bot》，X article/status `2123159537016533493`（2026-11-18）。读法：x.com 直连超时，读的是同帖 ID 的英文镜像 `xtracticle.com/api/markdown/2123159537016533493`（12,305 字节全文）。
> 资料库已有 ACON 摘要（src-151）。本轮**只读 + 落想法，没有改插件代码**。
>
> **2026-12-17 晚更新**：用户点了 **ACON-01** 与 **POT-01** 落地——`segment.ts` 提示词已按 §2.2/§2.3 补强（失败尝试保留、无损失接着干验收句、结构化 artifacts、可选 `previousSummary`）；新增 `src/handover.ts` 并接入 `cognition_clarify`（一次问一个缺的字段 → 字段齐了给复述卡等确认，确认前不执行）。测试 817 → 824、eval 16/16、check-docs 通过；详见 CHANGELOG「未发布（main，2026-12-17）— ACON-01 / POT-01」。

---

## 一、ACON：一句话

**它不是在教「怎么写好摘要」，而是在教「怎么用失败对照把摘要指南当 prompt 迭代」——不改模型权重。**
同一件事（对话/历史、工具返回的观测）用两套指南分开压；先用「全文成功、压缩后失败」的成对轨迹诊断丢了什么，改指南；再考虑压得更短。

---

## 二、ACON 的 5 个结构（可以直接借的）

### 2.1 两套指南、两条阈值、保留最后一对原文

- **历史压缩**与**最新观测压缩**是两条独立的管线、两份独立指南（𝒫_hist / 𝒫_obs），不是一个大 summary prompt 一锅烩。
- 只在超过阈值时压：`|h_t| > T_hist` 才压历史；`|o_t| > T_obs` 才压观测；否则原文照用（省掉压缩器调用）。
- **保留最后一步 action–observation 原文**（附录 B.3）。
- 论文用的阈值：`T_hist` = 4096（AppWorld / OfficeBench）、2048（8-objective QA）；`T_obs` = 1024（AppWorld）、512（OfficeBench）、400（QA）。
- 消融（§4.5 / Figure 6）：阈值太小 → 调用更频繁且掉准确率；太大 → 准但贵；**中等值最好**。

### 2.2 历史摘要的骨架（官方 prompt `prompt_history_v2.jinja`）

- 输出两段：`### REASONING`（关键进展、做过的决定、观测到的结果、动作的理由、早先步骤如何影响后面、为什么保留某些数据）与 `### COMPLETED`（完成的子任务/结果）。
- 输入三块：`USER INSTRUCTION`、`PREVIOUS SUMMARY`（若有）、`HISTORY OF INTERACTIONS`。
- `PRIORITIZE` 五条原样：
  1. 各段相关且简洁；
  2. 用**可复用的结构化格式**记录 artifacts；
  3. 保证 agent **能无信息损失地接着干**（resume with no loss of information）；
  4. **保留错误或失败尝试的关键信息，防止重复犯错**；
  5. 保留完成任务所需的所有关键 artifacts 和数据。

### 2.3 观测压缩的三条硬约束（官方 prompt `prompt_obs.jinja`）

- 先写 Reasoning：根据用户指令和历史判断**当前观测里哪些信息是后续步骤需要的**；
- Refined Observation 只放「**minimal but sufficient**」的信息；
- **不得编造新事实**，必须落在原观测上；
- 还要**标明这是另一个模块精炼过的观测，不是环境的原始观测**。

### 2.4 指南更新闭环（§3.3，做法 01 的灵魂）

1. 训练集上同一任务跑两遍：不带压缩（基线）与带压缩。
2. 取**对照子集**：`D_contr(r)` = 全文跑成功、压缩后失败的任务。把（原始上下文、压缩后上下文、失败信息）交给优化器 LLM，写成自然语言反馈：「压缩漏了什么、哪些状态必须保留」。这一步叫**效用最大化 ūt**。
3. 聚合多条反馈，用 update prompt 改指南（`P^(1) = LLM(Update Instruction, P^(0), ∥Feedback_i)`）。
4. 再做**压缩最大化 cō**：在「压缩后也成功」的任务上继续压长度。
5. 细节：优化器用 o3；更新阶段**采样 5 条候选指南，在训练子集上选最好的一条**；对照反馈比只用失败轨迹好（Table 3：o3+对照 51.2；o3 去掉对照 50.6；换 gpt-4.1 47.6；换 gpt-5 50.6）。
6. 消融：**只做 ūt 已经能提分降 token**；加 cō 更短但可能掉准确率（只有 AppWorld 还涨）；**cō 之后再做一轮 ūt 反而掉**，一轮够用。

### 2.5 诊断输出的 JSON 结构（官方 `history_context_reducer_analysis_prompt.jinja`）

```
{
  "overview": {"orig_chars": int, "main_themes": [str]},
  "analysis": str,
  "keep": [{"reason": str, "evidence_spans": [str]}],
  "remove_or_shorten": [{
      "category": "repetition|chatter|tool-logs|formatting|meta",
      "pattern": str, "example_span": str,
      "action": "drop|summarize",
      "risk_if_removed": "low|medium|high"}],
  "summarize_rules": [str],          // 可反复套用的泛化规则
  "critical_refs": [str]             // ID、文件名、URL、状态，必须留下
}
```

**这个 schema 本身就能当「摘要诊断」的固定输出格式**：不是「写短点」，而是逐条说清留什么、删什么、删了风险多大、哪些引用必须活下来。

### 2.6 蒸馏（我们不适用，但要知道结论）

把优化后的压缩器蒸馏到小模型（Qwen3-14B / Qwen3-8B / Phi-4，LoRA r=16，A=32，lr 1e-4，3 epochs，batch 4，max len 10,000，1×A100 80GB）。本文蒸馏后的压缩器**保留 gpt-4.1 压缩器 >95% 的表现**（§4.3 / Figure 4）。蒸馏我们做不了（没有训练环境），只能借结论：**压缩是比决策便宜的任务，小模型够用**——我们若真要加压缩器，用便宜模型即可。

---

## 三、ACON 的原表数据（论文的，不是我们的）

### Table 1 · AppWorld（gpt-4.1 agent + gpt-4.1 compressor，168 任务）

| 方法 | Acc ↑ | Steps ↓ | Peak tokens ↓ | Dependency ↓ |
|---|---|---|---|---|
| No compression | **56.0** | 16.14 | 9.93k | 5.96 |
| FIFO | 45.8 | 28.48 | 6.73k | 5.69 |
| Retrieval | 27.4 | 33.17 | 8.39k | 6.68 |
| LLMLingua | 39.3 | 24.42 | 7.50k | 6.37 |
| Prompting（普通压缩指令） | 43.5 | 24.01 | 6.93k | 5.29 |
| ACON ūt | 51.2 | 20.92 | 7.17k | 4.49 |
| **ACON ūt+cō** | **56.5** | 22.82 | **7.33k** | 4.69 |

按难度（ūt+cō vs 不压缩）：Easy 80.7→**86.0**，Medium 47.9→**56.2**，**Hard 39.7→30.2（掉了 9.5 个点）**。平均分持平/微涨，但困难任务变差——论文正文没说这点，是从 Table 1 原始行读出来的。

### Table 2 · OfficeBench 与 8-objective QA（同为 gpt-4.1）

| 基准 / 方法 | 分数 | Steps | Peak | Dependency |
|---|---|---|---|---|
| OfficeBench · No compression | Acc 76.84 | 11.52 | 7.27k | 4.43 |
| OfficeBench · ACON ūt | Acc 74.74 | 13.13 | 4.93k | 3.85 |
| OfficeBench · ACON ūt+cō | Acc 72.63 | 11.54 | 4.54k | 1.91 |
| 8-obj QA · No compression | EM 0.366 / F1 0.488 | 15.78 | 10.35k | 3.32 |
| 8-obj QA · ACON ūt（历史） | EM 0.373 / F1 0.494 | 17.14 | 4.71k | 1.57 |
| 8-obj QA · ACON ūt+cō（历史） | EM 0.335 / F1 0.458 | 17.79 | 4.65k | 1.50 |
| 8-obj QA · ACON ūt（观测） | EM 0.364 / F1 0.475 | 16.33 | 4.97k | 1.28 |

- 摘要的「-26–54% 峰值 token」口径：AppWorld 9.93k→7.33k（-26%）；QA 10.35k→4.71k（-54.5%）。
- OfficeBench 正文说「保持 74% 以上」，对应的是 **ūt 的 74.74**；ūt+cō 是 72.63，比不压缩低 4.2 个点。
- QA 的 ūt+cō **低于不压缩基线**（EM 0.366→0.335，F1 0.488→0.458）。正文那句「还超过不压缩基线」只对 ūt 成立。
- Steps 普遍**变多**（AppWorld 16.14→22.82）。
- 蒸馏：小模型压缩器保 >95% 教师表现；Qwen3-14B 作为 agent 用 ACON 后 AppWorld 26.8→33.9，8-obj QA EM 0.158→0.197。
- **成本（§4.5 自认局限）**：观测压缩能省 API 成本；**历史压缩因为 KV-cache 开销几乎不省钱**；压缩器本身还有额外开销。附录 C 还说：**历史和观测同时压**，峰值和依赖降得更多，但**准确率明显掉**（不如只压一种）。

**一句话总结数据**：有效，但只在「指南是按对照失败调出来的」+「只压一种」+「ūt 不加 cō」时最稳；为省 token 压历史，作者自己的成本分析都说划不来。

---

## 四、poteto 文章：给的是「自动化交接」的结构，没有实验数据

> 文章是方法随笔（烤苹果派、换轮胎、预约客户、修车店记时）。**全文没有数字、没有对照实验**，别把它的做法当「有数据支撑」。

### 4.1 一条主线：目标 ≠ 流程

- 先把**目标**（最终要什么、为什么、对生意是增收还是降本）说清，再谈流程；
- 常见错误是把流程当目标：「填表单」「发邮件」只是步骤，不是目标；
- 不要对现有流程太执着——机器人可能找到更省的流程。

### 4.2 六件要交代的事（口述脑暴清单）

1. 你平时按什么步骤做；
2. 你会留意什么、警惕什么（pay attention to / watch out for）；
3. 用哪些 app/工具；
4. **怎么检查活儿干对了**；
5. 信息从哪来（邮件、Slack/Teams、工单、app/网站）；
6. 从哪得到反馈（客户评价、同事反馈）。

### 4.3 「先复述、再动手」的顺序

- 先要求 bot：**用大白话复述它理解的目标和流程**，人给反馈确认；**这一阶段不要执行**。
- 改几轮满意了才说开始，再去接工具。
- 还可以再让它「拿流程对照目标，看有没有更省更好的做法」。

### 4.4 教「没写出来的判断」+ 真实例子

- 你下意识做的判断（哪个服务更费时、谁适合做、什么时候要留空档）要讲出来；
- **冲突时信哪个**：邮件和预约系统时间不一致，信谁？
- **什么才算完成**：「预约不是发了邮件就完了——预约被正确保存、客户收到确认，才算完」。
- **待定状态要跟**：还在等细节的，要让它记着，回头接着办，**别重复建一个预约**。
- 给几个**真实例子**，包括出过错或做过变通的；问它打算怎么处理，再给反馈；
- 可以让它**帮你发现自己忘了讲什么**：「就我怎么做决定、信息从哪来、怎么检查、什么时候该找你帮忙，一次问一个，再带我过几个例子。」

### 4.5 让它自己收反馈、自己改进

- 把获取反馈的工具也给它（邮箱、社媒、Google/Yelp 评价）；
- 例子：客户在 Yelp 抱怨等太久 → bot 自己去查当天记录、找原因；
- 数据越电子化越好；可以给它建记录工具（比如车修店记：到店、和接待说上话、交钥匙、开始服务、结束服务）；
- **跨源关联要有唯一且一致的 ID**（客户 ID、邮箱、订单号、零件号、条码、员工 ID）。

### 4.6 触发器（routines）放最后

- 没有 routine 时 bot 只在你叫它时干活，你仍是瓶颈；
- 通常是事件触发（收到邮件/Slack 消息）或定时（每周、隔天）；
- 顺序：**目标 → 流程 → 判断 → 例子 → 反馈闭环 → 最后才是自动触发**。

---

## 五、对插件的可改点

### 5.1 现状（读过代码，不是猜）

| 模块 | 现在做什么 |
|---|---|
| `segment.ts` `buildSegmentPrompt` | 固定手写 prompt：5 个字段（observation / intent / rationale / outcome / unresolved），转写截到 24,000 字；**没有上一段摘要输入、没有「失败尝试要保留」这一条、没有「能无损失接着干」的显式验收句** |
| `track_segment.ts` / `summarize_segment.ts` | 段落结束条件是话题变 / 轮数到上限（`SEGMENT_MAX_TURNS = 20`）/ 任务边界；样本少于 3 条或跨度 ≤0 跳过；**不调宿主上下文、不压原文**（只生成摘要写进记忆） |
| `context_note.ts` | 模型自己的 context 注记，只追加、会话隔离、默认关 |
| `ambiguity.ts` + `tools.ts` 的 `cognition_clarify` | 正则判四类歧义，**命中只问一句**；只处理单句需求，没有「自动化/流程交接」这一类 |
| `skill.ts` | 自然语言步骤（Skill），匹配 + Thompson 选；**没有「检查判据 / 信息来源 / 反馈来源 / 冲突信谁」字段** |
| `playbook.ts` / `contrast.ts` / `gaps.ts` / `assumptions.ts` / `task_manager.ts` / `proactive.ts` | 准则本、错例+相邻对例、知识缺口、假设台账、五阶段任务、主动发言闸门 |

### 5.2 候选（只登记，未做）

| id | 事项 | 来自 | 级 | 成本 | 我的判断 |
|---|---|---|---|---|---|
| **ACON-01** | `buildSegmentPrompt` 按 ACON 结构补强：①加「错误/失败尝试及原因必须保留，防重复犯错」②加「能无损失接着干」验收句 ③加「artifacts 用可复用结构化格式」④可选 `previousSummary` 进提示词（连续段落的接力） | ACON §2.2 / 官方 prompt | B | 小（纯函数+测试） | 最便宜、最贴 `segment.ts` 现状，建议先做 |
| **ACON-02** | 摘要保真检查：对原始转写里的硬引用（数字/编号/路径/站名、关键文件名）做确定性扫描，看是否在摘要或 unresolved 里活下来；只告警不重试 | ACON `critical_refs` | C（工程） | 小-中 | 可做；先测误报率再决定是否常开 |
| **ACON-03** | 摘要指南的对照式迭代：记录「摘要漏了什么导致用户纠正」的对例，按 ACON 的 `keep / remove_or_shorten / summarize_rules / critical_refs` schema 生成诊断并改指南 | ACON §2.4-2.5 | B | 中-大 | 想真做需要先有评分函数/评测集（S1 至今缺 5 期定稿），**没有度量就可能只是把 prompt 改丑** |
| **ACON-04** | 为省 token 压缩历史 | ACON §4.5 局限 | ✗ 已否 | — | 与 backlog 已有的「不做压缩（省 token）」一致；ACON 自己的成本分析也说历史压缩几乎不省钱。**不碰** |
| **POT-01** | **自动化交接卡 + 一次一问访谈**：新纯函数模块（如 `handover.ts`）——字段：目标、流程步骤、留意/警惕、工具、怎么验完成、信息从哪来、反馈从哪来、冲突信谁、待定状态怎么跟、失败例子；`cognition_clarify` 识别到「以后都这样做/自动化/定时/交给你」类请求时返回下一个该问的字段（**一次只问一个**）；先出「复述卡」待确认，再允许创建 skill/routine | poteto §4.1-4.4 | B | 中 | 对插件「自动学会流程」这块是真空白；先做纯函数+clarify 扩展，不改已有工具数量 |
| **POT-02** | skill 门槛：新建 skill 前对照交接卡，缺「验证判据 / 信息来源」不放行；给 Skill 加可选字段 | poteto §4.2-4.4 | B | 中 | 依赖 POT-01 的字段定义；与已否/待做的「资产验证闸门」可能重叠，先查再定 |
| **POT-03** | 「哪些我还没告诉你」缺口提问：`gaps.ts` 增加一类固定问题生成（一次一个），从已办任务里找没交代的决策点 | poteto §4.4 | C | 小 | 可做，优先级低于 POT-01 |
| **POT-04** | 跨源关联的唯一 ID 约定 | poteto §4.5 | C | — | 插件已有 memory id/anchor/sessionId；不新增，只作为文档口径 |

### 5.3 建议顺序

1. **ACON-01**（改 `segment.ts` 提示词 + 测试，纯函数、不碰宿主）。
2. **POT-01**（新纯函数 + clarify 扩展；只多返回一个 `handover` 提示结构，原有 `ambiguous/findings/question` 不动）。
3. ACON-02 先写个小检查看误报再决定。
4. ACON-03 / POT-02 等有了评分函数（评测集）再说——**没有度量就不敢喊「升级」**。

---

## 六、诚实标注

- ACON：读了官方 HTML 的 §1–§5、附录 B.3、D、C 的摘要段、Table 1/2/3 原始行；**没有逐页读完全部 55 页**（附录 A 局限只读了结论段、B.1/B.2 数据集与指标细节、Figure 4–8 的图内曲线数值没读）。附录 C 里「两种压缩一起用会掉」我只读到正文句，没逐行核对 Table 11。
- 所有数字（56.0/56.5、9.93k→7.33k、76.84→74.74→72.63、EM/F1、51.2/50.6、-26–54%、>95%）来自论文原表/原文；底座是 **gpt-4.1-2025-04-14 快照**及 Qwen3 等，**不能映射到我们插件**。我们没有任何自己的 A/B 数据。
- 官方仓库文件：下载了 16 个，**逐字读了 5 个**（`prompt_history_v2.jinja`、`prompt_user.jinja`、`prompt_obs.jinja`、`history_context_reducer_analysis_prompt.jinja`、`history_context_prompt_optimizer_prompt_by_samples.jinja`），其余（观测侧对应文件、regression prompt、config yaml）只看了文件名/大小。
- poteto：x.com 原文地址直连超时（`UND_ERR_CONNECT_TIMEOUT`），**读的是同帖 ID 的英文镜像**，不是原页面；镜像元数据写 2026-11-18 21:00，中文精译（ackingliu.top）写 11 月 19 日——以镜像为准标注。文章**没有任何实验数字**；§四全部是文章里的做法，不带效果承诺。
- 本轮**没有改插件代码**，也没有新增/修改测试；候选全登记在 `docs/backlog.md`、模块映射补在 `docs/references.md`。是否做、做哪条，由用户定。
