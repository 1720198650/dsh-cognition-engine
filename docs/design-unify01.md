# UNIFY-01 设计：观察 / 实体 / 命题 三层

> 计划里这一项只有一句话：「统一实体 + 观察/命题二分图层」，5 天。
>
> 本文把它展开成可执行的设计。**每一处设计都标了依据；没依据的地方明说是工程判断。**

---

# 一、要解决的真问题（不是加字段）

## 问题 1：`subject` 是字符串分类，不是实体

**M9-B 实测的后果**：232 条记忆检出 221 处「冲突」，**没有一处是真的**。
根因是 `same_subject` 只判断「同分类」，不判断「同一实体」。

```
subject = '资料:审批规则'
  A: 按功能定制时可选择涉及多人的审批流
  B: 按功能分别设置审批人需要启用多审批人扩展
→ 同 subject，但不是同一件事
```

**caura 的 `contradiction_detector.py`**（项目）说得最清楚：

> `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to the
> SAME real-world entity** ... **false for two people sharing a...**`

**有实体之后**，`same_subject` 能升级成 `same_entity`，冲突检测从「同分类」变成「同对象」。

## 问题 2：观察和命题混在一起

现在 `TemporalFact` **既是观察又是命题**：

```ts
content: '电压等级查名单，不再靠水印'   // 这是命题（提炼后的结论）
```

原文在 `verbatim` 里（MEM-19），但**两者之间没有「派生」关系**——
`rawId` 只是「关联」，不是「从这段观察推出了这个命题」。

**后果**：无法回答「这条结论是从哪几条观察推出来的」，也就无法在观察被证伪时**连坐撤销命题**。

## 问题 3：断言者不明

`TemporalFact.source` 是 `user` / `agent` / `imported`——**来源类别**，不是**具体谁**。

「用户说的」和「某个 subagent 说的」都是 `agent`，**无法追责**。

---

# 二、支撑

## ① 「推迟命题形成」——最核心的一条

**Zenodo（数据表示的本质）**：

> `Data stored in an information system is neither reality itself nor a transparent
> reproduction of propositions about reality. It is a representation produced through
> processes of **observation, judgment, selection, and formalization**.`
>
> `a system can **preserve provenance-rich and context-rich representations and defer
> proposition formation until a concrete context of use becomes available**`

**两句话给了这个架构的名字**：

1. 存进去的不是现实，是**观察 + 判断 + 选择 + 形式化**的产物
2. **应该保留观察，把「命题形成」推迟到有具体使用场景时**

**这就是「观察/命题二分」的全部理由**：不是洁癖，是**别急着下结论**。

## ② 实体消解要「宁可不合并」

**Hindsight（项目）**：

> `**Entity Resolution in Agent Memory: One Person, Many Names**`
>
> `A mention has to clear a **real bar** across these signals to merge into an existing
> record. When it doesn't, Hindsight **creates a new entity rather than guessing**,
> because **a duplicate is recoverable and a bad merge is not**.`
>
> 信号权重：`Co-occurrence overlap (weight 0.3)` / `Temporal proximity (weight 0.2)` / …

**「重复可补救，错误合并不行」**——这条直接定死了我们实体消解的默认行为。

## ③ 命题必须是「可问责的断言」

**CIDOC CRM（reification 模型）**：

> `The only top-level epistemological class in CRMbase is **E13 Attribute Assignment**,
> a **reification-type model** describing the activity of **assigning only one proposition**
> via 3 properties`

**RDF reification**：把「断言」本身变成实体，才能记录「谁在什么活动中断言了什么」。

**W3C PROV for LLM Context**：

> `From provenance content to **accountable assertion**`
>
> `The third change records **who asserted** the lineage. PROV attribution ascribes an
> entity to an agent, while association can express activity responsibility`
>
> `it should be possible for asserters to **annotate any assertion with a description of
> the justification for that assertion**`

**「可问责的断言」** = 断言 + 断言者 + 理由。

## ④ 先有观察，后有实体

**Constructing Geo-Ontologies by Reification of Observation Data**：

> `We argue that ... **observables** ... **before objects are introduced**`
> `The concept space-based meta-level acts as provenance`

**「在对象被引入之前」先处理观察**——先有观察流，实体是从观察里**抽出来**的。

## ⑤ MAGE-04 的四子图分法（计划里说并入本项）

`docs/evidence-mage.md` 里 MAGE 把能力分四类：**cap / task / exp / env**。

**这是实体的分类维度**，可以直接当 `Entity.kind` 的候选值。

---

# 三、三层模型

```
① 观察（Observation）
   │  原文 + 上下文 + 时间 + 谁说的
   │  ← 已有：cognition-verbatim.jsonl（MEM-19）
   │  ← 新增：从观察里抽出「提到了哪些实体」
   ↓ 归类 / 消解
② 实体（Entity）
   │  一个现实对象的所有说法
   │  ← 新增：EntityStore
   ↓ 断言
③ 命题（Proposition）
   │  「关于实体的判断」+ 时间 + 断言者 + 依据
   │  ← 已有：TemporalFact（升级）
```

