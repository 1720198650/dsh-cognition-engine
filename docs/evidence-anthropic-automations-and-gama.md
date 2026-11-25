# 两篇外部资料的对表（2026-11-25）

> 用户给了两个来源，要求：
> ① 从 Anthropic 博客《Building effective agent automations》里「取对我们升级计划有用的一切结构、数据」
> ② 读 arXiv:2606.14068（GAMA-Bench），并「找相关其他论文、项目合并进我们的人格部分」
>
> **结论先说**：博客里 6 条规则，我们中了 **2 个真 bug**、缺 2 项、部分有 2 项。
> GAMA-Bench 本身是性别偏见论文，**跟人格的关系是间接的**——它证明的是「人格/提示是偏差载体」。
> 真正该拿来用的，是它引出的三篇：PICON（人格一致性）、Runtime Priors（drift 分两类）、
> Persona effect（人格对不同模型效果方向相反，有具体数据）。

---

# 第一部分：Anthropic 博客的 6 条规则逐条对表

来源：Lance Martin & CJ Avilla, *Building effective agent automations*, claude.dev, 2026-10-08。
参考实现：`anthropics/claude-quickstarts/managed-agents/daily-brief`。

## 规则 1：按 bookmark 读，不用固定时间窗

**原文**：
> A common mistake is asking the agent to read a fixed window like "the last 24 hours."
> **A late run leaves a gap and an early run repeats items.** Instead, give the agent a
> bookmark per source. At the end of each run, the agent writes the timestamp of the
> newest item it read from each source to one file, `bookmarks.json`.

**我们对应**：`cognition-injection.jsonl` 的 `prune` 用 `keepDays`（固定窗口）。
**判断**：**不适用**。裁剪是「删历史」，不是「续读」，固定窗口在这里是对的。
**但有一条可借鉴**：如果我们以后做「巡检续读」，要记 per-source 的「上次读到哪」，不能写死 24 小时。

## 规则 2：读失败要报「读不到」，不能报「安静的一天」★ 命中真 bug

**原文**：
> If an MCP server is down or its token has expired, **the run still starts, just without
> that server's tools.** ... the agent sees nothing from that source and **reports "nothing new."**
>
> Three rules: keep the source's bookmark where it is, write the brief from the other
> sources, and **end the brief with one line naming what it couldn't read**
> ("pull requests unavailable this run").

**我们的代码**：

```ts
// src/index.ts:1991
const sourceHint = ((): string => {
  if (lastUserText.trim().length < 6) return '';
  let hits: ...;
  try {
    hits = library.search(lastUserText, { k: 3, maxChars: 1200 });
  } catch {
    return '';        // ← 读取失败返回空串
  }
  if (hits.length === 0) return '';   // ← 没有命中也是空串
```

**两处 `return ''` 完全无法区分。** 资料库读取抛错时，模型看到的是「没有相关资料」，
用户也看不到任何提示——**和博客点名的错误一模一样**。

**判断**：**真 bug，必须修。** → 新增 `OPS-03`。

## 规则 3：发送前复核每一项

**原文**：
> The world moved while you read. For every item you will report, **re-check its live
> source just before posting**: resolved since you read it, drop it; still open but
> changed, fix the line; cannot confirm, drop it and list it in the run record's cuts.
> **One stale "still waiting on you" costs more trust than ten missing items**, so never
> hedge an item's status: assert it or drop it.

**我们对应**：注入的准则本来自 `playbook.renderSectionCached`，取的是 `active` 的条目。
**但注入后到模型真正用上之间，准则可能已被用户停用/被取代**——我们没做发布前复核。

**判断**：**缺**。→ 新增 `OPS-05`（注入前复核准则仍 active、未被 superseded）。

**顺带一个可用的数据点**：**「一条 stale 比十条缺席更伤信任」** —— 这条可以直接当作
我们「宁可少注入，不要注入过期准则」的判据。

## 规则 4：确认送达后才记账 ★ 命中真 bug

**原文**：
> the post **counts as sent only if Slack returns `"ok": true` and a message ts**.
> ... **If the result is unclear, it marks the run "maybe posted" and changes nothing else,
> so nothing is lost.**

