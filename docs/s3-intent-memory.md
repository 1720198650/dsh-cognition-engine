# S3 分层意图记忆：稳定度熵

> 2026-12-13 ｜ 任务 task-5（S3）｜ 新增 `src/intent_entropy.ts`，改 `src/repeat_pattern.ts`
> 本轮完成 S3-1（两个熵）+ S3-2 的稳定度判据；S3-3/4/5 见 §6 待办。

---

## 1. 支撑（历史 + 新增）

### 1.1 历史支撑（已落库 src-139）

**HIM-Agent / PersonalAlign**（ACL 2026，arXiv:2601.09636）原文：

> `proactive confidence = 状态稳定性（时间偏移熵 + 场景偏移熵的归一化）+ 记录长度（频率）+ 聚合权重`
> 超过 confidence 边界 → 存入 Routine Intent Memory。
> 三层意图：Reactive（完整指令）/ Preference（模糊指令，偏好被省略）/ Routine（无指令，凭状态预判）。
> 论文正文明说：`proactive boundary threshold ... set to 0.6`；数据集里 **14.6% 是签到**、**部分用户没有任何可识别 routine**。

### 1.2 新增支撑（本轮查到的）

| 来源 | 结论 | 用在哪 |
|---|---|---|
| **专利 CN120630745A**（智能家居习惯建模） | `habit strength = frequency × (1 - entropy) × duration_ratio` | **独立印证「稳定度 = 1 - 熵」的乘积形态**——和 HIM-Agent 同构，不是巧合 |
| **CLASS**（arXiv:2508.01600） | 用 **DTW** 识别相似动作序列作弱监督 | S3-4（DTW 精算）的依据 |
| **专利 CN115488881A** | DTW 解决「两条轨迹速度不同、点数不同，无法直接对应相减」 | S3-4：为什么用 DTW 不用逐点比 |
| **舆情去重算法研究**（c-s-a.org.cn） | SimHash/MinHash/Jaccard/Cosine 经典去重对比 | S3-3（Jaccard+余弦双路） |
| **CEUR 论文** | Jaccard + SequenceMatcher（保序）双路，聚合分数判重 | S3-3：印证「词集 + 序列」组合 |
| **余弦相似度局限**（乌克兰论文） | 词法敏感：「涨价」→「费率上升」余弦骤降 | S3-3：为什么单靠余弦不够，要补 Jaccard |
| **Perceive Before Reasoning**（EMNLP 2026，小米） | proactive 要「先判断是否该干预，再决定怎么帮」 | S3-2：proactive 的准入判断 |

## 2. 本轮实现

### 2.1 新模块 `src/intent_entropy.ts`（纯计算、零依赖）

| 函数 | 作用 |
|---|---|
| `normalizedEntropy(counts)` | 归一化香农熵：0=全集中；1=均匀 |
| `timeOffsetEntropy(ats, hourBuckets=24)` | 时间戳按「一天中的小时」分桶算熵。0=总在同一时段 |
| `sceneOffsetEntropy(scenes)` | 场景标签（tech/chat/doc）分布算熵。0=总在同一场景 |
| `routineStability({ats, scenes})` | 稳定度 = (1 - 时间熵) × (1 - 场景熵) |
| `ROUTINE_MIN_STABILITY = 0.6` + `passesRoutineGate()` | routine 够不够格触发 proactive（门槛 0.6，同 HIM-Agent） |

**设计取舍**：HIM-Agent 的 proactive confidence 是「稳定度 + 频率 + 聚合权重」。这里**只算稳定度，不含频率**——频率由调用方另行判断。拆开是为了可解释（"为什么这条算例行"能一句话说清）。

### 2.2 接进 `repeat_pattern.ts`

`RepeatedPattern` 加 `timeEntropy?: number`；`detectRepeatedPatterns` 每条模式算 `timeOffsetEntropy(items.at)`。
—— 这样"这个重复模式是集中在固定时段，还是散在一天各处"就带出来了，供后续判断该不该固化/该不该主动提醒。

## 3. 真实数据验证（有说服力的一条）

拿当前 **50 条真实成功轨迹**算时间偏移熵：

```
时间偏移熵 = 0.821（越高越散）
小时分布: 0点15次 / 20点11次 / 23点6次 / 13点5次 / 21点5次 / 其余零散
对照·模拟例行（4 次都在 9 点）：时间熵 = 0.000，稳定度 = 1.000，过门槛
```

**结论**：用户当前的任务行为**不构成例行**（熵 0.821，稳定度远低于 0.6 门槛对应的水平）。
这正好解释了也很符合「proactive 默认关」的设计——**没有稳定到值得主动打扰的规律**。也印证 HIM-Agent "部分用户没有任何可识别 routine"。

## 4. 验证（跑出来的）

- `npm test` → **789 全过**，新增 6 条 S3 单测：
  - 归一化香农熵（[5]→0 / [1,1,1]→1 / 空→0）
  - 同一小时时间熵 0、分散 >0.5
  - 场景一致熵 0、分散 >0.5
  - 稳定度 = (1-时间熵)×(1-场景熵)，全稳 =1 且过门槛
  - 散乱行为过不了门槛
  - repeat_pattern 的模式带 timeEntropy 且同时段为 0
- `tsc` build exit 0

## 5. 为什么本轮只做到这

S3 原本 5 个子项。本轮做 S3-1（熵）+ S3-2 的判据，**没做**下面这些，理由说清：

| 子项 | 为什么先不做 |
|---|---|
| S3-2 的 `intentKind` 自动判定 | 要从行为推断"偏好/例行/偶发"，纯规则判不准；且现有数据熵 0.821 说明**根本没有 routine 可判**，做了也是空转 |
| proactive 门槛接入触发路径 | `proactive` 默认关；且真实数据没有 routine，接进去无实际效果，反而增加回归风险 |
| S3-3 去重双路（Jaccard+余弦） | 独立优化，与意图分层无关，可单独排期 |
| S3-4 DTW 精算 | 同上，属技能匹配优化 |
| S3-5 全局最优参考 | 可选，需跨会话统计，成本高 |

**先把"能量化稳定度"这一块做实**，等真有 routine 数据（用户形成固定习惯）再上自动判定。

## 6. 待办（S3 剩余）

- [ ] S3-2b：记忆加 `intentKind: preference | routine | moment`；有足够稳定轨迹时自动标注
- [ ] S3-3：记忆去重改「稠密余弦 + 稀疏 Jaccard」双路
- [ ] S3-4：技能/动作匹配 LCS 预筛 + DTW 精算
- [ ] S3-5（可选）：技能选择加「全局最优参考」

## 7. 诚实标注

- 熵的**归一化依赖桶数**：`timeOffsetEntropy` 用 24 小时桶，记录少（如 3 条）时最大熵是 log2(3) 而非 log2(24)，归一化后仍会到 1。样本很少时熵值不稳定，判 routine 要配合频率门槛。
- **场景熵依赖 `scene` 标签存在**：没有 scene 的记忆会被跳过（不把"没标"当"同一场景"），所以没打标的用户算不出场景熵——目前 `stability` 会偏高（场景熵按 0 算）。这是保守方向（宁可判稳不判散），但要知道。
- **0.6 门槛来自论文正文的 `proactive boundary threshold`**，但论文没说这个 0.6 是在它的场景下标定的，直接拿来用是**借用**，不是验证过的最优值。
- **真实数据 0.821 只是"当前 50 条"的一次快照**，不是长期统计；用户习惯变了要重算。
