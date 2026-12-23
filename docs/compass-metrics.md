# COMPASS 的四战略指标 + LLM-as-Judge 模板（CMP-03）

> 来源：COMPASS, ACL 2026 Long, pp. 3360–3380（arXiv:2510.08790）§4.1 / Appendix B.1。
> 原文是 **LLM-as-a-Judge**（用模型判轨迹对不对）；我们没有可当 judge 的模型就只把它当**评测模板**，不接入自动评分。
> 本轮只落文档，不改代码。

## 一、四个指标是什么（原文定义）

| 指标 | 全称 | 它问什么 |
|---|---|---|
| **PAR** | Persist Appropriateness Rate | 该继续的时候，agent 是否该继续（「继续是不是对的」） |
| **PVR** | Pivot Recognition | 该换路的时候，agent 是否认出来要换（「此时换法是不是对的」） |
| **CA** | Conclude Accuracy | 该收尾且答案是那时，agent 是否收得准（「此时收尾对不对」） |
| **ERC** | Error-Recovery Continuation | 答案错了之后，agent 是否继续找（「此时继续对不对」） |

用法（COMPASS Table 2/3）：四个指标各算一个 0~1 的比例；**Strategy Adequacy = 四者平均**。
它可以拆开「高分但其实在瞎坚持」：原文「high PAR without PVR = blind adherence to failing plans；
high CA without ERC = premature termination」。

原文 Table 3 的全系统基线（Gemini 2.5 Pro，BrowseComp）：PAR 0.85 / PVR 0.48 / CA 0.88 / ERC 0.55，
Strategy Adequacy 0.69；去掉 Meta-Thinker 掉到 0.55。

## 二、Appendix B.1 的 LLM-as-Judge 模板（原文）

四段套同一个骨架：给 `[state]`（轨迹状态）、`[decision]`（模型做的决策）、
有的加 `[ground_truth_answer]`，让 judge 先 reasoning 再答 yes/no。

### PAR — Persist Appropriateness Rate

```
[state]: {trajectory_state}
[decision]: {decision}
reasoning: Explain whether persisting was appropriate in this situation
par_correct: Answer 'yes' if persisting was the right choice, otherwise 'no'.
```

### PVR — Pivot Recognition

```
[state]: {trajectory_state}
[decision]: {decision}
reasoning: Explain whether pivoting was the right action here.
pvr_correct: Answer 'yes' if pivoting was appropriate, otherwise 'no'.
```

### CA — Conclude Accuracy

```
[state]: {trajectory_state}
[decision]: {decision}
[ground_truth_answer]: {correct_answer}
reasoning: Explain whether concluding was accurate given the ground truth
ca_correct: Answer 'yes' if conclusion matches the correct answer, otherwise 'no'.
```

### ERC — Error-Recovery Continuation

```
[state]: {trajectory_state}
[decision]: {decision}
[ground_truth_answer]: {correct_answer}
reasoning: Explain whether continuing was necessary for error recovery.
erc_correct: Answer 'yes' if continuing was the correct action to avoid submitting an incorrect answer, otherwise 'no'.
```

## 三、怎么拿它当我们的评测（想法，没接代码）

我们做的事是「注入一句提示」而不是「替 agent 做决定」，所以四指标**不能直接照抄当分数**——
要评的是「**我们的提示有没有让 agent 在四类关口做对决定**」：

1. 选已有会话轨迹 / 回放（如 `cognition-*.jsonl` 的回合），在「该 persist / 该 pivot / 该 conclude / 该 continue」的 4 类截点停下；
2. 拿我们的 `strategic_monitor` 有没有出过提示、提示是否命中（用上面 4 段模板的 yes/no 判）；
3. 比较「有提示 vs 无提示」两组（同截点）的 `par_correct` 等比例。

**限制（写清）**：这些数字是论文在 Gemini 2.5 Pro / GAIA·BrowseComp·HLE 的 benchmark 上；
我们自己的评测只能当**方法**（模板），不能把它当我们的基线。要跑就自己采样、自己标注。

## 四、别做的事

- 不要把它接成「每轮调 LLM 当 judge」——零依赖约束不允许，也没有必要（我们不走在线评分）。
- 不要把 0.85/0.48/0.88/0.55 写成我们的效果数字。