状态机：`posting` → `posted`（带 message ID）/ `maybe posted`。

**我们的代码**：`InjectionLog.markVerdict(sessionId, turn, feedback)` 直接改内存快照再
`#append`。**没有「尝试 → 确认」两段**。

**证据**：CLN-05 裁剪时实测 `injection.jsonl` 3498 行里 **3089 条 pending（88.3%）**。
其中大部分不是「还没判定」，是**判定失败或超出 keepRecent 窗口后永远悬挂**。
这正是博客说的「记录和实际不一致」的后果——**书签（verdict）推不动，那些条目就永远不闭环**。

**判断**：**缺**。→ 新增 `OPS-04`（记账加 attempted/confirmed 状态，失败时标 `maybe` 而不是留 pending）。

## 规则 5：每轮重读偏好，且从 agent 改不到的地方读

**原文**：
> A common problem occurs when a copy of the preferences is **baked into the prompt, which
> keeps applying rules you've already changed.** Have the agent read the file fresh every run.

**我们对应**：两条都查过——
- **准则本缓存**：`renderSectionCached` 有内容指纹（`fp`），内容变了缓存自动失效。✅ 没这个问题。
- **stance / persona**：在 `renderInjectedContext()` 里每次现算 `stance.render(320)`、
  `persona.render()`，**改了下一轮就生效**。✅ 不烘焙。

**判断**：**已满足**。
**但有个代价要知道**：它们进 system prompt，改一次 → systemText 变 → **prompt cache 失效一次**。
这和 CTX-02 的账一致：**改人格是有成本的，不是免费的。**

## 规则 6：只读处给只读，并设花费上限

**原文**：
> **Set the spending cap from real runs. Start at three to five times the cost of a normal
> run**, then tighten it as you see real numbers. **A run that hits its cap pauses instead
> of failing**, so a cap set too low looks like a brief that went quiet.
> ```yaml
> budget:
>   type: limit
>   max_list_cost:
>     amount: "500"   # 是字符串，单位「分」："500" 就是 $5.00
> ```

**我们对应**：
- 只读：`toolGate`（M5 已做，audit/block）✅
- 花费上限：只有**学习预算**（`cognition-budget.json`，限制自动学习次数），
  **没有「单次运行/单轮的成本上限」**。

**判断**：**部分**。→ 新增 `OPS-06`（每轮成本上限，起始值 = 3~5 倍正常轮次成本）。
**可直接抄的两个设计细节**：① 撞上限要 **pause 而不是 fail**（否则表现为「突然没声音」）；
② **金额用字符串、单位分**。

## 额外一条：Guardrails 里的记忆投毒

**原文**：
> A planted instruction can still change what the brief says, **including through the notes
> the agent keeps between runs.** It can't write to GitHub or edit your rules.

**我们对应**：`GUARD-01` 只做了「写入时脱敏/剥离」第一层。
**记忆本身在多次运行之间累积，一条被污染的记忆会被后续所有轮次继承**——这层我们没防。

**判断**：**部分**。这条不单独立项，挂到 `OPS-05` 的备注里（复核时也要复核记忆来源）。

## 额外一条：「一条值不值得占位」的判据

**原文**：
> An item earns a line when **the reader would act on it today, or it changes a decision
> they are about to make. When unsure, leave it out.** Most days that is a few items,
> sometimes none. A count ("12 open reviews") is not an item.

**判断**：可借鉴到准则注入——**「这条准则今天会被用到吗？不确定就别注入」**。
挂到 `OPS-05` 的验收标准里。

---

# 第二部分：arXiv:2606.14068 与人格部分

## 那篇论文本身：GAMA-Bench

**标题**：*Harsher on Male? Evaluating LLMs on Gender-Asymmetric Moral Framing Across
Diverse Conflict Scenarios*（arXiv:2606.14068）

