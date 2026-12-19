# SeCom（ICLR 2025）读后：段级记忆 + 检索前去噪，能补插件什么（2026-12-19）

> **来源**：Zhuoshi Pan, Qianhui Wu, Huiqiang Jiang, Xufang Luo, Hao Cheng, Dongsheng Li, Yuqing Yang, Chin-Yew Lin, H. Vicky Zhao, Lili Qiu, Jianfeng Gao. *SeCom: On Memory Construction and Retrieval for Personalized Conversational Agents*. ICLR 2025.
> 会议页：https://proceedings.iclr.cc/paper_files/paper/2025/hash/e56f394bbd4f0ec81393d767caa5a31b-Abstract-Conference.html
> 全文：arXiv:2502.05589v2（https://arxiv.org/html/2502.05589v2 ，页面标题为 *On Memory Construction and Retrieval for Personalized Conversational Agents*，与会议页是同一篇；本机存了纯文本 `_work/secom/paper.txt`）。
> 本轮**只读 + 落想法，没有改插件代码**。候选登记在 `docs/backlog.md` 第三十四节。
>
> **2026-12-19 更新：用户点了 SCOM-01 落地**（`verbatim.ts` 加 `kind='segment'`、`VERBATIM_SEGMENT_TEXT_CAP=24000`、`verbatimIdOf`、`sealSegmentText`；`summarize_segment.ts` 摘要成功后封存原文并挂 `rawId`、`factId` 回链；`cognition_recall` 默认只多给 `rawId`，`withSource:true` 才附原文、一次最多 2 条；`tools.ts` 加这个 schema 参数时压了两句旧描述以守住 1400 token 预算）。测试 831→**835** 全过、eval 16/16、schema **1398/1400**、docs 检查通过。**未发版、未部署到正在运行的桌面；真实会话里还没有新 `source=segment` 样本，效果未验证。** 下面「尚未改代码」的表述是 12-19 首次写分析时的状态。

---

## 一、结论先说

**SeCom 对插件最有用的不是它的两个组件，而是一条判断：对「回忆型」记忆，按话题切段、直接把段原文给检索器，通常比「把对话摘要成一句话再检索」更准；摘要是会丢细节的。**

它的第二个点是：检索前把记忆文本压掉冗余（LLMLingua-2），即使检索器不变，召回与最终回答分也会涨。

能不能搬进插件，要分开看：

| SeCom 的做法 | 和插件现状的关系 | 我的判断 |
|---|---|---|
| 话题连贯的**段级**记忆（不是单轮、不是整会话） | 插件已有 `source=segment` 段落记忆，边界有话题/20 轮/任务/30 分钟空档 | **方向一致**，不用新造 |
| 段原文直接检索，**绕开摘要** | 插件段记忆存的是模型摘要（ACON 四字段），原始转写只在内存里、摘要后丢掉 | **可补**：摘要之外把原文封存、可回查（SCOM-01） |
| LLMLingua-2 检索前去噪（xlm-roberta-large 模型） | 插件零运行时依赖、纯词法 BM25；不能也不该加模型 | **不引入模型**；只留「确定性模板去噪」的候选，且先要有自己的评测（SCOM-02） |
| GPT-4 零样本做分段 | 插件现用轻量规则边界（3 个主题名匹配 + 轮数/任务/空档） | **暂缓**：每条消息问一次模型太贵；先看真实日志里边界到底漏没漏（SCOM-03） |
| 摘要指南的「反思迭代」（用少量标注学 rubric） | 没有分段标注数据 | 不做 |
| BM25 在新近度、预算上的取舍 | 插件已有 BM25 式打分 + RRF | 它的结果**支持**继续走词法，不是换成向量 |

**如果只做一件事：SCOM-01（段落原文封存 + 命中可回查）**。理由和验证方法见下。

---

## 二、论文到底做了什么（只写读到的）

### 2.1 问题与两条发现（§1）

