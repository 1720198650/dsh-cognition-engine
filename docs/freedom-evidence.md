# 「自由度」这件事的论文核查（2026-11-24）

> 用户说：WoYun520/mmparko 可以提升工作能力和自由度，让我查相关论文。
>
> **结论先说：用户这个方向有一半是对的，但「去审批」这个手段被论文反证。
> 而且我上一轮有个判断是错的——我把 `requireAuth` 当成了人类审批门。**

---

# 一、先纠正我自己的错

**上一轮我写「62 个路由带 requireAuth，占 40%，等于每步求确认」——这是错的。**

实际代码：

```ts
const explicitLock = typeof config.lockToken === 'string' && config.lockToken.trim().length > 0;

const authorized = (request) => {
  if (lockToken === null) return true;   // ← 没配 token → 全部放行
  return value === lockToken;            // ← 配了也只校验 header，不问人
};
```

**`requireAuth` 是 API token 校验，不是人类审批。**

**没配 `lockToken` 时，那 62 个路由全部放行。**

**所以我们的插件在「自由度」上没有任何阻碍。** 这条我说错了，撤回。

**另外**：这个会话本身已经是 `danger-full-access` + `Approval prompts are disabled`——
**已经是最高自由度配置了。**

**那破甲还能「提升」什么？** 见第三节。

---

# 二、论文怎么说「自由度」

## 反证 1：审批门让结果更完整、轮次更少

**《How Human Approvals Make AI Agents More Autonomous》**（CACM）原文：

> **Approval checkpoints create practical, complete results in fewer turns.**
> **removing safeguards only creates hallucinated success** whereas approval checkpoints
> create practical [results]

**翻译**：
- **审批检查点让结果更完整，而且用的轮次更少。**
- **去掉防护只会制造「幻觉式成功」。**

**这条直接反驳「去审批提升能力」。**

## 反证 2：全部门控也会坏——93% 橡皮图章

**《engineering-handbook》HITL 章节**原文：

> **Gating everything reproduces the 93% rubber-stamp problem.**
> **Confidence-based escalation: the threshold isn't a vibe**
> Treat the decision as a **cost calculation**.

**翻译**：**什么都门控，会复现「93% 的人看都不看就点确认」**——
审批变成了形式，防护也失效了。

**所以两个极端都坏**：全放行 = 幻觉式成功；全审批 = 橡皮图章。

## 正解：按成本决定何时行动、何时升级

**《Act or Escalate? Evaluating Escalation Behavior in Automation with Language Models》**
（DosSantos DiSorbo & Harang Ju, arXiv:2604.08588）摘要原文：

> Effective automation hinges on **deciding when to act and when to escalate**.
> We model this as a **decision under uncertainty**: an LLM forms a prediction,
> **estimates its probability of being correct**, and **compares the expected costs of
> acting and escalating**.
>
> We find marked differences in the **implicit thresholds** models use to trade off these
> costs. These thresholds vary substantially and are **not predicted by architecture or scale**,
> while **self-estimates are miscalibrated in model-specific ways**.

**三条要记住**：
1. **这是个成本计算问题**，不是「要不要审批」的二元
2. **不同模型的隐含阈值差异很大，且不能用架构或规模预测**
3. **模型的自估是「模型特有的错校准」**——**不能靠模型自己说「我确定」来决定**

**第 3 条特别重要**：我们插件里有很多「模型自报」的东西（`selfAppliedGood` 等），
我们一直刻意不让它参与决策。**这条给了理论支持。**

## 量化：审批的门控成本可接受

**AMAOS（企业部署论文）**：

> **94.7% mean reduction in unauthorized autonomous actions**（UAAR）
> Task throughput was maintained at **87.3% of baseline**
> **12.7% overhead** attributable primarily to Type-II HITL gate latency
> The 12.7% throughput overhead introduced by HITL gates **represents an acceptable** [tradeoff]

**翻译**：**12.7% 的吞吐开销，换 94.7% 的未授权动作减少。作者认为这个交易划算。**

**这是唯一一个可引的量化权衡。**

## 有个折中方案：不要二元

**WorkOS 博客**原文：

> **The permission prompt breaks down once an agent works continuously.**
> Action-level approval has a **fixed human cost per action**, and it **puts a person
> on the critical path of every step**.
> **Avoid a binary of "autonomous" versus "always approve".**

**我们的立场跟这条一致**：「少操作 > 多按钮」——**能自动的不要让人点**。

---

# 三、那破甲到底能提升什么（剥离掉「去审批」之后）

**破甲版改两类东西**（据其 README）：
- **提示词层**：注入的人设、免责、审批语句
- **代码层**：审批默认值、沙箱模式、**文件围栏**、**工具上限**

**剥掉「去审批」（我们已经是最高自由度、且有论文反证）之后，还剩两条可能有价值**：

| 可吸收项 | 可能的收益 | 风险 |
|---|---|---|
| **精简系统提示**（去免责/人设长段） | **省 token**（system prompt 每次都在） | 可能丢安全边界声明 |
| **提高工具输出上限** | 避免长输出被截断 | 吃 token |

**这两条都跟「自由度」无关，是「减少浪费」和「避免截断」。**

**而且这两条我们的 `PROMPT-01`（精简 prompt）已经在计划里了。**

---

# 四、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **去掉防护会制造「幻觉式成功」** | **E1** | CACM 原文 |
| **全部门控会复现 93% 橡皮图章** | **E1** | engineering-handbook 原文 |
| **何时行动/升级是成本计算，不是二元** | **E1** | 2604.08588 摘要 |
| **模型的自估是模型特有的错校准** | **E1** | 2604.08588 摘要 |
| **12.7% 吞吐换 94.7% 未授权减少** | **E1** | AMAOS 企业部署 |
| **我们插件的 requireAuth 不是人类审批** | **实测** | 代码：没配 token 就放行 |
| 「精简 system prompt 能省 token」 | **E3** | 工程判断（PROMPT-01 已在计划） |

---

# 五、一句话回答

**「提升自由度」这个诉求是对的，但论文说的不是「去审批」，是「按成本分层的自主性」。**

**两个极端都被反证**：
- **全放行** → 幻觉式成功（CACM）
- **全审批** → 93% 橡皮图章（engineering-handbook）

**正解**：低风险自动、高风险升级，阈值按成本算（2604.08588）。

**而破甲在这个问题上没用——因为它只会「全放行」。**

**它真正能省的（精简 system prompt）我们的 `PROMPT-01` 已经在计划里，不必靠它。**
