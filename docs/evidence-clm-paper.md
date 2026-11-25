# 《Context Language Models (CLMs)》深度研究（2026-11-25）

> arXiv:2609.37725，Rulin Shao 等（UW / Meta Superintelligence Labs），2026-09-29。
>
> **结论先说**：这篇论文**正面挑战我们的架构假设**——我们是「外部 harness 算好注什么」，
> 它说「让模型自己管 context」更好（The Bitter Lesson）。
> 但**核心论证我们复现不了**（不能训练模型），能吸收的是三个更小的东西。
> **不能声称达到它的 11.4%/21.5%**。

---

# 一、论文做了什么

## 核心机制

> `we mirror the context into a storage space with **LM write access**. The LM can either
> **append newly generated tokens or use Bash to freely edit the context file**, with
> **each modification immediately synchronized to the LM's live context for the next turn**.`

**三步**：
1. 把 context 镜像成一个存储文件
2. 模型有写权限：追加 token / 用 Bash 自由编辑
3. 每次修改立即同步到下一轮的 live context

**多 agent 自然扩展**：多个 context 文件共存。

## 关键数据（全部来自摘要/正文原文）

| 场景 | 提升 |
|---|---|
| BrowseComp-Plus（深度研究） | **+11.4% 准确率，−21.5% FLOPs** |
| 12 小时 EdgeBench | **+5% 分，−59% FLOPs** |
| 24 小时多仓库 agent-swarm | **+65% 提升（同算力）** |
| skill-optimization loop（自然语言指令进化） | held-out **+35.9 点** |
| online RL（Qwen3.5-9B，BrowseComp-Plus） | **+47.6%，−12% FLOPs** |
| Suffix Cache Reuse（服务端） | **−35% 算力**（对标准 SGLang，同性能） |

**zero-shot 也能超 SOTA**：
> `applied zero-shot to models like Qwen3.6-27B and GPT5.6-Sol, outperform existing
> baselines and task-specific harnesses across diverse long-horizon tasks`

---

# 二、它对我们架构的直接挑战

## 论文点名批评的，正是我们做的事

> `strategies such as **compaction, offloading, and retrieval**, to the agent's action space`
> `In contrast, we show that giving LMs **unrestricted access to manage their own context
> outperforms human-designed baselines**, enabling adaptive and creative context-management
> strategies to emerge.`
> `Our findings echo **The Bitter Lesson** (Sutton, 2019): we should **let LMs search for
> and learn better strategies that go far beyond existing human priors**.`

**我们的 CTX-02 / CTX-06 / CTX-10 / CTX-11 全是「human-designed baseline」**：
- CTX-02 拆分稳定/动态段
- CTX-06 段落摘要
- CTX-10 压缩检测
- CTX-11 压缩抢救

**按论文的说法，这些「人类先验」长期看会被模型自己学的策略超过。**

## 但我们有两个它没覆盖的前提

1. **它对比的是「长任务 context 管理」**（几百到几千轮、24 小时），
   我们是「跨会话长期记忆 + 准则」。**任务形态不同**。
2. **它需要模型可训练 / 可 zero-shot 给 Bash 权限**。
   我们：零外部依赖、纯 JSON、固定模型（DeepSeek）、**没有 Bash 权限通道**。

---

# 三、能吸收的三件事（诚实边界）

## ① `context as file` 的工具化 —— 给模型「参与权」

论文的精髓不是「用 Bash」，是**「模型对 context 有写权限」**。

**我们可以做的**：新增 `cognition_context` 工具，让模型能：
- **读**自己的 context 注记（现在只能被动接收）
- **追加**一条「请保留这段 / 这段可以丢」的标记
- **显式重写**自己的 context 注记段

**不能做的**：用 Bash 自由编辑（零依赖约束 + 安全边界）。

**关键约束（论文自己给的教训）**：
> `Arbitrary context edits ... forcing **re-prefilling after in-the-middle edits**`

**中间编辑会破坏前缀缓存**。所以我们的 `cognition_context` **只允许尾部追加**，
不允许中间插入——这正好和 CTX-02 的「hidden note 在消息尾部」设计一致。

## ② `prefix-reuse FLOPs` 成本核算

> `prefix-reuse FLOPs, which capture the **trajectory-wide inference costs of decoding,
> prefilling, and re-prefilling** in standard LM serving`

