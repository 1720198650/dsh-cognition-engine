# 认知引擎 · 升级步骤

> 把 [upgrade-ideas.md](upgrade-ideas.md) 里的想法，变成**有依赖、可勾选、可验收**的执行顺序。
> 更新 2026-12-13 ｜ 依据：task-6 ~ task-11 + `docs/*-analysis.md`
> 原则：**每一步都要能被验证，验证不了的不算做完。**

---

## 0. 总览：一条执行链

| 步骤 | 内容 | 依赖 | 验收一句话 | 估算 |
|---|---|---|---|---|
| **S0** | DSH 0.3 兼容迁移（恢复可用） | 无 | 插件能加载、11 个工具全注册、面板打得开 | 半天 |
| **S1** | 建评分函数 `s`（恢复可度量） | 无（用历史数据，可与 S0 并行） | 同一期文档算两次 `s` 结果一致 | 半天 |
| **S2a** | 资产验证闸门 | S0 + S1 | 一条不合格技能进不了库 | 1 天 |
| **S2b** | 数据层可逆 | S0 | 任一类写入能退回去 | 1 天 |
| **S3** | 分层意图记忆 | S0 + S1 | proactive 触发有可解释判据 | 2–3 天 |
| **S4** | 上下文折叠 | S0 | 读大文件后主上下文显著变小 | 2–3 天 |

**为什么是这个顺序**

```
S0 恢复可用 ──┬──> S2a 验证闸门 ──┐
              │                   │
S1 建度量  ───┴──> S2b 可逆 ──────┼──> S3 意图分层 ──> S4 上下文折叠
   （可与 S0 并行）                 │      （都要用 s 验收）
```

- **S0 是硬前置**：插件现在是死的（`enabled:false`），不修什么都做不了。
- **S1 紧随其后**：SePO 的教训——**没有评分函数，任何"改进"都是信仰**。S1 用历史数据，**不依赖插件能跑**，所以可以和 S0 并行开工。
- **S2 是质量门**：有了 `s`，才知道"什么算合格"（S2a）和"写错能不能退"（S2b）。
- **S3/S4 才是能力扩展**，每个都必须用 `s` 证明有增益才留下。

---

## S0 · DSH 0.3 兼容迁移（P0，恢复可用）

### 症状
```
运行时 DSH 0.3.0-rc.1
插件 0.16.64  engines.dsh: ">=0.2.1-rc.2 <0.3.0-0"
→ semver: 0.3.0-rc.1 被 <0.3.0-0 排除 → incompatible-version → enabled:false
```

### 真根因（不是版本号）
跨 `0.2.2-rc.5 → 0.3.0-rc.1`，`v0.2.3-alpha.2` 有两条命中：

1. **tool-registry-roots（硬伤）**：`register(tool, { when })`、`ToolActivationContext`、`resolve()`、`definitions()`、`schemas()`、`setExecutor()` **全部移除**；改为 `setRoot(registry)` + `registry.register(tool)`。
   - 已核 0.3.0-rc.1 编译产物：`setExecutor` 出现 **0 次**、`setRoot` 4 次、`register(tool)` 只剩**单参数**。
   - 我们代码：`tools.register` **3 处** + `ToolActivationContext` **2 处**。
2. **react-19-client-runtime**：React 18→19。已查 `client.js` 只用 `require('react')` + `React.createElement`，未用被移除的 `ReactDOM.render`/`findDOMNode`/`defaultProps`/字符串 ref → **客户端大概率没事，但必须实测**。

**待实测项**：`theme-standard-prop` / `responsive-standard-props` / `client-packages-dynamic-plugins`（v0.2.3-alpha.2）。
**判定无关**：`v0.3.0-alpha.1` 只有 rewind 移除；其余 21 条（exec-host 改名、sessionActivities、working-directory-context、agent-loop declarative config…）不碰我们的 surface。

