# 「工作时忽略 token 花费」这条该不该加

> 用户转述：有人说「工作时忽略 token 花费可以显著提升 1017 能力」，要加进计划。
>
> **结论：该加，但必须拆成两类——「思考预算」要放开，「上下文证据」不能放开。
> 这两件事效果相反，混在一起会做错。**

---

# 一、先把两件事分开

用户说的「忽略 token 花费」，实际包含两种完全不同的 token：

| 类型 | 是什么 | 多花的效果 | 证据 |
|---|---|---|---|
| **① 思考 token**（reasoning） | 模型内部的推理链 | **更好**（有条件） | s1：延长思考能修复错误推理 |
| **② 上下文 token**（证据） | 注入的记忆/准则/检索结果 | **更差**（经常） | CMI：64→512 tokens，准确率 **45%→32%** |

**混在一起说「忽略 token 花费」，会同时做对一半、做错一半。**

---

# 二、思考 token：该放开（E1 支撑）

## s1: Simple test-time scaling（arXiv:2501.19393，EMNLP 2025）

摘要原文：

> we develop **budget forcing** to control test-time compute by forcefully terminating the model's
> thinking process **or lengthening it by appending "Wait" multiple times to the model's generation
> when it tries to end**. **This can lead the model to double-check its answer, often fixing incorrect
> reasoning steps.**
>
> After supervised finetuning … our model s1-32B **exceeds o1-preview on competition math questions
> by up to 27%** (MATH and AIME24).
>
> Further, **scaling s1-32B with budget forcing allows extrapolating beyond its performance without
> test-time intervention: from 50% to 57% on AIME24**.

**三条可用结论**：

1. **延长思考能让模型复查，常常修复错误推理步骤**
2. **单纯延长（budget forcing）就能从 50% 提到 57%**（AIME24）
3. **"Wait" 这个词本身是有效的触发词**

## 我们现在的做法：在压

代码里有这么个注释：

> 「推理 token 与正文共用 maxTokens，档位过高会把正文挤没」

**然后各处都压得很低**：

| 用途 | maxTokens | 够不够 |
|---|---|---|
| **judge（判定）** | **700** | ⚠️ **推理+正文共用 700，明显不够** |
| source（提炼） | 2000 | 中 |
| deepresearch | 1000 / 600 | ⚠️ 偏紧 |
| distill | 4000 | 够 |
| reflect | 4000 | 够 |

**700 token 做「判定」——模型光推理就可能用完，正文被截断。**

**这正是 `callRealModel` 里那段错误处理要处理的场景**：
> 「模型只输出了推理过程（N 字，已触及 maxTokens 上限），正文被 token 预算截断」

**所以那段错误处理，本身就是"压太狠"的症状。**

---

# 三、上下文 token：不能放开（E1 反证）

## CMI（arXiv:2610.36308）

> 检索证据从 **64 扩到 512 tokens**，准确率**从 45% 掉到 32%**

## ACL 2026（1470）

> 多实例输入在 **20~100 条开始退化**，且**条数的影响大于上下文长度**

**所以：注入不是越多越好。这条不能动。**

---

# 四、还有一条反面证据：过度思考

**《Does Thinking More Always Help? Mirage of Test-Time Scaling in Reasoning Models》**

标题就是结论：**想更多不一定有帮助。**

**具体在什么情况下没用**（我的理解，不是引用原文）：
- 简单任务上，模型会绕圈、自我怀疑
- 没有可验证信号时，"再想想"可能把对的改成错的

**所以「忽略 token」必须带条件**：

```
复杂判断（多因素权衡、需要核对证据）→ 放开，值得多花
简单任务（格式转换、抽取字段）      → 不要放开，会绕圈
```

---

# 五、具体怎么改

## 改法：按用途分层，而不是全局放开

| 用途 | 现在 | 建议 | 理由 |
|---|---|---|---|
| **judge（判定准则是否适用/纠正是否成立）** | **700** | **3000** | 这是"多因素权衡"，最该放开 |
| deepresearch | 600-1000 | 2500 | 需要读长文再判断 |
| source（提炼） | 2000 | 2500 | 够用即可 |
| distill | 4000 | 4000 | 不动 |
| reflect | 4000 | 4000 | 不动 |
| **新增：gist 生成** | — | **400** | 简单任务，别让它想太多 |

## 顺带：加「Wait」触发复查

s1 那个发现很具体：**在模型想结束时追加 "Wait"，能让它复查**。

**但这条要 A/B 才能确定在我们场景有没有用**——s1 是在数学题上验的，我们的场景是"判断一条纠正成不成立"，不一定同类。

**不默认加，进 A/B 清单。**

---

# 六、加入计划

| id | 事项 | 依据 | 等级 | 成本 |
|---|---|---|---|---|
| **BUDGET-01** | **按用途分层放开思考预算**：judge 700→3000、deepresearch→2500；**同时**简单任务（gist）压到 400。原则：复杂判断多花，格式任务少花 | **s1（2501.19393）：延长思考能修复错误推理步骤，AIME24 50%→57%，超 o1-preview 27%**；反面：Mirage 说想更多不一定有帮助，CMI 说证据越多越差 | **E1** | 0.5 天 |
| **BUDGET-02** | **A/B：「Wait」触发复查**：在反思 prompt 末尾加「Wait, 再检查一遍……」对比 | 同上 s1 原文：`appending "Wait" multiple times … leads the model to double-check` | **E2** | 0.5 天（含 A/B） |

---

# 七、一条原则写进来

**「忽略 token 花费」不能当口号，要写成判断规则：**

```
判断这件事值不值得多花 token，先问三个问题：
  1. 这是多因素权衡吗？（是 → 值得）
  2. 有可核对的依据吗？（有 → 值得；没有 → 再想会自我怀疑）
  3. 错了代价大吗？（大 → 值得；无所谓的格式转换 → 不值得）

三个都不满足 → 压到最小
```

**这比「忽略 token 花费」可执行。**

**而且它跟 s1 的发现一致：延长思考有用，是因为"能复查"——没有可核对对象时，复查只是绕圈。**

---

# 八、一句话

**该加，但要加对：**

**① 思考预算要放开**（s1：延长思考能修复错误推理，AIME24 50%→57%）
**② 上下文证据不能放开**（CMI：证据 64→512，准确率 45%→32%）

**我们现在的错在于把①也压了——judge 只给 700 token，推理加正文共用。**

**分层放开：复杂判断 3000，格式任务 400。**
