# 语用学习：从纠正里读懂"实际在说什么"（2026-11-21）

> 用户提出：漫游不只学语感，还能学「别人实际上在说啥」，精确把握用户所说的所要的。
> 查了两篇论文，结论：**做法有（LiveAsset），但"精确"两个字要收回（CEI）。**

---

## 一、LiveAsset（arXiv:2611.11560）—— 直接命中，而且优于我们的做法

### 它解决的问题，正是你说的

摘要原文：

> users may identify problems in the current outcome **without specifying the desired result**, so learning user intentions requires **interpreting each correction against the agent's preceding and revised outcomes**.

**翻译**：用户只说「哪里不对」，不说「要什么」。所以要读懂意图，必须**把这条纠正对照「我原来的输出」和「改后的输出」一起看**。

### 它的做法（三个关键）

1. **联合解读**：纠正 + 原输出 + 修订后输出 → 推断意图
2. **增量更新**：更新资产时**保留仍然适用的早期要求**
3. **运行时验证**：每次回复前评估「这条要求适用吗」，不适用就不强套

### 效果

> Following a learning phase in which simulated users progressively reveal requirements through multi-turn corrections, we evaluate LiveAsset using same-task replay on **π-Bench, PERMA, Vita** and cross-task transfer on **PAST-Bench, SkillEvolBench**.
> Experiments show that LiveAsset better fulfills requirements learned from corrective interactions and **improves performance ... compared with memory, skill, and rule-based harness baselines**.

**翻译：比「基于记忆」「基于技能」「基于规则」三类方案都好。**

**而我们的准则本 + 记忆，正好是它比较的那三类。**

### 我们缺的那一块，它说得很清楚

| 它存的 | 我们存的 |
|---|---|
| 原输出 | ❌ **没有** |
| 你指出的问题 | ✅ 有（纠正原文） |
| 改成了什么 | ❌ **没有** |
| 适用条件 | ❌ 没有（正是 MEM-12 要加的） |

**我们只存了「你说我错」，没存「我原来怎么答的、后来改成什么」。**
**所以学到的只能是"一条规则"，不是"在这个场景下，这种表达是要我改那个"。**

---

## 二、CEI（arXiv:2603.09993）—— 语用理解的冷水

### 它做了什么

**300 个人工验证场景**，覆盖五类语用：

```
讽刺/反讽（sarcasm/irony）
混合信号（mixed signals）
策略性礼貌（strategic politeness）
被动攻击（passive aggression）
转移/误导（deflection/misdirection）
```

三种权力关系（平级 / 上对下 / 下对上）。

### 冷数字

> **Inter-annotator agreement (Fleiss' κ = 0.06–0.25 by subtype) is low but expected**: pragmatic inference admits multiple valid readings, and **the disagreement itself is informative**.

**三个训练过的标注者，彼此一致性只有 κ = 0.06~0.25。**

**κ=0.06 是什么概念**：几乎等于随机一致。

### 这意味着什么

**"精确把握用户所说的所要的"——连人类专家都做不到"精确"。**

**作者给的出路不是"猜得更准"，而是承认「分歧本身是信息」。**

---

## 三、把两篇合起来：该做成什么样

### 结论 1：能学，但学的是「对照模式」不是「猜心」

**LiveAsset 证明了**：从纠正里学"什么场景下该改成什么"，比存规则有效。

**所以改造点是**：

```
现在：纠正 → 存一条 rule
改成：纠正 → 存 { 原输出, 你的问题, 修订输出, 适用条件 }
       → 下次遇到类似场景，比对"原输出"的形态，而不是套规则
```

### 结论 2：不承诺「精确」，承诺「可纠正」

**CEI 说人类一致性 0.06~0.25，所以"一次猜准"不现实。**

**正确形态是**：

```
我给出「我理解你要的是 X」
   ↓
你说「不是，是 Y」
   ↓
我记下这个差异（原输出 vs 修订），下次改进
```

**这不是"多问"，是"先做再让你纠正"**——符合你「少操作」的要求。

### 结论 3：漫游的定位要改

**漫游学的不该只是「句子」，而是「句子 + 它实际的意思 + 什么场合用」**：

| 层 | 学什么 | 来源 |
|---|---|---|
| 语感 | 句式、口癖 | 漫游（B 站评论） |
| **语用** | **这句话实际在表达什么** | **漫游 + 我们的纠正记录** |
| 语用适用性 | 什么场合适用 | 两者都要 context |

**但最了解「你实际在说什么」的地方，是我们的对话，不是 B 站评论区。**

**B 站评论能教"别人怎么说话"，我们的纠正记录才能教"你什么意思"。**

---

## 四、加入计划（三项）

| id | 事项 | 支撑 | 成本 |
|---|---|---|---|
| **LRN-08** | **纠正记录加「原输出 / 修订输出」两个字段** | LiveAsset：`interpreting each correction against the agent's preceding and revised outcomes`；且优于 memory/skill/rule 三类基线 | 1 天 |
| **LRN-09** | **语用资产：从纠正里学「场景 → 该怎么改」的对照模式**，替代"存一条规则" | 同上 | 1.5 天 |
| **ROAM-07** | 漫游样本加「语用类型」（陈述/反讽/追问/附和/反对/玩梗） | CEI 的五分类（讽刺、混合信号、策略礼貌、被动攻击、转移） | 1 天 |

**合计 3.5 天。**

---

## 五、必须写进 README 的一条

**「精确把握」做不到——人类标注者一致性只有 κ=0.06~0.25。**

**我们能承诺的是**：
- 给出「我理解你要的是 X」，你说不对就改
- **每次纠正都记下「原输出 vs 修订」**，同类场景第二次就少错
- 累积之后，对你**个人**的准确率会上升（因为样本是你一个人的，不是通用人群）

**最后这条是重点**：CEI 测的是"通用语用理解"，**我们只需要懂你一个人**。个体一致性可能远高于人群一致性——但这一点**没有论文支撑，是我的推测**。

---

## 六、一句话

**LiveAsset 给了具体做法（对照原输出学意图），而且证明它优于我们现在的路（存规则）。**

**CEI 给了一个必须承认的边界：语用理解没有唯一答案，人类专家之间的一致性只有 0.06~0.25。**

**所以做，但别承诺"精确"——承诺"可纠正"。**
