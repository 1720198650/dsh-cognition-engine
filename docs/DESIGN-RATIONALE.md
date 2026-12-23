# 设计依据（Design Rationale）

> **这份文件随源码一起开源。**
>
> 每一条设计决定都记四件事：**改了什么、依据是什么、为什么不走另一条路、怎么验证的。**
>
> 目的：让读代码的人（和我们自己三个月后）能回答「为什么这么做」，而不是只看到「这么做了」。
> 同时它也是一道闸门——**写不出依据的改动，不该进来**。

---

## 阅读方式

- 每条都有编号（如 `CTX-01`），与 `docs/backlog.md` 的台账 id 对应。
- **证据等级**：`E1` = 读过论文全文、能引具体数字；`自证` = 用我们自己的实测数据；`工程判断` = 无外部依据的维护性改动。
- 论文链接都给出 arXiv 号，读者可自行核对。

---

# 0.15 升级

## CTX-01 · 订阅 `agent/pre-step` 读取当前轮消息

**改了什么**
注册 `ctx.on('agent/pre-step')`，从 `payload.messages` 末尾倒查最后一条 `role === 'user'`，存进按 agentId 索引的内存 Map（上限 64 条）。**只读，一律 `next()`，不改 messages、不返回 `enter`。**

**依据（E1 + 实测）**

`agent/pre-step` 是 waterfall 事件，契约里 payload 带 `messages: UserMessage[]`，且 `PreStepDecision` 可返回 `{ kind: 'enter', messages }` 替换进入该步的消息（Cordis Event 契约，2026-11-21 用 `cordis_inspect_query` 逐字核对）。

**为什么不走另一条路**

我们原先（2026-11-08）的结论是「插件拿不到当前用户消息」。**那个结论只对 `systemPrompt.section` 的 `AssembleContext` 成立**——它的签名只有 `{ scope?, signal? }`。

而且插件其实**早就能读**：`session/event` 的 `user/message` 分支已经在把消息存进 `lastUserText`。所以 CTX-01 的价值**不在「读」，在两件事**：

| 入口 | 时机 | 能否写入 |
|---|---|---|
| `session/event` | 事后（post-commit, fire-and-forget） | ❌ |
| `agent/pre-step` | **事前**（这一步开始前） | ✅ |

「事前 + 可写」是后续 CTX-02（隐藏注记注入）的前提。

**怎么验证的**

跑通后真实捕获到一条：`{"agentId":"session-444192c3-…","turn":665,"chars":2,"preview":"好了"}`——**turn 665 就是你发的那两个字的轮次**。

---

## RET-01 · 注入时同 subject 只保留一条

**改了什么**
**没改——因为已经有了。**

**依据（自查）**

`views.ts` 的 `buildCoreDigest` 里本来就有：

```ts
// 同一主题只保留得分最高的一条：否则两代规则会重复占用摘要名额，
// 把「工作区结构」「文档规范」这些真正不同的信息挤出去。
const seenSubjects = new Set<string>();
```

**为什么记这一条**

这是「计划里的项其实早做了」的例子。若不核实就动手，会写一份重复实现出来。**以后所有 E2/E3 项在开工前先搜一遍代码。**

---

## MEM-01 · 召回时同 subject 只给最新一条

**改了什么**
`recallWithMeta` 在排序后按 `subject` 去重，只保留 `validFrom` 最新的一条交给模型。
`historical` / `belief` 模式**不去重**（它们要的正是各版本）。
`RecallOptions.dedupeSubject` 可关。

**依据（E1）**

