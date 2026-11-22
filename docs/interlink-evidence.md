# 联动功能的论文支撑（2026-11-22）

> 用户要求：联动功能也要找论文/项目支撑。
> 同时核对：今天新验证的记忆与人格是否都进了计划。
>
> **核对结果：全部已进（补了 9 项之前漏的）。**
> **查到的三篇，其中两篇修正了我原来的设计。**

---

## 一、先补的核对

| id | 台账 | 计划 | 进度表 |
|---|---|---|---|
| CTX-10 / CTX-11 | ✓ | ✓ | ✓ |
| MEM-15 / RET-10 | ✓ | ✓ | ✓ |
| PER-12 / PER-13 / PER-14 / PER-15 | ✓ | ✓ | **补了** |
| UNIFY-01 / UNIFY-02 | ✓ | ✓ | **补了 UNIFY-02** |
| LINK-05 / LINK-06 | ✓ | ✓ | **补了** |
| LINK-07 / LINK-08 | ✓ | **补了** | **补了** |

**之前有 9 项只写在台账里，计划和进度表没同步——这是我自己没对齐，你问得对。**

---

## 二、三篇论文

### ① Agent Zero Memory（arXiv:2608.29606）—— 溯源感知，且警告「单一结构有盲点」

摘要原文：

> most memory systems **commit to a single organizing structure (a fact store, a vector index, or a knowledge graph) and inherit its blind spots**.
>
> We present Agent Zero Memory, a **provenance-aware** long-term memory system that distils a user's conversations, files, and connected sources into **three parallel memory systems**, each capturing a different facet of the same history:
> - an **episodic Memory Events timeline** that makes *when* and *what changed* first-class,
> - an **associative entity-event knowledge graph** that links people and projects across sessions,
> - a **semantic, curated, citation-locked Hierarchical Documentary Memory (HDM)** of durable facts.
>
> … **every learned item is a provenanced item** carrying …

**三条对我们直接有用**：

1. **「单一组织结构会继承其盲点」** → **这是对 UNIFY-01 的警示**（见第四节修正）
2. **「when and what changed first-class」** → 印证我们的双时态是核心不是装饰
3. **「citation-locked」+「every learned item is a provenanced item」** → **直接支撑 LINK-05**（召回自动带原文）

### ② PATH-Bench（arXiv:2608.01149）—— **修正我对 LINK-06 的设想**

摘要原文：

> PATH-Bench estimates directed task relationships … and constructs probe-centered sequences with
> controlled **helpful and interfering histories**, scoring … **forward transfer, backward transfer, and forgetting**.
>
> Benchmark results show that **experience utility depends jointly on how experience is represented and
> on the task's interaction structure**, that **strong transfer does not ensure retention**, and that
> **later experience can reshape gains acquired earlier in the learning path**.
>
> … we propose **Selective Experience Use (SEU)**, an agent harness that regulates how path-accumulated
> experience influences each new task, **admitting helpful items while filtering out potential interference**.

**三条结论，条条扎心**：

1. **强迁移不保证保留** —— 记住了不等于用得上
2. **后来的经验能重塑早期收益** —— 路径依赖，顺序影响效果
3. **要选择性使用** —— 全塞进去会有干扰

**这三条直接否定我原来写的「任务完成自动沉淀记忆」的简单做法。**

### ③ WikiTrace —— 证据链记忆防止错误传播

（来源：[CASRAI 报道](https://casrai.org/news/evidence-linked-memory-llm-agents-degradation-preprint-2026)）

核心主张：**把 agent 记忆链接到证据，防止错误在记忆中传播**。

**支撑 LINK-05**：记忆不只要存"结论"，还要能回到证据——
否则一条错结论会在后续推理里被反复引用、越传越硬。

---

## 三、逐项对应

| 联动项 | 支撑 | 具体结论 |
|---|---|---|
| **LINK-05** 召回自动带 anchor 原文 | Agent Zero Memory + WikiTrace | `citation-locked`、`every learned item is a provenanced item`、证据链防错误传播 |
| **LINK-06** 任务↔记忆互连 | **PATH-Bench（修正版）** | 要**选择性使用**，不是无条件沉淀 |
| **LINK-07** 语感用立场过滤 | ReverieMem（前一轮查的） | personality layer 内部要一致，否则 Stylistic Monotony |
| **LINK-08** 三路径合并 | 无直接论文 | **这是工程判断（E3），不是有实证的升级** |

**LINK-08 我要如实标**：它是"减少三条重复路径"的维护性改动，
没有论文说"统一管道能提升效果"。**标 E3，不冒充实证。**

---

## 四、两处设计修正（查论文查出来的）

### 修正 1：LINK-06 加「选择性使用」

**我原来写的**：

```
任务完成 → 自动把「做了什么 + 遇到什么」写成记忆
```

**PATH-Bench 说这样不行**：`strong transfer does not ensure retention`，
而且 `later experience can reshape gains acquired earlier`。

**改成**：

```
任务完成 → 提炼候选记忆（不直接写）
         → 过滤：与已有记忆高度重复的不写、与本任务结论冲突的不写
         → 只写「新增的、可复用的」那部分
任务创建 → 检索同类历史任务记忆时，按 SEU 原则只取 helpful 的
```

**成本从 1 天涨到 1.5 天**（多了过滤逻辑）。

### 修正 2：UNIFY-01 要保留多种索引结构

**Agent Zero Memory 那句话**：`single organizing structure … inherit its blind spots`。

**我原来想的是「统一实体骨架 + 分开检索通道」——这部分没错。**

**但要补一句**：**统一的是实体字段，不是索引方式**。

```
统一：{ id, kind, content, subject, 双时态, anchor, links, meta }
不统一：索引
  - 记忆 → BM25 倒排（现在）
  - 关联 → 邻接表（MEM-15）
  - 时序 → 按 validFrom 排序（historical 查询）
```

**三种索引并存，按查询类型选，而不是全塞进一个 BM25。**

**这也解释了为什么 Agent Zero Memory 要三个平行系统**：
不是它不想统一，是**不同查询要不同索引**。

---

## 五、一句话

**LINK-05 有强支撑（citation-locked、provenanced item），可以直接做。**

**LINK-06 被 PATH-Bench 修正了——不能无条件沉淀，要选择性使用，成本从 1 天涨到 1.5 天。**

**LINK-08 没有论文支撑，我标 E3 工程判断，不冒充。**

**UNIFY-01 补一条：统一实体字段，但保留 BM25 / 邻接表 / 时序三种索引。**
