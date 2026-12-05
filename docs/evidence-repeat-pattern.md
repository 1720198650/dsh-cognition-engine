# LRN-18 的支撑：重复工作模式检测

> 用户要求：做 LRN-18，记得查项目、论文支撑。
> 查下来找到 **1 篇论文 + 4 个项目/专利**，其中「3」这个门槛有四个独立来源。
> 而且实测撞到一个 **两次踩同一个坑** 的问题：user/message 事件里的噪声。

---

# 一、论文依据：Deep Personalization（Coco）

## 四类隐式信号（原文）

> a separate Observer Agent that monitors desktop activity, maintains compact
> long-term user modeling context, and **learns when assistance is desirable from
> implicit signals** such as **engagement, dismissal, explicit requests, and
> repeated work patterns**.

| 信号 | 含义 | 对应动作 |
|---|---|---|
| engagement | 用户用了/继续了 | 这类帮忙有用 |
| dismissal | 用户没理/关掉 | 这类别再说 |
| explicit requests | 用户直接要 | 强化 |
| **repeated work patterns** | **反复做同一件事** | **该自动化** |

## 数字

> On OSWorld-Persona, deep personalization improves macro F1 across three model
> backbones from **0.12-0.19 under direct prompting** to **0.35-0.48 after adaptation**,
> **a 2.4-3.0x relative gain**.
> In a week-long user study, Coco improves its macro-averaged F1 from **0.199 to 0.515**.

**含义**：判断「何时该出手」靠规则猜只有 0.12-0.19，靠学能到 0.35-0.48。

---

# 二、「3 次」这个门槛不是拍脑袋——四个独立来源

| 来源 | 判据 |
|---|---|
| **AceClaw Issue #15 `PatternDetector`** | `Threshold: same 3+ tool sequence appears 3+ times → emit PatternInsight`<br>`Detects repeated 3+ tool sequences within a session` / `Cross-session pattern frequency accumulation` |
| **memorylane `discover-patterns`** | `For each candidate with 3+ occurrences` |
| **专利 JP5928165B2**（頻出系列パターンマイニング） | パターンのサイズ **3**、頻度閾値 **δ=3**<br>`出現頻度が閾値δ＝３以上の系列パターンとしてＡ→Ｅ→Ｉ...` |
| **ServiceNow 流程挖掘** | `Finds simple patterns such has repetitions, extreme durations, or extra steps`<br>`can be specified further such as number of repetitions` |

**AceClaw 的设计跟我们的几乎一模一样**（3+ 序列出现 3+ 次 → 输出洞察，跨会话累积）。
这是「不是我们瞎想」的最强证据。

## 「只记录不执行」也有项目先例

**pi-session-pattern-miner**（npm 包 `@henryqw/pi-session-recall`）：

> `Mine repeated work, corrections, and manual procedures from past sessions,
> then **identify** the smallest deterministic script or reusable skill that would
> prevent repeating them`

**是「找出来给人看」，不是自动执行。** 跟我们一致。

---

# 三、实测撞到的坑：user/message 里有 45% 不是用户说的话

## 这个坑我踩了两次

### 第一次：LRN-17 的纠正分类

58 条 correction 记录里 **46 条是噪声**（注入段、subagent 通知）。
导致第一版四分类 **92% 落进「分不清」**。

### 第二次：LRN-18 的重复模式

939 条 register 消息，第一次跑检出 10 个「重复模式」：

| 排名 | 检出 | 真相 |
|---|---|---|
| 1 | 「工作 + 索引 + 文用 + 这里」**93 次** | **我自己注入的【工作准则·索引】块** |
| 2 | `and + background + finished + subagent` **32 次** | subagent 完成通知 |
| 3 | `_work + dshgz + path + sheet_00` **31 次** | `<path>` 附件 |
| 4 | `above + assistant + changed + model` **19 次** | `[model changed: ...]` 通知 |
| 5 | **「记得 + 继续 + 论文 + 目支」12 次** | ✅ **真的** |

**病根**：`register` / `corrections` / `injection` 都监听 `user/message` 事件，
但 `user/message` 不只承载用户打字——宿主注入的上下文块、subagent 通知、
模型切换提示、附件路径，全走同一个事件。

## 修法：抽一个共用的过滤层

新建 `src/user_text.ts`，`isRealUserText()` 判断「这真的是用户说的话吗」。

**标记不是猜的，是从真实数据里捞出来的**：

