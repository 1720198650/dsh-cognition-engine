# 模块级升级清单（从现有模块出发找机会）

> 用户要求：按「每条必须有论文/项目支撑」的标准，重新审视现有模块还有什么能升级。
> 与前几份的区别：前几份是「从论文提取改点」，这份是「从模块现状找缺口，再配支撑」。

---

## 一、总览：10 个模块有升级空间

| 模块 | 现状 | 升级方向 | 支撑 | 成本 |
|---|---|---|---|---|
| **retrieval** | BM25 语义相似 | **按下游效用排序** | MeClear | 半天 |
| **injection_log** | 记注入了哪些准则 | **归因：哪条影响了哪个回答** | AttriMem / MemAudit | 1~2 天 |
| **memory** | 只增不减 | **风险感知清理**（找负效用的） | MeClear | 1 天 |
| **probes** | 单条件 | **NOP + 固定回归集** | Skill2Env / transfer#10 | 半天 |
| **cpe** | 全量跑 | **Lite 子集 + 分轨** | TCSExam（ρ=0.93） | 1 天 |
| **wiki** | 整节重写 | **section 级 + Change Log** | Linger | 1 天 |
| **source_library** | 提炼摘要 | **逐字引用优先 + parked** | Anthropic / Foresight | 半天 |
| **reflection** | 三段式辩证 | **产物必须绑外部证据** | SCL / Huang 2024 | 半天 |
| **brief** | 确定性选材 | **加任务原话 + 完成判据** | You don't need long context | 半天（**有阻塞**） |
| **playbook** | 扁平准则列表 | **加元准则层** | Meta^n | 1 天 |

---

## 二、最该升级的三个（改变了根本假设）

### MOD-01：retrieval 从「语义相似」改成「下游效用」

**MeClear（arXiv:2609.09115）原文**：

> Conventional retrieval mechanisms **optimize semantic compatibility rather than downstream utility**,
> frequently introducing outdated, misleading, or conflicting evidence into the active context.

**它做的是**：任务条件下的记忆清理，用**合作博弈论归因**找出「**负面下游效用**」的记忆。

**我们现在**：BM25 纯语义相似 + 激活度衰减，**从不知道一条记忆过去有没有帮上忙**。

**升级后**：检索分数 × 历史效用

```
score = bm25 × conf × (0.5 + 0.5 × hitRate)
                    ↑
        hitRate = 这条记忆被注入后，用户确认/纠正的比率
```

**两个来源叠加**：MeClear（理论）+ research-transfer #3（同一个公式，成本半天）。

**这是本次审计里最根本的一条**：它不是说我们检索慢，是说**我们优化了错的指标**。

### MOD-02：injection_log 从「记账」改成「归因」

**现状**：`cognition-injection.jsonl` 只记「这一轮注入了 rule-1、rule-5、fact-9」。
**不知道**：这三条里哪条真的影响了回答、哪条是凑数的。

**支撑**：
- **AttriMem（arXiv:2607.21106）**：归因引导的过程反馈用于记忆构建。它的论点是
  「启发式方法靠主观规则、RL 方法只用结果级奖励，**归因信号能提供更细的过程反馈**」；
- **MemAudit（arXiv:2605.23723）**：用**因果归因 + 结构异常检测**事后审计被污染的记忆。

**升级后**：注入快照里每条准则/记忆带一个 `attributed` 字段，
下一轮用「用户是确认还是纠正」回填，形成**逐条的因果链**：

```
rule-5 在 turn-12 注入 → turn-13 用户纠正 → rule-5.attribution = negative
```

**这是唯一能回答「这条准则到底有没有用」的机制**。我们现在的 `helpful/harmful` 是规则判断，不是归因。

### MOD-03：memory 从「只增不减」改成「风险感知清理」

**MeClear 的核心方法**：不是按时间或相似度清，而是**按任务条件下的负向效用**清。

**我们现在**：只有 `playbookMaxEntries` 限制准则条数，**记忆侧完全不清理**。
Always-On 综述已经说：持续合并会跌破无记忆基线。

**升级后**：定期找出「被注入过 ≥3 次、且每次之后用户都纠正」的记忆，降权或标 `suspect`。

---

## 三、其余七项（成本低，收益是防漏）

### MOD-04 probes：加 NOP 双条件 + 固定回归集

- **Skill2Env**：Oracle 满分 + NOP 全零；
- **transfer #10**：建 5~10 条固定回归任务当 practice probe。

我们现在的 probe 依赖「真实纠正回合」（只有 1 条），**等于没有**。固定回归集能解决样本荒。

### MOD-05 cpe：Lite 子集 + 分轨报告

**TCSExam（arXiv:2611.07962）**：20 题 Lite 与 100 题排名的 **ρ=0.93**。