## 三层的职责边界

| 层 | 存什么 | 能不能改 | 谁写 |
|---|---|---|---|
| **观察** | 原文、上下文、时间、来源 | **只追加，不改** | 引擎自动（`seal()`） |
| **实体** | 规范名 + 别名 + 类型 | 可以合并/拆分（**留审计**） | 引擎自动 + 人确认 |
| **命题** | 判断内容 + 有效期 + 断言者 + 依据 | 可以取代（已有双时态） | 模型调工具 |

**关键**：**观察不可变，命题可取代，实体可合并**。三种可变性对应三种治理方式。

---

# 四、实体层设计

## 数据结构

```ts
export interface Entity {
  /** `ent-<slug>` */
  id: string;
  /** 规范名（人看的） */
  canonical: string;
  /** 别名（同一个东西的不同说法） */
  aliases: string[];
  /** 类型（MAGE-04 的四子图 + 我们的补充） */
  kind: 'cap' | 'task' | 'exp' | 'env' | 'person' | 'place' | 'thing' | 'unknown';
  /** 第一次出现的观察 id */
  firstSeenIn?: string;
  /** 支持这个实体的观察 id（证据） */
  observationIds: string[];
  /** 合并历史（谁跟谁合并了、为什么） */
  mergeHistory?: Array<{ from: string; to: string; at: number; reason: string }>;
  at: number;
}
```

## 关键原则：宁可不合并

**Hindsight**：`a duplicate is recoverable and a bad merge is not`

**所以默认行为是「新建实体」，不是「合并」**。

**合并需要满足全部条件**（不是任一）：

1. **名字归一化后完全相同**（去空格 / 全半角 / 大小写）
2. **或** 一个名字是另一个的别名，且**至少两条观察共现**
3. **且** 类型不冲突

**不满足就新建。** 重复的代价是「多一个实体」，错误合并的代价是「两条不同的事被当成一件」。

## 消解信号（借 Hindsight 的权重）

| 信号 | 权重 | 说明 |
|---|---|---|
| 名字归一化相同 | **1.0** | 最强，直接合并 |
| 别名表命中 | 0.8 | 已知别名 |
| **共现重叠** | 0.3 | 同一段观察里一起出现 |
| 时间接近 | 0.2 | 短期内反复出现 |
| 类型相同 | 0.1 | 弱信号 |

**门槛**：总分 ≥ 0.8 才自动合并；0.5~0.8 记「候选合并」等人确认；<0.5 新建。

## 合并要留痕

**OPS-02 已经有 `mergeHistory` 的思路**：合并是可逆的，但要能查「谁跟谁合并了、为什么」。

**依据 IETF Agent Audit Trail**：`agent keys not be authorised to tombstone their own records`
→ **合并不能静默，必须能被查出来**。

---

# 五、命题层升级

## 加三个字段

```ts
// TemporalFact 新增
/** 这条命题说的是哪个实体（UNIFY-01） */
entityId?: string;

/**
 * 谁断言的（W3C PROV：`who asserted`）。
 *
 * 跟 `source` 的区别：source 是**类别**（user/agent/imported），
 * 这个是**具体身份**（哪个 agent / 哪个人）。
 */
assertedBy?: { kind: 'user' | 'agent' | 'imported'; id?: string };

/**
 * 从哪些观察推出来的。
 *
 * 跟 `rawId` 的区别：rawId 是「关联的原文」，
 * 这个是「**依据哪几条观察得出的结论**」——一条命题可能由多条观察合成。
 */
derivedFrom?: { observationIds?: string[] };
```

## 为什么要 `derivedFrom` 而不是只用 `rawId`

MEM-19 的 `rawId` 是 1:1（一条记忆对应一段原文）。
但**一条结论常常是多条观察合成的**：

```
观察 1：「11.27 期电压都写了」
观察 2：「11.24 期有站没写电压」
观察 3：「用户说『电压等级在这个文件里』」
   ↓ 合成
命题：「电压一律查 station_kv.json，不再靠水印」
```

**没有 `derivedFrom`，就无法在观察 1 被证伪时连坐撤销这条命题。**

## 连坐撤销（本项最有价值的能力）

**规则**：命题的 `derivedFrom` 里**过半观察被删/被取代**时，命题标「依据不足」——
**不自动删，标出来**。

**依据 Zenodo 的 `defer proposition formation`**：不急着下结论，也就**不急着删结论**。

---

# 六、注入时怎么用（接 candidate.ts）

**M9-C 的 `candidate.ts` 已经写好了 RRF，但没接**。UNIFY-01 是它该接的地方。

## 三路候选变成「按实体聚合」