**我们的账**：CTX-02 已经把「稳定段 vs 动态段」分开，理由就是 cache。
**但从来没量化过**：注入一次 hidden note 到底让缓存失效多少、多花多少 token。

**可以做的**：用 `cognition-usage.jsonl` 里的 `cacheReadTokens` / `cacheWriteTokens`
算出「注入导致的 re-prefill 占比」，把 CTX-02 的直觉变成数。

**这是纯测量，不改行为，风险最低。**

## ③ `ContextBench` 式解耦评估

> `ContextBench as a **diagnostic benchmark that decouples context management from
> reasoning and knowledge**, revealing the limitations of existing context management methods`

**我们的对应**：CPE 回归闸门（`cognition-cpe.json`）。它现在测「准则是否被正确执行」，
**但没把「context 管理质量」和「推理质量」分开**。

**可以做的**：给 CPE 加一个维度——「这次回答用了哪条注入的记忆/准则」，
用来区分「模型没看到」（context 管理问题）和「模型看到了但推理错」（推理问题）。

---

# 四、明确不吸收的

| 不吸收 | 为什么 |
|---|---|
| **让模型用 Bash 编辑 context 文件** | 零依赖 + 我们本来就有文件围栏；给 Bash 就是拆安全边界 |
| **online RL 训练模型管 context** | 我们用的是固定模型，不能训练 |
| **宣称达到 11.4%/21.5%** | 那是论文在特定 benchmark + 特定模型上的数字，我们没复现条件 |
| **「external harness 一定更差」这个结论** | 它对比的是长任务 context 管理；我们是跨会话记忆，形态不同。**这条我有保留** |

---

# 五、落地到计划

| id | 事项 | 成本 | 依据 | 等级 |
|---|---|---|---|---|
| **CTX-13** | **`cognition_context` 工具**：模型可读自己的 context 注记、尾部追加「保留/可丢」标记、显式重写注记段。**只允许尾部追加，禁止中间编辑**（论文：`re-prefilling after in-the-middle edits`） | 1.5 天 | CLM 的 `context as file`，取其「模型有参与权」，弃其「Bash 自由编辑」 | **E2**（机制能对上，无量化对比） |
| **CTX-14** | **prefix-reuse 成本核算**：用 usage 的 `cacheReadTokens`/`cacheWriteTokens` 算出注入导致的 re-prefill 占比，把 CTX-02 的直觉变成数 | 0.5 天 | CLM 的 `prefix-reuse FLOPs` | **E2** |
| **CTX-15** | **CPE 加「归属」维度**：区分「模型没看到」（context 管理）与「看到了但推理错」（推理），对标 ContextBench 的解耦思路 | 0.5 天 | CLM 的 `ContextBench decouples context management from reasoning` | **E2** |

**三项合计 2.5 天。**

**排序建议**：CTX-14 先做（纯测量、零风险、能给后面提供依据）→ CTX-15（评估）→ CTX-13（工具，改动最大）。

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| `context as file` 让模型自己管，优于人类设计的 compaction/offloading/retrieval | **E1** | 摘要在 4 个 benchmark 上的数字 |
| **中间编辑会破坏前缀缓存，导致 re-prefill** | **E1** | `forcing re-prefilling after in-the-middle edits` |
| zero-shot 也能超 SOTA | **E1** | `applied zero-shot to models like Qwen3.6-27B and GPT5.6-Sol` |
| **我们的 CTX-02/06/10/11 属于论文批评的「human-designed baseline」** | **A（审计结论）** | 按定义对号入座 |
| 「我们也应该让模型自己管 context」 | **E3（判断）** | 任务形态不同 + 我们不能训练模型，这条**只是方向上可以部分借鉴**，不是照搬 |
| CTX-13/14/15 的预期收益 | **未验证** | 没做，不能说有效 |

---

# 七、对我们立场的影响（必须说清）

**这篇论文动摇的是「人类先验一定对」这个隐含假设，不是动摇「零依赖/不可逆先问」这些边界。**

- **动摇不了**：零外部依赖、发版/删数据先问、安全边界——这些不是「先验」，是硬约束。
- **该动摇的**：我们是不是把太多「怎么注」的逻辑写死在插件里，而不给模型参与空间。
  **CTX-13 就是这个方向的克制版回答：给参与权，但明确限制「不能中间编辑」。**

**这也是 The Bitter Lesson 对我们的正确读法**：不是「别写 harness」，是
**「别把可让模型自己决定的事写死，只保留必须由外部保证的约束」**。