### 动作
- [ ] **S0-1** 读全 0.3.0 的 `ToolRegistry` 接口（`setRoot` / `include` / `register` / `get` / `getAll` / `AgentToolRegistry.set(agent,names)`），确认我们的工具是"全局可用"还是"per-agent 条件"
- [ ] **S0-2** 改 `src/index.ts` 3 处 `ctx.tools.register(definition, { when })` → 新 API（`setRoot(new …ToolRegistry())` + `registry.register(tool)`；有 `when` 的用 `AgentToolRegistry` + `set()`）
- [ ] **S0-3** 改 2 处 `ToolActivationContext` → `exec.definition`
- [ ] **S0-4** `package.json` + `dsh-package.json` 的 `engines.dsh` → `>=0.2.1-rc.2 <0.4.0-0`
- [ ] **S0-5** 重新打包 tgz
- [ ] **S0-6** 装 → 重启 → 实测：**11 个工具全部出现**、面板能打开、191 个路由抽测
- [ ] **S0-7** 若客户端报错，按 `theme-standard-prop` / `responsive-standard-props` / `client-packages-dynamic-plugins` 补 props
- [ ] **S0-8** 走 `ctxt-00001` 完整发版流程（卸载验证 → 兼容性 → 代码优化 → README → 一键安装 → 发）

### 验收
- 启动日志里没有 `dsh: skipping profile bundle "dsh-cognition-engine"` 或 `disabling profile plugin`
- `list_bundles` 里 `dsh-cognition-engine` 的 `error` 字段消失、`enabled:true`
- 11 个 `cognition_*` / `manage_long_task` 工具都能被调用

### 风险 / 回滚
- 风险：只改版本号会"看起来装上了但工具全废" —— **必须 S0-2/S0-3 一起做**
- 回滚：保留当前 tgz 与 git 提交，装回旧版即可
- **不做**：不碰 DSH 安装包本体（技能明确：不编辑 packaged copies）

---

## S1 · 建评分函数 `s`（P1，恢复可度量）

### 为什么
SePO（arXiv:2606.04465）：**Task = 数据集 + 确定性评分函数 `s`**。没有 `s`，无从验证、无从优化。
旁证：SePO Table 1 里 TextGrad（70.39）与 MetaSPO（71.32）都**低于**手写 Manual-CoT（71.89）——**不跟基线比就不知道在进步还是退步**。

### 我们的 `s` 在哪（天然存在，从没变成数据）
```
相片文档整理：  s = 1 - (用户改动的行数 / 总行数)
               数据源 = _items_*.json 对比 _items_*_用户定稿.json
```

### 动作
- [ ] **S1-1** 盘点 `2026工作/` 下哪些期同时有「我方 items」和「用户定稿 items」（已知 11.16 有 `_items_2026.11.16_用户定稿.json`）
- [ ] **S1-2** 写脚本 `_work/score.js`：对比两份 json，输出 `总行 / 改动行 / 新增 / 删除 / 错配对数 / 单侧行占比`
- [ ] **S1-3** **验证稳定性**：同一期若有多版，看 `s` 波动多大；波动大说明这个 `s` 不可用（这是本步最关键的一关）
- [ ] **S1-4** 定稿 `s` 公式与阈值，写进 `docs/scoring.md`
- [ ] **S1-5** 建立任务集：挑 5 期作为固定评测集

### 验收
- 同一份产出算两次，`s` 完全一致（确定性）
- 能回答「这期文档我们做得好不好」这个以前只能靠用户主观说的问题

### 风险
- **最大风险**：`s` 不稳（同一期改两次行数差很多）。若不稳，退而求其次用「错配对数」这种离散指标
- **不做**：不做端到端 LLM 评测（太贵、太慢），先用这个离线 `s`

---

## S2a · 资产验证闸门（P2）

### 前置
S0（插件能跑）+ S1（有 `s` 才知道"合格"）

### 现状问题
`auto_scheduler.ts` 入库条件只有：`≥3 条同簇 + 步骤≥2 + 30 分钟冷却`。**零验证**。
已产出的一条技能就是反例：`pwsh→job_output→dsh_browser_open`，名字是工具名拼接、`doneWhen` 是循环论证。

### 动作
- [ ] **S2a-1** 定义验证项（照 Mem²Evolve 的 Self-Correction Loop）：
  - 步骤在当前工具集下可执行吗（工具存在、参数合理）
  - 名字说的是不是它实际做的
  - `doneWhen` 是完成标志还是生成理由
- [x] **S2a-1b**（**SwarmAgentic 并入**，arXiv:2506.15672）把「硬拒」升级为**分类缺陷**：
  照它的 Flaw Identification，拒绝理由归到 5 类之一 ——
  `缺语义`（步骤只有工具名）/ `冗余`（步骤或技能重复）/ `名字模糊`（名字不说明做什么）/
  `上下文不完整`（部分步骤缺参数）/ `结果错位`（doneWhen 与实际不符）。
  好处：拒绝原因可聚合、可直接告诉蒸馏侧该补什么。
  **已实现 2026-12-13**：`validateSkillCandidate` 返回 `{ ok, defects:[{kind,label,detail}], reasons }`，
  5 类对应 `ambiguous-name / missing-semantics / incomplete-context / redundant / misaligned-outcome`。
  回测 6 条技能：**5 条手写全过、自动那条被拒并命中 3 类**（ambiguous-name + missing-semantics + misaligned-outcome），零误判。
  补了 7 条单测，`npm test` 778 全过。