长期对话的记忆单元有四种常见粒度：单轮（turn-level）、整会话（session-level）、摘要式（SumMem / RecurSum 等）、段级（SeCom）。论文的两条发现：

1. **粒度本身重要**：单轮太碎（目标信息散在多轮里，单轮记忆抓不住），整会话太粗（一次会话常有多个话题，塞进大量无关内容），摘要式又有**摘要过程的信息损失**。
2. **自然语言冗余对检索器是噪声**：检索前用提示压缩（LLMLingua-2）把记忆单元去冗余，就是去噪——同样的检索器（BM25/MPNet）召回和最终回答分都变好。

### 2.2 SeCom 的做法（§2）

- **分段**：用一个对话分段模型把每个会话切成「话题连贯」的段。零样本做法是拿 GPT-4-0125，按提示把带 turn 编号与角色的对话一次切成若干段（输出 JSONL：segment_id / start_exchange / end_exchange / num_exchanges，提示要求不丢 exchange）。作者也说轻量模型（Mistral-7B、甚至 RoBERTa 级）也能做。
- **记忆库 = 段原文**：把切出来的每一段（用户-助手的多轮原文）直接当一条记忆。论文明确写的是 **bypassing summarization**——不摘要，避免丢细节。
- **检索前去噪**：检索前对每个记忆单元调 LLMLingua-2（**xlm-roberta-large** 底座）压掉冗余；论文标注 compression rate 75%。原文照旧保留，去噪只是检索侧的视图。图 3 的说法是：压缩率超过 50% 之后，不同 K 的召回都变好；相关段与查询的相似度上升、无关段下降。
- **反思式分段指南**（标注数据很少时）：用分段效果最差的 top-100 样本（按 Window Diff 最大选）让模型反思，生成 10 条 rubric + 代表性例子，作为 few-shot 提示。**这是有标注数据时的加成；论文在 QA 基准（LOCOMO、Long-MT-Bench+）上用的是零样本分段，没有用 rubric。**

### 2.3 关键数字（都是论文自己的表，不是我们的实测）

**LOCOMO（上下文预算 4k tokens，GPT4Score）**：

| 方法 | GPT4Score | 上下文 tokens |
|---|---:|---:|
| Full History（全历史） | 54.15 | 13,330 |
| Turn-Level（BM25） | 65.58 | 3,657 |
| Session-Level（BM25） | 63.16 | 3,619 |
| SumMem（摘要式） | 53.87 | 4,108 |
| RecurSum（递归摘要） | 56.25 | 400 |
| ConditionMem | 65.92 | 3,563 |
| MemoChat | 65.10 | 1,159 |
| SeCom（BM25） | **71.57** | 3,731 |
| SeCom（MPNet） | 69.33 | 3,716 |

**Long-MT-Bench+（预算 1k tokens，GPT4Score）**：Full History 63.85（19,287 tokens）→ Turn-Level（BM25）82.85 → Session-Level（BM25）81.27 → **SeCom（BM25）86.67（906 tokens）/（MPNet）88.81（820 tokens）**；SumMem 63.42、RecurSum 62.96、ConditionMem 63.55、MemoChat 85.14。

**两个消融**：
- 去噪（Table 2，MPNet，compression rate 75%）：LOCOMO SeCom 69.33 → 去掉去噪 **59.87**（−9.46）；Long-MT-Bench+ 88.81 → 87.51。**去掉去噪掉的这 9.46 分，是它自己「去噪很重要」的核心证据。**
- 换更小的回答模型 Mistral-7B-Instruct-v0.3（Table 3，Long-MT-Bench+）：SeCom 90.58（820 tokens）仍高于 Full History 78.73（19,287 tokens）。
- 分段模型单独评（Table 4，零样本）：DialSeg711 Pk 0.093 / WD 0.103 / F1 0.888 / Score 0.895；SuperDialSeg 0.277/0.289/0.758/0.738；TIAGE 0.363/0.401/0.596/0.607。（Pk/WD 越低越好。）
- 成本（Table 5，附录 A.2，Long-MT-Bench+，含记忆构建+检索+回答）：SeCom 输入 1,722 tokens、延迟 2.61 s、GPT score 88.81；Session-Level 3,642 tokens、2.17 s、73.38；MemoChat 7,233 tokens、5.60 s、85.14。**比 session-level 少一半输入 token，延迟多 0.44 s。**

