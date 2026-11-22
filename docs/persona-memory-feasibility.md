# 统一实体框架 × 人格：可行性（2026-11-22）

> 用户问：这个框架（统一实体/记忆关联）能和人格联动吗？
> 要求：查论文和项目、回忆之前做的现象学人格模块、看可行性。
>
> **结论：能联动，有一个强量化依据，三个具体接点。但「沉积层该不该开」是另一个问题，别混在一起。**

---

## 一、先回忆：之前做的人格模块是什么状态

### 已实现的（代码里有的）

| 文件 | 行数 | 状态 |
|---|---|---|
| `src/sediment.ts` | **573 行** | **已实现，默认关闭**（`sedimentEnabled === true` 才开） |
| `src/sediment_judge.ts` | — | 已实现（规则/LLM 两种判定） |
| 三个钩子 | — | 已接线：召回阈值、注入权重、排序加权 |
| `cognition-sediment.jsonl` | — | 哈希链事件日志（防篡改） |

### 沉积层怎么设计的（`plan-sediment-v3.md`）

**四维**：`retention`（滞留）/ `caution`（谨慎）/ `openness`（开放）/ `attachment`（依恋）

**单向流，禁止回写**：

```
事实层 →（只读）→ 沉积层 →（只出参数）→ 生成层
```

**对外只出三个数字，不带任何语义文本**：

```ts
interface SedimentBias {
  strictThresholdDelta: number;  // -0.05 ~ +0.15，叠加到召回 strict 阈值
  cautionWeight: number;         // 0~1，注入里"先确认再动手"的权重
  relateBoost: number;           // 0~1，同 subject 排序加权
}
```

**输入是「张力」**：

```
similarity = textSimilarity(旧, 新)
flip       = 1.0 命中否定/反义（不/别/取消/改成/推翻）
             0.5 语气弱化（其实/更准确说）
             0.0 纯补充
tension    = similarity × flip
门槛：tension ≥ 0.45 才写事件
```

### 已暂缓的

- **PER-11 四维偏移并入包**：标「暂缓（弱支撑 + 已默认关）」
- **`packIds`（人格包）**：**代码里不存在，完全没做**

---

## 二、查到的依据

### HEART-Bench（arXiv:2605.30058）—— 人格一致性依赖记忆，差 40 个百分点

摘要原文：

> Accuracy **without memories stays near the 25% chance level**, and the **best memory-augmented configuration reaches 64.9%**.
> On a matched 150-item subset, **human annotators reach 80.8%**, compared with **64.0%** for the best model.
> Memory-content ablations show the importance of retrieving experiences that **match both the target character and the decision context**.

**三条含义**：

1. **人格一致性决策，记忆贡献 40pp（25→64.9）**——不是锦上添花，是主体
2. **检索必须同时匹配「角色」和「情境」**——我们现在只匹配情境
3. **人类 80.8% vs 模型 64.0%**，还有 16.8pp 空间

### Persona drift —— 长对话会自己偏离

[Model Behavior 的 persona drift](https://behavior.engineering/failure-modes/persona-drift) 定义：

> Over a long conversation, the model gradually slides off its defined tone, role, or rules

**这正是我们那个「立场层放最前面（order 100）」要解决的问题**——
但现在的解法是「每轮重新注入一遍」，不是「有机制抵抗偏移」。

### Zep（arXiv:2501.13956）—— 统一实体已被证明

> **DMR 94.8% vs MemGPT 93.4%**；LongMemEval **准确率最多 +18.5%、延迟降 90%**
> **temporally-aware knowledge graph**，整合对话数据与业务数据、**保持历史关系**

---

## 三、三个具体接点（不是空谈）

### 接点 1：links 让「张力判定」更准（**最实在，成本最低**）

**现在**沉积层怎么找"冲突对手"：

```ts
// 靠 similarLive：同 subject + 相似度 ≥ 阈值
const hits = similarLive(content, subject, 0.55);
```

**问题**：同 subject 里可能有 5 条相似的，不知道哪条才是"它的前身"。

**有了 MEM-15 的 links 之后**：

```ts
// 优先用 links 里的 kind:'supersedes' 找前身——那是确定的关系
// 没有 supersedes 链才退回 similarLive
```

**收益**：张力判定从「猜哪条是前身」变成「知道哪条是前身」。

**这正是 Zep 那句 "maintaining historical relationships" 的用处。**

### 接点 2：统一实体后，`biasFor(packId)` 能覆盖准则/语感/立场

**现在**：

```ts
biasFor(subject: string): SedimentBias   // subject 是记忆的文本键
```

**问题**：准则、语感、立场**没有 subject**，拿不到 bias。

**统一实体后**：

```ts
biasFor(ref: EntityRef): SedimentBias   // 任何 kind 都能查
```

**收益**：**四维偏移不再只影响记忆召回，还能影响准则注入权重、语感强度、立场排序。**

这才是"人格影响行为"的完整链路。

### 接点 3：`packIds` 挂在 entity 的 meta 上

**现在**：准则、语感、立场各有各的文件格式，人格包无法统一挂。

**统一实体后**：

```ts
{
  kind: 'rule' | 'fact' | 'task',
  meta: { packIds: ['变电站', '技术沟通'] }   // ← 人格包归属
}
```

**收益**：**「项目包挂准则、场合包挂语感、立场留全局」这条规则变成同一套机制。**

---

## 四、但有个前提问题必须分开谈

**沉积层默认关闭，且标着「弱支撑」。这是两个独立的问题：**

| 问题 | 答案 |
|---|---|
| **「人格影响检索」这件事有支撑吗？** | ✅ **有强支撑**：HEART-Bench 差 40pp |
| **「四维（retention/caution/openness/attachment）+ 张力公式」有支撑吗？** | ⚠️ **弱**：这是我们自己的研究，外部没有直接验证 |

**所以可以走一条不依赖四维的路**：

```
短期：人格包（packIds）→ 影响检索偏向      ← 有 HEART-Bench 支撑
中期：links → 接沉积层的张力判定            ← 有 Zep 支撑
长期：四维偏移 → 要不要开，单独评估         ← 弱支撑，先别开
```

**不要因为「四维没有外部支撑」就把整个「人格与记忆联动」判死。**

---

## 五、可行性结论

| 联动 | 可行性 | 依赖 | 成本 |
|---|---|---|---|
| links 接张力判定 | ✅ **高**（改一个函数） | MEM-15 | 0.5 天 |
| `biasFor` 扩到所有 kind | ✅ 中（改接口） | UNIFY-01 | 含在 UNIFY-01 里 |
| `packIds` 挂 meta | ✅ 中（新增字段） | UNIFY-01 | 含在 UNIFY-01 里 |
| **人格包影响检索**（不靠四维） | ✅ **高** | 无（可先做） | 2 天 |

**新增计划项**：

| id | 事项 | 依赖 | 成本 |
|---|---|---|---|
| **PER-12** | **人格包 → 检索偏向**：`packIds` 命中的记忆/准则加权，不依赖四维 | 无（与 UNIFY-01 解耦） | 2 天 |
| **PER-13** | **links 接沉积层张力判定** | MEM-15 | 0.5 天 |

---

## 六、一句话

**能联动，而且 HEART-Bench 那个 25%→64.9% 说明：人格一致性本来就得靠记忆撑，两者分开才是错的。**

**但要分清两件事：**
- **「人格影响检索」——强支撑，该做**
- **「四维偏移」——弱支撑，先别开**

**我建议先做 PER-12（不依赖四维、有 HEART-Bench 撑），等统一实体落地后再把 biasFor 扩到所有 kind。**
