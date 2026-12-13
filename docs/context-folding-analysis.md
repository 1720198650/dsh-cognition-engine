# Context-Folding 对认知引擎插件意味着什么

> 论文：**Scaling Long-Horizon LLM Agent via Context-Folding**（arXiv:2510.11967，2025-10-13）
> ByteDance Seed + CMU + Stanford ｜ 项目页 https://context-folding.github.io/
> 全文已读（正文 78–400 行 + 附录 A/B/C），已落库 `src-138`
> 本篇不是论文摘要，只写「对我们这个插件能改什么」

---

## 一、结论先说

**这篇里有 4 个能直接落地的点，1 个只能借鉴思想不能抄，1 个能当设计理念的支撑。**

最值得先做的是 **branch/return 两个工具的最小版**——因为它是唯一能在**不改模型权重**的前提下、直接减少上下文占用的手段。

---

## 二、论文到底做了什么（三句话）

1. Agent 有两个工具：`branch(description, prompt)` 开一条子轨迹干活，`return(message)` 折叠它——中间步骤全删，只留 message 的摘要。
2. 关键工程点：`return` 时 **KV-cache 回滚到 branch 那一轮**（前缀完全相同），所以折叠后继续推理很便宜。
3. 光有机制不够，还要 **FoldGRPO** 三个过程奖励训它学会用：主线程超 50% 上下文时惩罚主线程的 token（逼它把重活挪进分支）、用 GPT-5-nano 判分支有没有越界、失败 tool call 惩罚。

**实测**（Seed-OSS-36B 基座）：32K 活跃预算 + 最多 10 分支（理论上限 327K token）→ BrowseComp-Plus **62.0%**、SWE-Bench **58.0%**，超过需要 327K 窗口的 ReAct 基线。主轨迹压到 **约 8K**，总处理 100K+，**压缩超 90%**。一个案例：4 个分支把 107K 压到 6K。

---

## 三、对插件的 4 个可落地点

### ① `segment.ts` 的摘要触发方式，正是论文点名批评的那种

**我们的现状**：`segment.ts` 在「话题切换 或 累计 20 轮」时触发摘要，带 `turnFrom/turnTo`。

**论文说的是**：摘要式方法「会**突然打断工作上下文和推理流**」，因为它在**任意点**丢细节。它的做法是「对齐子任务边界」，而且「推理在执行期间被保留，只在效用实现之后才压缩」。

**我们的改法**：把触发源从「轮数/话题」换成「**任务阶段转换**」。我们已经有 `manage_long_task` 的五阶段（draft / open / doing / review / done）——**阶段一变就是天然的折叠边界**，比数轮数合理得多。

成本：中（改 `segment.ts` 的触发判据 + 挂到任务状态机上）。

---

### ② `branch` / `return` 两个工具，我们能实现，但**有一半收益拿不到**

**我们的现状**：`tools.ts` 有 9 个工具，**没有分支工具**。读大文件、搜一堆资料，全部塞进主上下文。

**论文的工具 schema（原样可抄）**：

```js
branch = { name: 'branch', description: 'Create a sub-branch to execute a sub-task.',
  parameters: { description: '3-5 词子任务标识', prompt: '目标 + 回答里必须保留的关键信息' } }

return = { name: 'return', description: '子任务完成或无法继续时结束分支',
  parameters: { message: '完整描述子任务结果' } }
```

**我们能做到的**：加两个工具 + 分支状态栈 + `return` 时把分支消息追加回主上下文。**上下文长度收益是真的**——这对我们那点可怜的注入预算（准则 700 字符 + 人格 1100 字符）是实打实的帮助。

**我们拿不到的**：论文一半效率来自 **KV-cache 回滚**。我们没有 KV-cache 控制权（那在宿主模型层），只能做到「上下文里不留中间步骤」，做不到「计算上不重算」。**别把论文的数字当成我们能拿到的数字。**

成本：中高（`tools.ts` + 注入逻辑 + 分支状态管理 + 边界情况）。

