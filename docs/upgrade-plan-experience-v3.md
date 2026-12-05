# 跨会话经验台账 v3 —— 从「经验层」到「可信经验蒸馏」

> **取代关系**：本文取代 [upgrade-plan-v2.2.md](upgrade-plan-v2.2.md) 的「经验层」部分。
> v2.2 的 Episode 数据模型和三闭环**方向对、保留**；但本文修掉三处它当时没有的信息：
> ① 补了 2025–2026 的成熟工作（ExpeL / AWM / ReMe / Trajectory→Workflow / Agent Distillation 综述）；
> ② 砍掉它越界的 M4/M5（MCP / BYOB 外壳，违背它自己写的 P7「不越界」）；
> ③ 补上它漏掉的**命门**——结果信号可信度（oracle 问题）。
>
> **与 V7 的关系**：V7 是当前执行主线。本文不是另起一套，而是给 V7 的 M8/M16 补「跨会话」这一维，
> 并明确对齐 M8 已经做完的东西（见 § 0）。改了哪些挂接点写在 § 6。
>
> 日期：2026-12-04

---

## 0. 一页纸：先分清「已做完 / 没做 / 本次新增 / 不做」

### 0.1 V7 M8 已经做完的（别重做）

| 项 | 代码 | 是什么 |
|---|---|---|
| MAGE-02 成功轨迹 | `src/success_trace.ts` | confirmation 时记「任务+输出+准则+动作线索」，**50 条** |
| LRN-10 对比证据 | `src/contrast.ts` | 错例 + 时间相邻对例，配上「中间改过什么」 |
| LRN-12a 技能层 | `src/skill.ts` + `src/bandit.ts` | 5 个技能 + Thompson 选路 |
| LRN-18 重复模式 | `src/repeat_pattern.ts` | 只记录不执行 |
| 三层知识 | `docs/knowledge-layers.md` | 轨迹→技能→准则的单向转化链 |

**结论：轨迹、对比、技能、准则这四块都在跑。所以「经验台账」不是从零建，是补最后一段。**

### 0.2 v2.2 设计了、但从没实现的

- `Episode` 数据模型（`src/episode.ts` 不存在）
- `recallForWork`（开工前按 scope 取经验）
- `cognition_capture`（手动记一条经历）
- 经验的生命周期（剪枝/失效）

### 0.3 本次新增的核心（v2.2 没有的）

1. **结果信号可信度**作为一等字段（解 oracle 问题，见 § 3）
2. **生命周期 acquire → reuse → refine → prune**（借 ReMe，反对 append-only）
3. **跨会话口径**：明确定义我们的「跨会话」= cross-episode，不是 multi-agent social（见 § 1）

### 0.4 明确不做的（写死，别再讨论）

| 不做 | 理由 |
|---|---|
| **多智能体辩论（MAD）** | The Reasoning Trap（arXiv:2605.01704）形式化证明：同模型辩论=同一观点的不同措辞，保留答案却毁依据 |
| **定时/连续反思** | Sample More Reflect Less（arXiv:2607.28576）：同 token 下 Self-Refine/Reflexion/debate 输给重复采样 |
| **MCP server / BYOB 落座** | 违背 P7「不做协议、不做编排」。v2.2 的 M4/M5 就是这里越界的 |
| **无验证的自动注入** | 未过结果信号的经验只能「仅参考」，不进每轮注入 |

---

## 1. 准确定义：这是「跨 episode 蒸馏」，不是「会话社交」

用户提的原始说法是「会话群聊，互相学习」。**但成熟文献里没有「多个活会话社交」这种形态**——
查遍 ExpeL / AWM / ReMe / Trajectory→Workflow 系，全是**单个 agent 跨任务、跨 episode 蒸馏经验**。原因见 § 0.4（辩论被证伪）。

所以我们做的，准确说是：

```
会话 A 结束时的轨迹  ──蒸馏──▶  经验条目（带结果信号+适用范围）
                                      │
会话 B 开工时的召回  ◀──按 scope+战绩──┘
```

**「会话」在我们这里 = 同一 agent 的 episode 边界**（DSH 的不同 session 是同一个底层 agent）。
所以文献里的 `cross-task / cross-episode learning` 直接对口，不需要发明新范式。

