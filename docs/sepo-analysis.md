# SePO 读后：我们缺的不是方法，是「评分函数」

> 论文：**SePO: Self-Evolving Prompt Agent for System Prompt Optimization**（arXiv:2606.04465，NUS，2026-06-03，26 页，有代码）
> 已落库 `src-149` ｜ 官方 HTML 图表版读完（14 图 13 表）
> 这篇不是「又一篇要放进档案的论文」，它直接指向上一轮评价里那个根问题。

---

## 一、一句话

**SePO 的全部方法论建立在一个我们完全没有的东西上：确定性评分函数 `s`。**

论文的第 3.1 节，第一句就是任务的定义：

```
Task T = 数据集 D（输入-目标对）+ 确定性评分函数 s
Task agent A(π, M, W)
准确率 Acc(A(π)) = 正确数 / 总数
```

**没有 `s`，就没有优化，也没有验证。**

---

## 二、然后是一个很扎心的数据

Table 1（5 个任务，DeepSeek-V3.2 做 task agent）：

| 方法 | AIME'25 | ARC-AGI-1 | GPQA | MBPP | Sudoku | **Avg.** |
|---|---|---|---|---|---|---|
| Manual-CoT（手写「think step by step」） | 57.55 | 37.30 | 76.46 | 91.20 | 96.95 | **71.89** |
| **TextGrad**（文本梯度，NeurIPS 系） | 55.99 | 34.75 | 74.44 | 90.15 | 96.60 | **70.39** |
| **MetaSPO**（元学习，NeurIPS 2025） | 57.71 | 37.27 | 75.51 | 89.30 | 96.80 | **71.32** |
| SePO-Specialist | 60.94 | 37.46 | 76.72 | 95.55 | 99.80 | 74.09 |
| **SePO-Generalist** | **64.22** | **43.39** | **78.18** | **96.20** | **99.90** | **76.38** |

**两个「先进的自动优化方法」都比手写的 Manual-CoT 还差。**

- TextGrad 低 1.50 分
- MetaSPO 低 0.57 分

这不是说它们没用，是说：**不跟手写基线比，你不知道自己是在进步还是在退步。**

我们的插件，**从来没有和「不用插件」比过。**

---

## 三、SePO 做对的三件事，正好是我们做错的三件事

### 3.1 自指闭环 vs 我们的写死逻辑

论文批评的 "asymmetric optimization"：

> 只有 task agent 的 prompt π 可学，**prompt agent 自己的 prompt π\* 永远锁死在人类作者能写出的水平**。PromptBreeder 也一样，元栈有一个固定的手工顶，**循环从未闭合**。

对照我们：
- `distill.ts`（记忆→准则）是**写死的程序**
- `auto_scheduler.ts`（轨迹→技能）也是**写死的程序**

**这两个就是我们的「prompt agent」，而它们的「提示」是硬编码的。** 我上一轮说「我们的 distill 和 auto_scheduler 是写死的，没有『怎么蒸馏』本身被改进」——SePO 给了这个想法一个完整的方法论。

### 3.2 开放进化档案 vs 我们的单条贪心

消融（Table 2）：

| 变体 | Avg. | 掉幅 |
|---|---|---|
| SePO-Generalist | 76.38 | — |
| w/o Self-Improvement（不做预训练） | 74.94 | -1.44 |
| **w/o Open-Ended Evolution（改成线性取最新候选）** | **72.64** | **-3.74** |

**开放进化档案比自改进本身更重要**（-3.74 vs -1.44）。

原文：「The archive lets earlier prompts serve as **stepping stones** for later improvements.」

对照我们：技能蒸馏是**单条贪心**——攒够 3 条就固化一条，固化了不回头，旧版本直接扔。

这和第 4 项升级想法（数据层可逆）、DGM 的多分支档案是同一个洞。

### 3.3 「保留 + 补丁」vs 「重写」

进化出来的 prompt 有什么共同模式（原文）：

> **preserve the role and answer format from the seed, then add a multi-step procedural workflow targeting failure modes specific to the task.**
> 「task-specific scaffolding, rather than **wholesale rewriting** of the seed, follows the same **preserve-what-works** principle」

具体例子：
- MBPP 的 prompt **阻止全局命名空间 max/min 冲突**
- Sudoku 的 prompt **验证 tokenizer 导致的字符丢失**
- ARC-AGI-1 的 prompt **强制坐标转录规则**

**每一条都是针对一个具体失败模式打的补丁，不是重写整个提示。**

对照我们：22 条准则里，有几条是针对具体失败模式写的？有几条是「一般性建议」？

---

## 四、最致命的一句话（Broader Impacts）