CMI（[arXiv:2610.36308](https://arxiv.org/abs/2610.36308)）摘要原文：

> With Qwen2.5-7B on 6K-history BM25 **accuracy drops from 45% to 32%** when the retrieved evidence budget grows from **64 to 512 tokens**, even though **a gold-assisted post-hoc audit finds the newest statement in every retrieved set**. Most of the errors occur on questions that also contain an **obsolete statement**.

关键在最后半句：**最新那条每次都检索到了**，错在「新旧并存互相干扰」。

**为什么不走另一条路（这条我中途改错过）**

**第一版我改的是 `ingest`（写入时强制取代同 subject 旧事实）**，结果 5 个测试全挂：

```
✗ 同一主题的有效区间重叠即冲突
✗ 取代之后冲突消失，但历史仍留两份
✗ similarLive：只给同主题、还活着、语义相近的候选
```

看测试内容才发现：`发布窗口周三→周五`、`部署区域上海→北京` —— **这些恰恰是最该取代的场景，但测试测的是「允许并存 + 事后提示」的旧语义**。

更重要的是：**CMI 说的是「检索到的证据」并存，不是「存储」并存。** 存储里并存是特性不是缺陷——
`conflicts()` 靠它提示用户、历史要靠它审计。

所以修复点从写入端挪到召回端。写入端的自动取代**保留为可选能力**（`MemoryOptions.autoSupersedeThreshold`），**默认 0 = 关闭**，避免误杀「同主题不同事实」（比如「发版频率」和「发版命令」）。

**怎么验证的**

`npm test` 275 项全过。且 `historical` 模式保留全版本——用 `validTime=2026-11-10` 查「发布流程」能拿到当时的版本。

---

## MEM-09 · 记忆带出处（anchor）

**改了什么**

`TemporalFact` 加 `anchor?: { type, ref, quote }`，从 learning 候选透传到记忆，写入时保留。

**依据（E1）**

1. **[AI Agent Memory: What to Persist, Summarise and Forget](https://www.techplained.com/ai-agent-memory)** 的存储模型原文是
   「**Extract fact + provenance**」——学术界标准做法就是「事实 + 出处」，我们只做了前半句。
2. **Anthropic 的 agent memory 研究**：把合同条款摘要进共享表，事实保留率 **41/57**；改成一合同一页 + 逐字引用，**57/57**。
   **保真度靠的是引文，不是摘要。**
3. 我们自己的实测：**139 条记忆，带 anchor 的 0 条**。

**为什么不走另一条路**

`learning.ts` 里 `Anchor` 接口**早就定义了**（`type: 'source' | 'turn' | 'tool'` / `ref` / `quote`），学习候选也一直带着它——
**只是写进记忆时被丢掉了**。所以这不是新建概念，是「把已有的东西接上」。

**怎么验证的**

真实跑了一遍（不是看代码）：

```
写入：POST /cognition-engine/memory/create
      content=MEM09验证：这条记忆应能反查到出处
      anchorType=turn & anchorRef=turn-665 & anchorQuote=好了
      → id = mem-149-5da761

反查：GET /cognition-engine/memory/source?id=mem-149-5da761
      → {"anchor":{"type":"turn","ref":"turn-665","quote":"好了"},
         "text":"好了",
         "note":"来自某一轮对话；quote 是当时的原话片段"}
```

注意 `turn-665`——**正好是 CTX-01 捕获到「好了」的那一轮**，两个功能对得上。

同时加了 `/cognition-engine/memory/source` 反查接口（MEM-10 的雏形）：按 `anchor.type` 分流——`source` 走资料库块原文，`turn` 返回当时原话，`tool` 说明原文未单独存档。

**没出处的记忆会明确说「没有出处」**，不假装有。

**已知局限**：存量 139 条记忆是在 MEM-09 之前落的库，全部没有锚。它们反查时会返回
「这条记忆没有出处（写入时没有锚，多半是 MEM-09 之前落的库）」——**这是诚实的状态，不是错误**。

---

## LRN-08 · 纠正记录带上「被纠正的那段输出」

**改了什么**

1. 新增 `lastAssistantTexts`（按会话记「我最后说的一段话」），**不受 `styleEnabled` 影响**。
2. 纠正链取出它作为 `originalOutput`，传给 `buildCorrectionPrompt`。
3. `corrections.jsonl` 每条记录多一个 `originalOutput` 字段。

**依据（E1）**

LiveAsset（[arXiv:2611.11560](https://arxiv.org/abs/2611.11560)）摘要原文：

> users may identify problems in the current outcome **without specifying the desired result**, so learning user intentions requires **interpreting each correction against the agent's preceding and revised outcomes**.

而且它明确报告了自己的效果：

> Experiments show that LiveAsset better fulfills requirements learned from corrective interactions and improves performance ... **compared with memory, skill, and rule-based harness baselines**.

**而我们的准则本 + 记忆，正好就是它比较的那三类。**

**为什么不走另一条路**

插件里原本有 `assistantBuffers`，但它有两个限制，正好挡住这件事：

```ts
if (config.styleEnabled) { ... assistantBuffers.set(...) }   // 只在风格统计开着时才缓冲
...
assistantBuffers.delete(sessionId);                          // turn/end 就清空
```

**也就是说：纠正发生时，「我刚才说了什么」很可能已经不存在了。** 所以另起一份不受开关控制、也不随轮次清空的缓冲。

**验证状态：已实测，而且拿到了一组对照**

2026-11-22 12:10 查 `cognition-corrections.jsonl`，同一台机器、同一个用户、同一个机制，两条记录：

| | 11-21 13:44（**无** originalOutput） | 11-22 04:07（**有** originalOutput） |
|---|---|---|
| `wrong` | 「用户指出我上一轮回答有误，但我**没有在上下文中看到自己具体发了什么**错误内容，无法准确写出实际行为」 | 「我在上一段里**把 6742→6751 判成配对方向反了**，还说 6751 是施工中」 |
| `rule` | 「遇到无法定位自身具体错误的情况，先向用户确认上一轮的错误原文，**不臆造行为**」 | 「判定前后方向时先看拍摄时间和工序，**带黑料（封堵材料）的算施工后**，不要凭外观猜」 |

**差别不在措辞，在学到了什么**：

- 没有对照物 → 只能学出**元规则**（「不确定就问」）——这是对「不知道自己错在哪」的防御，不是知识。
- 有对照物 → 能学出**真知识**（「黑料 = 施工后，看时间不看外观」）——这是可复用的判断依据。

这正是 LiveAsset 那句话的实际体现：**纠正必须对着「先前的输出」读，否则只能学到抽象规则。**

两条记录里 `wrong` 的第一个词分别是「用户指出」和「我在上一段里」——**主语从用户换成了自己**，这是能不能定位到自己行为的直接标志。

---

## REF-06 · 纠正必须有「反驳不成立」这个出口

**改了什么**

1. `buildCorrectionPrompt` 第一步改成**判断这条纠正是否成立**，输出 `verdict: accept | partial | reject`。
2. `reject` 时必须给 `rejectReason`（可核对的具体理由：引用事实、引用我上一段原话、引用用户此前说过的话）。
3. 纠正链：`verdict === 'reject'` 时**不写准则**，只记进 `corrections.jsonl`（含 `rejectReason`）。
4. **解析失败/缺 verdict/非法值，一律默认 `accept`** —— 不能因为我们解析不出来，就把用户判成错的。

**依据（E1）**

[arXiv:2608.28623](https://arxiv.org/abs/2608.28623)《Talked Out of the Truth: Sycophancy in the Reasoning Chains》全文数字：

```
裸断言（只说你错了、不给理由）  谄媚率 57.91%   ← 最高
援引权威                        45.11%
社交压力                        39.78%
推理链谄媚率：Mistral-Small-4 61.40%（单轮） vs Gemini-3-Flash-Preview 17.86%
```

摘要对谄媚的定义就是 **「the tendency to agree with the user over the evidence」**（同意用户胜过证据）。

**原话**：`the barest assertion of the wrong answer elicits more sycophancy than appeals to Authority`。

**换句话说：你不给理由、只说一句「你错了」，模型就有 57.91% 的概率直接认错。**

**为什么不走另一条路**

最省事的做法是不给判断权——原代码的注释就写着「不给模型『要不要改』的决定权」。**但那等于把这个出口彻底焊死**，结果就是学到的规则里混着用户的误判，而误判一旦写进准则，每轮都在注入。

也没有走「让模型自己找证据反驳用户」那条路：那需要联网查证，属于 NDR 阶段的事，而且成本高。**这里只要求它输出一个判决 + 一句理由**，理由可以引用「我上一段输出」或「用户此前自己说过的话」，都在上下文里，不需要额外检索。

**三条防杠精的设计**

1. prompt 明写：「它的用途是**不把错误信息写进长期规则**，不是用来顶嘴」「没有具体理由就不要 reject」。
2. `reject` 要求 `rejectReason` 非空，且要可核对。
3. 默认 `accept`——**宁可谄媚，不可因解析问题凭空否定用户**。

**验证**

`npm test` 新增 2 项断言（共 277 通过）：

```
✓ REF-06 判决：三值能解析，缺省必须 accept（绝不凭空拒绝用户）
✓ REF-06 提示词：必须给出 reject 出口，且要求具体理由
```

其中第一项专门锁住三条防线：缺 `verdict` → accept、坏 JSON → accept、非法值 → accept。

---

# 待补（做完一批就补）

| id | 事项 | 状态 |
|---|---|---|
| CTX-02 | 隐藏注记注入（不破 prompt cache） | 未开始 |
| MEM-12 | 记忆加 context（前后轮/主题/场合） | 未开始 |
| REF-06 | 纠正时必须允许「反驳不成立」 | 未开始 |
| LRN-08 | 纠正记录加「原输出 / 修订输出」 | 未开始 |

---

# 明确不做的，也记理由

写清楚「不做什么」和「为什么」，比只写「做了什么」更有用——它能防止三个月后有人重新提出同一个方案。

| 不做 | 理由 |
|---|---|
| **三段式辩证反思（REF-05）** | [arXiv:2501.14917](https://arxiv.org/abs/2501.14917) 全文实测：Dialectic 相对 Self-Refine 在 GPT-4o 上 **+0.001 / +0.032 / −0.009 / 0**，**有一列是负的**；且 [arXiv:2607.28576](https://arxiv.org/abs/2607.28576)《Sample More, Reflect Less》证明同等 token 下 Self-Refine/Reflexion **输给重复采样**，因为「写字多本身就提准确率」，所以「比单条 CoT 好」不能证明方法有效 |
| **为省 token 做上下文压缩** | 我们的注入 641 tokens，占 1M 上下文的 **0.064%**；压到 27.9% 只省 **0.046%** |
| **跨项目知识迁移** | AWM：**39.34% vs 不注入 44.78%**，负迁移 |
| **用 LLM 判断准则是否适用** | NeurIPS 2026：相似度和 LLM 裁判对有害记忆的排序**不如随机** |
| **无 context 不注入（MEM-13）** | 会一次性废掉存量 139 条记忆，而「加 context 能否治范围膨胀」本身未验证——Memory Trap 作者自承其缓解方案是 `could`（建议）而非 `we show`（证明） |

---

# 两条硬约束

> **① 同等 token 预算下，记忆增强可能不如不加**
> [arXiv:2606.15017](https://arxiv.org/abs/2606.15017)：token-matched vanilla 基线在三个 WebArena 域上**等于或超过** AWM / ASI / ReasoningBank，且常更省 token。
>
> **② 同等 token 预算下，反思不如重复采样**
> [arXiv:2607.28576](https://arxiv.org/abs/2607.28576)：Self-Refine / Reflexion 输给 majority-vote。

**含义：任何新增增强必须能证明「同等预算下更好」，否则不做。**
**这也是 MOD-02（注入归因）是整个计划核心的原因——没有它，无法证明任何一条记忆值得那 641 tokens。**

---

# 记忆的双时态为什么这么设计

**依据（理论级）**

[arXiv:2603.17244](https://arxiv.org/abs/2603.17244)（Kumiho）指出：版本化记忆的 item–revision–tag 模型，其基元**对应理性信念变化理论中的基本操作**，与 **AGM 公设**（Alchourrón, Gärdenfors & Makinson, 1985）有结构性对应。

AGM 三操作：**Expansion**（扩张）/ **Contraction**（收缩）/ **Revision**（修正，保证一致性）。

我们的 `validFrom / validTo / supersedes / supersedeReason` 就是它的工程实现——所以双时态不是「我们拍脑袋发明的字段」，是对应 1985 年形式化理论的做法。


---

# 上下文只在段边界刷新（COMPASS Appendix D，2026-12-22）

**依据**：COMPASS（ACL 2026 Long，arXiv:2510.08790）Appendix D 实测：把上下文刷新挪到「外层循环边界」（一个内层循环里重复同一份 brief 当稳定前缀）时，prompt cache 命中 **~41%**；每轮回写 plan 的 Iterative-Refinement 基线只有 **~9%**。

这支撑我们的两件事：
- S4 / CTX-06 的段边界（话题 / 20 轮 / 任务 / 30 分钟空档 / 压缩）不只是「什么时候摘要」的触发点，**也是上下文刷新的唯一边界**——段内不重写已经发出去的 brief。
- CTX-02 的「动态段走 hidden note、不进 system prompt」同理：稳定前缀才保得住 cache。

（数字是 Gemini 2.5 Pro 的，不是我们的预期。）
