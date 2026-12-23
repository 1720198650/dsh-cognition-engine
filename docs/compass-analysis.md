# COMPASS（ACL 2026 Long）读后：三件套上下文管理，能补插件什么

> **来源**：*COMPASS: Enhancing Agent Long-Horizon Reasoning with Evolving Context*，ACL 2026 Long Papers, pp. 3360–3380，doi 10.18653/v1/2026.acl-long.152
> 会议页：https://aclanthology.org/2026.acl-long.152/ ｜ 全文：arXiv:2510.08790（21 页，本轮全读：正文 + 附录 A–E）
> 作者：Guangya Wan（Google Cloud AI / UVA）、Mingyang Ling、Xiaoqi Ren、Rujun Han、Sheng Li、Zizhao Zhang
> 本轮**只读 + 登记候选，没有改插件代码**。候选在 `docs/backlog.md` 第三十五节。
> **2026-12-22 晚：用户点了 CMP-01~05 全做**（见 §35 状态列）。

---

## 一、结论先说

**COMPASS 对插件最有用的，不是它的三代理框架（我们不是宿主循环，造不了），而是两件可直接抄的东西：**

1. **「上下文简报」的六段字段模板** —— 我们的 `SegmentDigest` 已有 observation/intent/rationale/outcome/unresolved，缺它的 **Next Actions（2–4 条下一步+验收）**、**Critical Constraints & Corrections**、**Tool Hints** 这三段。
2. **「战略监察」（Meta-Thinker）的四分法** —— Persist / Pivot / Verify / Terminate 的判例表（什么情况继续、什么情况该换法）。我们只有 `self_check` / `proactive_scan`，没有「轨迹级循环/连续失败 → 给一句战略信号」的东西。

另外两个数字值得记：**上下文只在段边界刷新 → prompt cache 命中 41% vs 9%**（Appendix D）；**去掉 Meta-Thinker，Pass@1 35.4 → 15.2**（Table 3）。

**不适用**：三代理部署、COMPASS-TTS 并行采样、Context-12B 的训练（要 GPU + 标注数据）。

---

## 二、论文核心（只写读到的）

### 2.1 三个部件与双循环（§3, Alg.1）

| 部件 | 干什么 |
|---|---|
| **Main Agent** | ReAct 式战术执行，读「当轮上下文简报」`x_t` 做事 |
| **Meta-Thinker** | 异步监察轨迹：循环、工具误用、推理漂移、完成信号 → 给战略决策：**Persist / Pivot / Verify / Terminate** |
| **Context Manager** | 把全历史压成一份**结构化上下文简报**（≤200–300 tokens，bullet） |

外循环：`x_t = ContextManager.SynthesizeContext(notes, q)` → 内循环 ReAct → `decision = MetaThinker.GetDecision` → `UpdateNotes`（只抽 Evidence / Constraints / Open Items 三段进滚动 note store）。
上下文**只在每次外循环边界刷新**，内循环内固定 → 稳定前缀。

### 2.2 上下文简报六段（Appendix B.2 Context Manager Prompt）

1. **Task** — 一句话重述 q
2. **Most-Recent Evidence** — 2–5 条已核实事实，注明工具名/来源
3. **Critical Constraints & Corrections** — 格式/依据约束 + 对之前错误的纠正
4. **Open Items** — 未决子问题/缺的数据（排优先级）
5. **Next Actions (Plan)** — 2–4 条具体下一步（工具、目标、成功判据）
6. **Tool Hints**（可选）— 建议用的工具

要求：**只留下一步要用的信息**；不复述原文；不复述主 agent 的活。**「context manager 是最结构化、最确定的一环」**——所以他们把它蒸馏成 12B 小模型（Context-12B，70% token、SFT+DPO 再 −30% token，2,847→1,993 tokens，成功率 87.3% vs 87.8%）。

### 2.3 战略决策的四个「该怎样」判例（Table 1）

| 情形 | 正确决策 | 错误决策 |
|---|---|---|
| **Local Error**（搜索词太窄） | **Persist** 继续调 query | 弃掉整个方案 |
| **Global Dead-end**（API 永久坏） | **Pivot** 换路 | 死磕重试 |
| **Verified Solution**（已验证的最优解） | **Conclude** 收尾 | 过度继续 |
| **Incorrect Solution**（算错了） | **Continue** 重新检查 | 提交错答案 |

### 2.4 数字（Table 2 / 3 / 附录 D）