### 2.4 这些数字不能直接当「我们也会涨」

- **GPT4Score 评的是「回答对检索到的历史是否忠实」**（提示要评 faithfulness to the content of Related Conversation History），由 GPT-4-0125 当裁判；它不是任务成功率，也不是用户满意度。LOCOMO 的测试问答还是用 GPT-4 从每个会话生成的。
- 数据是英文开放域闲聊 / 个人对话（LOCOMO、Long-MT-Bench+，附录里还有 CoQA、Persona-Chat），回答模型是 GPT-3.5-turbo（主实验）与 Mistral-7B；**跟插件面对的「中文干活会话、跨天多轮、用户自己写 Word 清单」不是同一种分布**。
- 论文的压缩器是 xlm-roberta-large 的 LLMLingua-2，不是规则去噪。**去掉模型、换成剥模板词，是把证据换掉了，不能宣称有那 9.46 分。**

---

## 三、对照插件现状（查过代码 / 真实数据）

| 插件里 | 事实（2026-12-19 查） |
|---|---|
| 段级记忆 | `track_segment.ts` + `summarize_segment.ts`：按话题切换 / 20 轮 / 任务边界 / **≥30 分钟空档**（CTX-06b，已发 0.16.68）/ 压缩时切段；每段调 `buildSegmentPrompt`（ACON 四字段 + 失败尝试等）让模型产出 JSON 摘要，`renderSegment` 成一行文本后 `memory.ingest({ source:'segment', subject:'段落:…', scope:'session', anchor:{type:'turn',ref:`turn:${turnFrom}`, quote: 首句前200字} })`。**内存里的 cell.texts（原始转写，最多 40 条 × 每条 2000 字）在摘要成功后即释放**，没有任何持久化原文。 |
| 原文封存（MEM-19） | `verbatimStore`（`cognition-verbatim.jsonl`，上限 500 条）。**只有 `cognition_remember` 工具写入**时才会 `sealVerbatim({ text: explicitVerbatim ?? text, kind: explicit ? 'user' : 'manual' })` 并挂到记忆的 `rawId`。`summarize_segment.ts` 的 ingest **没有传 rawId，也没有调用封存**。本机现在 23 条 verbatim 记录，最近一条是 `manual`。 |
| 回查入口 | 有 HTTP 路由 `/cognition-engine/verbatim/get`、`/cognition-engine/memory/source`（面板用）；`cognition_recall` 的命中项会带 `anchor`（LINK-05 已做，含 `quote` = 该段第一条消息的前 200 字），但**没有 rawId、也没有整段原文**。backlog 的 MEM-10（`/memory/:id/source` 接口）仍写「待做」；LINK-05 标的是已验证。 |
| 检索 | `memory.recall`：`tokenize(content)` + BM25 式打分 + 相似度/衰减/激活；同 subject 去重（保留最新）、跨 subject 近似去重、links 一跳传播。**没有"检索前去噪"这一步**，BM25 直接看 `fact.content`（含「场景：…｜错在：…｜错因：…」「[第 a–b 轮] …」这些模板词）。 |
| 检索评测 | `retrieval.ts` 有 `RetrievalEvalStore`（Top-1/Top-3、expectEmpty、minCases 门槛），路由 `/cognition-engine/retrieval/...` 能记案例、评估。**但有没有足够多的已标注真实查询，我没有查、也不假设有。** |
| 中段记忆真实产出 | 截至 2026-12-19 上午，真实 state 里 `source=segment` 仅 1 条（11-29 的旧记录）；`cognition-segment-outcomes.jsonl` 仍只有 12-06 的一条 `skip-short`。CTX-06b 是 12-18 晚才装上的，还没有可观察的新摘要样本。 |

