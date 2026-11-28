# FEED-05 的结论：删掉 A/B，核对清单默认开

> 原计划是「BUDGET-02 二选一：开 50/50 跑满 10 条，或者删」。
> **查了支撑之后，结论是删——而且「跑满 10 条」这个计划本身就是错的。**

---

# 一、为什么 n=10 的 A/B 毫无意义

## Power and Sample Size Lab

> `Two proportions, equal arms n ≈ 2(zα/2+zβ)² · p̄(1−p̄) / (p2−p1)²`
>
> **`Most A/B tests in industry fail because the sample is too small to detect anything.`**
> **`Power is about 33%.`**

**用这个公式算一下我们的场景**：想检测「带核对清单 vs 不带」在纠正质量上的差异，
假设基线 70% → 75%（一个相当乐观的效应量），α=0.05，power=0.8：

```
n ≈ 2 × (1.96 + 0.84)² × 0.725 × 0.275 / (0.05)²
  ≈ 2 × 7.84 × 0.199 / 0.0025
  ≈ 1248  每组
```

**每组需要约 1200 条纠正记录。** 我们是 72 条总量、纠正频率几天一次——
**攒到 1200 条要几年**。

而 `n=10` 的 power 大约是 **33%**——**比抛硬币还差**。

## Goodson（A/B 实证访谈）

> `If the sample size is small, it not only wastes the test time but also leads to
> **false conclusions**.`

> 建议出现 **500** 个差异才停。

**「不仅浪费时间，还会导致错误结论」**——这比「没结果」更糟：
我们会拿着 10 条的噪声数字，当成「A 比 B 好」的依据。

---

# 二、挂着不用的开关是债

## Flag Debt and Cleanup（项目）

| 指标 | 健康 | 警告 |
|---|---|---|
| 陈旧开关（cat 1-5）占总量 | **< 10%** | > 25% |
| 无人管的开关 | **0** | > 5 |
| **每季度移除数 vs 新增数** | **移除 ≥ 新增** | 移除 < 新增 |

> `The cheap path is the healthy one.`

**我们的 `reflectWaitAb` 是标准的陈旧开关**：
- 加进去后**从没开过**（0 条 `abGroup` 记录）
- 没人管
- 一直挂着

## Harness（另一篇工程实践）

> `The most direct cost of the flag is on the codebase itself.`
>
> `Removing a flag from the feature flagging system also removes visibility of the
> cost of that flag, increasing the risk that a team will pay that carrying cost
> within their codebase for longer.`

**开关的成本在代码里，而且看不见。**

具体到我们：`reflectWaitAb` 牵连了 **4 个文件、11 处代码**——
每次改纠正流程都要考虑「wait 组和 control 组的分支」，这就是成本。

---

# 三、但核对清单本身是有价值的，所以保留并默认开

## 清单内容（原文）

```
Wait — 输出前把这三件事各查一遍，任何一件不成立就改对应字段：
1. verdict 的依据真的成立吗？有没有把「用户不喜欢的说法」当成「错误」？
2. 如果写了 reject：理由能被第三人核对吗（具体事实/我上一段原话/用户自己说过的话）？
   只是「我觉得没错」不算理由，那就改回 accept。
3. pattern.trigger 会不会写太宽？能不能再收窄一层（限定到某类任务/某个场景）？
```

**这三条不是「再想想」，是三条可核对的具体问题**，而且每条都对应一个**我真实犯过的错**：

| 第几条 | 对应什么错误 | 证据 |
|---|---|---|
| 1 | 把「用户不喜欢的说法」当「错误」 | `LRN-17` 的核心发现：第一版维度被真实数据否掉了 |
| 2 | reject 理由不可核对 | 早期 reject 里出现「我觉得没错」这种 |
| 3 | trigger 太宽 | `别(?!的\|人\|处\|家\|个)` 这种补丁就是这么来的 |

## 为什么这跟 Mirage 的反证不冲突

**Mirage（arXiv:2506.04210, NeurIPS 2025）**：
> `accuracy on GSM8K drops sharply from 87.3% to 70.3% as thinking tokens increase
> from 1,100 to 15,980`

它罚的是 **thinking tokens 变多**——模型自己乱想、绕圈。

**我们加的是外部给的约束清单**，不是让它多生成思考 token。

**约束检查 ≠ 增加思考量。** 这是两个不同的东西，不能拿 Mirage 来否前者。

## 正面依据：s1（arXiv:2501.19393）

> `appending "Wait" multiple times … leads the model to double-check`
> AIME24 50% → 57%

**在模型想结束时追加 Wait 能让它复查**——这是清单能起作用的原因。

---

# 四、改了什么

## 删掉的

| 项 | 位置 |
|---|---|
| 配置 `reflectWaitAb` | `index.ts` 类型 + 默认值 |
| A/B 50/50 分流 | `index.ts` 的 `abGroup` 计算 |
| `/usage/ab` 路由 | `index.ts`（整个路由） |
| `abGroup` 字段 | `usage.ts` 的 `UsageRecord` |
| 4 个分支测试 | `test.ts` [105] 改写 |

## 保留并改为默认开的

```ts
/** 配置 */
waitPromptEnabled?: boolean;          // 默认 true

/** 解析 */
waitPromptEnabled: config.waitPromptEnabled !== false,

/** 传参 */
...(config.waitPromptEnabled === false ? {} : { waitPrompt: true }),
```

**行为验证**：

| 用户配置 | 结果 |
|---|---|
| 没配 | **加 Wait 段**（默认开） |
| `waitPromptEnabled: false` | 不加 |
| `waitPromptEnabled: true` | 加 |

## 为什么要留开关

不是「万一 A/B 有用」——是**万一有反效果**（比如某些模型的 pattern 变得更宽）。
留一个能关的入口，但**默认开**，这样不需要人操作就能生效。

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| n=10 的 A/B power ≈ 33%，什么都检测不到 | **E1** | Power and Sample Size Lab 原文 |
| 小样本 A/B 会导致**错误结论**（不只是没结论） | **E1** | Goodson 访谈 |
| 陈旧开关是债，移除数应 ≥ 新增数 | **E1（项目）** | Flag Debt and Cleanup |
| 开关的成本在代码里且不可见 | **E1（工程实践）** | Harness 博客 |
| 清单三条对应真实错误 | **A（实测）** | LRN-17 的发现 + 补丁历史 |
| 约束检查不等于增加 thinking tokens | **E3** | 我们的判断，Mirage 罚的是后者 |
| 默认开 + 留关闭入口 | **E3** | 我们的设计 |

---

# 六、诚实边界

- **没有实测「加清单之后纠正质量变好」**。这次只是把它从「0 条记录的 A/B」改成「默认开」，
  **质量验证要靠以后的 CPE 回归**（`/usage/ab` 已删，但 `usage` 的其他统计还在）。
- **删 A/B 之后，「wait vs control」这个对比永久没了**。以后要再验证，得重新设计
  （至少要做到每组几百条，靠攒数据或专门的批量回放）。
- 代码里还留着 `reflectWaitAb` 的**注释**（说明历史），不是残留代码。
  有测试兜底：代码行里出现 `reflectWaitAb` 就失败。
- `dsh-package.json` **没有 config schema**，所以用户在面板上看不到 `waitPromptEnabled`
  这个开关，**只能改 profile 的 yml**。这是整体设计（所有配置都不在 schema 里），
  不是这一项缺失。