```
【工作准则·索引】 / 【本会话我尚未确认的假设】 / 【主题附注 / 【资料库相关结论 / 【上次同类情形】
Background subagent ... / Agent <id> sent a message / The user changed the approval policy
[model changed: ... / [SCHEDULE REMINDER ... / [dsh-xxxx] / <goal_round>
Time sampled while preparing turn / Tokens prefixed with @
<path>... / 纯路径
```

**修完效果**：滤掉 **425/939 = 45%**，检出从 10 个降到 2 个，**两个都是真用户消息**。

## 修的过程里又踩了三个小坑

1. **`<path>` 没有闭合标签**：`excerpt` 被截断到 40 字，
   `<path><workspace>\工作目录\...\微` 根本没有 `</path>`。
   要求成对闭合的正则**一条都匹配不上**，路径全漏进来。
   → 改成「以 `<path>` 开头就拦」。
2. **`Agent \w+ sent a message` 匹配不上带连字符的 id**（`rev1118-a2`）。
   → 改成 `[\w-]+`。
3. **纯路径没被拦**：`<workspace>\工作目录\11.08` 这种没有 `<path>` 包裹的整条消息。
   → 加 `PURE_PATH` 判据。

## 还有一个：同一件事被分成两簇

「继续，记得论文和项目支撑」12 次 和「继续，记得查项目、论文支撑」4 次
被 `textSimilarity` 分成两簇——**分词把「目支」和「项目」切成了不同的原子词**，
相似度过不了 0.82。

但显然是一件事。**合并成 16 次才有说服力，分成两条反而像噪音。**

**修法**：加第二层——两簇的共同关键词**交集 ≥ 2** 就合并。
为什么是 2 不是 1：只重叠 1 个词太容易误合（比如所有任务都有「文档」这个词）。

---

# 四、最终实测结果

```
总记录 939 / 噪声跳过 425（45%）/ 参与分析 348 条
门槛 3 次
检出 2 个模式：

  [16 次 / 4 天] 「记得 + 继续 + 论文 + 目支」
      · 继续，记得论文和项目支撑
      · 继续，记得查项目、论文支撑
      · 继续，记得查论文和项目支撑

  [5 次 / 7 天] 「acgyxjvip3 + com + https + page」
      · 把 https://www.acgyxjvip3.com/page/40 到 h
```

**第 1 条是真发现**：用户确实反复要求「查论文、项目支撑」16 次。
这是可以固化成准则的真实信号（其实用户已经在准则 ctxt-00001~00005 里这么做了，
但「查论文支撑」这条**还没进准则本**——这正是这个功能的用处）。

---

# 五、设计约束：只记录不执行

**绝不自动建技能、绝不自动改准则、绝不自动跑任何东西。**

理由：
1. Huang et al. 2024——没有外部反馈的自学越改越差
2. **重复 3 次不等于「该自动化」**：有些事每次都要人判断（比如发版）。
   机器只负责**把重复指出来**，判断「该不该自动化」留给人。

所以：
- 输出是纯信息（清单 + 理由），无副作用
- `suggestion` 字段里明写 **「这只是建议，我没有自动做任何事」**
- 测试断言「函数不修改入参」

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| repeated work patterns 是最强的主动信号之一 | **E1** | Deep Personalization，F1 0.12-0.19 → 0.35-0.48 |
| 门槛取 3 次 | **E1**（四处独立） | AceClaw / memorylane / 专利 δ=3 / ServiceNow |
| 「3+ 工具序列出现 3+ 次」这个具体设计 | **E1**（项目先例） | AceClaw PatternDetector |
| 「只记录不执行」 | **E1**（项目先例） | pi-session-pattern-miner：identify，不是执行 |
| **user/message 事件里 45% 不是用户说的话** | **A（实测 939 条）** | 这是我两次踩的同一个坑 |
| 相似度 0.82 + 关键词交集 ≥2 合并 | **E3** | 实测调出来的，没有论文依据 |
| 检测结果能反映真实重复工作 | **A（实测）** | 16 次「查论文支撑」确实是真重复 |

---

# 七、给 LRN-17 的连带价值

`src/user_text.ts` 是**共用的**。LRN-17 那边 58 条 correction 里 46 条噪声的坑，
现在可以用同一套 `isRealUserText()` 修——但**这期没改 LRN-17**（避免一次动两个模块），
留在 backlog。
