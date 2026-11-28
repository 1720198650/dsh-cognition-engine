# FEED-03 的支撑：注入块必须从学习管道里剔掉

> 问题：`cognition-corrections.jsonl` 里 **72 条记录有 59 条是噪声（82%）**，
> 其中 **49 条是 `【工作准则·索引】`——我们自己注入的内容被当成了用户说的话**。
>
> 更严重的是：**旧的过滤函数一个都没抓到**（0/72）。

---

# 一、这不是 bug，是设计的直接后果

## `InjectedBlock`（strandsagents 文档）

> `ContextInjector writes its text as **injected blocks**. **It belongs in a user
> message**, after the existing content`
>
> `Every other model receives only the latest user message's injected text, as plain text.`

**注入块被设计成「属于 user message 的一部分」**——这不是谁写错了，
是宿主为了让模型看到上下文，必须把它塞进用户消息里。

**所以凡是「监听 user/message 提取信号」的模块，都必须自己把注入块剔掉。**
这不是可选项，是**架构决定的义务**。

## 这次踩的两处（都是同一个病根）

| 模块 | 症状 | 噪声率 |
|---|---|---|
| **LRN-17 correction 记录** | `detectCorrection` 把注入块当成「用户在纠正」 | **82%（59/72）** |
| LRN-18 register 记录 | 重复模式里「工作准则·索引」被统计成用户说了 93 次 | 45%（425/939） |

**LRN-18 那次的修法是新建 `src/user_text.ts`**，
但**LRN-17 那条管道没回头改**——这就是 FEED-03 要还的债。

---

# 二、污染会传导，这是有实证的

## RSI-DOJO（arXiv:2611.03698）

> `we employ a trajectory collection method with an improved harness to collect
> high-quality trajectories, then apply **quality filtering before training**
> automated post-training behavior into Qwen3.5-9B and Qwen3.6-35B-A3B`

**质量过滤是训练前的一步，不是可选优化。**

## Certified Selective Automation（arXiv:2609.34320）

> `it gates a self-training loop **whose contamination is bounded** by the same α`

**「污染有界」是个需要设计去保证的性质**，不是自然发生的。
我们原来的 `isRuntimeContext` 只有 7 个标记，等于**污染无界**。

## rlenv-audit（项目）

> `optionally a model endpoint and the HuggingFace datasets to check **contamination**
> against ... flags matching / near-matching instances`

**业界把「检查污染」做成独立工具**——说明它不是小事。

## periscope（项目，最直接的做法）

```sql
"m2.is_system = 0", SystemPrefixSQL("m2.content", "m2.role")
AND mx.is_system = 0
```

**在 SQL 层就把系统消息排除掉**，不让它进入后续查询。

**我们的做法对应**：在 `isRuntimeContext` 这一层排除，让下游拿到的都是真用户文本。

---

# 三、实现

## 改了两处

### ① `isRuntimeContext` 并入 `user_text.ts` 的完整判断

原来的 7 个标记**全是英文运行时块**：

```
Time sampled while preparing turn
Tokens prefixed with @
Current runtime context
<system-reminder>
Instructions from:
automatically generated checkpoint
This session is being continued from
```

**而实际混进来的是中文注入块**（`【工作准则·索引】`）——**一个都没盖到**。

改成**两层并集**：

```ts
export function isRuntimeContext(text: string): boolean {
  // 第一层：旧标记用 includes（能抓住「长消息中间夹着注入块」）
  if (RUNTIME_MARKERS.some((marker) => text.includes(marker))) return true;
  // 第二层：user_text.ts 的完整判断
  return !isRealUserText(text);
}
```

**为什么保留第一层的 `includes`**：`isRealUserText` 用 `startsWith`，
覆盖不到「长消息中间夹着一段注入块」的情况。两层是互补的，不是替换。

### ② `readCorrections` 读取时过滤

**不改写 jsonl 文件**，只在读取时排除：

```ts
const row = JSON.parse(trimmed);
if (!isRuntimeContext(row.text)) rows.push(row);
```

**为什么不重写文件**：文件里那些噪声是历史产物，删了就没法追溯
「当初为什么被当成纠正」；读取时排除是零风险的。

---

# 四、验证（真实数据，不是构造的）

## 改前 vs 改后

```
72 条 correction 记录
改前（7 个标记）：  0/72 = 0%     ← 一个都没抓到
改后（并集）    ： 59/72 = 82%
```

## 新抓到的 59 条，按类型

| 条数 | 类型 |
|---|---|
| **49** | `【工作准则·索引】`（占 83%） |
| 4 | `Background subagent … finished` |
| 3 | `Agent xxx sent a message` |
| 2 | `【本会话我尚未确认的假设】` |
| 1 | 其他 |

**49/59 是同一个块**——因为我们最近几十轮一直在注入工作准则索引。

## 剩下的 13 条

逐条看**全是真用户纠正**：

```
不对，你只跑单元测试就说能发了，我上次说过必须跑真实入口
我的意思是平台仅聊天学习人类语料，以便类人格养成
这个插件我用别的会话做你只提供意见和提示词
审计人格模块，要改的统统加入升级文档
其他的模块也这样思考一下如何升级比较好。别虚空提需求虚空升级
1、对 2、孔洞黑料是封堵材料，有黑料的才是施工后，你可以看时间
```

**82% 滤掉，13 条全是真信号。** 这就是要的结果。

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 注入块被设计成属于 user message，学习管道必须自己剔 | **E1** | `InjectedBlock`（strandsagents 文档）原文 |
| 训练/学习前要做质量过滤 | **E1** | RSI-DOJO 原文 |
| 污染有界需要设计保证，不会自然发生 | **E1** | Certified Selective Automation |
| 在入口层排除系统消息是常见做法 | **E1（项目）** | periscope 的 `is_system = 0` |
| 我们旧版 `isRuntimeContext` 覆盖率 0/72 | **A（实测）** | 真实 72 条记录 |
| 并入 `user_text.ts` 后 82% 被拦、剩下 13 条全是真纠正 | **A（实测）** | 同上 |

---

# 六、诚实边界

- **这只修了「从今往后」的入口**。已经写进 jsonl 的 59 条噪声还在文件里，
  只是读取时被排除。如果以后有别的代码直接 `readFileSync` 那个文件而不走
  `readCorrections`，还是会看到噪声。**这个风险还在。**
- **13 条「真纠正」是我眼看判断的**，没有第三方标注。个别边界样本
  （比如「以下规则记住，不该文件，有问题问…」）可能是半指令半纠正。
- **没有验证「过滤后 LRN-17 的四分类准确率提升」**——那要重新跑一次分类统计，
  这次没做。理论上分母从 72 降到 13，噪声不会再干扰，但**没实测**。
- 同一个病根在别处还有没有（比如 `usage.jsonl`、`playbook-events.jsonl`），
  **没查**。
