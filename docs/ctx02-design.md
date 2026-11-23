# CTX-02 设计：把「按消息定制」从 system prompt 搬到 hidden note

> 这是 M2 的最后一项，也是**这轮升级里唯一可能直接省钱的一项**。
>
> **查证结果：我们一直在为 prompt cache 失效付钱。**

---

# 一、支撑（已核实）

## Linger 官方文档原文

> The summary travels as a **hidden note on a message, never in the system prompt**,
> so a new memory **does not invalidate the prompt cache** or restart the agent.

**关键在后半句的理由**：不进 system prompt 是为了**不破坏 prompt cache**。

## 我们的成本

| | 单价（每 1M token） |
|---|---|
| cache **hit** | **$0.003** |
| cache **miss** | **$0.15** |
| **倍数** | **50×** |

**所以 cache 是否命中，不是优化项，是 50 倍的价格差。**

---

# 二、现状查证：我们确实在破坏 cache

## 代码事实

```ts
// index.ts:5800
systemPrompt.section({
  name: 'cognition-engine-memory',
  order: 900,
  text: () => renderInjectedContext().text,   // ← 每次装配都调
})
```

**而 `renderInjectedContext()` 的内容随 `lastUserText` 变**：
- `library.search(lastUserText, ...)`（1708 行）
- `topics.match(lastUserText, ...)`（1735 行）
- `memory.recall(...)`（1787 行）

**注释自己都写着**：
> 每次装配都会调用 text()，内容永远是最新的

**「永远是最新的」= 永远在变 = cache 永远失效。**

## 这不是新问题，是既成事实

**准则本进 system prompt 这件事做得比 CTX-02 早**，当时没意识到 cache 的代价。

**我现在的判断**：这笔钱一直在付，只是没人算过。

---

# 三、设计：按「变化频率」拆成两半

## 拆法

| 内容 | 变化频率 | 放哪 |
|---|---|---|
| 立场 `stanceText` | 极低频（用户改立场才变） | **system prompt** |
| 语感 `voiceText` | 低频（学新样本才变） | **system prompt** |
| **准则本 `renderedPlaybook`** | **高频**（随主题过滤） | **hidden note** |
| **资料提示 `sourceHint`** | **高频**（随消息） | **hidden note** |
| 缺口 `gapText` | 低频 | system prompt |
| 假设台账 `assumptionText` | 中频 | **hidden note** |

## 为什么准则本也要搬

**因为开了主题过滤（`injectTopicScoped`）后，准则本随消息变**：
```
用户说「发版」 → 只注入发版相关准则（ctxt-00001/00002/00005）
用户说「照片」 → 只注入相片相关准则
```
**两轮的准则本不同 → system prompt 不同 → cache 失效。**

## 搬过去以后

- **system prompt 只在「立场/语感/缺口变了」时才变**——那都是低频动作
- **hidden note 每轮带最新内容**，但它在 messages 里，**不影响 cache**

## 主题隔离保住了吗

**保住了，而且更准**：
- 原来按 system prompt 装配时的 `lastUserText` 过滤
- 现在按**当前这一轮**的消息过滤（`pre-step` 里 `recordLastUser` 刚更新过）
- **时序更对**

---

# 四、风险与对策

## 风险 1：hidden note 失败就什么都没了

**如果 `pre-step` 注入逻辑出错，准则本和资料提示都不在了。**

**对策**：
- system prompt **保留一个最小兜底**（比如只放「准则本有 N 条，用 cognition_recall 查」一行）
- 这样至少模型知道有准则可查

## 风险 2：改错 pre-step 会断对话

**这个功能已经有过一次教训**（CTX-08 的 async 改造）。

**对策**：
- 注入失败一律 catch，**用原 decision**
- 条件严格：只在 `kind === 'enter'` 时动手

## 风险 3：面板的「注入来源」显示会错

`renderInjectedContext().source` 被面板用来显示「本轮注入了什么」（2283 行）。

**对策**：拆函数后，面板读新的组合结果。

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **不进 system prompt 是为了保住 prompt cache** | **E1** | Linger 官方文档原文 |
| **cache hit vs miss 是 50 倍价差** | **E1** | DeepSeek 官方定价 |
| **我们现在的实现确实每轮破坏 cache** | **实测** | 代码 + 注释原文 |
| 「立场/语感/缺口算低频、准则/资料算高频」 | **E3** | **我的判断**，没有论文说这个分类 |
| 「system prompt 留最小兜底」 | **E3** | 我的工程判断 |

**前三条是硬的，后两条是我的设计选择，如实标 E3。**

---

# 六、实现范围

| 做 | 不做 |
|---|---|
| 拆 `renderStableSection()` / `renderDynamicNote()` | 不优化内容本身 |
| systemPrompt.section 改成只读 stable | 不动面板 UI |
| pre-step 注入 dynamic note | 不做 A/B 测缓存命中率 |
| 面板「注入来源」跟着改 | — |

**成本 1 天**（比原来估的多，因为要拆函数 + 改面板 + 处理兜底）。

---

# 七、一句要说清的话

**这个改动不会让插件「更聪明」，它只是不再每轮把整段提示词重发一遍。**

**如果 cache 命中率上来，省的是真金白银；如果没上来，说明我对 cache 的理解有偏差，
到时候看实测数据再改。**

**我不打算现在就宣称「能省 50%」——那要实测。**