---

### ③ 三个过程奖励 → 我们的预算与反馈机制（只借信号，不做训练）

我们不改模型权重，所以**做不了 FoldGRPO 的 RL**。但它那三个奖励的**信号定义**可以搬过来当判据：

| 论文的奖励 | 我们对应的东西 | 怎么用 |
|---|---|---|
| Unfolded token penalty（主线程超 50% 就罚主线程 token） | `round_budget.ts` 的 `RoundSpend` / `judgeRoundBudget` | 区分「主链路 token」与「分支 token」，主链路超阈值就降级 |
| Out-of-scope penalty（判分支是否越界） | `cognition_skill` 的 `record(success/failure)` | 加一条「执行技能时是否跑偏」的信号 |
| Failure penalty（失败的 tool call 惩罚） | `tool_signals`（E2 已在记录失败） | 已经是现成的 |

**诚实说**：没有训练，这些信号只能影响**技能权重**（我们的 bandit / alpha-beta），影响不到模型的生成倾向。效果会比论文弱很多。

---

### ④ plan / execution 两态，可能解开我们技能蒸馏的死结

**我们的现状**：技能蒸馏要求「≥2 步」，但当前轨迹全是单步 `tool:pwsh`，所以**至今没产出过一条技能**。

**论文的启示**：一个技能的执行 = 一条 branch。分支内跑多步，`return` 时折成一步结论。

如果这么做，**技能库和上下文管理就是同一套机制**，而不是两套各写各的：
- 技能匹配上 → 开一个分支执行它
- 分支内的多步不再污染主上下文
- `return` 的 message 就是「这个技能这次的结果」

这比我们现在的「蒸馏出步骤文字再注回去」更接近真实执行。

---

## 四、只能借思想、不能抄的

**FoldGRPO 本身**。它是 RL 训练算法，要 sampler、rollout、reward model、改训练基建（论文自己说「not directly compatible with existing training infrastructures」）。我们是插件，不训模型。**看到 +20% / +8.8% 这些数字要清楚：那是训练出来的，不是机制自带的。**

---

## 五、一个能当设计理念支撑的判断

论文 Related Work 最后一句：

> Both paradigms frame context management as an architectural or retrieval problem, leaving a gap for an integrated approach where it becomes **a learned cognitive skill rather than an external feature**.

「把上下文管理当成**学到的认知技能**，而不是外部功能」——这跟你说的「我的想法毕竟还是现象学那套」是同一件事。

我们现在把 `segment.ts` 当压缩器（外部功能），这跟现象学的立场是**矛盾**的：记忆/上下文不是外挂的存储桶，而是构成性的活动。论文恰好给了这个立场一个**工程上的可行性证据**。

这句话值得进 README 的设计依据部分。

---

## 六、如果只做一件事

**做 ② 的最小版**：只做「读大文件 / 搜资料时开分支、只 fold 回结论」这一条路径，不做完整的分支树管理。

理由：
- 不依赖训练（FoldGRPO 那套我们拿不到）
- 直接减少上下文占用，对我们 700/1100 字符的紧预算收益最明显
- 和 ④ 结合能顺手解开技能蒸馏的死结
- 风险可控：先只在一个场景用，验证了再扩

## 七、诚实标注

- 我读的是 **ar5iv 镜像转的 HTML 全文**（arxiv.org/html 对本 ID 返回 404）。公式与图表无法呈现，涉及具体公式的地方（如优势函数 A_t、奖励 r 的具体形式）我按摘要文字理解，**没有逐符号核对**。
- 论文用的是 **Seed-OSS-36B-Instruct** 基座 + VeRL 训练。我们既不训练也不用这个模型，所以**它的绝对数字不能直接映射到我们身上**。
- 「KV-cache 回滚我们拿不到」是我的判断，依据是我们只操纵上下文文本、不操纵宿主推理引擎。如果宿主提供了 prefix cache 控制接口，这个判断要改。
