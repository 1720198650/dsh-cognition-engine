# M9-B 的支撑：什么才算「真冲突」

> 2026-11-28 实测：232 条记忆检出 **221 处「冲突」**，其中「反思:发布流程」占 **205 处（93%）**。
> 逐条看，**没有一处是真冲突**——全是「同主题的两条不同规定」。
>
> 用户原话：
> > 「这些东西有很多是你学来的应该你自己判断，我又不懂，还有很多空的不知道为什么记进来了。」

---

# 一、最直接的一条：`same_subject` 不等于「同一件事」

## caura `contradiction_detector.py`（项目）

> `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to the
> SAME real-world entity** (exact name / known alias / role+name in context / unambiguously
> resolved pronoun). **false for two people sharing a...**`

**「同主语」必须是「同一个现实世界实体」，不是「同一个字符串分类」。**

**我们的病根就在这里**：

```ts
// 旧判据
for (const [subject, ids] of this.bySubject) {     // ← subject 是字符串分类
  for (...两两比对...) {
    if (textSimilarity(left, right) < 0.2) continue;  // ← 门槛 0.2
    out.push({ subject, leftId, rightId });           // ← 判为冲突
  }
}
```

`subject` 是 `资料:审批规则` 这种**分类标签**，不是实体。所以「同 subject」只能说明
「都跟审批规则有关」，**不能说「在说同一件事」**。

---

# 二、判据要有层次：先精确，后模糊

## SKG-Eval（arXiv:2605.16650）

> `The contradiction engine therefore evaluates inconsistencies through **progressively
> weaker regimes**: (i) **explicit polarity contradictions**, (ii) **directional semantic
> contradictions**, (iii) **structural exclusivity conflicts**, and (iv) **residual semantic
> divergence**.`
>
> `**High-precision symbolic conflicts, such as explicit negation and antonymic reversal,
> are evaluated first.**`

**四层从强到弱**，而且**先做高精度的符号冲突**。

这正是新判据的结构：**先排除 → 再自动裁决 → 最后才用语义信号**。

## 矛盾检测实证：哪类可靠、哪类不可靠

> `four different types of contradictions are covered in the contradiction examples:
> negation, antonyms, numerical, and structural`
>
> `the best results are obtained with **negation contradiction (F1m = 98%)**,
> whereas **structural contradictions obtain the lowest results (F1m = 69%)**`

| 类型 | F1 | 对我们的意义 |
|---|---|---|
| **否定** | **98%** | 最可靠，优先用 |
| 反义 | 高 | 可靠 |
| 数值 | 高 | 可靠 |
| **结构性**（同主题） | **69%** | **最不可靠——我们原来用的就是这个** |

**这解释了为什么旧判据错得那么离谱**：它只用了最不可靠的那一类。

---

# 三、自动裁决要有优先级关系

## 规则式冲突优先级（arXiv:2508.07742）

> `we present a rule-based approach to specifying a **priority relation between conflicting
> facts**, in order to adopt optimal **repair-based inconsistency-tolerant semantics**`

**「在冲突事实之间指定优先级」**——不是所有冲突都要人来定。
来源权威不同（用户亲口 > 代理自报 > 外部导入）时，**引擎应该自己裁决**。

---

# 四、新判据（三级 + 四条信号）

```
① 桶 / 反思:* / 漫游:*        → 不参与（思考记录不是「当前真值」）
② 相似度 < 0.35               → 不是冲突
③ 来源权威不同                 → 自动裁决（不问人）
④ 命中信号                     → 才问人
   4.1 否定对（纯义务 vs 纯禁止）      F1=98%，最可靠
   4.2 数值对（同单位不同值）
   4.3 方向对（保留/改成不同对象）      最弱，要求相似度 ≥0.6
   4.4 极高相似度（≥0.75）             同实体的不同取值
⑤ 其余                         → 不是冲突
```

## 关键实测数据（真实 238 条记忆）

**相似度分布**（534 对同主题）：

```
≥0.9:   0 对
≥0.8:   0 对
≥0.7:   1 对    ← 只有这一对像冲突
≥0.6:   1 对
≥0.5:  21 对    ← 全是「反思:发布流程」的结构化记录
≥0.4:  82 对
≥0.3: 171 对
≥0.2: 271 对    ← 旧判据全部命中
```

**真冲突 vs 假阳性的相似度分离**（构造样本验证）：