**两处关键差距**：

1. SeCom 说「段级原文」更好，而插件是「**段级摘要**」。我们的 `observation/intent/rationale/outcome/unresolved` 摘要本身就是会丢细节的压缩；原文（cell.texts）只活在内存里。插件有 `verbatimStore`、有 `rawId` 字段，只是没接到段落摘要上。
2. 插件没有去噪。但插件是零依赖、纯 JSON、纯词法检索——引入 LLMLingua-2 这种模型不符合这个形态；规则剥模板词又缺少证据。

---

## 四、候选（登记进 `docs/backlog.md` 第三十四节）

### SCOM-01（建议先做）：段落原文封存 + 命中可回查

**做什么**：`summarizeSegmentImpl` 摘要成功、`memory.ingest` 时，把本段原始转写（`cell.texts` 拼好的 transcript，与送模型的同源，≤24000 字）封进 `VerbatimStore`（可新增 kind `segment`，或先沿用 `manual`），拿到 `rawId` 挂到这条段落记忆上。`cognition_recall` 命中 `段落:*` 时输出 `rawId`（或一个 `hasSource` 提示），模型需要核细节时可调已有的 `/verbatim/get`（或加一个工具参数 `withSource:true` 只对有限条数返回原文）。

**不做什么**：不把原文塞进每轮注入；不回填旧段落（旧段落的原文已经不在了）；不删摘要——摘要继续当 gist，原文是 detail。

**依据**：SeCom §2「bypassing summarization to avoid the information loss」+ §3 摘要式方法在所有粒度里偏低（SumMem 53.87 < Turn-Level(BM25) 65.58 < SeCom 71.57，LOCOMO GPT4Score）。**级 B**：方向支撑（原文 vs 摘要），没有「插件里加了 rawId 之后回答更对」的直接数字。

**怎么验（在我们这里）**：
1. 单测：`summarizeSegmentImpl` 成功后 → `verbatimStore.get(fact.rawId).text` 等于送模型的 transcript（前 24000 字）；失败/解析失败/入库异常时**不产生** orphan 的 verbatim 记录；`cognition_recall` 的段落命中带 `rawId`。
2. 容量：VerbatimStore 上限 500 条，一段最多 24k 字（约 3 万字中文/8k tokens）；单测验证达到上限时旧记录按现有策略淘汰、段落记忆的 rawId 变成「查不到」时有明确标记（不能默默拿 content 冒充原文）。
3. 效果：要等真实会话里出现 ≥2 条新 `source=segment` 记忆后，抽一条用户问「上次那段里我说过什么」之类的问题，看能否靠 rawId 回查补出摘要没写到的细节。没有这类样本前不宣称收益。

**成本**：小-中（半天以内）。改动点：`summarize_segment.ts`（封存 + rawId）、`index.ts`（把 sealVerbatim 传进 summarize 的 api）、`tools.ts`（recall 输出加字段）、测试。

**和已有条目去重**：MEM-19 原文封存（已做的是记住工具写入时的 text，不是对话原文）、MEM-10 /memory/:id/source（待做，是通用入口，本条只做段落）、LINK-05（召回带 anchor 原文，已验证——但那是 anchor.quote 200 字，不是整段原文）、RET-05 概述/细节两路（待做，是检索框架）。**这条是把已有的 verbatim 基础设施接到段落摘要上，不重造。**

### SCOM-02：检索前模板去噪（确定性，不用模型）

**做什么**：BM25 建索引/打分时，用「去掉模板词后的文本」而把原 `content` 留着给输出——例如 `场景：` / `错在：` / `错因：` / `当时判断这条反驳不成立：` / `[第 a–b 轮]` / `subject` 里的 `段落:`、`反思:` 前缀。要一个开关，能对比开/关。