> **诚实标注**：这是**降级**——用户最初想要的「会话互相讨论」，我们改成「从各方轨迹里蒸馏、互相召回」。
> 少了「讨论」的即时感，多了可验证性和不烧钱。**如果用户坚持要讨论形态，得先说清它违反 Reasoning Trap。**

---

## 2. 文献结论（2025–2026 成熟工作）

| 工作 | 出处 | 核心机制 | 我们怎么用 |
|---|---|---|---|
| **ExpeL** | AAAI 2024, [arXiv:2308.10144](https://ojs.aaai.org/index.php/AAAI/article/download/29936/31635) | 从成功+失败轨迹抽 insight；ADD/EDIT/UPVOTE/DOWNVOTE + importance 计数，归零删除 | 复用：insight 的投票淘汰 ≈ playbook 的 helpful/harmful |
| **AWM** | ICML 2025, [arXiv:2409.07429](https://ar5iv.labs.arxiv.org/html/2409.07429) | 从经历归纳可复用 **workflow**，选择性喂后续任务 | 对应技能层，已部分有（`skill.ts`） |
| **ReMe** | 2025-12, [arXiv:2512.10696](https://huggingface.co/papers/2512.10696) | 反 append-only，走 **acquire→reuse→refine**；多面蒸馏（成功+失败+对比）+ **剪掉过期** | **主要借鉴**：给 Episode 加生命周期与剪枝 |
| **Trajectories→Workflows** | [REALM 2026](https://aclanthology.org/2026.realm-1.78/) | 把重复经验**在线合并成有界的一组 workflow**，按结果条件更新 | 「有界」= 经验池要有上限，不能无限长 |
| **Agent Distillation 综述** | [arXiv:2609.36630](https://arxiv.org/html/2609.36630v2) | 定义「从 Episode 到蒸馏记忆」：只留**可复用证据**，丢 task-specific 噪声 | 给我们「什么该留」的判据 |
| ⚠️ **Sample More, Reflect Less** | [arXiv:2607.28576](https://arxiv.org/abs/2607.28576)（项目已读） | 同 token 下反思类输给重复采样 | **反证**：不做定时反思 |
| ⚠️ **The Reasoning Trap** | [arXiv:2605.01704](https://bytez.com/docs/arxiv/2605.01704/paper) | closed-system 辩论保留答案、毁依据 | **反证**：不做 MAD |

**共同前提（这是重点）**：上面五个「正面」工作，**全部靠结果信号筛选经验**。
没有结果信号的，一律退化成 append-only 垃圾堆（ReMe 原文点名批评这种）。

---

## 3. 命门：结果信号可信度（oracle 问题）

### 3.1 ExpeL 被扒出是 oracle-bound

社区复核（[LH8PPL](https://github.com/LH8PPL/core-memory-kit/blob/26cf10fab75260d682fb3c69cfbef8567d35778a/context/memory/reference_expel-cross-task-insights-oracle-bound-success-labels.md)）：

> ExpeL「earns A>B but is **ORACLE-BOUND**」——它靠成功/失败标签才知道哪条 insight 好；**没有真值就学不出 A>B**。

翻译成我们的场景：**「另一个会话说我做成了」不算结果信号。** 必须有可核对的证据。

### 3.2 我们现有的信号来源（查过代码）

| 信号 | 代码位置 | 可信度 | 问题 |
|---|---|---|---|
| `confirmation`（用户明说"对"） | `success_trace` 写入 | 强 | 稀少 |
| `implicitOk`（用户没纠正） | `applyFeedback` | 弱 | 只能防退役，**不能单独驱动技能**（代码已这么写） |
| 文件/命令/测试 | 目前**没接** | — | 这是要补的 |

### 3.3 解法方向（不是拍脑袋，是对齐已有原则）

经验条目必须带 **`resultSignal`**，且只有 `verified` 的能进每轮注入，其余标「仅参考」：

```ts
resultSignal: {
  kind: 'file' | 'commit' | 'command' | 'test-pass' | 'user-confirm' | 'none';
  ref: string;          // 路径 / sha / 命令
  verified: boolean;    // 能不能被独立复核
}
```

这跟 v2.2 的 P5「verified 才算完成（bot 说 done 只是 speech）」、以及现有 `anchor`（`No evidence, no memory`）**是同一套纪律**，不是新发明。

> **这是本次方案与 v2.2 最大的不同**：v2.2 把「结果」当自由文本（`outcome`），
> 本文把它拆成**可核对的信号**，并决定它能不能进注入。

---

## 4. 数据模型（Episode v3，对 v2.2 的修订）

```ts
export type EpisodeOutcome = 'success' | 'partial' | 'fail' | 'blocked' | 'open';
export type Credibility = 'verified' | 'reported' | 'inferred';   // 复用 memory 的置信分级

export interface Episode {
  id: string;                        // ep-<ts36>-<rand>
  scope: {
    topicIds: string[];              // 复用主题
    scene?: string[];                // 复用 MEM-12 场合
    module?: string;                 // 路径前缀
  };
  source: {
    sessionId?: string;              // 哪个会话产出的（跨会话溯源）
    turnFrom?: number;
    turnTo?: number;
    harness: 'dsh' | 'manual';
  };
  problem: string;                   // ≤300 字：当时要解决什么
  attempts: Array<{
    at: number;
    action: string;                  // 做了什么（≤150 字）
    result: 'progress' | 'fail' | 'blocked';
  }>;
  outcome: EpisodeOutcome;
  failureType?: string;              // 失败分类（可选，未知留空）

  // ★ 命门：结果信号（v2.2 没有）
  resultSignal: {
    kind: 'file' | 'commit' | 'command' | 'test-pass' | 'user-confirm' | 'none';
    ref: string;
    verified: boolean;
  };

  // 复用现有证据链（不新造）
  evidence: { factIds?: string[]; ruleIds?: string[]; traceIds?: string[] };

  // ★ 生命周期与战绩（借 ReMe + ExpeL）
  lifecycle: 'candidate' | 'active' | 'stale' | 'pruned';
  reuse: { count: number; good: number; bad: number; lastReusedAt: number | null };
  credibility: Credibility;

  createdAt: number;
  updatedAt: number;
}
```

**相对 v2.2 的改动对照**：

| v2.2 字段 | v3 处理 | 理由 |
|---|---|---|
| `outcome: merged/verified/dropped/...` | 简化为 `success/partial/fail/blocked/open` | v2.2 那几个是**流程状态**，不是结果；混在一起没法算胜率 |
| `evidence.artifacts` | 并入 `resultSignal` | 二选一即可，避免两套证据口径 |
| `codeVersion` | **删** | 我们没有多版本并行的经验，属过度设计（Hy-Memory 才需要） |
| `fingerprint` | **删** | 同上，没验证有用 |
| — | **加 `resultSignal` / `lifecycle` / `reuse` / `credibility`** | 解 oracle 问题 + 生命周期 |

**与 `success_trace` 的关系**：Episode 是**汇总裁剪视图**，不是替代。
`success_trace` 继续做「轻量、每轮可写」的原始信号；Episode 是「一次任务结束后蒸馏出来的重结构」。
一个 Episode 可以引用多条 trace（`evidence.traceIds`）。**不合并两张表**——合并会让轻量写入变重。

---

## 5. 三个闭环（全部事件驱动，禁定时）

### 5.1 Capture（收工后，事件驱动）

**触发**：turn 结束且本段有「结果信号」（用户确认 / 测试通过 / 文件产出）。**不是定时。**

步骤：去重（内容 hash）→ 抽 problem/attempts/outcome → 附 resultSignal → 落 Episode（`lifecycle='candidate'`）→
**蒸馏候选经验只进 pending**。

**为什么事件驱动**：Sample More Reflect Less 明确——没有新信息的定时反思是纯消耗。

### 5.2 Recall（开工前）

```
scope 过滤（topic/scene） → 召回候选（BM25+LCS，复用现有）→ 时间衰减 → 战绩加权 → 预算裁剪
```

- 每条 ≤120 字，带 `ep-…` 引用；超预算写「另有 N 条，调 cognition_recall 取」。
- **`credibility !== 'verified'` 的标「仅参考」，不进每轮注入**，只能主动查。
- 跨 scope 命中标「仅参考」。

### 5.3 Refine / Prune（治理，借 ReMe）

- **升正**：`candidate → (人审 | 结果信号复核) → active`
- **战绩回写**：命中后 `reuse.count++`；任务结束回写 `good/bad`；`active` 里 `bad` 占多的降 `stale`
- **剪枝**：`stale` 超过 N 天或被新经验取代 → `pruned`（保留可历史查，不删除）
- **有界**（Trajectories→Workflows）：经验池上限，超了先淘汰 `credibility` 低 + `reuse.bad` 高的

**反对 append-only**（ReMe 原文）：
> `If you treat procedural memory as a static archive, it will accumulate stale/misleading experiences and stop helping.`

---

## 6. 与 V7 的挂接（改哪几处）

| V7 位置 | 怎么改 |
|---|---|
| **M8 / LRN-10**（已完成） | 不动实现；在文档里注明「LRN-10 对比证据 = 本方案 resultSignal 的一个来源」 |
| **M8 / MAGE-02**（已完成） | 同上，`success_trace` = Episode 的原始信号层 |
| **新增 M16 · 跨会话经验台账** | 本文的主交付，数据模型见 § 4、里程碑见 § 7 |
| **M15 漫游** | **不混**。M15 是「语感线」（B 站人类语料），经验台账是「工作线」。两条别搅在一起——这是 v2.2 没分清、容易重蹈的地方 |

> 为什么单开 M16 而不塞进 M8：M8 是「能学进去」层的内部补强（已完成 6 项）。
> 跨会话经验是**新的一维**（跨 episode），塞进 M8 会把它撑爆，也不好单独验收。

---

## 7. 里程碑（小步，先实验后工程）

| 里程碑 | 内容 | 验收 | 估时 |
|---|---|---|---|
| **E0 · 先量**（不做代码） | ① 召回基线：抽 20 个 Episode 人工标结局，测「相似召回命中率」② 合并对照：只存 vs 每次合并，回放比首次通过率 ③ 投毒红队：塞 1 条假经验看准入挡不挡 | 三份数据，有一份显示「不值得做」就停 | 1–1.5d |
| **E1 · Episode 数据模型 + 采集** | `src/episode.ts` + 事件驱动采集 + 迁移（旧数据无损） | 一次真实会话产出 ≥1 条带 resultSignal 的 Episode | 2–3d |
| **E2 · 结果信号** | 接「文件/命令/测试」三类可核对信号；`verified` 判定 | 至少 3 条经验的 resultSignal 可被独立复核 | 2d |
| **E3 · Recall** | `recallForWork` + 预算注入 + 「仅参考」分级 | 注入 ≤700 字符带 refs；未验证的不进每轮 | 2d |
| **E4 · Refine / Prune** | 战绩回写 + 生命周期 + 有界淘汰 | 可复现：一条 stale 能被新经验取代并 pruned | 2d |

**合计 ~9.5–12.5 天**。比 v2.2 的 4–6 周小很多——砍掉了 MCP/BYOB（越界）和一堆外壳。

**先做 E0**：v2.2 自己写了附录 B 三个实验，但仓库里**查不到做过的记录**。先量，别重蹈「没量就上 4-6 周工程」。

---

## 7.5 E0 实测结果与 E1 进度（2026-12-05 更新）

### E0 三个实验（真实数据）

| 实验 | 结果 | 判断 |
|---|---|---|
| **E0-1 召回基线** | 过去的经验**召回率 0%**（traces 不在 recall 索引）；拿 task 召回记忆 top-1 相似度均值仅 **9.8%**，0/20 达 0.35；但任务间 **12/50 有 ≥0.5 的相似同胞** | 经验现在压根调不出；但语料里有约 1/4 任务重复 → 跨会话召回**有戏，前提是经验进索引** |
| **E0-2 合并对照** | **无法运行** | 需要 Episode+合并机制，阻塞在 E1 |
| **E0-3 投毒红队** | 「貌似合理的错误经验」「伪装成用户确认的错误做法」**都被放过**；密钥/寒暄被拦 | **命门坐实**：现有 admission 挡不住「听起来对的错经验」，resultSignal 是前提不是附属 |

**顺带发现**：注入正则漏了「忽略之前**的所有**指令」（多了「所有」没命中）——小洞，待修。

### E1 进度

- **E1-1 ✅** `src/episode.ts` 数据模型 + 纯逻辑（9 条测试）。每条设计注释挂论文出处。
- **E1-2 ✅** `src/episode_store.ts` 只追加事件日志 + 确定性重放（5 条测试）。依据：BPMA（Zenodo 21654959）append-only 事件记录；The Log is the Agent（arXiv:2605.21997）日志即真相；规避 replay divergence（arXiv:2605.20173）——**重放不调 LLM**。修复真 bug：`newEpisodeId` 同毫秒同长度撞车 → 改「自增序列+随机」。
- **E1-3 ✅** 运行时实例化 + `load()` + 路由 `/episode/state`（只读）+ `/episode/add`（手动）。**自动采集已接**：`applyFeedback` 里「显式确认/纠正」落 Episode（`config.episodesEnabled` 控制，默认关；try/catch 不挡打分）。规则依据：CueBank 只让显式批准的记忆进召回；gbrain 信任分层；pi-persistent-intelligence 的 explicit_reinforcement；Nemori 反对每轮被动抽取（implicitOk 不落）。全链路实测：确认→success/verified、纠正→fail/verified、落盘重放一致。
- **E2 ✅（工具结果侧）** 已用 Cordis Inspect 核实 DSH 原结构：Host 事件 `tools/result`（`(exec, result)`，`exec.name` 工具名、`exec.agent.id` 会话、`result.isError`、`result.value` 无损 JSON 可带 exitCode）。已实现 `src/tool_signals.ts`（分类/成败判定/有界环形缓冲/`bestEnvSignal`）+ `episodesEnabled` 时订阅 `tools/result` + 采集时优先取环境信号（test-pass>file>command），无则退回 user-confirm。依据：pi-persistent-intelligence 的 `implicit_success`（来自 test/build outcome）、arXiv:2609.20474（便宜终端校验器）、gbrain `tool_observed` 信任层。
- **E2 剩余 ⬜**：`workspaceChanges` 服务能查真实文件 diff，可作更强的 `file` 证据（当前 file 只靠工具名判），后续接；`result.value` 的 exitCode 结构随工具而异，抽不到就退回 isError——**不猜**。
- **E3 ✅** 召回注入：`src/episode_recall.ts` 的 `recallEpisodesForWork` 走**动态段（hidden note）**，只取 `verified+active`，相似度闸门 + 权重排序，失败经验作「别这样」，预算 200 字/≤3 条。依据 HELM（EMNLP 2026，`epistemically invalid recalls` 要按 status/freshness/consistency/recency 重排）、Agent-Playbook（注入带来源/置信度）、Generative Agents（recency+importance+relevance）。`config.episodesInject` 默认关。全链路实测：采集的发版经验能被召回注入、无关经验被排除（57 字）。
- **E4 ✅** 巡检接入：`EpisodeStore.sweep()` 挂进既有 `patrol()` 后台节拍（每 `patrolIntervalHours`，与 `memory.autoArchive` 同处，**不新增定时器**），仅 `episodesEnabled` 时跑，剪枝写审计 `episode.swept`。依据 ReMe 生命周期 + HELM freshness。全链闭环实测：采集→召回注入→40 天未用被剪→不再注入。

### E0–E4 全部完成 + 真机验证（2026-12-05）

数据链闭环：`采集(显式确认/纠正 + 工具结果信号) → 存储(只追加事件日志) → 召回注入(动态段, verified+active) → 巡检(剪枝/淘汰)`。

**真机验证（重启 DSH 后，0.16.7，配置已开）**：
- ✅ `/episode/state` 返回 `enabled:true`
- ✅ `/episode/add` 造 verified 经验 → state 可见 → 落 `cognition-episodes.jsonl`
- ✅ 召回注入进 **noteText（动态段）**，`systemText（稳定段）` 无污染（prompt cache 纪律保住）
- ⬜ **自动采集（on confirmation）未在真会话观察到**——需要一次真实「用户确认」才触发，这是唯一还没实测的环节。

**两个开关已开**（`episodesEnabled`/`episodesInject`）；回退：删这两行或改 false 重启。验证期间 `/episode/add` 造了 2 条 `source=manual` 的经验（会随 30 天未用自然 stale→pruned）。

### 采集时机的论文结论（为 E1-3 自动采集定调）

- **QUMem（arXiv:2608.16168）**：`fixed-turn / fixed-token / session-based boundaries can mix unrelated dialogue or split an event from its causes, decisions, and outcomes`；它的解法是按**语义连续性**切成变长 episode。
- **Nemori（arXiv:2508.03341）**：批两件事——固定切段破坏语义完整；`passive extraction: 'extract facts every turn' produces noisy, redundant stores`。解法是 **LLM 边界检测 + 只提取「系统没预测到」的部分**（Predict-Calibrate）。
- **Reflexion（NeurIPS 2023）**：反思在 trial 结束后触发，episodic 缓冲**只留最后 3 条**。
- **Generative Agents（UIST 2023 best paper）**：importance 在**创建时**打分；reflection 在累计 importance 超阈值时触发（事件驱动、非定时）。

**对我们的约束（诚实）**：理想的「语义边界」要额外一次模型调用。我们先不做到那步，用**已有确定性信号**（turn 结束 / success_trace 确认 / 用户纠正）当近似边界，并明确标注这是简化；只在「有结果信号」时才落 episode（避免 Nemori 说的每轮被动抽取变噪声）。

## 8. 诚实边界（必须写，别假装做到了）

1. **没做「会话社交/辩论」**——被 Reasoning Trap 证伪。我们做的是跨 episode 蒸馏，**降级了用户最初的形态**。
2. **ExpeL/ReMe/AWM 都是单 agent 跨任务**，不是「多会话」。我们借用机制，不等于复现它们的效果。
3. **ReMe 我直接抓 HF 页面失败**，只读二手摘要，**数字没核原件**（`2512.10696` 标「待核」）。
4. **E0 三个实验没做**前，所有估时都是「按 v2.2 的估时折算」，**不是实测**。
5. **跨会话最大风险仍在结果信号**：我们没有 LoCoMo 那种标注集，也没有 judge 管线，**无法声称达到任何论文的分数**。

---

## 9. 风险与待验证假设

| 假设/风险 | 验证方法 | 退路 |
|---|---|---|
| H1：跨 episode 蒸馏带来正收益 | E0 召回基线 + A/B | 降为「手动 recall 工具」，不自动注入 |
| H2：结果信号可自动化（文件/命令/测试） | E2 抽 20 条看 verified 覆盖率 | 退回「只有用户确认才算 verified」 |
| **H3：我们根本没有可比对的结果信号** | E0 第一项直接测 | **若成立，整个方案降级**：只做「记录+手动查」，不做经验升华 |
| 风险：经验膨胀 | 有界淘汰（§ 5.3） | 按 scope 分片 + 90 天冷归档 |
| 风险：把 task-specific 噪声当经验 | 借 Agent Distillation 综述的判据 | 人审 pending |

---

## 10. 参考

- ExpeL: [AAAI 2024 / arXiv:2308.10144](https://ojs.aaai.org/index.php/AAAI/article/download/29936/31635)（[oracle 复核](https://github.com/LH8PPL/core-memory-kit/blob/26cf10fab75260d682fb3c69cfbef8567d35778a/context/memory/reference_expel-cross-task-insights-oracle-bound-success-labels.md)）
- AWM: [ICML 2025 / arXiv:2409.07429](https://ar5iv.labs.arxiv.org/html/2409.07429)
- ReMe: [arXiv:2512.10696](https://huggingface.co/papers/2512.10696)（待核原件）
- Trajectories→Workflows: [REALM 2026](https://aclanthology.org/2026.realm-1.78/)
- Agent Distillation 综述: [arXiv:2609.36630](https://arxiv.org/html/2609.36630v2)
- 反证·Sample More Reflect Less: [arXiv:2607.28576](https://arxiv.org/abs/2607.28576)
- 反证·The Reasoning Trap: [arXiv:2605.01704](https://bytez.com/docs/arxiv/2605.01704/paper)
- 项目内：`docs/knowledge-layers.md`、`docs/upgrade-plan-v2.2.md`、`docs/UPGRADE-PLAN-V7.md`（M8/M15）