**摘要关键句**：
> We ask whether LLMs apply **consistent response standards to the same negative behavior**
> under matched male-actor and female-actor conditions.
> We introduce **GAMA-Bench, a gender-mirrored benchmark of 1,298 scenarios** ...
> a structured response-framing protocol to measure how models allocate
> **punishment, empathy, escalation, instruction, and blame**.
> Experiments on 10 representative LLMs reveal a **consistent male-disadvantaging asymmetry**:
> male actors receive more punitive, escalatory, and blame-centered framing, whereas female
> actors receive more therapeutic and empathy-oriented framing **for the same misconduct**.
> this pattern persists across model families, scenario tracks, model scale, and explicit
> thinking-style reasoning.

**它跟「人格」的关系，说实话是间接的**：

1. 它测的不是「人格设定」，是**模型固有的道德框架偏差**。
2. 但它给了我们一个**可迁移的度量结构**：`punishment / empathy / escalation / instruction / blame`
   五个维度 + **镜像对照**（同一个不当行为，只换行为者属性）。
3. **对我们的真正含义**：人格和立场是**写进 system prompt 的文本**，而这些文本会
   系统性影响模型怎么判断。GAMA 证明了这种影响**稳定存在、跨模型、跨规模**。
   所以**人格部分该有一个「偏差审计」维度**，不能只查漂移。

## 真正该并入的：由它引出的三篇

### ① PICON（arXiv:2603.25620）—— 人格一致性要「链式问」，不能只比一对

> Prior consistency evaluations ... check **isolated pairs**—a profile against a single
> response, or two responses compared directly. Such **pairwise comparisons can miss
> contradictions** that only surface when st[acked]...
> **fine-tuning for persona does not necessarily translate to robust consistency under
> chained interrogation.**

**用处**：我们的人格一致性检查（PER-16）**不能只比对「上一版 vs 这一版」**，
要连续问几轮看会不会自相矛盾。

### ② System Prompts as Runtime Priors（Zenodo 20835691）—— drift 必须分两类 ★

> LLM drift occurs in **two separable modes**:
> **Global Drift** — deviation from the rules, boundaries, or persona established by the
> system prompt.
> **Local Drift** — deviation within a task as the model reinterprets intermediate outputs,
> accumulates noise, or compounds small errors across steps.
> **System prompts eliminate global drift** by reinitializing the interpretive state at the
> start of inference. **They do not eliminate local drift.**

**用处**：**直接改 PER-16 的设计**。我们原来只说「drift 检测」，现在要分：
- **global drift**（人格/立场/边界被改偏）→ 靠 snapshot 比对能查出来
- **local drift**（任务内累积误差）→ **snapshot 查不出来**，要靠轮内的证据链
  （我们已经有的 anchor / verdict 机制正好是这一层的抓手）

### ③ Persona effect（EMNLP 2025 Findings）—— 人格效果因模型而异，有具体数字 ★

| 模型 | Baseline | 加 Persona | Δ |
|---|---|---|---|
| GPT-5 | 0.800 | 0.865 | **+0.065** |
| GPT-4o | 0.900 | 0.788 | **−0.112** |
| Gemini-2.0-flash | 0.700 | 0.777 | **+0.077** |
| LLaMA-3.2-1B-Instruct | 0.500 | 0.422 | **−0.078** |

**这是最硬的一条数据**：**加人格对 GPT-5 和 Gemini 是正的，对 GPT-4o 和 LLaMA 是负的。**

**用处**：这直接支持我一直说的「persona 448 字可能有害」的怀疑，而且给了具体的检验方法——
**在自己用的模型上 A/B 一次，别假设人格一定有益。**

配合《The Personality Illusion》（ICML 2026）：
> prior work primarily relied on **simplified self-reports and heuristic prompting**,
> with **little behavioral validation**
> **Dissociation Between Self-Reports & Behavior**

**用处**：**不能靠模型自报「我的人格生效了」来判断**——跟我们把 `selfAppliedGood`
排除出决策是同一条道理。

### ④ Cross-Model Persona Fidelity（Zenodo 18869743）—— 五维评估，含「边界维护」

> We decompose cross-model persona fidelity into **five measurable dimensions**:
> **D1: Identity Consistency** — ... **Boundary maintenance (does the agent stay within its
> defined scope?)**
> **D2: Tone Alignment** ... **D3: Memory Utilization** ...

**用处**：`Boundary maintenance` 正好对应我们的 `lockedPhrases`（PER-18）。
**人格评估要有「边界是否守住了」这一维**，不只是「语气像不像」。

