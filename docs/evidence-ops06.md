# OPS-06 的支撑：撞上限要暂停，不要失败

> 引擎会「额外」调模型和联网：纠正链的反思、纠正后自动联网。
> 这些**不受一轮对话的预算约束**。异常情况下会悄悄烧掉几十次调用，而且没人知道。
>
> OPS-06 要做两件事：
> 1. **每轮成本上限**——撞上限 **pause 不 fail**
> 2. **PRISM-04 选择性**——边界附近才允许多花

---

# 一、「降级而不是失败」有四条独立支撑

## Economic Circuit Breaker（Zenodo）—— 最直接

> `**Economic Circuit Breaker: Graceful Cost-Driven Degradation for Multi-Agent AI Systems**`
>
> `the highest-volume consumer of EXPLORATORY operations is the **first workload to yield
> budget to critical operations**`

**降级不是失败，是按优先级让低价值的先退。**

## verdity `budget_enforcer`（项目）

> `Budget Enforcer — real-time spend monitoring and **graceful degradation**`
>
> `when spend crosses thresholds, the orchestrator **degrades rather than errors or
> overspends**`
>
> `Degradation order (configurable per org): 1. drop optional specialists (docs)`

**「降级而不是报错或超支」**——两种情况都不该发生：既不该崩，也不该无视上限继续花。

## tardigrade-ai（项目）

> `Collect **partial results** instead of crashing`
>
> `Hard budget cap with **degradation or stop**.`

**「返回部分结果」**——有总比没有好。

## SK-QUAL-013（项目）—— 措辞最准

> `**Capacity-honest budget stop: a rate-limit breaker wall pauses the run**, it never
> scores `no_sql``
>
> `The budget-stop predicate is **capacity exhaustion** ... not the literal
> all-`rate_limited``

**`pauses the run` 而不是 `fail`。** 而且 **capacity-honest**——
诚实地说「我因为容量停了」，而不是假装「这个问题没有答案」。

**这条对我们的意义**：撞上限时返回
`{ corrected: true, paused: true, pauseReason: '...' }`，
**不抛错、不装死、说清为什么停**。

---

# 二、金额为什么用「分」

## OrcaRouter（项目）

> `cap_cost 防火牆裁決是一個**每執行的花費斷路器**`
>
> `cap_cost_cents ... 將一個金鑰上的任何執行的累計花費設上限為 $5.00`
>
> `cap_cost_cents 為 500（**分**）`

**整数分**避免浮点累加误差（`0.1 + 0.2 ≠ 0.3` 这种）。

**实现**：`formatCents(500) === '¥5.00'`，累加一律整数。

## ⚠️ 但我们**不算真实金额**

`usage.jsonl` 只记 `promptChars` / `outputChars`，**没有 token 数，更没有单价**。

```json
{"at":1795870327602,"purpose":"correction","promptChars":3062,"outputChars":757,
 "model":"magpie:auto/deepseek-v4.1-flash","effort":"high","maxTokens":2000,"hitMaxTokens":false}
```

**不知道单价就不编**——所以：

| 限额 | 状态 |
|---|---|
| **调用次数** | ✅ 主限额（默认 3 次） |
| **字符数** | ✅ 主限额（默认 20000） |
| **金额（分）** | ⚠️ **结构留好，单价没配就是 0** |

`0` 不是「免费」，是「不知道」。**配了 `maxCents` 才会按钱限。**

---

# 三、选择性花：PRISM-04

## 主公式不用

`docs/evidence-prism.md` 的结论：

> `p_accept ≥ τ(p_need) ≜ C_FA / (C_FA + p_need · C_FN)`

**论文自己的 Table 2 说这个公式在我们这种场景下更差**：

| 策略 | F1 |
|---|---|
| **Fixed τ=0.5** | **80.74** |
| Static-cost τ(C_FA, C_FN) | 46.83 |
| Dynamic τ(p_need) | 70.29 |

> `Fixed threshold dominates when p_need is uncalibrated.`