> 「the archive admission policy **only admits children that improve the held-in score**, so evolved prompts **cannot deviate from baseline behavior in directions the score does not measure**」
> 「The procedure is therefore interpretable but also **dependent on the choice of evaluation**」

**你只能得到你所测量的东西。没测的维度，往哪歪都不会被发现。**

推到底：
- 我们测了什么？16 条单元测试（函数返回值对不对）
- 我们没测什么？**一切真正重要的东西**：任务完成率、错配率、token 成本、用户要改几行
- 所以：我们连「有没有变好」都不知道，更谈不上「优化」

---

## 五、还有一条好消息：通用技能是可以迁移的

> Sudoku **从未出现在任何预训练混合里**，SePO-Generalist 仍把它从 96.95 提到 99.90。

这说明**学到的是通用的 prompt 优化技能，不是记忆每个任务的答案**。

对我们：如果我们真的做「准则优化」，**在几个任务上学到的准则优化手艺，应该能迁移到你新的工作类型**。这是值得做的理由。

而且成本不高：SePO-Generalist 一次 $37.14 的预训练摊到 5 个任务 = $7.43/任务，比 TextGrad 便宜。

---

## 六、对我们到底该怎么用

### 6.1 先建 `s`，这是唯一的前置条件

我们缺的不是 SePO 的算法（它 26 页全公开），是**一个能自动打分的东西**。

而且在我们的场景里，这个东西**天然存在**：

| 我们的真实任务 | 可自动化的评分 `s` |
|---|---|
| 相片文档整理 | ① 错配对数（用户改了几行）② 单侧行占比 ③ 图片尺寸对否 ④ 标题格式合规 |
| 发版流程 | 六步是否全走 ② 是否漏了兼容性检查 ③ publish 后 registry 是否真有新版本 |
| 论文研究并入计划 | 落库条数 / 是否漏了条目（上次就漏了 44 条，可测） |

**「用户改了几行」是最硬的分数**——你每次改稿就是我们最真实的评测信号。我们从来没把它变成数据。

### 6.2 有了 `s` 才能谈优化

```
现在的循环：
  做功能 → 我觉得有用 → 发布 → 下一个功能
                ↑ 没有证据

有 s 之后的循环：
  做功能 → 跑任务集 → 对比开/关 → 有分数 → 只保留涨分的
```

### 6.3 具体第一步（最小可做）

1. 从 `2026工作/` 里挑 5 期已交付的相片文档
2. 把「用户改稿」这个动作数字化：`_items_*.json` 与 `_items_*_用户定稿.json` 的 diff 行数就是分数
3. 定义 `s = 1 - (改动行数 / 总行数)`
4. 然后才有资格说「某条准则/某个技能让分数提高了」

**这个 `s` 完全离线、零依赖、不用调模型。**

---

## 七、和已有 4 项升级想法的关系

```
        ┌─────────────────────────┐
        │ ★ 先建评分函数 s（本文）  │   ← 前置条件，没有它下面全是信仰
        └───────────┬─────────────┘
                    ↓
    ① 资产验证闸门（需要一个标准判断「合格」）
                    ↓
    ② 分层意图记忆 / ③ 上下文折叠 / ④ 数据层可逆
```

**SePO 这篇让「① 资产验证闸门」变得具体了**：验证的判据不是「格式对不对」，而是「在这个任务的 `s` 上有没有涨分」。

---

## 八、诚实标注

- 读的是**官方 HTML 图表版**（`arxiv.org/html/2606.04465v1`，1201KB，14 图 13 表），正文 §1-§5 + 附录 H 讨论与局限读完；**附录 A-G 只读了摘要性内容**（A 搜索细节、G 成本细节没逐条读）。
- **公式 [公式] 无法呈现**：Equation 1/2 的具体形式、Algorithm 1 的伪代码步骤，我按正文文字理解，**没逐符号核对**。
- 论文用的是 **DeepSeek-V3.2 + Gemini 3.1 Pro Preview**（默认）、**Gemini 3.1 Flash-Lite + Claude Opus 4.6**（换模型验证），**绝对分数不能映射到我们**。
- 论文自认局限：搜索深度收益会饱和（未验证）、只在 5 个 benchmark 上验证。
- 「TextGrad 和 MetaSPO 低于 Manual-CoT」是论文 Table 1 的原数据，不是我的解读。**可能有人会 argue 这是 baseline 调优不足**——论文没说，我也不替它辩护。
- 「相片文档的改动行数可以当 s」是我的**判断**，不是论文说的。这个判断还没验证过（比如同一期文档两次改动的行数是否稳定）。
