# 上下文能力：要不要做，能做什么（2026-11-21）

> 用户问：我们插件要整一个上下文功能吗？
> 先分两件事：「上下文压缩」和「上下文感知」。**前者不该做，后者刚打通技术通道。**

---

## 一、结论

| 问题 | 答案 |
|---|---|
| 要不要做**上下文压缩**？ | ❌ **不做**。我们没有上下文压力，且收益实测 0.046% |
| 要不要做**上下文感知**？ | ✅ **要做，而且现在能做**——`agent/pre-step` 能读能写当前轮消息 |

---

## 二、为什么不做压缩

| 事实 | 数字 |
|---|---|
| 我们的注入 | **641 tokens** |
| 占 1M 上下文 | **0.064%** |
| BabelTele 压缩到 27.9% 能省 | **0.046%** |
| 且它自己承认 | 效果依赖 compressor-reader 配对，我们**没有评分器判断压没压坏** |

**压 641 tokens 的 72%，省下来的是 460 个 token，等于没有。**

这跟 `docs/reading-summary-12papers.md` 的结论一致：上下文压缩对我们无意义。

---

## 三、上下文感知：技术通道刚被发现

### 之前为什么以为做不到

我们 2026-11-08 用 `cordis_inspect_query` 查证过：
`systemPrompt.section` 的 `text(context)` 拿到的 `AssembleContext` 只有 `{ scope?, signal? }`，
**不含当前用户消息**。

**这个结论只对 systemPrompt.section 成立。当时没查 Event。**

### 查 Event 之后

**`agent/pre-step`**（waterfall，能改流程）：

```ts
payload: {
  agent, messages: UserMessage[], turn, step, signal, modelSelection
}
next(): Promise<PreStepDecision>

PreStepDecision =
  | { kind: 'reject' }                            // 拦掉这一步
  | { kind: 'enter'; messages: UserMessage[] }    // 替换进入该步的消息
```

**两条能力**：
1. **读**：`payload.messages` 里有当前用户消息
2. **写**：返回 `{ kind:'enter', messages:[...] }` 可以往这一轮塞内容

还有 **`agent/inbox/claimed`**（emit）：消息进入轮次时触发，`payload.message: UserMessage`。
这个只能读，但足够做"检测否定"。

---

## 四、这个通道能一次解开四个阻塞项

| 原本阻塞的项 | 原判 | 现在 |
|---|---|---|
| **MOD-09** 任务简报带任务原话 + 完成判据 | 「阻塞：注入阶段拿不到用户消息」 | ✅ **解除**，pre-step 能拿到 |
| **NDR-01** 否定触发深研 | 「要等工具调用」 | ✅ **解除**，pre-step 里就能检测否定 |
| **ENG-03** register 场合判定接进注入 | 「判定只记录不生效」 | ✅ **解除**，判定后直接决定注记内容 |
| **PER-08** 人格包按场合切换 | 「不知道当前是什么场合」 | ✅ **可以说**，用当轮消息判断 |

**这四项之前都卡在同一个前提上，现在前提没了。**

---

## 五、怎么用：隐藏注记（学 Linger）

**Linger 的原话**：

> The summary travels as **a hidden note on a message, never in the system prompt**,
> so a new memory **does not invalidate the prompt cache**.

**我们的对应做法**：

```
不把记忆塞进 system prompt（那会让 cache 全废）
改为：pre-step 里往这一轮 messages 前面插一条注记
```

```ts
// 伪代码
on('agent/pre-step', async ({ messages }, next) => {
  const last = messages.at(-1);
  const note = buildContextNote(last);   // 按当前消息选记忆/语感/简报
  if (note.length === 0) return next();
  return { kind: 'enter', messages: [
    { role: 'user', content: note },     // 隐藏注记
    ...messages,
  ]};
});
```

**两个好处**：
1. **按当前消息定制注入**——不再是"每轮注入同一批东西"
2. **不破 prompt cache**——system prompt 一个字没改

---

## 六、要做的话，五项（CTX 系列）

| id | 事项 | 依据 | 级 | 成本 |
|---|---|---|---|---|
| **CTX-01** | **接 `agent/pre-step`**：读当前消息，判断场合/意图 | Event 契约（本次查证） | **A** | 半天 |
| **CTX-02** | **隐藏注记注入**：按当前消息定制内容，不改 system prompt | Linger：hidden note, never system prompt | **A** | 1 天 |
| **CTX-03** | 场合判定真生效：干活/闲聊 → 选不同语感 | ICL 错位（分场景注入） | B | 半天 |
| **CTX-04** | 任务简报带原话 + 完成判据（解 MOD-09） | You don't need long context | B | 1 天 |
| **CTX-05** | 否定检测前置（解 NDR-01） | SkillHone 证据绑定修订 | B | 半天 |

**CTX-01+02 合计 1.5 天，是其余三项的地基。**

---

## 七、风险与边界

| 风险 | 应对 |
|---|---|
| `pre-step` 是 waterfall，改 messages 可能影响别的插件 | 只**追加**一条注记，不删不改已有消息；不满足条件时直接 `next()` |
| 注记占 token | 只有当前这一轮有，不是每轮常驻；且比塞 system prompt 省（后者破 cache 更贵） |
| 全局监听会收到别的 agent 的 pre-step | 用 scope 过滤（`agent-scoped listeners receive only that agent`） |
| 重复注入 | 同 `turn` 只注一次，记在内存里 |

---

## 八、一句话

**上下文压缩不该做（省 0.046%），上下文感知该做——而且不用等，`agent/pre-step` 现在就能接。**

**这四个卡住的项（简报原话、否定触发、场合切换、人格包按场合）本来都以为要改架构，其实只是没找对钩子。**