**依据（级 C）**：SeCom §2.3/Table 2 的「去噪加分」用的是 **LLMLingua-2**（xlm-roberta-large），不是规则剥模板。剥模板词本身没有论文支持，只是工程上可试；**证据不能照搬**。

**怎么验**：先看 `RetrievalEvalStore` 里有没有 ≥20 条标注过的真实查询；没有就先补，**无评测不改排序**。评测：同一批查询（工作类、回忆类各半）对比开/关去噪的 top-1/top-3。若标注不足，就不做。

### SCOM-03（暂缓）：LLM 零样本判「话题边界」

**做什么**：把 SeCom 图 6 的零样本分段提示借过来（输入带上 turn 编号与角色，要求同一话题合并、切题分段、不丢 exchange），用插件已配置的 `llmProvider/llmModel` 在对话流中每 N 轮（或每段满 8 条时）做一次「现在这段要不要收」的二值判断；**默认关**；只在现有边界（话题/20 轮/任务/30 分钟）都没触发时用。

**依据（级 C）**：SeCom Table 4 零样本分段 Pk/WD 好（DialSeg711 0.093/0.103，SuperDialSeg 0.277/0.289，TIAGE 0.363/0.401），但那是英文对话分段数据、GPT-4-0125；我们同步摘要已经要一次模型调用，再加边界判断就是每 N 轮多一次调用。

**怎么验**：等 `cognition-segment-outcomes.jsonl` 真的多出 `ok` 记录后，人工看 10 个已生成段落的边界：有没有「同一话题被 20 轮硬切开」或「明显换话题了还没切」。**漏切多才做，漏切少就不做。**

### SCOM-04（只作方法）：评估粒度时固定 token 预算

论文 Table 1 用固定上下文预算（LOCOMO 4k tokens ≈ 5 sessions / 10 segments / 55 turns；Long-MT-Bench+ 1k）比较不同粒度，而不是「各取 top-K 条」。以后我们自己评测「单轮 / 段摘要 / 段原文」时也按**相同 token 预算**和 recall@K / 最终任务成败分别量。不做成功能。

### 明确不采纳

- **引入 LLMLingua-2 / xlm-roberta-large 做检索前去噪**：需要额外神经网络模型，违背插件零运行时依赖的形态；且论文没证明规则剥离或小模型可复现同样增益。**已否**（SCOM-02 只是规则的、需自测的小候选）。
- **把段落摘要整个换成原文全量**：原文长、且我们每轮注入的预算只有几百到上千字；原封存+按需回查已能拿回细节，不必把每轮上下文撑大。
- **反思式 rubric 迭代**：没有标注的分段数据，也无从评 Window Diff。

---

## 五、诚实标注

- **读到的**：ICLR 会议摘要页（标题、作者、摘要）；arXiv HTML v2 的 §1、§2（2.1–2.3）、§3 的 Main Results / 两个消融 / Mistral-7B 段 / 分段模型评估段、Table 1–5 的数字行、附录 A.1（分段提示说明）与 A.2（成本表）；**没有**逐页读完全部附录（A.5–A.11 的明细表、A.6 的 case study、A.8 的检索指标定义、GPT-4 评价提示全文只扫过）。
- 上面中文的论文数字全部来自论文表格/正文原句；`GPT4Score` 的含义用论文 Implementation 段的说明（GPT-4 判 faithfulness）。
- 插件现状来自本轮实际读的 `src/track_segment.ts`、`src/summarize_segment.ts`、`src/tools.ts`、`src/memory.ts`、`src/verbatim.ts`、`src/routes.ts` 片段，以及真实 `cognition-state.json`/`cognition-verbatim.jsonl` 的只读统计（1 条 segment 事实、23 条 verbatim 记录；`cognition-segment-outcomes.jsonl` 仍只有一条 `skip-short`）。**没有跑真实效果实验**，也没有改任何插件代码。
- 本轮新增：本文件 + `docs/backlog.md` 第三十四节 4 条（SCOM-01..04）+ `docs/references.md` 一行。没有改测试、没有升版本。
