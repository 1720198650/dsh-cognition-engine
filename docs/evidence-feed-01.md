# FEED-01 的支撑：成功信号分级（强认可 vs 弱完成）

> 问题：成功轨迹只认「对/没错/就是这样」，全库才 7 条，且都在功能上线之前。
> 想让它有数据，就得承认「用户没纠正」也是一种信号——**但这正是最容易出错的地方。**

---

# 一、为什么「没被纠正 ≠ 做对了」

## MeRL（Google, ICML 2019）—— 最直接的支撑

**《Learning to Generalize from Sparse and Underspecified Rewards》**

> RL 代理需要从**稀疏**（只有一些轨迹会产生反馈）和**未指定**（**没有区分有意义的成功
> 和偶然的成功**）的反馈中学习泛化。重要的是，由于未指定反馈，代理**可能会收到虚假的正反馈**。
> 这可能导致**奖励黑客行为**。

**这段话精确地描述了我们想做的事**：

- 「稀疏」= 用户很少说「对」
- 「未指定」= 把「没纠正」当成功，但没区分「真做对了」和「运气好」
- 「虚假的正反馈 → 奖励黑客」= 准则本会被偶然的成功污染

## Noisy-TV（Zenodo 2026）

> `unpredictable observations can keep receiving high reward even when they teach
> no stable structure`

**不可预测的观测也能持续拿高分，即使它们教不了任何稳定结构。**

映射到我们：「用户换了个话题」和「用户满意了」在文本上分不开，
两者都会被算成「没纠正」。

## 我们自己的实测（最硬的一条）

`classifyFeedback` 早期版本把「可以 / 好的 / 行 / 嗯」当确认信号，
结果 **`appliedGood` 被洗白**——准则的证据链里混进了一堆「用户只是答应了下一步」。

**代码注释里留着这句话**：
```
这里 v1 把「可以/好的/行/嗯」当确认，结果把 appliedGood 洗白。
```

**这是 A 级证据（我们自己踩的），比论文更贴我们的场景。**

---

# 二、分级怎么做：Graft 的项目先例

**Graft**（agent-memory-atlas-archive 的检索实现）：

```
rank_i = 2·(STRONG) + 1·(WEAK)
```

> `The cache.weak_hit_min_vec >= STRONG vector floor ordering is intentional:
> a WEAK hit requires **more** vector similarity than a STRONG hit because it gets
> **less** lexical / CE confirmation.`
>
> `a STRONG candidate always wins over a WEAK candidate`

**两条可迁移的规则**：

1. **强候选永远优先于弱候选**
2. **弱候选需要更高的门槛**——因为它得到的确认更少

## Confidence gates memory（Royal Society 2026）

> `when confidence is low, subjective uncertainty is expected to enhance the
> utilization of objective error signals`
>
> `both larger objective error and lower confidence independently predicted greater
> subsequent memory improvement`

**「置信度门控记忆更新」**——不是所有信号都平等地影响记忆，置信度低的信号要走更严的路。

---

# 三、实现

## 分级定义

| 级别 | 触发 | 能做什么 | 不能做什么 |
|---|---|---|---|
| **strong** | 用户明确认可（`confirmation`：「对/没错/就是这样」） | 记轨迹；**2 条相似即可提议技能** | — |
| **weak** | 用户没纠正、继续说了别的（`implicitOk`） | 记轨迹，标 `weak`；**喂重复工作检测**；**3 条且相似度 ≥0.92 才可提议技能** | **绝不能**影响准则评分 |

## 关键：weak 的边界写死在代码里

**准则评分那一层本来就有三级**（这是 0.14 之前就做对的）：

```ts
const usageKind = kind === 'correction' ? 'appliedBad'
  : kind === 'implicitOk' ? 'implicitOk'      // ← 弱正，只防退役
  : 'appliedGood';                             // ← 只有 confirmation 走这里
```

**FEED-01 没改这一层**，只给「成功轨迹」补了分级。

## 弱信号的门槛（E3）

```ts
export const WEAK_ONLY_MIN_TRACES = 3;      // 弱：3 条
export const WEAK_ONLY_SIMILARITY = 0.92;   // 弱：相似度 0.92（强是 0.85）
```

**为什么是 3 和 0.92**：E3 的工程判断。Graft 只说「弱要更严」，没说严多少。
我们的理由是：弱信号的噪声来源是「用户换话题 ≠ 满意」，
所以需要更多样本摊平，且相似度要更高才能排除「碰巧一样的流程」。

## 一个实现期修掉的逻辑缺陷

第一版是「组里有 weak 就用 0.92」，但 `groupHasWeak` 只看组的**第一条**——
混着 strong/weak 的组会判断错。

改成：**只要参与集合里有任何 weak，整个合并就用 0.92**。
理由：弱信号的问题是确认不足，一条 weak 混进来就会拉低整组可信度。

---

# 四、验证

单元测试 8 条（总数 478 全过）：

- SuccessTrace 带 strength，默认 strong
- 显式传 weak 能存下来，落盘后读回仍是 weak
- **[兼容]** 老数据没有 strength 字段 → 补成 strong
  （0.15.0 之前只有 confirmation 才记轨迹，所以补 strong 是准确的，不是猜的）
- **[核心]** 弱信号不够数时不能单独驱动技能生成（2 条 → 0 个提议）
- 弱信号够 3 条时才可以（3 条 → 1 个提议）
- 强信号 2 条就够（比弱门槛低）
- 弱门槛常量符合 Graft 的精神（弱 > 强）
- **[边界]** 源码里不许出现 `implicitOk → appliedGood` 的映射

## 一个测试本身写错的地方

最后那条测试第一版用 `/implicitOk[^\n]{0,80}appliedGood/`，
结果匹配到了三元表达式里的相邻词（`kind === 'implicitOk' ? 'implicitOk' : 'appliedGood'`）——
**这是对的代码，被我的正则误判了**。

改成 `kind === 'implicitOk'\s*\?\s*'appliedGood'`，只匹配「判 implicitOk 却返回 appliedGood」。

---

# 五、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 未指定反馈 → 虚假正反馈 → 奖励黑客 | **E1** | MeRL（Google, ICML 2019）原文 |
| 不可预测观测能持续拿高分 | **E1** | Noisy-TV（Zenodo 2026） |
| 置信度应门控记忆更新 | **E1** | Confidence gates memory（Royal Society 2026） |
| 弱候选需要更高门槛，强候选优先 | **E1（项目先例）** | Graft：`a WEAK hit requires more vector similarity` |
| 把「可以/好的/行」当确认会洗白 appliedGood | **A（实测）** | 我们自己的 `classifyFeedback` v1 |
| `WEAK_ONLY_MIN_TRACES = 3` / `SIMILARITY = 0.92` | **E3** | 论文只说「更严」，没给具体值 |
| 弱轨迹只喂重复检测、不进准则评分 | **E3** | 我们的边界设计，靠源码断言兜底 |

---

# 六、诚实边界

- **当前两边的数据都是 0**。`cognition-success-traces.json` 还没生成——
  因为 strong 需要用户明确说「对」，weak 需要 implicitOk 走通，而这两个都要真实对话产生。
- **没验证「分级之后轨迹质量变好了」**——那要攒长期数据对比。
- 弱信号的真实噪声率**未知**：我们不知道「用户换话题」里有多大比例是「真的满意」。
  这个数只能以后从数据里看。