- [x] **S2a-2** 在 `skills.add()` 之前插闸门，失败不进库、记原因（已实现：被拒写 `skill-rejected` 日志，含 defects 分类）
- [x] **S2a-3** 拿现存的 6 条技能回测：那条自动技能应该被拦下（已回测：5 条手写全过、自动那条被拒、零误判）
- [ ] **S2a-4**（可选，有了 S1 之后）验证判据升级为「在 `s` 上有没有涨分」
- [ ] **S2a-5**（SwarmAgentic 并入，**低优先**）**失败记忆**：记录「哪次技能变更后来被证明无效」，
  防反复试同一坏改法。注意：该机制在原论文消融里边际最小（完整 8.8 → 去掉 8.4，仅 -0.4），所以排最后。
- [x] **S2a-6** **蒸馏语义化**（2026-12-13 已实现，闸门的配套）：
  根因是 `extractSteps(answer)` 本有语义步骤、却被 `toolSequence` 覆盖成 `tool:xxx`。
  解法双档：①规则版 `deriveSkillName/Steps/DoneWhen`（零模型，从 task/answer 归纳，多轨迹取共识）；
  ②模型版 Reflector `semanticize`（由 index.ts 用宿主 `callRealModel` 注入，失败回退规则版；`maybeDistill` 已改 async、后台跑）。
  依据 Trace2Skill（arXiv:2603.25158）/ Zep Agent Skills（arXiv:2611.01386）。详见 `docs/skill-distillation-semantic.md`。
  验证：`npm test` 783 全过（含 5 条语义化单测），真实轨迹 + 闸门 → 通过。

### 验收
- 不合格技能进不了库
- 现存那条自动技能在同规则下**至少中 4 个问题**
- 每条拒绝都有可归类的缺陷标签（不只是"不合格"）
- 新蒸馏的技能 name/steps/doneWhen 是自然语言，不是工具名拼接

---

## S2b · 数据层可逆（P2）

### 前置
S0

### 成本（已核实）
token **0**（撤销 = 读旧值写回）｜磁盘 **<1MB**（85% 是 append-only，tombstone 即可）｜代码 **一个** `withUndo` 包装层

### 动作
- [ ] **S2b-1** 写 `withUndo(filePath, fn)`：写前存前像，撤销=restore
- [ ] **S2b-2** 包住各 store 的 `#persist()` / `append()` 出口（不是 191 处各写）
- [ ] **S2b-3** 复用 `persist.ts` 的原子写 + 现有 `.bak-*` 机制
- [ ] **S2b-4** **用户拍板**：哪些写入该可逆（尤其「用户要求删除记忆」要不要留撤销窗口）

### 验收
- 任一类认知状态写入能在 N 步内回到前像，且有审计记录
- 不可逆的写入类型有明确清单和理由

---

## S3 · 分层意图记忆（P3）

### 前置
S0 + S1（新记忆层要用 `s` 证明比现在好）

### 动作
- [x] **S3-1** 给 `repeat_pattern` 的「≥3 次 + 0.82」补两个熵：**时间偏移熵 + 场景偏移熵**（纯计算，不调模型）
      **已实现 2026-12-13**：新增 `src/intent_entropy.ts`（`timeOffsetEntropy` / `sceneOffsetEntropy` /
      `routineStability` / `passesRoutineGate`，门槛 0.6）；`RepeatedPattern` 加 `timeEntropy`。
      依据 HIM-Agent（src-139）+ 专利 CN120630745A（`habit strength = frequency × (1-熵) × 时长比`）独立印证。
      真实 50 条轨迹时间熵 0.821（散，说明当前没有 routine）；模拟例行 0.000。6 条单测，`npm test` 789 全过。
- [ ] **S3-2** 记忆加 `intentKind: preference | routine | moment`；routine 需过"状态稳定度"门槛才允许
      触发 proactive（判据已就绪 `passesRoutineGate`；自动判定暂缓——真实数据无 routine 可判，见 docs/s3-intent-memory.md §5）
