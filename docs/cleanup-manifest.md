# 清理清单：要删什么、多少、按什么顺序（2026-11-21）

> 用户要求「要删的东西也写进升级计划」。
> 判定标准只有一个：**这个模块的产物有没有改变 agent 的输出？**
> 只记录不改行为的 = 可删。

---

## 一、总账

| 类别 | 数量 |
|---|---|
| 代码 | **2,401 行**（sediment 668 + proactive 809 + register 443 + style 481） |
| 路由 | **14 条**（sediment 4 + proactive 7 + register 1 + style 2） |
| 数据文件 | **约 405 KB** |

---

## 二、分三阶段（可逆性递减）

### 阶段 1：关写入（可逆，观察一周）

| 项 | 现状 | 怎么关 |
|---|---|---|
| `sediment` | 已默认关 | ✅ 已完成 |
| `proactive` | `recordOnly: true`，只记录不发送 | 关掉调度 |
| `register` | 场合判定只记录，不改注入 | 停止写入 `cognition-register.jsonl` |
| `style` | 统计风格，无消费者 | 停止写入 `cognition-style.jsonl` |

**关完之后观察**：面板有没有报错、注入有没有变化、你的使用有没有感觉。

**为什么先关不删**：它们有路由和面板入口，直接删代码会牵连 UI 报错。**关写入是可逆的，删代码不是。**

---

### 阶段 2：删数据文件（不可逆，先备份）

| 文件 | 大小 | 判断 |
|---|---|---|
| `cognition-register.jsonl` | **173 KB** | 场合判定日志，不改变行为 |
| `cognition-style.jsonl` | **126 KB** | 风格统计，无消费者（**先把数据并入 voice 再删**） |
| `cognition-inbox.json.bak-before-clean` | **94.9 KB** | 旧备份 |
| `cognition-proactive.json` | 6.7 KB | 主动记录，从未发送 |
| `cognition-sediment.jsonl` | 4.4 KB | 沉积层，已关 |
| `cognition-persona-proposals.json` | **0 KB** | 空壳 |
| `cognition-dream.json` | 0.1 KB | 疑似空壳，删前确认 |

**合计约 405 KB。**

**不删的**：
- `cognition-injection.jsonl`（**566 KB**）—— **MOD-02 归因要用**，升级后要给它加 `attributed` 字段
- `cognition-state.json`、`cognition-playbook.json`、`cognition-persona.json` 等核心库

---

### 阶段 3：删代码（不可逆）

| 模块 | 行数 | 连带删的路由 | 前置条件 |
|---|---|---|---|
| `sediment.ts` + `sediment_judge.ts` | **668** | `/sediment/*` ×4 | 阶段 1+2 完成 |
| `proactive.ts` + `proactive_scan.ts` | **809** | `/proactive/*` ×7 | 同上 |
| `register.ts` | **443** | `/register/*` ×1 | 要么接进注入（ENG-03），要么删 |
| `style.ts` | **481** | `/style/*` ×2 | style 数据并入 voice 之后 |
| **合计** | **2,401 行** | **14 条** | |

---

## 三、待定：四个要先看内容

| 项 | 体量 | 为什么待定 |
|---|---|---|
| `shadow`（影子试运行） | 6 条路由 / 2.5 KB | 路由不少但数据很小——**要确认它到底产出了什么** |
| `gaps`（未决问题） | 1 条路由 / 0.8 KB | 0.8 KB 说明基本没用过 |
| `cognition-inbox.json` | 289 KB / 41 条 | 不小的量，可能有真东西 |
| `cognition-learning.json` | 69.8 KB | 学习候选，要看 pending/verified 比例 |

**这四个先读内容再定，不拍脑袋。**

---

## 四、删完之后的预期

| 指标 | 现在 | 删完 |
|---|---|---|
| 模块数 | 53 | **49** |
| 模块行数 | 11,600 | **9,199** |
| 路由数 | 152 | **138** |
| 状态文件数 | 33 | **26** |

**这是"一体化路线"能不能维持的第一个硬指标**（`route-decision-integrated.md` 里写的：半年内孤岛从 41 降到 20 以下）。

---

## 五、为什么删这些不叫「升级」

**它们本来就没在提供能力。**

- sediment 自造概念、已默认关
- proactive 只记录不发送
- register 判定只记录、不改注入
- style 统计不消费

**删掉它们不改变 agent 的任何输出，只减少维护面和认知负担。**

**这正是「升级 vs 维护」该分开算的原因**——我之前把这类事和"提升能力"混在一张表里，是虚空的来源。

---

## 六、执行纪律

1. **阶段 1 和 2 之间至少隔一周**（确认没影响）
2. **阶段 2 删文件前先复制到 `_archive/`**（不删源，只删工作副本）
3. **阶段 3 删代码必须同步删路由和面板入口**，否则 UI 报错
4. **每删一个模块跑一次测试**（当前 277 个）
5. **删完发版时 README 要同步**（`ctxt-00001` 第 4 步）
