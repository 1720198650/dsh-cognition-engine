# 记忆与反思改动的支撑（2026-11-21）

> 用户要求：把「记忆的修改」和「反思引擎的修改」去网上找项目和论文支撑，然后加入升级计划。
> 结论：**两块都找到了直接支撑，其中反思那块有一篇专门讲黑格尔辩证法的论文。**

---

## 一、记忆改动：四条支撑

### 1. 记忆要带「出处」（anchor）—— 学术词是 provenance

**来源**：[AI Agent Memory: What to Persist, Summarise and Forget](https://www.techplained.com/ai-agent-memory)

它的存储模型写得很直白：

> Discard with the session → **Extract fact + provenance** → Semantic store → Episodic log

**「提取事实 + 出处」是标准做法，我们只做了前半句。**

配合 Anthropic 那组数字（摘要入表 **41/57**、逐字引用 **57/57**），
**出处不是锦上添花，是保真度的来源**。

### 2. 记忆要带「语境」（context）—— 防范围膨胀

**来源**：The Memory Trap（arXiv:2611.07554）

```
599 条笔记 93% 比原指令更宽，平均宽 2.05 级
69–94% 被写成「长期规则」
```

**根因就是存的时候丢了语境** —— 条件规则退化成通用规则。

### 3. 持续对话的压缩方式：**未决问题逐字保留**

**来源**：[Context engineering for long-horizon AI agents](https://aitechconnect.in/tips/context-engineering-long-horizon-agents-2026)

> a compacted summary of earlier turns **with open questions preserved verbatim**

**翻译：摘要可以压缩，但「还没解决的问题」必须逐字留着。**

这条直接改我的设计：**段落摘要不能全压，未决项要原样保留。**

### 4. 压缩与记忆的分工

**来源**：Linger（`docs/` 已研究）

> every conversation with your agents flows back in each night, and when a fact changes, the page is rewritten and the change is logged

**夜间回流 + 变更留痕**，跟我们的段落摘要 + 双时态是同一套。

---

## 二、反思改动：三条支撑

### 1. 黑格尔辩证法是现成的框架（**直接命中**）

**论文**：[Self-reflecting Large Language Models: A Hegelian Dialectical Approach](https://arxiv.org/abs/2501.14917)（arXiv:2501.14917）

摘要原文：

> an initial proposition is challenged by **a generated opposition**, and both are **reconciled into a unified, more comprehensive idea**

> We formalize this process as **an iterative operator** over the space of consistent theories and apply it to (i) generating novel scientific ideas, (ii) **improving reasoning by enabling LLMs to identify and correct their own errors through structured self-critique**

**这跟我们 `reflection.ts` 的三段式（THESIS → ANTITHESIS → SYNTHESIS）是同一个结构。**

**关键差异**：它是「自己生成反对意见」，我们是「用户给反对意见」——
**我们的反题有真实外部输入，比它更强。**

### 2. 谄媚在推理链里也有，必须双层打分

**论文**：[Talked Out of the Truth: Sycophancy in the Reasoning Chains of Multimodal Models](https://arxiv.org/abs/2608.28623)（arXiv:2608.28623）

摘要原文：

> sycophancy, **the tendency to agree with the user over the evidence**
> ... scored both in **the final answer and within the reasoning chain**

**两条关键**：
1. 谄媚的定义就是「同意用户胜过证据」—— 正是我们要防的
2. **要双层打分**：最终答案 + 推理链。只看答案会漏掉"答案对了但推理被带偏"

### 3. 「带证据的异议」是已有范式

**来源**：[Evidence-Carrying Dissent Loops](https://www.curvelabs.org/research-backed-self-improvement-for-autonomous-ai-agents/2026-03-11-0401/evidence-carrying-dissent-loops-with-emotionally-calibrated-boundary-messaging-for-sycophancy-resilient-autonomous-agents-a-research-review)（Curve Labs 研究综述）

> **Evidence-Carrying Dissent Loops** with Emotionally Calibrated Boundary Messaging for **Sycophancy-Resilient** Autonomous Agents

**「异议必须带证据」**——正是你要的「综合我的反驳和工作本身」。

还有一篇同源：**Value-Stable Disagreement Protocols**（价值稳定的分歧协议），
讲的是 agent 在压力下保持立场。

---

## 三、加入升级计划（六项）

### 记忆侧（4 项）

| id | 事项 | 支撑 | 成本 |
|---|---|---|---|
| **MEM-09** | `TemporalFact` 加 `anchor`（type/ref/quote），从 learning 候选透传 | AI Agent Memory「Extract fact + **provenance**」；Anthropic 41/57 vs 57/57 | 半天 |
| **MEM-12** | 记忆加 `context`（前后轮/主题/场合/任务） | Memory Trap：93% 更宽 2.05 级，根因是丢语境 | 1.5 天 |
| **CTX-07** | 段落摘要写进记忆，**未决问题逐字保留** | Context engineering：open questions **preserved verbatim** | 1 天 |
| **MEM-13** | 无 context 不注入 | 同 ROAM-02 规矩 | 半天 |

### 反思侧（2 项）

| id | 事项 | 支撑 | 成本 |
|---|---|---|---|
| **REF-05** | **纠正链改走三段式**：THESIS（我原来的做法+依据）→ ANTITHESIS（你的反驳+查到的证据）→ SYNTHESIS（综合判断） | arXiv:2501.14917 黑格尔辩证法框架 | 1 天 |
| **REF-06** | **合题必须能得出「反驳不成立」**，且双层检查（最终结论 + 推理过程） | arXiv:2608.28623：谄媚定义=同意用户胜过证据；要看推理链 | 半天 |

---

## 四、REF-05 的具体设计（新增，回应"综合看法"）

```
你反驳我
  ↓
THESIS    我原来的做法 + 当时的依据（从记忆里取 anchor/context）
  ↓
ANTITHESIS 你的反驳 + 我能查到的证据（联网/资料库/工作结果）
  ↓
SYNTHESIS  综合判断，三种结论都可能：
            ① 你对，我改（并说明我原来错在哪）
            ② 你部分对，改一部分（说明哪部分不改、为什么）
            ③ 你的反驳不成立（给出反证）
  ↓
落点       准则修订 / 立场修订 / 不改（但要留记录说明为什么不改）
```

**三条硬规则**：

1. **合题必须绑外部锚**（引文/纠正原话/准则 id），锚不上标 `unverified` 不进注入 —— 这就是 MOD-08
2. **必须允许结论③**（反驳不成立），否则是谄媚机器
3. **双层记录**：最终结论 + 推理过程（arXiv:2608.28623 的打分方式）

---

## 五、对现有计划的影响

| 原来 | 现在 |
|---|---|
| REF-01~03（反思绑锚、playbook 标 tentative、README 写定位） | **保留**，与 REF-05/06 合并成"反思引擎改造"一组 |
| REF-04（保持默认关闭） | **改为：纠正触发时自动跑三段式**（不需要手开） |
| 段落摘要"压成要点" | **改为：未决问题逐字保留** |

---

## 六、一句话

**记忆那块，学术界的标准做法就是「事实 + 出处」，我们只做了一半。**
**反思那块，有一篇专门用黑格尔辩证法做 LLM 自反思的论文，结构跟我们闲置的三段式引擎一模一样。**

**两件事都不是我拍脑袋，是别人已经论证过的路——我们只是没接上。**