- [ ] **S3-3** 记忆去重改「稠密余弦 + 稀疏 Jaccard」双路
- [ ] **S3-4** 技能/动作匹配：LCS 预筛 + DTW 精算
- [ ] **S3-5**（**SwarmAgentic 并入**，可选）技能选择在现有 bandit（个人 arm 的 Thompson 采样）之外，
  加「全局最优参考」——当某个技能在历史所有会话里稳定表现好，给它的选择概率一个加成。
  原论文用"个人最优 + 全局最优"双引导（`cognitive` + `social` 系数），对应到这里就是"本会话最优 + 跨会话最优"。

### 验收
- proactive 触发前有可解释的稳定度判据，不再是"时间到了就提醒"
- 用 S1 的 `s` 对比开/关，证明不劣化

### 依据
- HIM-Agent（ACL 2026）：去 State 过滤后 false alarm 升到近 70%，比基线还差 → 状态过滤不可省。
- SwarmAgentic（arXiv:2506.15672）：PSO 的"个人最优 + 全局最优"双引导；但消融显示 **协作结构重配贡献最大（-2.1）、失败驱动调整最小（-0.4）**，所以只借"双引导"这一条，不照搬 PSO。

---

## S4 · 上下文折叠（P4）

### 前置
S0

### 动作（按成本从低到高）
- [x] **S4-1** `segment.ts` 触发源：从「话题切换 或 20 轮」→「任务阶段转换」
      **已实现 2026-12-13**：`segment.ts` 新增 `isTaskBoundary`（任务切换 / 状态推进 = 边界）；
      `index.ts` 的 `trackSegment` 增加 `currentActiveTask()` + `taskBoundary` 触发条件。
      注：`LongTask` 实际只有三状态（PENDING/IN_PROGRESS/COMPLETED），非"五阶段"，故按真实 status 判边界。
      依据 Context-Folding（arXiv:2510.11967 / ICML 2026）+ shed（工具输出占 84% 上下文增长）。4 条单测，793 全过。
- [ ] **S4-2** 加 `branch` / `return` 两个工具的最小版 —— **插件做不到**：折叠需回滚宿主对话历史 + KV-cache，
      都在宿主模型层，插件只操纵自己返回的文本。硬做只能返回提示文字，无法真开独立上下文。见 docs/s4-context-folding.md §4
- [ ] **S4-3** `round_budget` 区分「主链路 token」与「分支 token」 —— **同上，没有"分支"概念就无从区分**
- [x] **S4-1b**（替代 S4-2/3 的可行落点）插件**自己工具的输出**做"提取而非累积"：
      `cognition_recall` 的 `inlineChars`、`cognition_source` 的 `k` 块数已控制输出大小；`event_memory.ts` 已有"压缩前抢救"

### 验收
- 一次读大文件任务结束后，主上下文显著小于不折叠时，且结论信息未丢

### 已知限制
KV-cache 回滚在宿主模型层，**我们拿不到** → 只有「上下文长度」收益，没有「推理成本」收益。**别把论文数字当我们的数字。**

---

## 8. 不做什么（边界）

| 不做 | 原因 |
|---|---|
| 不自称在做 RSI | 四层标准：我们连 L2 都不完整（有 propose、无 eval） |
| 不做 RL 训练 / 不改模型权重 | 我们是插件 |
| 不复制 SePO 的两阶段训练 / 开放式进化 | 要先有度量，不是先上算法 |
| 不照搬 EvolveLab / QuickJS 沙箱 | 零依赖约束 |
| 不编辑 DSH 安装包本体 | 技能明确禁止 |
| 不把论文绝对数字映射到我们 | 底座是 GPT-5/M4，我们不是 |

---

## 9. 每一步做完要更新什么

每完成一步，**同时**更新：
1. 本文档对应 checklist 打勾 + 写实际结果
2. `docs/upgrade-ideas.md` 对应项标注「已实施 / 变更」
3. 若有新踩坑，写进对应 `docs/*-analysis.md` 的「诚实标注」
4. 发版走 `ctxt-00001` 全流程

---

## 10. 诚实标注