| 场景 | 相似度 |
|---|---|
| 发布窗口周三 vs 周五（**真**冲突） | **0.833** |
| 部署区域上海 vs 北京（**真**冲突） | **0.800** |
| 110kV vs 220kV（**真**冲突） | **0.800** |
| 防夹装置 vs 排查顺序（**假**阳性） | **0.200** |

**分离得极其干净**——4 倍差距。旧判据的 0.2 门槛正好卡在假阳性那一侧。

## 结果

```
记忆总数: 238
需要人裁决: 1 处
原来: 221 处
降幅: 99.5%
```

剩下那 1 处还是 `direction` 信号判出来的：
```
A: 【用户命名规则】标题不要写「排查及处理」叠词，直接写「故障处理」
B: 2026.11.20 期成品待改：①「…故障排查处理」→「…故障处理」
```
**严格说这两条是同一件事的规则和待改项，也不算冲突。**
但它已经比 221 处好太多，而且**引擎没法从文本判断「这是规则 vs 这是待改项」**——
这个限制写进诚实边界。

---

# 五、实现期踩的两个坑

## 坑 1：否定对判太宽

第一版：**一侧有「必须」、另一侧有「不能」就算否定对**。

结果把这两条判成冲突：
```
A: 防夹等安全装置异常时**必须**停用或封控，**不能**为维持运行而短接或屏蔽
B: 排查电动门故障应先保障安全…**不能**直接更换电机
```

**A 的「不能」修饰「短接」，B 的「不能」修饰「换电机」——说的不是同一件事。**

修成「**纯**义务 vs **纯**禁止」：
- A 有必须 + 有不能 → 混合，两边都不算
- B 只有不能 → 纯禁止
- → 不匹配 ✅

## 坑 2：「要」吞掉了「不要」

改完「纯」之后，真的否定冲突（`必须停用` vs `不要停用`）反而识别不出来了。

**根因**：`OBLIGATION` 里有裸「要」，而 B 句「**不要**停用」里的「要」被它匹配到，
于是 B 既是义务又是禁止，`isPureProhibition` 返回 false。

**修**：把裸「要」从 `OBLIGATION` 移除，只留「必须/应当/应该/需要/务必/一定要」。

**代价**：「标题要写故障处理」这类纯口语义务识别不到。**可接受——宁可漏，不可误判。**

**同一个正则坑**：`PROHIBITION` 里的「别」会命中「别的/别人」，
所以加了负向前视 `别(?!的|人|处|家|个)`——**这是 LRN-17 里已经踩过的同一个坑**。

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| `same_subject` 必须是同一现实实体 | **E1** | caura `contradiction_detector.py` |
| 冲突判据要「先精确后模糊」分层 | **E1** | SKG-Eval 原文 |
| 否定矛盾 F1=98%，结构性 F1=69%（最低） | **E1** | 矛盾检测实证 |
| 冲突事实之间要有优先级关系 | **E1** | arXiv:2508.07742 |
| 我们的假阳性相似度 0.2、真冲突 0.8~0.88 | **A（实测）** | 构造样本 + 真实 238 条 |
| 221 → 1 处（降 99.5%） | **A（实测）** | 真实数据 |
| 门槛 0.35 / 0.6 / 0.75 | **E3** | 论文只说要分级，具体值按我们的数据定 |
| 「纯义务 vs 纯禁止」才判否定对 | **E3** | 踩坑后改进，论文没说这么细 |

---

# 七、诚实边界

- **剩下那 1 处其实也不是真冲突**（规则 vs 待改项）。引擎做不到从文本区分「这是规则」
  和「这是引用规则的具体条目」——需要更强的语义理解，纯正则不行。
- **`auto-resolve` 在真实数据里 0 处触发**。逻辑写在 `judgeConflict` 里（来源权威不同时
  返回 `auto-resolve`），但**没有数据走到那条路**。所以**没写单独的 `autoResolveConflicts()`
  方法**——没有数据就写，等于制造死代码（FEED-05 刚踩过的教训）。
- **`资料:*` 没有被排除**，而是留给「自动裁决」。但实测资料类同 subject 下
  来源权威都一样（都是 `imported`），所以也走不到 auto-resolve。
- **中文数字不识别**：「周三」「三个」这类不会被 `extractNumbers` 抓到。
  只能靠相似度信号兜（0.833 那例就是靠它）。
- **相似度依赖 `textSimilarity`**，它是字符/词级算法，对「换个说法说同一件事」不敏感。
  真冲突但表述差异大时可能漏判。
