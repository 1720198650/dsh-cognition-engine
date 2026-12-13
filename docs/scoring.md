# 评分函数 `s`（S1）

> 2026-12-13 ｜ 脚本：`_work/score.js` ｜ 任务：task-2（S1）
> 目的：给「相片文档整理」这个真实任务一个**确定性、可重复**的分数，让后续改进能被验证，而不是靠"我觉得有用"。

---

## 1. 理论支撑

### 1.1 直接对应：RevisionDistance（ACL 2024 Findings）

> "our proposed metric, **RevisionDistance**, incorporates the iterative process of user-driven text revision. It **quantifies the number of edits a user must take to an LLM-generated text to achieve a predefined quality threshold**. … a **smaller distance signifies superior text quality**."

**这正是我们要的 `s` 的论文版**：用户改得越少，产出越好。只不过我们的"文本"是「相片分组配置（items）」而不是自然语言段落。

### 1.2 方法支撑：确定性 grader 优先（EvidenceQuest, arXiv:2612.16826）

> "numeric answers are scored by a **typed, deterministic grader without an LLM judge** (99.0% agreement with human review on 300 audited answers)"

→ 不用 LLM-as-judge，用确定性比对。我们照做（纯 JSON 比对，不调模型）。

### 1.3 反向警告（这条救了我们一版）：确定性评分会脆

**Benchmarking the Benchmarks: A Validity Audit of Tool-Calling Evaluation**（arXiv:2607.02577）：

> "deterministic benchmarks exhibit **brittle state matching**, trajectory lock-in, incorrect…"（496 个任务里 18.5% 的评估器与人类判断不一致）

→ 确定性评分不等于好评分。**必须验证它跟人对得上**。第 3 节就是这一关。

### 1.4 一致性阈值参考：IAA（ACL 2026 AACL 综述）

> 推荐 κ ≥ 0.67 作为可接受的一致性。

→ 用于判断"同一期文档，两次评估是否稳定"。

---

## 2. `s` 的定义

产出 = 一组「行」，每行 `{title, label, before:[图号], after:[图号]}`。
核心工作是**把同一部位的前后两张图配成一对**，所以主指标按「图对」算。

### 三项指标（故意不合成单一分，遵循本项目「维度化审计」原则）

| 指标 | 定义 | 作用 |
|---|---|---|
| **`pairAccuracy`** | 用户定稿的配对里，我方原本就配对正确的比例 | **主指标 s** |
| `imageCoverage` | 用户用到的图里，我方也用到多少 | <1 说明**漏素材**（硬伤） |
| `rowSim` | `1 - |行数差| / max(行数)` | 行结构相似度 |

**为什么主指标是配对，不是整行**：见第 3 节的 v1 教训。

---

## 3. 关键教训：v1 整行匹配太脆（实测发现）

**v1 定义**：行归一化成 `title|label|before|after`，按 LCS 算编辑数，`s = 1 - 编辑数/max`。

**11.16 实测结果**：`s = 0`（15 行里只有 7 行完全一致，删 8 增 7）。

**但这个 0 是假的**：
- 图用了 **22/22**，一张没漏
- 真实改动只有 **4 对**（人记录的：梦山 6401→6402、盘龙 6418→6421、蛟桥 6410→6411、6404→6409）
- 行数 15→14（合并了 1 行）

**整行严格匹配把一个"改 4 对"的产出打成 0 分** —— 这正是 arXiv:2607.02577 说的 **brittle state matching**。

→ **v2 改为按「图对」算，`s = pairAccuracy`。**

---

## 4. 11.16 实测结果（v2）

```
行数: 我方 15 / 用户 14（rowSim 0.9333）
图:   我方 22 / 用户 22 → 覆盖率 1（无漏图）
配对: 我方 7 / 用户 8，命中 4
>>> s(pairAccuracy) = 0.5
用户改成/新增的 4 对: 6401->6402 ; 6418->6421 ; 6410->6411 ; 6404->6409
```

### 外部校验（这一条最关键）

脚本算出的 4 处改动，与 `AGENTS.md` 里人记录的 11.16 用户改稿**逐条吻合**：

| 脚本输出的漏配对 | AGENTS.md 人的记录 |
|---|---|
| 6401→6402 | 「梦山 6401→6400 用户改成 6401→6402」 |
| 6418→6421 | 「盘龙 6417→6421 用户改成 6418→6421」 |
| 6410→6411 | 「蛟桥 6406→6411 用户改成 6410→6411」 |
| 6404→6409 | 「6404→6409（新增）」 |

**机器算出来的和人对得上，说明这个 `s` 是有效的，不是自说自话。**

### 确定性验证

同一对文件算两次，输出完全一致（纯函数、无随机、无时间依赖）。✓

---

## 5. 局限性（诚实）

### 5.1 评测集只有 1 期

| 候选对 | 是否可用 |
|---|---|
| **11.16 我方 vs 用户定稿** | ✅ **唯一真实可比** |
| 10.27 主版 vs tce口径 | ❌ tce口径是"另一套口径"（精简版），不是用户纠错；s=0.077 无意义 |
| 11.04 主版 vs tce口径 | ❌ 同上；s=1 只是配对一致，图片和行数不同是"精简"不是"改错" |

**S1 的验收要求"建 5 期固定评测集"，目前只有 1 期。** 这个缺口不是脚本问题，是数据问题——过去交付时没把用户定稿留档。

### 5.2 补齐办法

以后每期交付后，把用户最终改的版本存成 `_items_<期>_用户定稿.json`。累积到 5 期即可当评测集。

### 5.3 主指标的选择是判断，不是定理

选 `pairAccuracy` 当主 `s`，理由是"配对是这个任务的核心工作"。这个判断基于任务性质，**没有论文直接支撑"配对准确率就是这张任务的质量"**。若实际使用中发现它对不上人的感受，要改。

---

## 6. 怎么用

```powershell
node D:\dshgz\_work\score.js "<我方 items>.json" "<用户定稿 items>.json"
```

输出人读报告 + 一行 JSON（字段：`pairAccuracy` / `imageCoverage` / `rowSim` / `pairsWeMissed` …）。

---

## 7. 支撑来源

| 来源 | 用途 |
|---|---|
| RevisionDistance（ACL 2024 Findings） | `s` 的理论定义（用户编辑距离 = 质量反向指标） |
| EvidenceQuest（arXiv:2612.16826） | 确定性 grader 优先，不用 LLM judge |
| Benchmarking the Benchmarks（arXiv:2607.02577） | 警告 brittle state matching → 促成 v1→v2 |
| IAA 综述（ACL 2026 AACL） | κ≥0.67 一致性阈值；稳定性验证参考 |
| Assessing Semantic Consistency（INLG 2025） | edit-distance 类指标需 meta-evaluate（与人判断对齐） |