- Table 2 Pass@1（Gemini 2.5 Pro）：Search+Browse only **16.8 / 58.6 / 14.8**（BrowseComp / GAIA / HLE）→ COMPASS **35.4 / 67.8 / 31.7**；Gemini 2.5 Flash 12.1/53.5/12.2 → 26.1/60.2/24.6；COMPASS-TTS（Pro）43.7/72.1/35.2。摘要：**up to 20% relative**。
- Table 3 消融（BrowseComp）：Full **35.4**（Strategy Adequacy 0.69）→ 去 Meta-Thinker **15.2**（0.55）、去 Context Manager **26.4**（0.57）。→ 两个部件互补，缺一崩。
- 四个战略指标（LLM-as-Judge 评）：**PAR**（该继续时继续的比例）/ **PVR**（该转向时转向）/ **CA**（该收尾时收尾）/ **ERC**（答错后继续找）；Full 系统 0.85 / 0.48 / 0.88 / 0.55。
- **Prompt cache**：外循环边界刷新 → 缓存命中 **~41%** vs 迭代式基线 ~9%（Appendix D）。

### 2.5 局限（论文自认）

评测是 QA 型（GAIA/BrowseComp/HLE）、搜索/浏览/代码工具、专有模型（Gemini 2.5 Pro/Flash）；没接 MCP/A2A；主推 frontier 模型。

---

## 三、对照插件：什么已有、什么可抄

| COMPASS 的做法 | 插件现状 | 判断 |
|---|---|---|
| 六段结构化上下文简报 | `SegmentDigest` 有 observation / intent / rationale / outcome / unresolved（4 状态 + 1 列表）；ACON-01 补过错失/验收句/artifacts | **可补 3 段**：Next Actions、Critical Constraints & Corrections、Tool Hints（CMP-01） |
| Meta-Thinker 的 Persist/Pivot/Verify/Terminate 判例 | 有 `self_check`（查「说了没做」）、`proactive_scan`（闸门）、`reflection`；**没有轨迹级异常/循环检测** | **可做规则版**（CMP-02） |
| 上下文只在段边界刷新 → 稳定前缀、cache 41% vs 9% | 已有 S4「段边界」（话题/20轮/任务/30分钟/压缩）、hidden note 不进 system prompt | **当设计依据用**：支持「段内注入稳定、边界才换」（CMP-04） |
| Context Manager 输出 ≤200–300 tokens、bullet、不复述原文 | `summarizeSegment` prompt（ACON 已补强） | **可加硬约束**（CMP-05） |
| Context Manager 最结构化 → 可交给小模型（Context-12B，70% token） | summarize 可选 model | **方向支持**（不新做） |
| 四战略指标 PAR/PVR/CA/ERC（LLM-as-Judge） | 有 `_work/score.js`（相片线）、eval；无「决策适当性」评测 | **可作评测模板**（CMP-03，登记） |
| 三代理流水线 / COMPASS-TTS 并行采样 / Context-12B SFT+DPO | 插件不是宿主循环，无 `llm.stream` 并行预算 | **✗ 不做** |

### 为什么 CMP-01 最便宜最值

`segment.ts` 的 `SegmentDigest` 是纯字符串字段 + prompt 生成（纯文本）。加 3 个字段不改任何机制。COMPASS 的 Context Manager prompt（Appendix B.2）把 Next Actions 写成「2–4 concrete steps aligned with decision（tools to call, targets, success criteria）」，和我们的 ACON-01「验收句」是同一路。

### 为什么 CMP-02 值得但先别大做

COMPASS Table 3 的数字说明 Meta-Thinker 是主要贡献之一（去 20pp）。但它是 LLM 异步监察（要模型）；我们零依赖、纯词法，只能做**规则版**（同工具同参重复 N 次 → 提示换法；`tool/call` 连续失败 → 提示 verify；刚答完 → 提示 conclude）。规则版肯定不如论文数字，**不能拿它的 20pp 当我们的预期**。

---

## 四、引用纪律

- 「up to 20% relative」「35.4→15.2」「41% vs 9%」都是 **Gemini 2.5 Pro / GAIA·BrowseComp·HLE** 上的数，**不是我们的数**，别混。
- 论文的「Context Manager 最结构化 → 可给小模型」是它训练 Context-12B 的论据，不能直接引为「我们也能用小模型」的证据。

## 五、参考

- ACL Anthology: https://aclanthology.org/2026.acl-long.152/
- arXiv: https://arxiv.org/abs/2510.08790