**我们没做概率校准 → 该继续用固定阈值，不用这个公式。**

## 但 slow margin δ 可用

**PRISM Table 9**（`docs/evidence-prism.md`）：

| δ | F1 | Tokens |
|---|---|---|
| 0（纯快） | 83.09% | 510 |
| 0.05 | 85.12% | 518 |
| **0.10** | **88.15%** | **541（+6%）** |
| 0.15 | 85.x | 更多 |

**只在决策边界窄带内多花一次慢推理：F1 +5，token 只 +6%。δ=0.15 开始收益递减。**

**实现**：

```ts
export const SLOW_MARGIN_DELTA = 0.1;
export function nearDecisionBoundary(margin, delta = SLOW_MARGIN_DELTA): boolean {
  return margin <= delta;
}
```

**`margin` 由调用方算**——本模块不猜「离边界多远」。

---

# 四、三档判定

```
allow     → 还没到 70%，正常花
degrade   → 到 70%，只做低成本的（比如只反思不联网）
pause     → 到 100%，本轮不再花，但**不失败**
```

**三档全都返回对象，不抛错。**

## 一个设计取舍

**默认上限 3 次时，没有降级区间**：

```
ceil(3 × 0.7) = 3 = 上限 → 直接 pause
```

**所以 3 次上限下永远走不到 degrade。** 这是可接受的——3 次太少，分档没意义。
降级要在大上限（如 10 次）下才体现。

**测试里写清了这一点**，避免以后有人以为降级坏了。

---

# 五、接线位置

在 `runCorrectionChain` 里：

```ts
// 按分钟当「一轮」（简单且不会串）
const budgetTurn = Math.floor(Date.now() / 60_000);
const verdict = checkRoundBudget(undefined, budgetTurn, '纠正链');
if (verdict.action === 'pause') {
  return { corrected: true, paused: true, pauseReason: verdict.reason };
}
```

**`_global` 而不是 sessionId**：`runCorrectionChain` 的签名没有 sessionId
（路由和事件两处都在调）。会话级精确记账留到以后。

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 撞上限要降级/暂停，不是报错 | **E1** | Economic Circuit Breaker / verdity / tardigrade / SK-QUAL-013 |
| 降级要按优先级让低价值的先退 | **E1** | Economic Circuit Breaker |
| **金额用整数分** | **E1（项目）** | OrcaRouter `cap_cost_cents = 500` |
| 返回部分结果而不是崩溃 | **E1（项目）** | tardigrade |
| 「暂停运行」而不是「判无答案」 | **E1（项目）** | SK-QUAL-013 |
| 按 turn 算预算，compaction 不重置 | **E1（官方）** | Claude Task Budgets |
| 主公式 `p_accept ≥ τ` 不适用 | **E1** | PRISM Table 2 + 我们的证据文档 |
| **δ=0.1 只在边界窄带多花** | **E1** | PRISM Table 9（F1 +5，token +6%） |
| 默认 3 次 / 20000 字符 | **E3** | OP 写「3~5 倍」，取下限档 |
| 70% 触发降级 | **E3** | 工程判断 |

---

# 七、诚实边界

- **不算真实金额**。单价不知道，`cents` 字段永远是 0 除非用户配 `maxCents`。
  所以「每轮成本上限」目前实际约束的是**调用次数和字符数**，不是钱。
- **接线只有纠正链一处**。`importFromSearch`（联网）**还没接**——
  那才是真正的大头（一次抓 2~5 个页面）。
- **`_global` 记账，不分会话**。多个会话同时跑会互相消耗配额。
- **`budgetTurn` 按分钟算**，一分钟内多次纠正算同一轮——这个粒度很粗，
  但比「按进程生命周期」好（不会永不重置）。
- **`nearDecisionBoundary` 没接到任何地方**。它提供能力，但没有调用方算 `margin`。
  PRISM-04 目前是**能力就绪、未使用**。
- **没验证「撞上限之后体验变好」**——因为上限几乎不可能触发（3 次/轮，
  正常一轮最多 1 次纠正）。