我们现在 CPE 跑全量，慢。改成 20 题子集当门，全量定期跑。**并且分轨报告**——
TCSExam 自己举的反例：Astra 全面强，但定理轨 **0/60**，总分一拉平就看不出来。

### MOD-06 wiki：section 级更新 + app 写 Change Log

**Linger** 原文：
- 摘要 section：要么保留，要么**带理由重写**；
- 列表 section：**按 app 分配的 ID 逐条改**，没提到的保持原样；
- **Change Log 由 app 写，不是模型写**。

我们现在是整节重写，**重写就丢东西**。

### MOD-07 source_library：逐字引用优先 + parked

- **Anthropic**：摘要入表保真 **41/57**，逐字引用 **57/57**；
- **Foresight-over-Graph**：去掉远到近反馈 **−8.42 Hit**，去掉记忆子图 **−1.09 Hit@1**
  → 被剪掉的东西有信息价值，标 `parked` 别硬删。

### MOD-08 reflection：产物必须绑外部证据

- **SCL（2510.05107）**：propose vs verified 分层；
- **Huang 2024（2310.01798）**：无外部反馈的自省越改越差。

我们现在的三段式反思（THESIS→ANTITHESIS→SYNTHESIS）**产物可以完全没有外部依据**——
这正是 Huang 那篇警告的形态。

**升级**：反思产出的每条结论必须挂一个外部锚（引文/纠正原话/准则 id），否则标 `unverified` 不进注入。

### MOD-09 brief：加任务原话 + 完成判据

**You don't need long context**：摘要式压缩次优，保精度的是「原话 + 意图 + 完成判据」。

**阻塞**：我们的注入在 system prompt 装配阶段，**拿不到当前用户消息**（2026-11-08 查证）。
要做必须换注入时机。**先记着，不在本轮。**

### MOD-10 playbook：加元准则层

**Meta^n（arXiv:2608.24735）**：元层是「关于怎么改进的准则」。

**我们现在**：1494 行的准则本，全是"该怎么做"，**没有一条是"准则该怎么写"**。

**升级**：加 `section: 'meta'`，存「准则应满足的条件」（有边界、有引文、一句话）。
它的价值是：**新准则入库时可以拿元准则自查**，而不是等 probe。

---

## 四、这十项与现有 backlog 的关系

| 新增 | 与原 backlog 重叠 | 处理 |
|---|---|---|
| MOD-01 retrieval 效用排序 | 与 `RET-03`（bm25×hitRate）同一件事 | **合并，MOD-01 为准**（有 MeClear 加持） |
| MOD-02 injection_log 归因 | 无重叠 | **新增** |
| MOD-03 风险感知清理 | 与 `MEM-05`（记忆负反馈）同源 | **合并，MOD-03 为准** |
| MOD-04 probes | 与 `LRN-03`（NOP）重叠 | 合并 |
| MOD-05 cpe | 新增 | **新增** |
| MOD-06 wiki | 与 `RET-09`（parked）部分重叠 | 分开：wiki 结构 vs 切块 parked |
| MOD-07 source_library | 与 `RET-09` 重叠 | 合并 |
| MOD-08 reflection | 新增 | **新增** |
| MOD-09 brief | 新增，有阻塞 | **新增（阻塞）** |
| MOD-10 元准则 | 新增 | **新增** |

**净新增 5 项**：MOD-02 归因、MOD-03 清理、MOD-05 Lite 回归、MOD-08 反思绑证据、MOD-10 元准则。

---

## 五、新增项的证据与成本

| id | 事项 | 支撑 | 成本 | 判定 |
|---|---|---|---|---|
| MOD-02 | injection_log 归因（哪条影响了回答） | AttriMem 2607.21106 + MemAudit 2605.23723 | 1~2 天 | ✅ 有 |
| MOD-03 | 风险感知清理（负向效用记忆降权） | MeClear 2609.09115 | 1 天 | ✅ 有 |
| MOD-05 | CPE Lite 子集 + 分轨 | TCSExam 2611.07962（ρ=0.93） | 1 天 | ✅ 有 |
| MOD-08 | 反思产物必须绑外部证据 | SCL 2510.05107 + Huang 2310.01798 | 半天 | ✅ 有 |
| MOD-10 | 元准则层 | Meta^n 2608.24735 | 1 天 | ✅ 有 |

**五项全部有论文支撑，合计 4.5~5.5 天。**

---

## 六、一句话

**这次从模块出发查出来的最狠一条是 MeClear 那句：我们优化了错的指标。**

BM25 优化「像不像」，该优化「有没有用」。
而「有没有用」需要归因（MOD-02）——**所以 MOD-01 和 MOD-02 是同一条链的两端，应该一起做。**