---

# 第三部分：落到计划上的改动

## 新增里程碑 M12 · 自动化可靠性（依据 Anthropic 博客，2.5 天）

| id | 事项 | 成本 | 依据 |
|---|---|---|---|
| **OPS-03** | **读失败不许报「没有」**：`sourceHint` 的 `catch { return '' }` 改成返回「（资料库本轮不可读）」的显式标记；巡检、资料层所有 `catch → ''` 一并排查 | 0.5 | 博客规则 2 原文：`reports "nothing new."` 是我们正在犯的错 |
| **OPS-04** | **记账加「尝试→确认」状态**：`markVerdict` 失败标 `maybe` 不留 `pending`；`pending` 超过窗口仍未确认的要在面板上能看见 | 1 | 博客规则 4；**实测证据：3498 行里 3089 条 pending（88.3%）** |
| **OPS-05** | **注入前复核**：注入的每条准则必须是 `active` 且未被 superseded；失效则不注入并记一行原因。顺带加「今天会被用到吗」的判据 | 0.5 | 博客规则 3：`One stale "still waiting on you" costs more trust than ten missing items`；`An item earns a line when the reader would act on it today` |
| **OPS-06** | **每轮成本上限**：撞上限 **pause 不 fail**；起始值 = 3~5 倍正常轮次成本；金额用字符串、单位分 | 0.5 | 博客规则 6 原文那两条设计细节 |

## M11 人格部分改动

| id | 变化 | 成本 | 依据 |
|---|---|---|---|
| **PER-16** | **升级**：drift 分 **global**（人格/立场/边界偏移，靠 snapshot 比对）与 **local**（任务内累积误差，靠 anchor/verdict 链）；一致性检查要**链式连续问**，不能只比一对 | 1 → 1.5 | Runtime Priors（`two separable modes`）；PICON（`pairwise comparisons can miss contradictions`） |
| **PER-22**（新） | **人格偏差审计**：同一类对象用同一框架。五维度 `punishment / empathy / escalation / instruction / blame`，镜像对照 | 1 | GAMA-Bench（`consistent male-disadvantaging asymmetry`，10 模型跨规模稳定） |
| **PER-23**（新） | **人格效果 A/B**：在自己模型上量「加 persona vs 不加」的准确率差，不信自报 | 0.5 | Persona effect：**GPT-4o −0.112 / LLaMA −0.078 / GPT-5 +0.065 / Gemini +0.077**；Personality Illusion（`Dissociation Between Self-Reports & Behavior`） |
| **PER-18 验收补充** | `lockedPhrases` 解锁后要有 **boundary maintenance** 检查 | +0.25 | Cross-Model Persona Fidelity 的 D1 维度 |

**总计变化**：34.75 → 34.75 + 2.5（M12）+ 1.5（PER-22/23）+ 0.5（PER-16 加时）+ 0.25（PER-18 补充）= **39.5 天**。

---

# 四、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **读失败报「没有」是错** | **E1** | 博客规则 2 原文；我们代码 `catch { return '' }` 实测存在 |
| **记账要有「尝试→确认」两段** | **E1** | 博客规则 4 原文；3089/3498 pending 实测 |
| **花费上限 3~5 倍正常、撞上限 pause 不 fail** | **E1** | 博客规则 6 原文 |
| **drift 分 global / local，system prompt 只消后者不消前者** | **E1** | Runtime Priors 原文 |
| **加 persona 对某些模型是负收益** | **E1** | Persona effect 表格：GPT-4o −0.112、LLaMA −0.078 |
| **不能靠自报判断人格是否生效** | **E1** | Personality Illusion（ICML 2026） |
| **人格一致性要链式问** | **E2** | PICON 摘要（未读全文） |
| **人格偏差审计用 GAMA 五维度** | **E3** | GAMA 测的是性别偏差，不是人格设定；五维度是**迁移借用**，不是原论文对人脸人格的结论 |
| 「今天会被用到吗」当注入判据 | **E3** | 博客原文是给「简报条目」定的，不是给准则注入定的；**这是我的迁移** |