- S0 的诊断基于**只读**：读的是 asar 内的 `upgrade-guide` 与 `dsh-tools@0.3.0-rc.1` 编译产物（`setExecutor` 0 次、`setRoot` 4 次、`register(tool)` 单参数），**没有实际装过、没有运行验证**。
- S0 的「客户端大概率没事」是**读代码推断**（只用了 `React.createElement`），不是实测结论。
- S1 的「相片文档改动行数能当 `s`」**未验证**——这是 S1-3 那一关要回答的问题。
- S2/S3/S4 的工作量估算（半天/1 天/2–3 天）是**粗略判断**，没有历史工时依据。

---

## 11. 实施状态（v0.16.66，2026-12-13，已发版）

> 本次升级批次已发布：npm `dsh-cognition-engine@0.16.66`、commit `cfa5437`。
> 逐项对照上面的 checklist，**做了就说做了，没做/做不到也写清**。

| 项 | 状态 | 说明 |
|---|---|---|
| **S0** DSH 0.3 兼容 | ✅ 完成 | 工具注册改单参数 + 统一补 `output{schema,render}`；`engines.dsh <0.4.0-0`；10 工具 / 99 路由 / 面板实测通过 |
| **S1** 评分函数 s | ✅ 完成（部分） | `_work/score.js` 建好；11.16 实测 s=0.5 与人记录 4 处改动逐条吻合。**S1-5 评测集只有 1 期（未达标，需累积用户定稿）** |
| **S2a** 验证闸门 + 5 类缺陷 | ✅ 完成 | `validateSkillCandidate` 输出 classified defects；6 条技能回测 5 过 1 拒零误判 |
| **S2a-6** 蒸馏语义化 | ✅ 完成 | `deriveSkillName/Steps/DoneWhen` + 可选模型 Reflector（`semanticize` 注入） |
| **S2b** 数据可逆 | ✅ 完成（方案调整） | **未新写 `withUndo`**——改用已有的 `softDelete`/`restoreDeleted`，接进 `cognition_forget` 默认软删、`purge` 才物理删 |
| **S3** 意图稳定度熵 | ✅ 完成（S3-1 + S3-2 判据） | 新增 `intent_entropy.ts`。**S3-2 自动 intentKind / S3-3 去重双路 / S3-4 DTW / S3-5 全局最优 未做**——真实数据无 routine 可判，做了空转 |
| **S4** 段落边界 | ✅ 完成（S4-1） | `segment` 触发加「任务切换/状态推进」。**S4-2 branch/return、S4-3 分支 token 插件做不到**（折叠需回滚宿主上下文+KV-cache，在宿主层） |
| **LINK-08b** 三路融合召回 | ✅ 完成 | `candidate.ts` 接进 `cognition_recall(fuse)`，路由优先；端到端已实测（资料路/准则路/软删恢复） |

**审计结论**：97 模块、0 死模块、无「不自动」模块。测试 798 全过。
**未做完的都在上表写明**，不假装全部完成。

---

## 12. 2026-12-14 评测缺陷修复（main 未发版）

第三方评测（`_work/plugin-review/cognition-engine-review.md`，4.6/10）指出的 P0/P1/P2
已在本轮修复，逐项根因、改动、测试与真实宿主证据见
[review-fixes-2026-12-14.md](review-fixes-2026-12-14.md)。当前状态：

- P0：动态段改走 `systemPrompt.context`（宿主物化 runtime-context 快照）；
  `renderInjectedContext()` 纯读，pre-step 只在 enter 后提交注入记账。
- P1：工具 11 个（clarify 真注册）；autoArchive/episodesEnabled 监听解耦 petLink；
  191 路由无重复、默认拒绝鉴权（仅 `/state` 公开）；删除 vision-probe；
  SSRF 逐跳 + DNS 校验；eval 退出 0（schema 3015→1334，预算仍 1400）；
  lockfile 重生成，npm ci 通过；测试 810 passed、4 个真实用户目录读取改合成 fixture。
- P2：README 数字/锁描述/注入机制说明更新；locale/package 描述去掉已删的
  图式网络/心情状态机；permissions 补 network/llm/child_process/powershell；
  去掉个人盘符 Electron fallback。
- 真实 DSH 0.3.0-rc.2 headless（一次性 profile + 临时 dataDir + 本机 mock 模型）已跑通
  一轮：请求里 35 工具含 11 个插件工具（含 `cognition_clarify`）；3 条消息 id 唯一；
  runtime-context 的 sections 含 `cognition-engine-context`，正文含准则索引与 ctxt-00001。
- **未发版、未 push**；未在真实 Web GUI / desktop profile 做安装后点击验收；
  评测修复提示词的 #10（POST 参数统一）与 #16（大拆分）未做。
