# DeepSeek V4.1-Flash-1017：能提升它能力的资源，与我们的计划对照

> 用户问：网上有没有提升 deepseek v4.1 flash 1017 能力的论文/项目？有用处的加进计划。
>
> **先说结论：找到 5 条有用的，其中 2 条能直接改进我们的代码；
> 但更重要的是一条战略判断——插件不该做「提示技巧」。**

---

# 一、官方发布（2026-10-17）

来源：[DeepSeek-V4.1-Flash-1017: Wish-Driven Programming Made Real](https://api-docs.deepseek.com/news/news261017)

## 官方原文的关键句

> Stronger benchmark performance, faster task completion, and **shorter outputs** than the previous version
> — **a Pareto improvement in performance and cost**.

> DeepSeek-V4.1-Flash-1017 uses **reinforcement learning with self-feedback** to improve
> end-to-end project development—from game creation to 3D modeling.

> **Optimized for DeepSeek Harness**, Tencent CodeBuddy, WorkBuddy, and more.

**Search & Fetch API**：
> Each endpoint: **$0.75 per 1,000 calls**.
> Search & Fetch calls via **server-side tools in DeepSeek Harness** … are currently **free** for DeepSeek API users.
> Billing starts **Oct 31, 2026, at 16:00 UTC**.

### ⚠️ 这一条 2026-11-23 更正（用户当场指出）

**用户说「联网现在又免费了」——对，我原来写的「免费期已过」是错的。**

官方定价页现行原文（2026-11-23 核实）：

> **Starting 12:00 on November 18, 2026 (Beijing Time, UTC+8), the server-side search and web fetch
> tool calls triggered when calling the model are no longer billed**; the results they return are
> appended to the model context and **billed as model token usage**.
> Server-side search is triggered when you use the web tools, the `web_search` tool in the Anthropic API
> or the `web_search` tool in the Responses API.

**关键区分**：

| 调用方式 | 计费 |
|---|---|
| **独立调 Search API / Fetch API**（自己写 HTTP） | **$0.75 / 1000 次** |
| **模型调用时通过 server-side tools 触发** | **不单独计费，只算 token** |

**我们的 `importFromSearch` 走的是后者**：

```ts
const web = ctx.get?.('web') as { search?, fetch? }
await web.search({ query, maxResults: 5, ... })   // ← DSH 的 web 服务
await web.fetch({ url: source.url })              // ← 背后是 web-search-deepseek
```

**所以：我们联网不额外付钱，只占 token。**

### 那 LRN-11 还有意义吗——有，但理由变了

**原来说「省搜索费」，现在不成立。**

**真正成立的三条理由**：

1. **省 token**：每次 search+fetch 的结果都会拼进上下文按 token 计费
2. **省时间**：本地 BM25 查 174 条是毫秒级，联网是秒级
3. **省准确率**——**这条最重要**：CMI（arXiv:2610.36308）证明**证据越多反而越差**
   （64→512 tokens，准确率 **45%→32%**）

**反直觉的结论：免费了反而更要克制。**

**因为「免费」会诱使多搜，而多搜会污染上下文、降低准确率。**

**LRN-11 的定位从「省钱」改成「防污染」。**

## 对我们意味着什么

| 官方说法 | 对我们的影响 |
|---|---|
| **shorter outputs** | 我们注入 641 tokens 的占比进一步降低——**注入不是瓶颈，这条早就不用担心了** |
| **Pareto 改进（更便宜更快）** | 多跑一次反思的成本降了，`callRealModel` 的单次成本下降 |
| **RL with self-feedback** | **印证我们「反馈→改进」的方向**：模型自己就是这么训的 |
| **针对 DSH 优化** | 我们在对的平台上，**不需要为模型适配做任何事** |
| **Search & Fetch $0.75/1000** | **0.075 美分/次**。便宜，但不是免费——`LRN-11`（先查自己再联网）的价值更具体了 |

**注意**：免费期到 2026-10-31 16:00 UTC，**现在已经过了**。所以每次联网都是真金白银。

---

# 二、查到的研究

## ① RLVR 分析（arXiv:2506.14245）

> Recent advancements in long chain-of-thought reasoning, particularly through the **Group Relative Policy
> Optimization algorithm used by DeepSeek-R1** … there remains debate over whether it truly enhances
> reasoning abilities or simply boosts sampling efficiency.
>
> We revisit Pass@K experiments and demonstrate that **RLVR can extend the reasoning boundary** for both
> mathematical and coding tasks.

**结论：RLVR 不只是提升采样效率，是真正扩展了推理边界。**

**对我们的意义**：模型本身在变强，**这是外生的，我们改不了也不用管**。

## ② DeepSeek R1 使用指南（社区实测）

> 实测表明，**temperature ≤ 0.4 时，R1 在代码生成、数学推导类任务上重复率 > 92%**。

**这是一个具体的坑：温度太低会让推理模型反复输出相同内容。**

## ③ 官方提示建议（DeepSeek Prompts: How to Prompt a Reasoning Model）

> Nine copy-paste DeepSeek prompts built from **DeepSeek's own advice**:
> **describe the problem, skip examples**

**官方建议：推理模型不需要 few-shot 示例，描述问题就够。**

## ④ dsh-prompt-optimizer（同类插件）

一个 DSH 插件，做「提示词自动优化」。

**这是竞品，也是提醒**：提示词优化这个赛道已经有人做了。

---

# 三、对升级计划有用的 5 条

## 有用的 ①：Search & Fetch 成本 → LRN-11 价值更明确

**官方价：$0.75 / 1000 calls = 0.075 美分/次。**

我们现在的 `importFromSearch` 每次纠正都联网。按 17 次纠正算，成本可以忽略。
**但 LRN-11 的价值不在省钱，在「命中本地就不必联网」带来的准确性和一致性。**

**计划里 LRN-11 的依据补一条**：官方定价明确，且免费期已过。

## 有用的 ②：temperature 别低于 0.4

**我们目前没设 temperature**（用模型默认），所以**暂时没问题**。

**但要记进开发须知**：以后如果为了「稳定输出」想调低温度，**阈值是 0.4**，再低会重复率飙升。

**这不是功能，是一条约束。**

## 有用的 ③：官方说「跳过示例」→ 我们的 prompt 可能过度约束 ★ 可直接改

**官方建议：推理模型只需要"描述问题"，不需要 few-shot 示例。**

**看我们的 `buildCorrectionPrompt`**：

```
'用户刚纠正了你。请只输出一个 JSON 对象，不要解释、不要 markdown 代码块：'
'{"verdict":"...","wrong":"...","diagnosis":"...","rule":"...","rejectReason":"...","pattern":{...}}'
'',
'第一步先判断这条纠正是否成立，三种可能：',
'- accept：用户说得对，是我错了。',
'- partial：用户部分说得对，我改一部分，其余保留。',
'- reject：用户的说法不成立。**必须给出可核对的具体理由**——',
'  比如引用事实、引用我上一段输出的原话、引用用户此前自己说过的话。',
'',
'关于 reject：',
'- 它的用途是**不把错误信息写进长期规则**，不是用来顶嘴。',
'- 没有具体理由就不要 reject，老老实实 accept。',
'- 如果你判断 reject，wrong 可以留空（本来就没做错），rejectReason 必须写清为什么不成立。',
'',
'要求：',
'- wrong 要写我实际做的事，不要写"我的理解有偏差"这类废话。',
'- rule 必须能直接用来判断下次该不该这样做；写不出就返回空字符串。',
...
```

**问题：这已经是一份"操作手册"，不是"描述问题"。**

**而且 REF-06 加的那段「关于 reject」的三条解释，可能反而在教模型怎么规避 reject。**

**待验证的改法**：
```
精简到：给场景（原话+我上段输出）+ 说清要判断什么 + 输出格式
去掉：三条关于 reject 的用法解释、两条"要求"里的反面例子
```

**但这需要 A/B 对比才能下结论**——不能凭"官方说"就改。

**新增项：PROMPT-01（0.5 天）**

## 有用的 ④：模型输出变短 → 注入预算更宽松

**官方说 shorter outputs。**

**影响**：我们准则本 700 字的预算、注入 641 tokens 的占比，
在新模型下**相对负担更轻**。

**不做什么，只是知道压力变小了。**

## 有用的 ⑤：dsh-prompt-optimizer 是竞品 → 别进这个赛道

**它的定位是"提示词自动优化"。**

**我们的判断**：
- **提示词优化是"会过期"的能力**——模型升级一次，之前调好的提示词可能就废了
- **记忆/溯源/审计是"不会过期"的能力**——模型再强，也不会自己记住跨会话的事

**这跟我们的原则一致：「可验证 > 好听」。**

---

# 四、一条战略判断（比上面 5 条都重要）

**官方发布里那句最该注意的**：

> **a Pareto improvement in performance and cost** + **RL with self-feedback**
> + **Optimized for DeepSeek Harness**

**含义**：模型每 1-2 个月就在变强，而且越来越懂 DSH。

**所以插件该做什么、不该做什么，界线很清楚：**

| 不该做 | 为什么 |
|---|---|
| **提示技巧 / few-shot 模板** | 模型升级一次就废（dsh-prompt-optimizer 就在这条赛道上） |
| **思维链引导 / 推理优化** | RLVR 已经在模型内部做了 |
| **输出格式清洗** | 新模型输出更规整了 |

| 该做 | 为什么 |
|---|---|
| **跨会话记忆** | 模型再强也没有持久记忆 |
| **溯源与审计** | 模型不会告诉你"这条凭什么" |
| **成本控制** | 模型便宜了，但调用次数是我们决定的 |
| **用户口径记录** | 模型不知道你的规矩 |

**我们升级计划的 13 个维度，正好全在"该做"那一栏。**

**这不是巧合，是当时定方向的依据（记忆/溯源/审计）本身是对的。**

---

# 五、加进计划

| id | 事项 | 依据 | 成本 | 判断 |
|---|---|---|---|---|
| **PROMPT-01** | **检查 prompt 是否过度约束推理模型**：按官方建议"描述问题、跳过示例"，精简 `buildCorrectionPrompt`，**但必须先 A/B 对比** | 官方建议「describe the problem, skip examples」；我们现在是操作手册式约束（含三条 reject 用法解释） | 0.5 天 | **该做，但要用数据说话** |

**不新增功能的 3 条**（只记进开发须知）：

1. **temperature 别低于 0.4**（R1 实测重复率 >92%）
2. **Search & Fetch 0.075 美分/次**（免费期已过）
3. **模型是 Pareto 改进**（注入预算压力变小）

---

# 六、一句话

**查下来，能"提升模型能力"的论文/项目基本没有——因为模型能力是外生的（RLVR 在内部做了）。**

**真正有用的是 5 条工程信息：3 条记进须知、1 条要 A/B（PROMPT-01）、1 条是战略判断。**

**而那条战略判断最重要：**

> **模型每两个月变强一次，所以插件不该做会被模型升级冲掉的「提示技巧」，该做模型永远不会自己做的「记忆、溯源、审计」。**

**我们的计划全在后者。方向没错。**

---

# 二之二、定价页上另外两条关键数据（2026-11-23 核实）

## ① 缓存命中 vs 未命中：**50 倍差价**

| | Off-peak | Peak |
|---|---|---|
| 1M 输入 token（**cache hit**） | **$0.003** | $0.006 |
| 1M 输入 token（**cache miss**） | **$0.15** | $0.3 |
| 1M 输出 token | $0.6 | $1.2 |

**$0.15 ÷ $0.003 = 50 倍。**

**这印证了我们一直守的那条**：**system prompt 一旦变化，整个 cache 全废，成本翻 50 倍。**

**也因此，CTX-02（动态上下文）必须挂在「消息上的隐藏注记」，不能改 system prompt。**
这不是风格偏好，是 50 倍的钱。

## ② 上下文 1M / 最大输出 384K

**`deepseek-flash`（= DeepSeek-V4.1-Flash-1017）context 1M、max output 384K。**

**我们注入 641 tokens 只占 0.064%**——注入从来不是瓶颈，这条早就不用担心。

## ③ 峰谷电价

> Off-peak rates are **half** of the peak rates.
> Peak hours are **01:00–04:00 and 06:00–10:00 UTC**, Monday through Friday,
> excluding Chinese public holidays.

**折成北京时间**：峰时是 **09:00–12:00 和 14:00–18:00（工作日）**。

**我们大量跑反思的时间（深夜/凌晨）基本是 off-peak——成本减半。**

**这不是功能，但如果要跑批量的重活（比如给 174 条记忆补 gist），挑 off-peak 更省。**
