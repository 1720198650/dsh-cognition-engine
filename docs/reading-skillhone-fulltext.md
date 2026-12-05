# SkillHone 全文精读（EMNLP 2026 Industry，腾讯）

> PDF 全文已提取（11 页 / 40,766 字符），本机原无 PDF 解析能力，用 DSH 自带 Python 建独立 venv
> 装 `pypdf 7.1.1` 解决（`<workspace>\_tools\pdfenv`，不污染插件零依赖）。
> 这是 14 个链接里**跟我们最贴**的一篇，也是唯一给了「记录决策历史值多少分」实测数字的。

---

## 一、它解决的问题，几乎就是我们现在的状态

原文（P2）：

> A later agent may inherit the latest skill, **but not the structured history** explaining
> which diagnosis motivated a revision, **which alternatives were rejected**, what evaluation
> evidence was observed, and why an outcome was accepted.

翻译：后来者只继承最新技能快照，不知道**哪个诊断促成了修订、哪些备选被否、看到什么证据、为什么被接受**。

**我们就是这样。**`playbook.history[]` 记了 `diagnosis / evidence / outcome`，
但**没有「被否掉的备选」**，也没有「为什么接受而不是别的方案」。

---

## 二、核心设计：决策记录 h_t = (q, r, e, o)

| 字段 | 含义 | 我们现在有吗 |
|---|---|---|
| `q_t` 诊断 | 为什么改 | ✅ `diagnosis` |
| `r_t` 候选修订 | 改成了什么 | ✅ 内容 diff |
| **`e_t` 脱敏证据** | 评估侧看到的证据 | ⚠️ 有 `evidence` 但我们不分「脱敏」 |
| `o_t` 结果 | **ACCEPT / REVISE / REJECT / DEFER** | ⚠️ 我们只有 accept/reject，**没有 REVISE 和 DEFER** |

原文强调一句关键的：

> The decision record is **more than a version diff**. A diff shows how files changed;
> a decision record links that change to the problem it targeted, the evidence...

**它把 `DEFER`（证据不足，暂缓）单列为一种结局**——我们现在的处理是「留在 pending」，
语义上等价但**不显式**，于是事后无法区分「还没判断」和「判断了但没结论」。

---

## 三、硬数据：去掉决策历史掉 13.4 分

**Table 2 消融（P6）**：

| 配置 | GAIA | WebWalkerQA-EN |
|---|---|---|
| SkillHone (full) | **64.6** | **66.4** |
| **w/o decision history** | **51.2** | **55.5** |
| w/o role separation | 58.2 | 61.1 |

两个差值：

- **去掉决策历史：−13.4 / −10.9 分**
- 去掉角色分离：−6.4 / −5.3 分

**主结果（Table 1，P5）**：没有预集成搜索栈，GAIA 超商业 deep-research agent **15.8 分**，
WebWalkerQA-EN 超 **3.2 分**。

---

## 四、第二个设计：角色分离 + 权限边界（这才是防作弊）

P11 的表把每个角色的权限写死：

| 角色 | 能做什么 | **不能做什么** |
|---|---|---|
| Optimization Proposer | 读脱敏报告 + 决策历史，写诊断 | **看不到探针答案和判分器** |
| Optimization Explorer | 找可复用模式 | **看不到探针答案** |
| Optimization Developer | 改技能、提修订 | **看不到未脱敏的评估资产** |
| Optimization Reviewer | 用脱敏证据审改动 | **看不到探针答案** |
| Optimization Decider | 按记录的证据接受/拒绝 | **看不到未脱敏资产** |
| Evaluation Executor | 跑探针 | **不能写技能库** |
| Evaluation Reporter | 产出脱敏报告 | **无修订决定权** |

**核心原则：改的人看不到答案，评分的人不能改东西。**

对照我们：`generateFromSource`（生成候选）和 `applyCandidate`（采纳入库）在**同一个进程、同一份代码、同一个我**里跑。
没有隔离，也没有「脱敏」这个概念。这不是偷懒，是我们从来没想过这个问题。

---

## 五、我们该改什么（带代价）

### P0：候选记录补两个字段

```
rejected: 被否掉的备选（哪怕只记一句话）
deferReason: 证据不足时的显式 DEFER，而不是留在 pending
```

**依据**：SkillHone 去掉决策历史掉 13.4 分，而它保住的正是这两样。

### P1：给自动采用做「最小角色分离」

不要求做成多进程，只要求**不同时看到答案和改东西**：

- 生成候选时，**不读**这条候选将来会不会被采纳的历史；
- 采纳时，**只读**候选内容和它的锚，不读「生成它的那次推理」。

现在这两步共用同一份内存状态，等于自己给自己打分。

### P2：`probes` 结果里区分三种

现在只有 `reject / pass / no-data`。SkillHone 的 `o_t` 是四值。
建议把 `no-data` 改成显式 `DEFER`，并在界面上能看出来「这条是证据不足，不是通过」。

---

## 六、一句话

**这篇给了「记录决策历史」一个可引用的价格：13.4 分。**
而我们现在的 `history[]` 只记了结论、不记备选，等于买了 13.4 分里的零头。
补这两个字段是这次 12 篇里最划算的工程改动。