```
现在的注入：
  记忆段（按 RecallHit.score 排）
  资料段（按切块分排）
  准则段（按 score+recency 排）
  → 三段拼接，各排各的

UNIFY-01 之后：
  候选按 entityId 聚合
  → 同一实体的命题/观察/资料聚在一起
  → 用 RRF 融合（只看排名，不比分数）
```

## 为什么必须用 RRF（M9-C 已论述）

三路分数**不在同一尺度**：记忆是 BM25-ish、资料是切块分、准则是评分制（能到 10+）。

**DACKAR**（项目）：
> `RRF is rank-only — it does not rely on raw similarity scores, making it **robust when
> different views return scores on incompatible scales (L2 distance vs. BM25 score)**`

## 聚合的实际好处

**现在**：同一件事的记忆、资料、准则分散在三段，模型要自己拼。

**之后**：

```
【关于「桐岗变防小动物封堵」】
  记忆：32 组（前/后配对）
  资料：防火泥规格（19 块板）
  准则：标题写「主控楼防小动物封堵」
  → 一个实体下的所有信息在一起
```

**这比三段拼接有用得多**——但**前提是实体消解对了**。

---

# 七、5 天怎么拆

| 天 | 做什么 | 验收 |
|---|---|---|
| **1** | `Entity` 类型 + `EntityStore`（增删改查、按名字/别名查） | 单测：新建/查重/别名命中 |
| **2** | **实体消解**（归一化 + 别名 + 共现 + 门槛 0.8） | 单测：**宁可不合并**的边界；真实数据跑一遍看抽出多少实体 |
| **3** | `TemporalFact` 加 `entityId` / `assertedBy` / `derivedFrom`；`ingest` 自动挂实体 | 单测：旧数据无 entityId 不报错；新数据能挂上 |
| **4** | **注入按实体聚合** + 接 `candidate.ts` 的 RRF | 单测：同一实体的三路候选确实聚在一起；真实会话看注入效果 |
| **5** | 迁移脚本（238 条记忆 → 实体）+ 面板展示 | 迁移后跑全测试；**报出实体总数 / 未归类数 / 候选合并数** |

## 第 5 天必须报出来的数

- **实体总数**
- **能挂上实体的记忆占比**
- **候选合并**（0.5~0.8 分）有多少条等人确认
- **没有实体的记忆**有多少（这些是「挂不上的」，不能假装挂上了）

---

# 八、明确不做的

| 不做 | 为什么 |
|---|---|
| **跨会话自动合并同名实体** | 风险太高。同名可能是不同东西（「创业变」vs「创业路」） |
| **用 LLM 做实体消解** | 违反零依赖 + 每轮成本。而且 Hindsight 的信号加权已经够 |
| **把 `subject` 直接替换成 `entity`** | 会破坏 238 条现有数据。**先并存**，跑一段时间再考虑切 |
| **自动删除「依据不足」的命题** | 只标记，不删。`defer proposition formation` 的另一面是 **`defer proposition destruction`** |
| **实体图谱可视化** | 5 天做不完，也不解决真问题 |

---

# 九、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 存储的是观察的表示，不是现实 | **E1** | Zenodo 原文 |
| **应保留观察，推迟命题形成** | **E1** | Zenodo 原文（`defer proposition formation`） |
| 实体消解「重复可补救，错误合并不行」 | **E1（项目）** | Hindsight |
| 消解要看多个信号加权 | **E1（项目）** | Hindsight 的权重设计 |
| 命题要可问责（断言者 + 理由） | **E1** | CIDOC CRM reification + W3C PROV |
| 先有观察，后有实体 | **E1** | Geo-Ontologies by Reification |
| 三路分数不同量纲，要用 RRF | **E1** | DACKAR（M9-C 已验证） |
| MAGE 四子图可当实体类型 | **E2** | MAGE 的分法，没说这就是实体分类 |
| 门槛 0.8 / 权重数值 | **E3** | 借 Hindsight 的思路，数值是我们定的 |
| 三层可变性（观察不可变/命题可取代/实体可合并） | **E3** | 我们的设计 |

---

# 十、诚实边界（写在这里，实施时对照）

- **实体的真值未知**：238 条记忆里有多少个真实体、会抽出多少，**跑之前不知道**。
- **消解一定会出错**：名字相同的不同东西、名字不同的同一东西，纯字符串做不到。
  **所以才有「宁可不合并」**——但这意味着**实体数会偏多**，注入时同实体可能被拆成几条。
- **`derivedFrom` 靠模型填**，不是引擎自动推。模型不填就是没有——**又回到 MEM-19 那个问题**。
- **注入按实体聚合可能更差**：如果实体消解错了，聚合反而把不相关的东西凑到一起。
  **第 4 天必须做 A/B 对比**（有聚合 vs 无聚合），不能只看「看起来整齐」。
- **5 天是估的**，参照 M9-B（判据重做实际花了 2 天，原估 1 天）。
