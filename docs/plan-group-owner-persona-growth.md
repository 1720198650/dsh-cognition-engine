# 群主统合 → 人格自动慢沉淀 + 全量功能 auto（含注入开关自动化） + 路径触发项目规则 + 立场工具护栏 + 个人化 RRSI + A 默认 auto / B 开关（方案 v0.19 · 想法稿）

> **已冻结（2026-12-28 用户口径）：本想法稿不再维护，不再随工程方案升版；施工与验收一律以 [plan-engineering-upgrade.md](plan-engineering-upgrade.md) 为准。**

- 日期：2026-12-25；2026-12-26 补 §10（注入开关自动化）并查了一轮支撑；2026-12-27 补 §11（项目规则按路径触发）、§12（立场 → 工具护栏）和 §13（全量默认关 → auto）；2026-12-28 补 §14（个人化 RRSI / artifact-level 自进化）和 **§15（补查 §1–§9 / §11 / §12 / 校准方法的支撑）**；**2026-12-28 补 §16（A/B 自演化并入工程方案 v0.2）；**2026-12-28 再补 §17（无惰性模块复查）、§18（分步升级与支撑索引）；S0 补 E16 预注册/可复现支撑；**2026-12-28 再补 §19（支撑开源/引用、S1 E17、S15 前端）；再补 §20（S2 E18）；再补 §21（S3 E19）；再补 §22（S4 按用户确认调整）；再补 §23（S3 按确认调整：分级可靠性、无惰性分级）；再补 §24（S5 按确认调整：critic/门控拆分）；再补 §25（S6 按确认调整：S6A/S6B、复用 injection_log、E22）；再补 §26（S7 按确认调整：路径证据候选、项目 scope、统一账本）**
- 状态：**想法稿 / §1–§24 已记录（§16/§17 含用户 2026-12-28 拍板的 A 默认 auto、B 开关默认 false、升级完成态无惰性模块、B 非空开关）；全部未定级 / 未实施**
- 位置：独立方案；不并入 `docs/backlog.md`，不占用已完结升级项编号
- 提出：用户 2026-12-25：「人格作为群主统合各个模块数据，并通过各模块积累沉淀自身进步」「不能走人工确认，检查尽量自动化」「等把想法积累一些就查支撑再升级」；2026-12-26 追加：「这些开关肯定要做到注入里！不然做成自动的！你先看一下做成自动的好还是怎么样。我偏向自动，你觉得怎么样」；2026-12-27 追加：「2、3计入升级想法」（2=注入开关自动化+上下文账本，3=项目规则按路径触发）、「1也记升级想法」（1=立场 → 工具护栏）、「所有功能不能默认关要调自动，先查相关支撑记升级想法吧」；2026-12-28 追加：让全文学习 RRSI（arXiv:2609.24972）与公开项目；问「我们插件可以参考哪些？需不需要重塑插件结构？」；问「不照搬有办法达到一样或者更好的效果吗？」；提出「可信评分当然是以用户为对象，我觉得每个用户不一样每个S也不一样，我希望这个插件面对不同用户能往不同方向rsi」；要求「避免跑偏这一部分要查相关论文做支撑」、「逐个替换成零依赖的本地做法也要查一下有没有比我们插件更好的做法，查论文、项目支撑」；「记升级想法，从我让你看论文到这一条」；最后「升级想法里没查支撑的查支撑」；2026-12-28 追加：「可以让我们插件拥有这个能力吗？」「a默认，b写个开关可以吗？不要做先回答」「并入升级方案，记得复查当前升级方案及插件状态，之前可复用的结构和本次升级后升级方案可复用的结构要对比支撑择优选取」

> 本文只记想法和候选设计；没有改代码、没有升版本。§1–§9 写于 2026-12-25；§10 写于 2026-12-26；§11、§12 写于 2026-12-27；§13 写于 2026-12-27；§14 写于 2026-12-28；**§15 写于 2026-12-28，补查 §1–§9、§11、§12、GRW-06/11/16 的支撑**。所有引用只写摘要能确认的原话/数字；§15 明确标出支持、间接依据与反证；仍无本地实现与对照实验。
> **§16/§17 写于 2026-12-28，记录 A/B 自演化与无惰性模块复查；无代码改动。**
> **工程化方案：** 2026-12-28 已将 GRW-01~18 整理为可实施、分阶段的 [plan-engineering-upgrade.md](plan-engineering-upgrade.md)（v0.13 · A 默认 auto、B 开关默认 false 且 B 非空开关、无惰性模块、S0–S15 分步（S6 拆为 S6A/S6B，共 17 步）+ E01–E22 支撑索引；仅方案，无代码改动）。

## 1. 一句话

群主做「统合 / 元认知」层：周期汇总各模块的账本，把可复用经验分发给各自的层；其中经跨模块证据支持的部分，走**自动门禁**沉淀为人格的慢变更。**全程不走人工确认**，但自动不等于无条件写入——检查不过就不改，改了要能审计、能回滚。

## 2. 用户口径（硬要求）

1. **不能走人工确认**：不能设计成每改一次人格就等用户点一下。
2. **检查尽量自动化**：原来靠人看的 `propose → confirm` 要换成可复算的自动门禁。
3. **不能取消检查**：自动门禁失败就保持原状；成功才能升级。
4. **可审计、可回滚**：每次自动变更要能说清依据、改了什么、为什么通过，并能退回上一份。
5. **暂不实施**：先把想法记全，等想法积累后再查支撑，够格才进入升级计划。

## 3. 现状边界（为什么需要另起一层）

- **群主现在只是只读统计卡**：读 7 个模块（反思、学到、成功、梦、未解、规则史、想起）已取回的数据，出计数和异常点名；不调模型、不写回、不驱动任何模块。
- **人格现在负责「是谁 / 怎么说话 / 哪些边界」**：`persona`（助手）与 `human`（用户画像）两块，约 672 字；每轮以稳定段注入主模型系统提示；也进入桌宠/吐槽提示词。它**不负责**任务能力，不直接吸收各模块统计。
- **人格变更现在必须人工确认**：agent 可以 `propose`，但只有用户 `confirm` 才写入；`human` 块 agent 不能改；有快照、历史、偏移检测、锁定短语、字数预算。这是本次要重新设计的地方，但只能靠自动门禁替代，不能取消保护。
- **各模块已经在各自积累**：准则本按 helpful / harmful 涨落并自动升正弱准则；成功轨迹进技能库；纠正 → 反思 → 学习候选 / 语用模式；梦、未解、想起等也有独立账本。
- **已有半个「人格沉淀」钩子但不完整**：纠正反思出的 pattern 会 `persona.upsertFact('persona', …)`，同时镜像写进 memory；但这些 `facts` 不进 `persona.render()`，插件里仍是过渡状态。
- **沉积层明确不生成人格描述**：`sediment.ts` 只累加四维状态，不改事实库、不回写记忆。
- **群主和人格目前没有写路径连接**。

## 4. 目标结构（候选）

### 4.1 群主 = 统合 / 元认知层（只读）

按周期（如按天 / 按周）汇总各模块账本与状态，产出：

- 成长摘要：这段时间各模块发生了什么变化
- 变化来源：哪些准则被停用、哪些学习候选被拒、哪类纠正反复出现
- 待沉淀信号：哪些模式值得进入准则 / 技能 / 语用模式 / 人格候选
- 风险信号：人格待审、漂移、证据断裂、某模块长期只增不改

这一步先做确定性统计与可复算的摘要；模型只能做可选的润色/判断，**不直接写人格**。

### 4.2 沉淀路由：不同东西进不同的层

| 信号 | 去哪一层 | 说明 |
|---|---|---|
| 「遇到 X 情况该怎么做」且可复用 | 准则本 / 学习候选 | 可执行规则，按反馈涨落 |
| 成功任务的可复用流程 | 技能库 | 先有轨迹验证 |
| 带场合的语用教训（pattern） | 语用模式 / 人格结构化 facts | 现有 `persona.upsertFact` 是入口，但仍是过渡态 |
| 说话口吻、用词习惯 | 语感 / 风格 | 不混进人格正文 |
| 长期身份、偏好、做事原则、边界 | **人格慢变更** | 只收跨模块、长周期、经自动门禁的证据 |
| 用户是谁 | `human` 块 | **不自动改**；只由用户侧维护 |

### 4.3 人格慢沉淀

- 只接受跨模块重复出现的证据，例如：同一类纠正反复出现且后续行为改善；某类成功模式稳定复用；同一协作偏好跨多个任务被验证。
- 变更幅度小、可解释、引用具体模块条目；不把原始聊天、被拒候选、单次反思直接灌进人格。
- `human` 块不自动改；边界 / 锁定短语不可自动删；超预算拒绝；事实与推断分开，不把推断写成确定事实。
- **没有人工确认按钮**：候选人格修订只要通过自动门禁就自动生效；门禁失败保持原状。

## 5. 自动门禁（本方案的核心，草案）

> 具体阈值待支撑检索和真实数据基线后再定；本轮不拍脑袋写死数字。

| 门 | 检查什么 | 失败时 |
|---|---|---|
| **证据门** | 是否有 >=N 个独立来源 / 跨时间重复 / 支持与反对证据；是否混入被拒候选、单次噪声、未验证反思；是否与立场 `forbid` / 硬边界冲突 | 不生成候选 |
| **回归门** | 候选与当前人格的 diff 是否在限额内；边界 / 锁定短语是否仍在；字数是否超预算；与准则本、立场、语感是否矛盾；`human` 是否被改 | 拒绝本次变更 |
| **验证门** | 影子运行 / 固定用例回放 / 对照评估：行为是否不回退；确定性检查优先，低成本模型判官只能作为附加信号，不能单独放行 | 不生效 |
| **发布门** | 灰度生效 + 观察窗；变更前冻结快照；观察窗内若重复纠正率、有害率、漂移告警等变差 | 自动回滚到上一快照 |
| **审计门** | 每次通过 / 拒绝都写审计：候选文本、证据来源、diff、检查结果、回滚点 | 记录失败则本次不得生效 |

原则：**人工确认改为自动门禁，不是取消检查；模型自评不能替代可复算的检查。**

## 6. 现成可复用零件（只记录，不代表够用）

- `src/persona.ts`：人格 / 用户画像两块、历史、快照、提案、锁定短语、字数预算；
- `src/persona_drift.ts`：人格快照与偏移检测；
- `src/bias_audit.ts` / `src/ab_test.ts`：人格偏差审计、人格效果 A/B 模板（只出 prompt / 算分，不自动跑模型）；
- `src/sediment.ts`：四维状态只给数、明确不生成人格描述（这个边界要保留）；
- `src/routes.ts` 纠正链中的 `persona.upsertFact('persona', …)`（pattern 写入，过渡态）；
- 现有成功轨迹 → 技能、纠正 → 反思 / 学习候选、准则本反馈等积累链路。

## 7. 待查支撑 / 开放问题（下一步才做）

1. 自动改写「自我模型 / 人格」是否真有行为或能力提升，还是只改变自我描述（persona 提示 vs 实际行为）？
2. 哪些内容该进人格正文，哪些留在准则本、技能、语用模式、语感、沉积层？不能把「进步」全塞进人格。
3. 「进步」用什么客观指标衡量：重复纠正率、任务成功率、有害率、漂移度；如何避免模型自评循环。
4. 自动门禁的阈值、成本、误杀 / 漏放风险；确定性检查与 LLM 判官的分工与边界。
5. 如何防止错误反思 / 被拒候选进入人格形成反馈回路；旧证据过期、冲突、遗忘怎么处理。
6. 隐私：`human` 块与用户个人信息不得被自动汇总进候选、UI 或日志。
7. 自动写入后的可逆性、审计粒度、灰度期和回滚触发条件。

2026-12-26：已对「注入开关自动化」这个子题查了一轮（见 §10）。§7 其余问题（人格自动慢沉淀）尚未查，不编造引用。

2026-12-28：§7 其余问题已补查（见 §15 与 [research-persona-rule-guardrail-support.md](research-persona-rule-guardrail-support.md)）。要点：人格 prompt 改写不保证客观任务提升（162 角色/4 模型家族/2,410 题无整体提升）；长程人格保持不可靠（ANCHOR 轨迹准确率均值 44.4%、用户状态召回接近随机）；不能靠模型自评/内在自纠；自动门禁要有确定性检查、行为回放、影子运行、回滚与隐私访问控制。**GRW-03 只能定位为身份/边界/偏好慢变更，不能称能力提升。**

## 8. 将来验收门槛（草案）

- 全程 **0 次人工确认 / 0 点击**；自动门禁不通过时不改。
- 每次变更都能引用具体模块条目 / 数字，可解释、可回滚；边界不可删、`human` 不可改、预算不可超。
- 有固定回放 / 对照，能证明变更后行为不退化；没有可验证收益就不上线。
- 变更前后指标有基线；观察窗内变差能自动回滚。
- 所有通过 / 拒绝原因有审计记录。

## 9. 本阶段不做

- 不直接把 7 个模块的全量数据写进人格；
- 不让群主每轮调模型 / 每轮改人格；
- 不在没有自动门禁前绕过现有 `propose → confirm`；
- 不改代码、不升版本、不发版。

---

**下一步**：继续积累想法与问题；够一批后再按本文 §7 查支撑、做可行性与基线评估，决定是否升级为正式升级方案。

---

## 10. 附案：注入开关自动化（GRW-04~06，2026-12-26 查支撑）

### 10.1 用户口径

用户 2026-12-26：「这些开关肯定要做到注入里！不然做成自动的。我偏向自动，你觉得怎么样」

### 10.2 现状（代码级，2026-12-26 核过）

「默认关」的几个注入开关在 `src/plugin_config.ts` 里都是 `config.x === true`（没写 true 就是 false）：

| 开关 | 代码默认 | 关着时缺什么 | 是不是注入开关 |
|---|---|---|---:|
| `contextNotesEnabled` | 关 | `cognition_context action=note` 被拒；注记不进 dynamic 段（≤300 字） | 是（有注记才注入） |
| `skillsEnabled` | 关 | 技能匹配提示不进 hidden note（技能工具仍可用） | 是 |
| `episodesInject` | 关 | verified + active 的跨会话经验不注入（≤200 字） | 是 |
| `episodesEnabled` | 关 | 不自动采集经验 | 否（采集） |
| `sedimentEnabled` | 关 | 只停「取代事件」的记录/判定；**主注入链路不读 sediment** | 不是注入 |
| `entityAggregation` | `'auto'`（实体覆盖率 ≥10% 自动开） | 已有自动模式，保持 | 是 |

当前 profile 里 `contextNotesEnabled` / `episodesEnabled` / `episodesInject` 已被用户手动设 `true`；这里要改的是**默认值 + 自动门控**，不改用户已设的值。

### 10.3 支撑（2026-12-26 查）

> 本轮新读了 arXiv 摘要的：Self-RAG / Adaptive-RAG / SKR / Lost in the Middle / ExpeL / AWM；ACE / Dynamic Cheatsheet / Voyager / feature-flags 是本地既有记录（README / plugin_config 注释），未重新读原文。

| 论点 | 来源（arXiv 摘要原文） | 对我们的含义 |
|---|---|---|
| 无条件检索、固定条数注入反而会变差 | **Self-RAG**，arXiv:2310.11511（ICLR 2024）：*"indiscriminately retrieving and incorporating a fixed number of retrieved passages, regardless of whether retrieval is necessary, or passages are relevant, diminishes LM versatility or can lead to unhelpful response generation"* | 支持「按需判断，而不是全开」 |
| 按 query 复杂度选「不检索 / 单步 / 多步」 | **Adaptive-RAG**，arXiv:2403.14403（NAACL 2024）：用一个小分类器预测 question complexity 来选择策略 | 支持 auto 门控的方向；**它靠训练过的分类器**，我们只能先用规则/分数门控 |
| 检索并不总是有用，偶尔对原答有负作用 | **SKR**，arXiv:2310.05002：*"the retrieved knowledge does not always help and even has a negative impact on original responses occasionally"* | 同上 |
| 长上下文有位置效应（首尾好、中间差） | **Lost in the Middle**，arXiv:2307.03172（TACL 2023）：*"performance is often highest when relevant information occurs at the beginning or end ... significantly degrades ... in the middle"* | 支持「少而精 + 重要内容靠前」 |
| 经验是「回想」来用，不是全塞 | **ExpeL**，arXiv:2308.10144（AAAI 2024）：*"recalls its extracted insights and past experiences to make informed decisions"* | 支持有选择地回顾 |
| **AWM 自动注入 workflow 有负迁移实测** | **AWM**，arXiv:2409.07429；本地记录（README:675）：39.34% vs 不注入 44.78%，49.5% 的 workflow 来自失败轨迹 | **最强反证**：技能/经验不能无脑自动注入，必须过质量门 |
| 技能必须验证才可靠 | **Voyager**，arXiv:2305.16291；本地注：我们的技能是自然语言步骤、没有执行报错那种反馈 | 技能 auto 只能注入「验证过 / 有成功记录」的 |
| 每轮注坏条目比不注更差；隔 5 轮注一次才回来 | ACE，arXiv:2510.04618（README:1042 转引：66.7% vs 基线 70.7%，每 5 轮 → 76.1%） | 支持「少量 + 有反馈门」 |
| 上下文坍缩 / 预算必须盯 | Dynamic Cheatsheet，arXiv:2504.07952（README:1032：60 步 18,282 token / 66.7% → 122 token / 57.1%） | 支持总预算 |
| 新功能默认关 = 安全发布 | feature-flags 项目（本地引用）：`Safe rollout - Default off` | 是「默认关」的来历；用户已要改 auto，须用自动门控顶替 |

**没有支撑的（照实写）**：

- 「开关默认 auto」本身没有论文，是用户「少操作 > 多按钮」的产品选择；
- 上面都是英文 QA / 网页导航场景，Self-RAG、Adaptive-RAG 还需要训练模型；**没有一条证明「规则门控 + auto 默认」在 DSH 工具调用场景有收益**；
- 所有阈值（相似度 0.3、覆盖率 10%、字数预算）仍是工程取值（E3）。

### 10.4 候选设计：auto 门控，不是全开

配置从 boolean 扩成三态：`auto | on | off`，默认 `auto`。

| 开关 | auto 时怎么做 |
|---|---|
| `contextNotesEnabled` | 工具可用；**有非空注记才注入**（≤300 字） |
| `skillsEnabled` | 只注入「匹配当前任务 + 不是灰区 + 有成功使用记录」的技能；没有就不注 |
| `episodesInject` | 只注入 verified + active 且命中主题的经验（≤200 字） |
| `episodesEnabled` | 自动采集（成本低） |
| `sedimentEnabled` | **先不动**：不是注入开关、主链路不读；等真正接进注入再说 |
| `entityAggregation` | 保持 `auto` |

auto 门顺序：**存在门 → 相关性门 → 质量门 → 总预算门 → 审计 → fail-closed**。

- 总预算优先级：准则本 > contextNotes / episodes > 技能 > 语感；
- 不额外调 LLM（确定性规则）；拿不到数据 / 失败就跳过，不影响主流程；
- 手动 `on/off` 仍可覆盖；auto 开关动作写日志（何时、因为什么）；
- 旧 profile 的 boolean 写法要兼容（true→on，false→off，缺省→auto）。

### 10.5 待查 / 待验证

- 有数据后跑对照：同一批任务 auto vs 全量注入 vs 全关，量成功率、重复纠正率、token 成本；
- 「质量门」用什么：`skills` 的 pulls / successRate / alpha-beta 够不够；`episodes` 的 verified/active 可不可靠；
- 阈值全是工程默认，需基线校准。

### 10.6 验收门槛（草案）

- 0 人工步骤；默认 auto 下没数据时零注入、有数据时按门注入；
- 每轮能查（**上下文账本**）：注入了哪些块、多少字、命中/落选原因、谁被总预算挤掉；不超总预算；auto 判定不调模型；旧配置不破。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-04** | 注入开关由 boolean 默认 false 改三态 `auto`（默认 auto） | 用户口径 + Self-RAG / Adaptive-RAG 方向支撑 | B（方向） | 中 | 想法·已查支撑·待做 |
| **GRW-05** | auto 门控：存在 / 相关 / 质量 / 总预算 / 审计 / fail-closed | 同上 + AWM 负迁移 + ACE 坏条目 | B（方向） | 中 | 想法·已查支撑·待做 |
| **GRW-06** | 阈值与质量门的数据校准（auto vs 全开 vs 全关） | 方法：RRSI δ 基线重复评估 + Howard 1810.08240 confidence sequence + Hyperband 1603.06560；无本插件数字，需本地对照（§15.4） | 待定 | 中 | 方法已查·等本地数据·未实施 |

### 10.7 参考（2026-12-26 查）

- Self-RAG: https://arxiv.org/abs/2310.11511
- Adaptive-RAG: https://arxiv.org/abs/2403.14403
- SKR: https://arxiv.org/abs/2310.05002
- Lost in the Middle: https://arxiv.org/abs/2307.03172
- ExpeL: https://arxiv.org/abs/2308.10144
- Agent Workflow Memory: https://arxiv.org/abs/2409.07429
- ACE: https://arxiv.org/abs/2510.04618
- Dynamic Cheatsheet: https://arxiv.org/abs/2504.07952
- Voyager: https://arxiv.org/abs/2305.16291

**用户口径（2026-12-27）**：第 2 条「注入开关自动化 + 上下文账本」计入升级想法——即本节 GRW-04~06（含 10.6 的上下文账本验收项）。同日追加「所有功能不能默认关要调自动」——范围从注入开关扩到**全量默认关功能**，见 §13；GRW-04~06 保留为注入部分。

---

## 11. 附案：项目规则按路径触发（GRW-07，2026-12-27 记想法）

### 11.1 用户口径

用户 2026-12-27：「2、3计入升级想法」。本条是 2026-12-27 对比 Claude Code 时提到的第 3 条：**项目规则按文件路径触发**。

### 11.2 现状与先例

- **我们现在的注入只按主题/语义过滤**（`injectTopicScoped` + `topics.match`），没有「改到哪类文件才加载哪条项目规则」这一层。
- **Claude Code 已有产品先例**（官方文档，2026-12-27 查）：
  - `.claude/rules/` 下放规则文件；不带 `paths` 的启动时加载；带 `paths` frontmatter（如 `src/api/**/*.ts`）的**在 Claude 读、写、编辑到匹配文件时才加载**；
  - 官方把好处写成减少上下文占用/噪声：路径作用域规则只在处理匹配文件时进上下文。
  - 来源：https://code.claude.com/docs/en/memory.md （Organize rules with .claude/rules/、Path-specific rules）；https://code.claude.com/docs/en/features-overview.md （context cost）。
- **DSH 0.4.0-alpha.2 侧**：插件可通过 `tools/pre-execute` / `tools.guard` 拿到工具名和参数（`exec.arguments`，`src/index.ts:963–1009`、`1011–1109` 已在用），具备按路径判定的入口；不需要宿主新增接口。**没有做本地验证**。

### 11.3 候选设计（只是想法）

1. **规则存本地**：`~/.dsh/cognition-engine/` 下一个 JSON/Markdown 文件（或工作区内的规则文件），每条 = `id + paths(glob) + text + enabled + origin`；零外部依赖，用户可读可改。
2. **触发**：插件在工具调用事件里看到读/写/编辑的文件路径（工具参数里的路径字段）；记住本轮碰过的文件；**只有路径命中规则才把该规则放进下一轮动态上下文**，没碰就不注入。
3. **优先级与预算**：路径规则 > 语义主题规则（更具体）；仍受总注入字数上限约束；单轮最多 N 条；同一条不重复注入。
4. **只认明确命中**：glob 匹配失败/拿不到路径/工具参数格式不认识 → 不注入（fail-closed），不猜语义；只靠 shell 命令间接改文件的情况第一版先不触发，并在账本里注明。
5. **审计**：上下文账本里写清「哪条规则、因哪个文件路径、命中还是落选、占多少字」。

### 11.4 待查 / 待验证

- 这是 Claude Code 的产品先例，不是收益证据；**尚无本地对照**：加路径规则 vs 只靠主题过滤，谁更少噪声、更有用，需要基线。
- 规则文件放插件数据目录还是工作区（能否随项目共享/提交）待定。
- 工具参数里的路径字段在 DSH 各文件工具/`pwsh` 下是否都有、格式如何，需要实测。
- 与现有主题注入、`cognition_context` 动态段、总预算的边界要接进 §10 的门控里统一算。

### 11.5 验收门槛（草案）

- 路径不匹配时零注入、零额外 token；匹配时只在相关步骤注入；
- 不额外调 LLM；不改现有对非路径规则的注入；总预算不超；
- 每条注入都可追溯到规则 id + 命中路径；解析/匹配出错 fail-closed，不阻断主流程；
- 旧配置/旧数据不受影响。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-07** | 项目规则按路径触发（glob 匹配文件被读写编辑时才注入） | Claude Code `.claude/rules` 的 `paths` 产品先例；**AGENTS.md 实证 2602.11988：任务成功率无普遍提升、推理成本 +20%+；指令文件维护实证 2611.02383：16.1% 内容不一致、42.2% 多格式并存（§15.2）**；无本地收益数据 | 待定 | 中 | 想法·已查支撑（直接证据偏负/不足）·未定级·未实施 |

---

## 12. 附案：立场 → 工具护栏（GRW-08，2026-12-27 记想法）

### 12.1 用户口径

用户 2026-12-27：「1也记升级想法」。本条是 2026-12-27 对比 Claude Code 时提到的第 1 条：**把立场里的 `forbid` 接进工具调用前的护栏**；同日用户问「1这个只有拒绝可以用吗」，确认处置不限于拒绝。

### 12.2 现状（2026-12-27 代码级核对）

- **插件不是没有工具拦截，已有一条**：
  - 准则本里 `enforce` / `audit` 的条目，走 `tools/pre-execute`：工具名 + `JSON.stringify(arguments)` 拼成文本交给 `playbook.checkToolCall`；命中 `enforce` 返回 `{ kind: 'deny', reason }`，`audit` 只记违反；写 `playbook.violation` 审计（`src/index.ts:963–1009`）。
  - 另有一层 `tools.guard` 风险分级（GUARD-03）：`toolGate` = off / audit / block + `toolGateAllow`，未知风险按高危；再加 `toolRestrict: 'chat'` 闲聊时拒掉部分干活工具（`src/index.ts:1011–1109`、`src/tool_risk.ts`）。
- **缺的一环**：用户亲手写的「立场」里的 `forbid`（`cognition-stance.json`，带 `deny` 命中词）目前只用于「自动学习候选不入库」和「语感样本注入前过滤」（`src/stance.ts`、`src/render_injected_context.ts:98–116`、`src/routes.ts:3764` 附近），**没有接到工具执行前**。所以「未经我确认就发版/推送/删数据」写进立场，现在只能提醒模型，不能拦动作。
- 宿主接口（DSH 0.4.0-alpha.2 的 `tools/pre-execute` 契约）：**Allow, deny, cancel, or ask before dispatch**；`next()` = 放行；`deny` 可带 `reason` / `info`；`ask` 返回 `{ kind: 'ask', reason, displayReason }`，**没有审批支持时 `ask` 按拒绝处理**；**不允许改写 `exec.arguments`**（日志与呈现必须和实跑一致）。`ask` 的形状在 `dsh-experimental-auto-review` 中已见实例。

### 12.3 候选设计（只是想法）

1. **把立场条目接进 `tools/pre-execute`**：对 active 的 `forbid`，用它的 `deny` 命中词去匹配「工具名 + 参数 JSON」，与现有准则本拦截同一入口；不新增宿主接口、不调模型、不做语义推断（只明确词命中，宁可漏判不误杀）。
2. **处置不只有拒绝**，按条目可配：

| 处置 | 宿主对应 | 适用 |
|---|---|---|
| 放行 | `next()` | 没命中 / 白名单 |
| 只记录（audit） | 不拦，写审计/计数 | 观察期、`prefer` 类 |
| 提醒（软） | 立场已每轮注入系统提示；可在执行前后追加提醒 | 提醒类规则；不保证模型一定遵守 |
| 先问（ask） | `{ kind: 'ask', reason, displayReason }` | 「发版/推送/删数据前先问我」；依赖审批通道，无审批支持时变拒绝 |
| 拒绝（deny） | `{ kind: 'deny', reason, info? }` | 绝对禁止（擅删数据、擅推远端） |
| 自动改参数/换成安全命令 | **不支持**（pre-execute 不许改写 `exec.arguments`） | 只能拒绝并给理由，让模型改后再调 |

- 立场三类映射建议：`prefer` → 提醒/只记录；`forbid` → 可选 `ask` / `deny`（观察期可先 `audit`）；`goal` 是方向，不进工具护栏。
- 默认保守：只有用户明确列为硬禁区的 `forbid` 才 `deny`，避免静态规则过度拒绝正常操作（本地 [docs/guardrail-configurability.md](guardrail-configurability.md) 引 SafeHarbor 的 over-refusal 提醒）。
- 当前会话审批提示被禁用（运行时口径）：`ask` 在此会话会落成拒绝；要试「先问我再放行」需在审批可用的会话/策略下。

### 12.4 依据与待查

- **已有本地研究**：[docs/guardrail-configurability.md](guardrail-configurability.md) 记了 RAIL Guard（2607.16215）的「pre-tool-call evaluation reduces unsafe agent executions by 33%」与「静态规则会过度拒绝」；同文记现有护栏分层与 GUARD-01/02/03/04。**未重新读论文原文**。
- **产品先例**：Claude Code 官方 hooks 文档把「规则必须每次都执行」放在 `PreToolUse` 等 hooks 里，角色相当于这里的动作前护栏（2026-12-27 对比时查）；不等于本地收益证据。
- **没有本地对照**：立场护栏 vs 只靠提示词，误拦率、漏拦率、用户确认次数都要实测。
- 待定：不同 `deny` 词误命中怎么办（如只是聊到 `git push` 不执行工具不拦；执行 `pwsh` 且命令里出现才拦）；观察期默认处置；是否把准则本 `enforce` 与立场 `forbid` 合并成一张规则视图；多词命中优先级。

### 12.5 验收门槛（草案）

- 没命中/停用条目 → 放行，不影响现有调用与既有准则护栏；命中 → 按配置的 `ask`/`deny`/`audit` 处置并写审计（哪条立场、哪个工具、命中哪个词、处置是什么）；
- 不调模型；只认明确词命中；不改写参数；宿主无审批支持时 `ask` 变拒绝且有记录；
- 不破坏旧配置/旧数据；不误拦正常讨论；现有 `enforce`/`audit` 行为不变。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-08** | 立场 `forbid` 接进工具调用前护栏，支持 audit / remind / ask / deny 处置（不只拒绝） | 本地 `guardrail-configurability.md` + DSH `tools/pre-execute` 契约 + Claude Code hooks 先例；**RAIL Guard 2607.16215（动作前评估 -33% 不安全执行）、Progent 2504.11703（符号规则+确定性检查+只自动收缩权限）、SafeHarbor 2605.05704（动态规则防过度拒绝）、AgentSpec 2503.18666（运行时 DSL，>90% 代码 agent 不安全执行被阻止）**（§15.3）；无本地收益数据 | 待定 | 中 | 想法·已查支撑·未定级·未实施 |

---

## 13. 附案：全量默认关功能 → auto（GRW-09~11，2026-12-27 查支撑）

### 13.1 用户口径

用户 2026-12-27：「所有功能不能默认关要调自动，先查相关支撑记升级想法吧」。这是对 §10（只谈注入开关）的扩展：**所有默认关的功能开关都要改成默认 `auto`，由条件自动决定开或不开，不再靠默认关着等人手动开。**

### 13.2 现状：默认关清单（2026-12-27 代码级审计）

**配置（`src/plugin_config.ts`，`config.x === true` 才是开）**

| 开关 | 默认 | 关着时缺什么 | 类别 |
|---|---|---|---|
| `contextNotesEnabled` | 关 | `cognition_context action=note` 被拒；注记不注入 | 注入 |
| `skillsEnabled` | 关 | 匹配的技能提示不注入（技能工具仍可用） | 注入 |
| `episodesEnabled` | 关 | 不自动采集跨会话经验 | 采集 |
| `episodesInject` | 关 | 已验证经验不注入 | 注入 |
| `wikiIncremental` | 关 | 主题 wiki 不自动增量刷新（空数据上自动刷会噪） | 维护（可能调模型） |
| `autoReflect` | 关 | 巡逻发现逾期任务不自动复盘（一次 3 次模型调用 ≈3100 tokens） | 成本型（调模型） |
| `reflectionMode` | `off`（代码注释/归一化默认） | 反思引擎关闭（可选 local/real） | 成本型（调模型） |
| `sedimentEnabled` | 关 | 只停「取代事件」记录/判定；主注入链不读；弱支撑 + 影子期 | 观察/弱支撑 |
| `petLink` | 关（注释明确默认关） | 与 dsh-pet 的主动联动关闭 | 主动/集成 |
| `recordOnly`（主动发言） | `true`（`proactive.ts:11,68`：只记录不真发言） | 主动发言闸门不真发 | 主动 |

**运行时设置（`src/settings.ts` / `src/index.ts:849–860`）**

| 开关 | 默认 | 说明 |
|---|---|---|
| `learnLevel`（合并 `autoLearn` + `deepResearch`） | `off` | 联网学习/深研默认关；三档 off/fast/deep |
| `autoRevise` | `false`（`saved.autoRevise === true`） | 自动修订默认关；已有门槛 `shouldAutoRevise`、存档/回滚 |

**例外，不是“默认关的功能开关”，不混进同一刀切**

| 项 | 为什么 |
|---|---|
| `injectionOnly`（默认 false） | 部署模式：给 preset 挂只读第二实例用，避免双写同一数据目录，不是效果开关；应按挂载位置自动判定或保持显式 |
| `agentsFileSync`（默认 false） | 会写用户全局 `~/.dsh/AGENTS.md`；首次静默新建不合适，先标记待用户拍板（可做“已有 cognition 段才自动维护”） |
| `strictBoundaries`（默认 false） | 人格边界锁，不是功能开关；用户 2026-11-29 明确选择默认不锁，不擅自改成自动上锁 |

**已是默认开、不在改动范围**：`autoFeedback`、`personaEnabled`、`styleEnabled`、`waitPromptEnabled`、`autoArchive`、`autoAccept`、`entityAggregation: 'auto'`、`reflectionFailClosed`、`cpeStrictGate` 等。本机 `cognition-settings.json` 当前是 `learnLevel: deep`、`autoRevise: true`；本项改默认值，不改用户已存的值。

### 13.3 支撑（2026-12-27 查）

**本轮新读的 arXiv 摘要原文**

| 来源 | 摘要原文/数字 | 对我们的含义 |
|---|---|---|
| **RouteLLM**，arXiv:2406.18665v4（2024-06-26，v4 2025-02-23） | *"router models that dynamically select between a stronger and a weaker LLM during inference, aiming to optimize the balance between cost and response quality"*；*"reduces costs-by over 2 times in certain cases-without compromising the quality"* | 支持“按需自动选便宜/更强档”，对应联网学习 `auto` 在 fast/deep 间选；**它用偏好数据训练路由器**，我们没这类数据，第一版只能用确定性规则，不能套它的数字 |
| **FrugalGPT**，arXiv:2305.05176（2023-05-09） | *"learns which combinations of LLMs to use for different queries in order to reduce cost and improve accuracy"*；匹配最强单模型时最高省 98% 成本，或同成本准确率 +4% | 支持“先便宜后升级/成本预算自动决策”，对应反思、深研等成本型功能 auto；同样是学出来的级联，不是免费得到 |

**复用 §10 已读支撑**：Self-RAG（无条件检索/固定注入会变差）、Adaptive-RAG（按复杂度选不检索/单步/多步）、SKR（检索不总是有益）、Lost in the Middle（首尾好中间差）、ExpeL（选择性回顾）、AWM（未验证 workflow 注入 39.34% vs 不注入 44.78%）、ACE（每轮注坏条目 66.7% vs 基线 70.7%；每 5 轮 76.1%）、Voyager（技能需验证）、Dynamic Cheatsheet（上下文坍缩/预算）、feature-flags（Safe rollout - Default off）。

**其他依据（本地既有/产品先例，未重新读原文）**：

- **When Should the Agent Speak?（TMLR）**（本地 `src/plugin_config.ts:319–323` 引用）：*intervene iff the expected benefit of acting exceeds the expected cost of interrupting*；支持 `petLink`/主动发言的 auto 必须带收益-打扰成本门与频率门，不是默认全说。
- **`docs/l3-autorevise.md`**：自动修订已有存档、标注、回滚、`autoRev.count` 上限 3、每日上限 5、冷却 24h；支持 `autoRevise` 改 auto 时把这些门当真正开关。
- **`docs/audit-evidence.md`**：沉积层四维/五分类弱支撑，观察期大概率不达标；支持 sediment 的 auto 只能是“观察/shadow 自动记录、达到门槛才可能进主行为”，不能假扮已验证。
- **Claude Code 官方文档**（2026-12-27 对比时读）：auto memory 在本地会话**默认开**，按项目自动记 `user/feedback/project/reference` 四类笔记，`MEMORY.md` 前 200 行/25KB 启动加载、主题文件按需读；说明“默认自动的记忆/上下文”有成熟产品先例，**但不是我们插件收益的证据**。

**没查到的/照实写**：

- “所有功能默认 auto”本身没有论文，是用户「少操作 > 多按钮」的产品选择；论文支持的是**按条件启用/关闭**、成本-质量自适应、质量门，不证明每个开关都该默认 auto；
- RouteLLM、FrugalGPT 是 LLM 选择/级联，不是我们这种功能开关；它们要训练数据，我们目前只有规则/阈值；
- 没有本地对照证明 auto 比默认关更好；默认关曾经的理由（防干扰/防烧 token/防弱支撑）不会因为改 auto 消失，只是改由自动门来挡。

### 13.4 候选设计：统一 auto，不是全开

1. **统一形态**：所有功能开关从 boolean 扩为三态 `auto | on | off`，默认 `auto`；旧配置兼容：显式 `true`→`on`，显式 `false`→`off`，没写→`auto`。模式型开关（`learnLevel`、`reflectionMode`）保留原有显式值，`auto` 由门控选择 off/fast/deep 或 off/real，显式值不被覆盖。
2. **统一 auto 门顺序**（与 §10 一致，按功能加专用门槛）：
   **需求/存在门 → 质量/证据门 → 能力门（模型/联网可用）→ 成本/预算/频率门 → 执行并写审计 → fail-closed（过不了就跳过，不阻断主流程）→ 效果变差/额度耗尽自动回退。**
3. **按功能分类的 auto 含义（草案）**：

| 功能 | auto 时怎么做 |
|---|---|
| `contextNotesEnabled` / `skillsEnabled` / `episodesInject` | 同 §10：有内容、相关、过质量门、预算内才注入；空/不匹配/灰区零注入 |
| `episodesEnabled` | 有事件就自动采集（成本极低，不调模型） |
| `wikiIncremental` | wiki 有数据且待刷变化 ≥ `wikiIncrementalMinChanges`（默认 3）才增量刷新；空数据不刷 |
| `autoReflect` / `reflectionMode` | 只在有逾期任务 + 真实模型可用 + 过每日/频率/预算门时做；否则只写逾期提示，不烧 token |
| `learnLevel`（含 autoLearn/deepResearch） | 先查本地；不够且允许联网 + 有搜索凭据/额度 + 过成本门才选 fast；只有多源/不一致/高不确定才升 deep；无凭据/402/额度尽就停在本地并说明原因 |
| `autoRevise` | 用现有 `shouldAutoRevise` 质量/存档/回滚/上限/冷却门当真正开关；门不过就不改 |
| `sedimentEnabled` | auto = 观察/shadow 自动记录（可先不调 LLM 判定），不接主注入；达到证据门槛前不宣称生效 |
| `petLink` / 主动发言 | 检测到 dsh-pet 且窗口可见/前景 + 收益 > 打扰成本 + 冷却/预算才允许；默认仍以只记录为主，不默认打扰 |
| `agentsFileSync` | **待定**：不静默写全局 `AGENTS.md`；候选是“已有 cognition 段才自动维护”，首次新建保留用户确认 |
| `strictBoundaries` / `injectionOnly` | 不并入业务 auto：前者是用户的安全选择，后者是部署模式（按挂载场景自动判定或显式） |

4. **不额外调 LLM 做门控**：门控用确定性规则/已有计数/预算；学出来的路由器（RouteLLM/FrugalGPT 那类）放到有本地数据之后的阶段，不硬套。
5. **成本与总预算**：所有会调模型/联网的 auto 共用一个总预算、每日上限、冷却；失败/额度不足 fail-closed 并写审计；不因某功能 auto 把总成本推高。
6. **可观测、可覆盖**：每个功能在状态面板显示「auto 判定：开/关 + 原因 + 最近触发 + 成本」；用户仍可 `on/off` 强制覆盖；auto 动作写日志，不用用户点。

### 13.5 待查 / 待验证

- 每个功能的“需求/质量门”用什么信号：反思看逾期/纠正频率，学习看缺口/成本/多源分歧，自动修订看 `shouldAutoRevise` 计数——都要逐项定；
- 本地对照：逐功能 auto vs 强制 on vs 强制 off，量成功率、重复纠正、误触发、token/费用；GRW-06 只覆盖注入，这里要扩展；
- 成本型功能（`autoReflect`、`learnLevel`、`wikiIncremental`、`sediment` LLM 判定）的预算/频率上限需标定；
- `agentsFileSync` 的“自动维护已存在段”是否可接受、`strictBoundaries` 是否加入自动判别，需用户拍板；
- fail-closed 的边界：自动门误判为“关”时用户怎么看见（审计/面板提示），避免又变成“默认关但没人知道”。

### 13.6 验收门槛（草案）

- 审计清单中每个默认关的功能开关都变成三态、缺省 `auto`；旧 `true/false` 写法不破，已存的值不被覆盖；
- 默认路径 0 人工步骤；没需求/没数据/没能力/没额度时自动不启用（且说明原因），有需求且过门时自动启用；
- 门控不额外调 LLM；总预算/频率/冷却不超；失败不阻断主流程；auto 动作可审计、可解释、可手动覆盖；
- 不会因为改 auto 把弱支撑功能（沉积）悄悄接进主注入；写全局文件的 `agentsFileSync` 不被静默打开；
- 有本地基线对照（auto vs on vs off）后才谈每项的效果，不拿论文数字冒充我们的。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-09** | 全量默认关功能开关 → 三态 `auto`（默认 auto），覆盖配置与运行时设置；旧 boolean 兼容；例外单列 | 用户口径 + RouteLLM/FrugalGPT + §10 自适应检索支撑 + Claude Code auto memory 先例 | B（方向） | 中 | 想法·已查支撑·待做 |
| **GRW-10** | 统一 auto 门控：需求 / 质量 / 能力 / 成本 / 审计 / fail-closed；含成本型功能（反思、联网学习/深研、自动修订、沉积判定、wiki 增量）的预算与频率上限 | Self-RAG / Adaptive-RAG / SKR + RouteLLM / FrugalGPT + ACE/AWM/Voyager + 本地 l3-autorevise / audit-evidence | B（方向） | 中 | 想法·已查支撑·待做 |
| **GRW-11** | 全量 auto 的本地对照与阈值校准（逐功能 auto vs on vs off；与 GRW-06 合并做） | 方法同 GRW-06（RRSI δ / Howard confidence sequence / Hyperband）；无本插件数字，需本地基线（§15.4） | 待定 | 中 | 方法已查·等本地数据·未实施 |

### 13.7 参考（2026-12-27 查）

- RouteLLM: https://arxiv.org/abs/2406.18665
- FrugalGPT: https://arxiv.org/abs/2305.05176
- Claude Code memory（auto memory 默认开）: https://code.claude.com/docs/en/memory.md
- 其余同 §10.7（Self-RAG / Adaptive-RAG / SKR / Lost in the Middle / ExpeL / AWM / ACE / Dynamic Cheatsheet / Voyager）

---

## 14. 附案：个人化 RRSI / artifact-level 自进化（GRW-12~16，2026-12-28 记想法）

### 14.1 用户口径（这条想法的来路）

用户 2026-12-28 连续要求：

1. 「https://arxiv.org/abs/2609.24972 全文学习这篇论文和公开的项目」（并要求图表都读）；
2. 「我们插件可以参考哪些？需不需要重塑插件结构？」；
3. 「不照搬有办法达到一样或者更好的效果吗？」；
4. 「可信评分当然是以用户为对象，我觉得每个用户不一样每个S也不一样，我希望这个插件面对不同用户能往不同方向rsi」；
5. 「避免跑偏这一部分要查相关论文做支撑」；
6. 「逐个替换成零依赖的本地做法也要查一下有没有比我们插件更好的做法，查论文、项目支撑」；
7. 「记升级想法，从我让你看论文到这一条」。

**核心口径：S 以每个用户为对象（S_i），不同用户目标不同，插件按各自方向演化；不照搬 RRSI 的 Python/Vertex/benchmark/git worktree，不运行时自改源码；零依赖本地落地；先查支撑再记想法，不夸大验证。**

### 14.2 RRSI 学习结论（已全文读过）

- 论文/项目：RRSI（arXiv:2609.24972v3，ICLR 2027 接收见 README 更新）、仓库 `github.com/google-research/rrsi`、项目页 `regularized-rsi.com`；正文/附录/4 图/9 表 + 核心 `rrsi/*.py` 已读；未跑端到端（本机无 Python/Vertex/benchmark 环境）。详见 [research-rrsi-2609.24972.md](research-rrsi-2609.24972.md)。
- 核心不是限制可改什么，而是**正则化搜索轨迹**：提案侧 3 项（退火编辑预算 b_t、证据感知信用分配、停滞时结构化探索），选择侧 4 项（critic 泄漏筛选、噪声下限、成本门/带内规则、结构修剪）再加域护栏；防止有限 evolve 集上的自适应过拟合。
- 数字与边界：最大 evolve +6.0、OOD +4.3；**省 30%/36% token 是相对无正则进化（3.80M→2.42M），相对未进化 H0（1.56M）反而多约 55%**，不能写成“比不进化省钱”；L0/L1/L2 只是类比，不是范数惩罚目标。
- 判断：**不整体照搬，不整体重塑插件结构**；只借机制建三个局部边界：测量层、演进台账、准入/淘汰层（见 14.4）。

### 14.3 为什么不用重塑结构

- 现有 TS/JSON/路由/测试/发布和 140 模块结构能继续用；RRSI 是 Python + Vertex AI + benchmark + git worktree 的离线研究流水线，搬整套成本高、破坏数据/接口兼容风险大。
- 插件的问题不是“目录不够好”，是缺可复算的本地 S、候选台账和自动产物的准入/淘汰；应加在局部边界里，**不要往 `index.ts` 再堆逻辑**。
- 不做运行时自改源码；只处理数据产物（自动生成的准则、技能、人格提案、上下文注记）。

### 14.4 候选设计：个人化、零依赖的 artifact-level 自进化

#### A. 个人化 S_i（测量层）

- **三层**：
  1. 全用户硬约束（不编数据、不丢用户数据、不可逆动作先问、成本/时间上限）不可被 S_i 优化掉；
  2. 每个用户自己的目标 S_i：从显式立场（goal/prefer/forbid）、明确纠正/采纳/回退/改稿行数中学习偏好维度（如自动 vs 先问、简短 vs 完整、速度 vs 核对）；存成可读可改的“优化方向”，不是暗箱画像，不给人打分；
  3. 本地噪声/预算/门控按用户算（δ_i、成本上限、时间窗独立），不跨用户共享或排名。
- **避免跑偏的硬规则**（已查支撑，详见 [research-personal-rsi-guardrails.md](research-personal-rsi-guardrails.md)）：
  - 显式用户话语（干净反馈）权重高于行为推断；一次“ok”不能直接固化（CleanRM 2610.21138；Gao 2210.10760；Skalse 2209.13085；CriticGPT 不适用自评；Self-Preference Bias 2410.21819 支持不让模型自评当最终分）；
  - S_i 带时间窗/衰减/不确定状态；用户改口立即覆盖旧推断（Adaptive Personalization 2610.40930；D-UCB/SW-UCB，Garivier & Moulines 2011）；
  - 用**未来/留出个人任务**验收，不用生成候选的同一批任务自证（RRSI 2609.24972；LongMemEval 2410.10813 补信息抽取、多会话推理、时序推理、知识更新、拒答五维）；
  - 初期数据不够只 **shadow**（只提候选、记账、不生效）；用历史日志离线评估注意分布偏差（Doubly Robust 1103.4601），没证据不自动启用；
  - 每个方向可见、可改、可停、后果可见（Amershi et al. CHI 2019 G8/G9/G16：efficient dismissal / correction / convey consequences）；用户显式纠正优先于旧推断；
  - 自产自收/自评会漂移（Self-Preference Bias 2410.21819；MAD 2307.01850 仅图像类比，不能当 LLM 直接证据）。
- **诚实**：无论文直接验证“每个用户不同 S_i 的 RRSI”或“LLM 记忆插件 shadow”；以上为跨领域证据 + 工程推论，先本地对照。

#### B. 八个环节的本地做法与更优替代（详见 [research-zero-dep-better-alternatives.md](research-zero-dep-better-alternatives.md)）

| # | 环节 | 本地零依赖做法（上一轮） | 查到的更优做法（本轮） |
|---|---|---|---|
| 1 | 演化对象 | 准则/技能/人格提案/注记，不动源码 | 准则/注记/人格用 **ACE** 式增量 playbook（防上下文坍缩；agent +10.6%、finance +8.6%）；prompt/技能候选借鉴 **GEPA** 语言反思 + Pareto 前沿（超 GRPO 平均 6%、最多 20%、rollout 少至 1/35，代码 github.com/gepa-ai/gepa）；技能实践验证借鉴 **SkillWeaver**（相对成功率 +31.8%/+39.8%） |
| 2 | 模型 | 现有 llmProvider/llmModel 或纯规则，离线跑 | 生成者 ≠ critic；确定性验证/执行优先；独立 LLM critic 仅作语义筛并带证据/可弃权；CriticGPT 显示独立 critic 有效但会幻觉 bug，人机团队更好；Self-Preference Bias 禁止同模型自评当最终分 |
| 3 | 评估集 | 本地真实任务（改稿 diff、发版六步、重复纠正、成功轨迹）+ held-out | 保留个人任务为主 S_i；用 **LongMemEval** 五维补盲区（信息抽取/多会话推理/时序推理/知识更新/拒答；500 题、持续交互约 -30%）；开源代码 github.com/xiaowu0162/LongMemEval；公共 benchmark 只作设计清单/smoke |
| 4 | 版本/回滚 | 原子写、快照、审计、旧值/新值/假设/结果 | **append-only 账本 + 不可变快照 + 派生索引**；账本记事实、快照负责恢复；学 **Zep/Graphiti** 双时间（何时为真/何时得知，矛盾时关闭旧事实但不删；Zep 论文 DMR 94.8% vs 93.4%、LongMemEval 最高 +18.5%）；零依赖用 JSONL+sha256，不引 DB |
| 5 | critic | 确定性规则先，可选 LLM 审，fail-closed | **确定性验证/回放 → 独立 LLM critic（引用 diff 证据、可弃权、不直接否决）→ 高风险人工/多模型抽检**；CriticGPT（2407.00215，critique 63% 情况优于人类 critique，但会编造 bug）；LLM 不做最终 S_i |
| 6 | 噪声/成本门 | δ 同基线重复测得；token/时间超预算不接纳 | 离线一轮用 RRSI 式 δ；长期连续自动门用 **time-uniform confidence sequence**（Howard et al. 1810.08240，随时看一致有效、非渐近；小样本更宽更保守）+ 硬成本预算；多目标用 Pareto，不把 S_i 硬折成一维成本换算 |
| 7 | 预算/探索 | 每轮少量改动，停滞轮换未试组件，只离线 | **Hyperband/successive halving 多保真早停**（1603.06560：便宜阶段淘汰差的，幸存者全量评估；在深学/核问题相对 BO 最高约一个数量级加速）；探索用现有 Thompson 采样；候选池用 Pareto 保留互补者 |
| 8 | pruner | 自动生成物近期无正收益 → 归档（可恢复），用户手写永不动 | **Pareto 支配才归档**（避免单标量 `g_t<=0` 误杀“更慢但更准”的互补技能）；借鉴 ACE bullet 计数、MemoryBank 2305.10250 时间+重要性遗忘；只对自动生成物、软删除、保留人工内容 |

#### C. 推荐落地顺序（不整体重构）

1. **测量层**：个人 S_i 定义 + 干净/噪声信号分级 + 时间窗/不确定 + 留出未来任务 + LongMemEval 五维补充 + δ_i。
2. **账本**：append-only `cognition-evolve-ledger.jsonl`（component、hypothesis、evidence、旧新文本/diff、S/C、verdict）+ 不可变快照 + 回滚句柄。
3. **分层 critic**：确定性验证/回放 → 独立 LLM critic（证据+弃权）→ 高风险抽检；LLM 意见不进最终 S_i。
4. **演化器**：准则/注记/人格先 ACE 式增量（小步、保留细节、计数）；prompt/技能候选再试 GEPA 式反思 + Pareto；技能尽量带可验证样例/练习（SkillWeaver），不强求全部 API 化。
5. **门控**：离线 δ_i、线上 anytime-valid 区间、硬成本/频率预算；多保真两级筛查（rule+critic+1~2 代表任务 → 幸存者全量）。
6. **pruner 最后开**：Pareto 支配 + 软删除 + 可恢复；用户手写/人工来源条目永不动；默认 shadow 直到本地对照证明增益。

#### D. 不做（本轮明确不进入）

- 不改插件源码/不运行时自改代码；不引入 Python、Vertex AI、外部 DB、向量库或外部服务；
- 不把 RRSI 的 30%/36% token 说法当“比不进化省 token”；不把论文数字当本插件收益；
- 不在没有本地 S_i 对照前自动采纳/自动删任何条目；不建跨用户总分/画像/排行。

### 14.5 支撑、边界与未验证（总表）

| 主题 | 来源 | 支持到哪 | 边界 |
|---|---|---|---|
| 正则化搜索/留出 | RRSI 2609.24972（全文+仓库） | 提案/选择正则化、噪声带、成本门、pruner、OOD 留出 | harness 代码 + 8 benchmark；非个人 S_i/插件 |
| 语言反思/Pareto | GEPA 2507.19457（ICLR 2026 Oral；代码 gepa-ai/gepa） | prompt/技能候选的语言反思 + Pareto 保留互补 | prompt 任务；不直接证明记忆/技能数据产物 |
| 增量 playbook | ACE 2510.04618（ICLR 2026） | 结构化增量更新防上下文坍缩、计数、执行反馈 | 特定 agent/finance benchmark；无本插件实测 |
| 技能实践 | SkillWeaver 2504.07079 | 技能通过实践固化为可验证 API、可迁移 | Web 导航；自然语言技能未验证 |
| 长期记忆评估 | LongMemEval 2410.10813（ICLR 2025；代码 xiaowu0162/LongMemEval） | 五维记忆能力、持续交互准确率约 -30% | 公共 benchmark，不是个人 S_i |
| 时间账本 | Zep 2501.13956 | 双时间/历史关系保留、旧事实关闭不删；DMR/LongMemEval 数字 | 图数据库服务；只借思想 |
| 独立 critic | CriticGPT 2407.00215；Self-Preference Bias 2410.21819 | 独立 critic 有效但会幻觉 bug；模型自评有偏 | 代码 critic/RLHF 训练；非我们 critic |
| 反馈噪声/过优化 | CleanRM 2610.21138；Gao 2210.10760；Skalse 2209.13085 | 偏好反馈有噪声；代理过优化会伤 true reward；reward hacking 形式化 | v1 预印本/合成 gold/理论；具体“一次 ok≠满意”无直接实验 |
| 个人化/偏好变化 | Pluralistic Alignment 2402.05070；Adaptive Personalization 2610.40930；D-UCB/SW-UCB（Garivier & Moulines 2011）；LaMP 2304.11406 | 偏好异质、会变/不确定/显式修改；滑窗/折扣；用户 profile 差异 | 路线图/预印本/bandit 理论；非 per-user RRSI 验证 |
| 自评回环 | Self-Preference Bias 2410.21819；MAD 2307.01850 | 自评偏；自消费缺 fresh real data 会退化 | MAD 为图像生成类比，非 LLM 直接证据 |
| shadow/离线评估 | Doubly Robust 1103.4601 | 历史日志评估新策略，分布偏差/DR 校正 | 2011 contextual bandit；LLM 插件 shadow 无直接论文 |
| 用户可见/可改/可停 | Amershi et al. CHI 2019（DOI 10.1145/3290605.3300233） | 18 条人机交互准则，G8/G9/G16（可忽略、可纠正、后果可见） | UX 准则，不是自进化效果证据 |
| 连续统计门 | Howard et al. 1810.08240 | confidence sequence 对无界时间一致有效、非渐近 | 统计方法；不是“自动更好”证据，小样本保守 |
| 多保真/早停 | Hyperband 1603.06560 | 自适应资源分配/早停，纯探索无限臂 bandit；部分问题约一个数量级加速 | 超参搜索；工程类比 |
| 遗忘/衰减 | MemoryBank 2305.10250 | 时间 elapsed + 相对重要性遗忘/强化 | 早期长期记忆工作；常数不可照搬 |

**总边界**：以上都是论文/项目证据或工程类比；**没有本地实现、没有本地对照、没有 per-user S_i RRSI 的直接验证**。先做 GRW-12/13（测量、账本），再做 critic/门控/pruner，任何自动改变前都能回滚、可 shadow。

### 14.6 验收门槛（草案）

- 每个用户 S_i 独立存储/计算，不共享/排名；有可读的优化方向 + 最近证据；用户能改/停/回退；显式用户口径覆盖推断。
- 任何自动候选都有台账（component/假设/证据/旧新/结果/verdict）和可恢复快照；默认 shadow；未过门不生效。
- 评估分生成集与未来/留出集；LongMemEval 五维覆盖可见；LLM 自评不作为最终验收。
- critic 分层可审计；确定性检查先行；LLM critic 有证据引用/弃权；高风险有抽检。
- 零新增依赖（仅 TS + 本地 JSON/JSONL + 宿主现有模型路由）；运行时不改插件源码。
- 自动生成物 pruner 仅限 Pareto 支配/近期零正收益且可恢复；用户手写/人工来源永不自动删。
- 任一自动方向变差、超预算或用户否定时能停/回退；旧配置/旧数据兼容。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-12** | 个人化测量层：每用户 S_i（显式立场 + 干净/噪声反馈分级 + 时间窗/不确定 + 留出未来任务 + LongMemEval 五维 + δ_i；shadow 起步） | 用户口径 + RRSI + CleanRM/Gao/Skalse + Pluralistic/Adaptive Personalization + LongMemEval + DR + CHI 2019 | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-13** | append-only 演进台账（component/假设/证据/旧新/S/C/verdict）+ 不可变快照 + 回滚；只记自动生成物 | 用户口径 + RRSI edit history + Zep 双时间思想（本地 JSONL/sha256） | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-14** | artifact-level 演化器：准则/注记/人格 ACE 式增量；prompt/技能候选 GEPA 式反思 + Pareto；技能实践验证（SkillWeaver） | ACE 2510.04618 + GEPA 2507.19457 + SkillWeaver 2504.07079 + RRSI（只借正则化） | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-15** | 分层 critic + 门控：确定性验证/回放 → 独立 LLM critic（证据+弃权）；离线 δ_i / 线上 anytime-valid 区间 + 硬成本/频率预算 + Hyperband 式多保真早停 | CriticGPT + Self-Preference + Howard confidence sequences + Hyperband + RRSI | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-16** | Pareto 修剪与本地校准：只归档被 Pareto 支配/近期零正收益的自动生成物（软删除可恢复）；个人 S_i 的 auto/on/off 本地对照与阈值标定 | GEPA Pareto + ACE 计数 + MemoryBank 衰减 + RRSI/OOD 对照；阈值校准方法见 §15.4，具体数字待本地数据 | 待定 | 中 | 想法·已查支撑（方法已查·数字待本地）·未定级·未实施 |

### 14.7 参考（2026-12-28 核对摘要）

- RRSI: https://arxiv.org/abs/2609.24972 ；代码 https://github.com/google-research/rrsi ；项目页 https://regularized-rsi.com/
- GEPA: https://arxiv.org/abs/2507.19457 ；代码 https://github.com/gepa-ai/gepa
- ACE: https://arxiv.org/abs/2510.04618
- SkillWeaver: https://arxiv.org/abs/2504.07079
- LongMemEval: https://arxiv.org/abs/2410.10813 ；代码 https://github.com/xiaowu0162/LongMemEval
- Zep: https://arxiv.org/abs/2501.13956
- CriticGPT / LLM Critics Help Catch LLM Bugs: https://arxiv.org/abs/2407.00215
- Self-Preference Bias: https://arxiv.org/abs/2410.21819
- CleanRM: https://arxiv.org/abs/2610.21138
- Scaling Laws for Reward Model Overoptimization: https://arxiv.org/abs/2210.10760
- Defining and Characterizing Reward Hacking: https://arxiv.org/abs/2209.13085
- A Roadmap to Pluralistic Alignment: https://arxiv.org/abs/2402.05070
- Adaptive Personalization Under Preference Epistemic Uncertainty: https://arxiv.org/abs/2610.40930
- On Upper-Confidence Bound Policies for Switching Bandit Problems: https://doi.org/10.1007/978-3-642-24412-4_16
- LaMP: https://arxiv.org/abs/2304.11406
- Self-Consuming Generative Models Go MAD: https://arxiv.org/abs/2307.01850
- Doubly Robust Policy Evaluation and Learning: https://arxiv.org/abs/1103.4601
- Guidelines for Human-AI Interaction: https://doi.org/10.1145/3290605.3300233
- Time-uniform confidence sequences: https://arxiv.org/abs/1810.08240
- Hyperband: https://arxiv.org/abs/1603.06560
- MemoryBank: https://arxiv.org/abs/2305.10250
- 本地研究记录：[research-rrsi-2609.24972.md](research-rrsi-2609.24972.md)、[research-personal-rsi-guardrails.md](research-personal-rsi-guardrails.md)、[research-zero-dep-better-alternatives.md](research-zero-dep-better-alternatives.md)

---

## 15. 补查支撑：§1–§9 人格慢沉淀 / §11 路径规则 / §12 立场护栏 / 校准（2026-12-28）

> 用户 2026-12-28：「升级想法里没查支撑的查支撑」。本节补齐此前标为“未查支撑/待查支撑/待查”的项目；完整逐条摘要见 [research-persona-rule-guardrail-support.md](research-persona-rule-guardrail-support.md)。**不是全部正结果：有强反证和负结果，已照实标注。**

### 15.1 §1–§9 对应 §7 七个问题的补查

| §7 问题 | 依据 | 结论（含反证/边界） |
|---|---|---|
| 1. 自动改人格/自我模型能否提升行为或能力？ | **Zheng et al. 2311.10054**（Findings EMNLP 2024）：162 角色、4 模型家族、2,410 事实题；加 persona 整体不提升客观表现，单角色效果 largely random，自动挑最佳 persona 不比随机好。**ANCHOR 2607.28818**：2,008 段对话/27 人格/9 日程/3 记忆设置/4 模型；人格塌缩与行为漂移普遍，轨迹准确率均值 44.4%、用户状态召回接近四选一随机；问卷自述与 turn 行为不一致、对评审者敏感；无配置能稳定保持 | **人格改写≠能力提升**。GRW-03 只能定位成“身份/边界/偏好慢变更”；必须行为回放验证，不能靠自述/问卷；改人格有漂移风险，先 shadow、强门禁 |
| 2. 哪些进人格/准则/技能/语用/语感/沉积？ | **CoALA 2309.02427**（TMLR）：模块化记忆（working/episodic/semantic/procedural）与结构化动作空间；**SSGM 2603.11768**：记忆演化与执行解耦，consolidation 前一致性验证/时间衰减/动态访问控制 | 支持按记忆类型分流：人格=稳定身份/偏好/边界；准则/技能=程序性；语用=场合化教训；原始聊天、被拒候选、单次反思不入人格。分区是理论/治理依据，仍需本地验证 |
| 3. “进步”指标、避免自评循环 | **Huang et al. 2310.01798**（ICLR 2024）：无外部反馈时 LLM 内在 self-correction 常失败、推理性能甚至下降；**Self-Preference Bias 2410.21819**：LLM judge 偏好自己熟悉/低困惑度文本；**ANCHOR**：enactment、轨迹召回、评审者来源、部署上下文要分开，不合成单一 stability/trust 总分 | 指标用外部可核对信号（重复纠正率、任务成功率、有害率、行为回放、漂移）；LLM 自评只作附加；不把人格自评/问卷当行为证明 |
| 4. 自动门禁阈值、成本、误杀/漏放；确定性 vs LLM 判官 | **RAIL Guard 2607.16215**：闭环修复 96.9% 收敛 vs block-and-retry 49.1%，但最高收敛方法效用降 22.3%；反馈驱动自修复 86.6% 收敛、效用无显著损失（p=0.177）；pre-tool-call 评估降不安全执行 33%（p=0.007）且任务完成无影响；结构维度（Transparency 93.0%、Accountability 92.8%、Inclusivity 82.5% 失败）需架构措施。**SafeHarbor 2605.05704**（ICML 2026）：静态 guideline 会过度拒绝；上下文感知动态规则 + 层级记忆，GPT-4o 良性效用 63.6%、有害拒答 >93%。**RRSI 2609.24972**：δ 由基线重复评估估；成本门。**CriticGPT 2407.00215**：独立 critic 有效但会幻觉 bug | 确定性/可复算检查优先；LLM 判官只作附加、不单独放行；优先“反馈驱动修复后再检”（不选效用降 22.3% 的最高收敛档）；规则按上下文注入防过度拒绝；样本少时门更严并 shadow；δ 用本地基线，不拍数字 |
| 5. 防错误反思/被拒候选进人格；旧证据过期、冲突、遗忘 | **Huang 2310.01798**（内在自纠不可靠）；**SSGM 2603.11768**（一致性验证、时间衰减、动态访问控制；防语义漂移/知识泄漏）；**CleanRM 2610.21138**（反馈有样本级噪声）；**Adaptive Personalization 2610.40930**（偏好会不确定/显式修改）；**MemoryBank 2305.10250**（时间+相对重要性遗忘）；**Zep 2501.13956**（旧事实关闭保留、双时间） | 被拒候选/单次反思不入人格；入人格前过一致性/冲突/时间窗检查；旧证据衰减但保留历史；用户显式改口径覆盖旧推断；LLM 自评/自纠不算外部证据 |
| 6. 隐私：human 块与个人信息不得自动汇总进候选/UI/日志 | **SSGM 2603.11768**：敏感上下文固化进长期存储会形成拓扑性知识泄漏；consolidation 前动态访问控制。**Audience-Bound Persistent Memory 2609.36373**：记录保留原始受众，派生记录保留来源限制，分享需对每个来源有权限；每次请求（含重启/重试）重查；200,000 上下文无未授权记录 vs 无 scope 检索 82% 上下文含未授权；过期授权/仅检索时检查会暴露已撤回记录 | `human` 块按用户专属受众隔离：不进自动候选/摘要/UI/日志/训练；派生记忆保留来源约束；每次注入/查询重查权限与撤回；隐私门优先；该文为合成历史实验，需本地实现审计 |
| 7. 可逆性、审计粒度、灰度/回滚 | **RRSI 2609.24972**（逐 edit 历史+commit 回退）；**Zep 2501.13956**（双时间/保留历史）；**SSGM 2603.11768**（演化与执行解耦）；**HAI Guidelines CHI 2019** G8/G9/G16（可忽略/可纠正/后果可见）；**Howard 1810.08240**（随时有效区间） | 无直接“人格自动回滚”论文；工程上采用快照 + 审计 + 观察窗 + 自动回滚 + 可见日志；门禁失败保持原状；每次记旧值/新值/证据/回滚点；观察窗变差自动回退 |

**§1–§9 判读**：GRW-01（群主只读统合）与 GRW-02（分层沉淀路由）方向有理论/治理依据；**GRW-03（人格自动慢沉淀 + 自动门禁）证据混合且偏保守**：能力提升没有支撑且人格 prompt/长程保持有反证，必须有行为回放评估、外部反馈、隐私与回滚；不能把“自动改人格”当“自动变强”。

新增/明确编号：

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GRW-01** | 群主 = 只读周期统合层：确定性汇总各模块账本，产出成长摘要/来源/待沉淀信号/风险信号，不写人格 | CoALA 2309.02427 + SSGM 2603.11768 + 本地现状（§3–§4） | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-02** | 沉淀路由：按记忆类型分流到准则/技能/语用/语感/人格；原始聊天、被拒候选、单次反思不进人格；`human` 不自动改 | CoALA 2309.02427 + ExpeL/Voyager/ACE + SSGM 2603.11768 | B（方向） | 中 | 想法·已查支撑·未定级·未实施 |
| **GRW-03** | 人格慢沉淀 + 自动门禁（证据/回归/验证/发布/审计）：无人工确认，但确定性检查+行为回放+影子运行+回滚+隐私访问控制 | Zheng 2311.10054（反证）+ ANCHOR 2607.28818（不稳）+ Huang 2310.01798 + RAIL Guard 2607.16215 + SafeHarbor 2605.05704 + RRSI + Howard 1810.08240 + HAI 2019 + Audience-Bound 2609.36373 | B（方向，证据混合/偏保守） | 中 | 想法·已查支撑（能力提升未证实）·未定级·未实施 |

### 15.2 §11 GRW-07 路径触发项目规则：直接证据偏负

- **产品先例**：Claude Code `.claude/rules` 的 `paths`、GitHub Copilot 的 path-specific instructions（`applyTo`）；说明有产品需求，但不是收益证明。
- **负结果/维护风险（重点）**：
  - **Evaluating AGENTS.md（2602.11988v3）**：在 SWE-bench 及开发者提交的 context files 中，提供 context files **不普遍提升任务成功率**，平均推理成本 **+20% 以上**；模型会遵循指令，但 repository overviews 无帮助；作者建议只用于非标准实践且严格评估。
  - **Agent Instruction Files 实证（2611.02383）**：3,387 文件/1,000 仓库/4 格式；42.2% 的多格式仓库并存（高人气组）；386 对人工检查对应章节中 **16.1% 指引不一致**；40.4% 文件仅一次修改记录；模板可把结构覆盖 18.7%→82.8%（非任务成功率）。
- **间接支持**：Lost in the Middle、Dynamic Cheatsheet、AWM（负迁移）说明“按需、少而精、验证后注入”合理；但不是路径规则因果证据。
- **结论**：GRW-07 保留为想法，**不默认乐观**；上线前本地 A/B（路径规则 vs 无规则 vs 全量注入），测任务成功率、纠正率、token；需处理多格式/多来源规则冲突与维护腐烂。状态已改为“已查支撑（直接证据偏负/不足）”。

### 15.3 §12 GRW-08 立场→工具护栏：有直接支持，但按这些原则加强

- **RAIL Guard（2607.16215）**：pre-tool-call evaluation 降不安全执行 33%（p=0.007）、任务完成无影响；反馈驱动自修复 86.6% 收敛且无显著效用损失；最高收敛方法效用降 22.3%；结构维度需架构措施 → 支持动作前门 + 修复反馈，警惕效用代价。
- **Progent（2504.11703）**：符号规则覆盖工具名/参数，每次调用确定性检查，最小权限；LLM 生成/更新策略，SMT 判定收缩（自动应用）或扩张（显式批准），保持单调约束；AgentDojo/ASB 降低攻击成功率且保持效用 → 比纯关键词匹配更好：结构化规则 + 确定性检查 + **规则扩张需用户批准，收缩可自动**。
- **SafeHarbor（2605.05704，ICML 2026）**：静态 guideline 易过度拒绝；上下文感知动态规则+层级记忆；GPT-4o 良性效用 63.6%、有害拒答 >93% → 按场景动态注入，监控过度拒绝。
- **AgentSpec（2503.18666，ICSE 2026）**：trigger/predicate/enforcement DSL；代码 agent 阻止 >90% 不安全执行、具身消除危险动作、AV 100% 合规，毫秒开销；LLM 生成规则 precision 95.56%/recall 70.96%（具身）→ 可零依赖实现轻量规则 schema+确定性执行；LLM 可提议规则但不单独当保证。
- **边界**：均为 agent 安全/工具调用场景，不是本插件或用户个人立场；数字不能搬运；立场需 audit/remind/ask/deny 分级，避免一刀切（SafeHarbor 的过度拒绝问题）。

### 15.4 GRW-06 / GRW-11 / GRW-16 的阈值与校准：方法已查，数字只能本地

- 没有论文给出本插件适用阈值数字；
- 方法：RRSI δ 由不变基线重复评估估计（空差异分布）、β0/β1 由本地 evolve 集选且不调 held-out；RRSI Table 6/7 配对 bootstrap + 独立重复搜索；**Howard 1810.08240** time-uniform confidence sequence（随时看都有效，小样本更宽更保守）；**Hyperband 1603.06560** 多保真早停。
- 状态：方法已查；**具体数值/触发率必须本地基线后标定**，不搬论文 δ=0.017/0.004/0.020；GRW-06/11 从“待查”改为“方法已查·等本地数据·未实施”。

### 15.5 总边界

- 仍没有论文证明“本插件的人格自动慢沉淀、路径规则、立场护栏”有效；有明确反证/负结果（尤其 persona prompt 与 AGENTS.md）。
- 多篇为 2026 预印本（ANCHOR、SSGM、Audience-Bound、AGENTS.md、Instruction Files、RAIL Guard 等），按摘要原文引用，未做同行评审复核/复现。
- 本节未改代码、未做本地对照；下一步仍是先测 GRW-12（个人 S_i）再门控。

### 15.6 参考（2026-12-28 核对摘要）

- Zheng et al. Personas in system prompts: https://arxiv.org/abs/2311.10054
- ANCHOR persona collapse/drift: https://arxiv.org/abs/2607.28818
- LLMs Cannot Self-Correct Reasoning Yet: https://arxiv.org/abs/2310.01798
- CoALA: https://arxiv.org/abs/2309.02427
- SSGM memory governance: https://arxiv.org/abs/2603.11768
- Audience-Bound Persistent Memory: https://arxiv.org/abs/2609.36373
- RAIL Guard: https://arxiv.org/abs/2607.16215
- SafeHarbor: https://arxiv.org/abs/2605.05704
- Progent: https://arxiv.org/abs/2504.11703
- AgentSpec: https://arxiv.org/abs/2503.18666
- Evaluating AGENTS.md: https://arxiv.org/abs/2602.11988
- Agent Instruction Files empirical: https://arxiv.org/abs/2611.02383
- 其余同 §14.7；本地记录：[research-persona-rule-guardrail-support.md](research-persona-rule-guardrail-support.md)


---

## 16. A/B 自演化并入工程方案（2026-12-28 用户拍板）

**用户口径**：2026-12-28 问「可以让我们插件拥有这个能力吗？」→ 解释 A/B 两层 → 「a默认，b写个开关可以吗？不要做先回答」→ 「并入升级方案，记得复查当前升级方案及插件状态，之前可复用的结构和本次升级后升级方案可复用的结构要对比支撑择优选取」。本轮只更新方案，不改代码。

**定义**（与 [plan-engineering-upgrade.md](plan-engineering-upgrade.md) §2.3/§3.7 一致）：

- **A = artifact-level Heuristic Learning**：用真实使用反馈（纠正、任务成败、确认/回退等）自动迭代**数据产物**（准则→playbook、技能→skill、人格候选→persona、上下文注记→context_note），经 `rsi_gate` 自动生效/拒绝。**默认 `auto`**；auto 不是无条件写：证据不足、验证不过、超预算、无模型/无数据 → 不生效并写原因；门控全自动，不要求逐次人工确认。只动 `persona` 不动 `human`；用户手写条目不自动改/删。
- **B = source-level 候选外循环（真实落地，非空开关）**：把插件源码纳入外部 HL 自动维护运行器；**布尔开关默认 `false`**（`cognition-settings.json` 的 `rsiSourceEvolveEnabled`，外部维护回路读取，插件运行时不因它为 true 改源码）。开关 `true` 后运行器自动从任务队列取任务、调用 coding agent 生成候选、在隔离副本 `_work/source-evolve/<id>/` 自动补测试/跑 `typecheck/test/build/check:docs`/生成 `candidate.patch` + `report.md`（不需手动发起/手动建任务）；**不写主仓、不提交/不推送/不自动合并/不自动发版/不热加载**；你拍板后才合并，合并后走 `ctxt-00001` 六步发版。B 是 GRW-09「全量 default auto」的明确例外；工具链属开发回路，不计入插件运行时零依赖。
- **都不是严格 RSI**：A 的改进者是固定的宿主模型/规则，改的是数据产物；B 的改进者是外部 coding agent，改的是候选源码；没有“改进者自己改自己、能力递归复合”。文章 HL 只借“外部反馈→改可读产物→回放/回归→晋级”的方法与验证纪律，不借“无依赖 RSI”说法（见 [research-beating-neural-nets-2026-12-28.md](research-beating-neural-nets-2026-12-28.md)）。
- **复用择优**（代码级证据与逐项对比见工程方案 §2.4）：复用 `persona/playbook/skill/cpe/shadow/ab_test/injection_log/persist/audit/autorevise/auto_scheduler/call_real_model`；`shadow.canPromote` 门槛过松、`ab_test` 只报命中率、`cpe` 只适合准则检索回归、`cpe.snapshotFiles/restoreFiles` 有 null→空文件/非原子限制，均不直接当通用 RSI 门；新模块只补缺口（feature_mode/rsi_profile/rsi_measure/rsi_ledger/rsi_gate/rsi_evolve/rsi_pruner 等）；**B 不进 `src/` 运行时**。
- **复查现状**：`dsh-cognition-engine` v0.16.70、零运行时依赖、`src/` 140 个 ts；工程方案拟新增的 11 个运行时模块 + 复用扩展 `injection_log` 的注入账本均未实现，当前只有 docs 改动；A/B 均未实施。

| 想法 | 阶段 | 工程落点 | 依据 | 等级/风险 | 状态 |
|---|---|---|---|---|---|
| **GRW-17** | P1/P2/P3 | A：artifact-level HL 闭环；默认 auto 门控；`rsi_evolve`/`rsi_gate`/`rsi_ledger`/`rsi_measure`；复用现有 store | 文章 HL 循环（外部反馈、可回放）+ GEPA/ACE/SkillWeaver/LongMemEval/CriticGPT/Howard；外部证据，无本插件实验 | B（方向）/ 中 | 已查支撑·已并入工程方案 v0.2·未实施 |
| **GRW-18** | P4（必做） | B：外部源码候选自动外循环（任务队列 + 自动维护运行器）+ 默认 false 开关 + 隔离候选包 + 测试报告；不进运行时、不是空开关 | 文章 HL 依赖外部强模型+外部评测；当前仓库 `typecheck/test/build/check:docs`；DSH 需构建/装回/验证；非本地实验 | B（方向）/ 中 | 已查支撑·已并入工程方案 v0.2·未实施 |

**仍无本地证据**：A 的自动生效是否提升本插件任务、B 生成补丁的合格率与维护收益；所有外部文章数字不算我们的。先实现 P1 测量/账本，再按工程方案 §4 分阶段 PR；发版仍等用户指令。


---

## 17. 无惰性模块复查（2026-12-28 第二轮）

**用户追加口径**：「升级后不能有惰性模块，复查一下，最好除了B 布尔开关和反思挡位都没有需要手动的地方」「开关b都不能有惰性模块」。

**升级完成态判据**：所有新增运行时模块必须默认 `auto`、有自动触发/调用者并自动运行；不得默认 `off`、只读不写、只靠手动 API/UI/脚本、永远 shadow、要求手动录入或靠用户手动打开。无数据/无模型/预算不足只导致本次不生效并写原因，不等于模块关闭。**唯一允许人工设置**：B 布尔开关（默认 `false`）与既有反思挡位（`reflectionMode`/`reflectionEffort`）；`on/off`、UI、独立 critic 都只是可选覆盖/观察层，不是运行前置。

**B 不能是空开关**：原方案把 B 写成“可选/外部人工发起”属于惰性占位，已改为**P4 必做**：自动任务队列（`cognition-source-tasks.jsonl`）+ 外部自动维护运行器（如 `scripts/source-evolve/` 或等价工具）+ 自动隔离/生成/测试/打包/通知；开关 `true` 后自动取任务运行，不需用户手动发起或手动建任务；只出候选补丁+测试报告，不自动合并/发版；人审合并后走 `ctxt-00001`。**开关 false 是允许的人工例外；B 的自动链路本身不是可选项。**

**本次修正的惰性/手动隐患**：

| 原方案隐患 | 已改为 |
|---|---|
| `path_rules` 默认 shadow、规则要人手写/导入 | 默认 `auto`；自动采集路径 + `rsi_evolve` 自动生成候选规则并过门启用；命中才注入、无规则零注入；默认只数据目录，不读写工作区共享 |
| `stance_guard` 上线前只先 audit/remind、逐条配置 enforcement | 默认 `auto`；每次 `tools/pre-execute` 自动匹配；按规则自动选处置（旧无 enforcement→audit；硬禁区→ask/deny；ask 无审批→deny）；无需逐条配置 |
| `rsi_measure` 依赖新 POST/本地脚本手动录入任务 | 全自动从现有事件/工具结果/纠正/注入账本等采集；样本不足→`insufficient` 候选不生效；手动 API 只是可选入口 |
| `rsi_evolve` 没有自动触发 | turn/end + 定时节流 + 新纠正/工具失败事件自动触发；有宿主模型自动生成、无模型走确定性候选；无需手动“运行演化” |
| `rsi_pruner` “最后才开”、靠手动清理 | 自动周期运行（启动/每日/turn 阈值），自动软归档自动生成且被 Pareto 支配的条目；用户手写永不删 |
| UI/独立 critic 被写成可选前置 | UI 只是观察层，不作启用前置；独立 critic 在独立模型可用+预算内自动调用，否则确定性 critic；无需手动开关 |
| B “可选/手动发起” | P4 必做；任务队列 + 外部自动运行器；开关 true 自动取任务生成/测试/打包；开关 false 时才停；自动触发为硬验收 |

**原 §7.2 五项待确认也按自动默认关闭**：`agentsFileSync` 自动只维护已有 cognition 段（不存在不新建/不写全局）；`strictBoundaries` 保持既有默认不锁（既有安全选择，不是新增手动步骤）；路径规则仅数据目录自动生成；自动门控缺省 auto（无数据不生效并记原因）；UI 非前置。逐模块自动激活表见工程方案 v0.3 §2.5；阶段 1–3 分批实现不能以“以后手动打开/手动运行”收尾。


---

## 18. 分步升级与支撑索引（2026-12-28）

**用户口径**：「分一下升级的步骤，要每个步骤都好查支撑」「s0记得查支持」。

**S0 补查支撑（2026-12-28）**：S0 的“预注册式冻结（先写清验收/分析计划与基线，再观察结果，偏离留档）”现由 **Nosek et al. 2018 PNAS**（DOI 10.1073/pnas.1708274114）与 **Pineau et al. 2020 NeurIPS 2019 Reproducibility Program**（arXiv:2003.12206，含代码提交政策、复现挑战、ML Reproducibility checklist）支撑。边界：Nosek 原文承认预注册优越性尚缺充分实验证据（主要理论/相关性证据）；Pineau 是 ML 可复现实践报告，都不是本插件收益或“S0 必然提升”的直接证据。

工程方案（当前 v0.11）新增：

- **§4.2 分步升级清单 S0–S15（S6 拆为 S6A/S6B，共 17 步）**：每步列交付模块/动作、依赖、可执行验收、支撑证据 ID + 本地代码事实。顺序：S0 规格基线 → S1 三态开关 → S2 账本/快照 → S3 profile/信号 → S4 S_i 测量 → S5 critic/门控 → S6A 注入门控/上下文账本（复用扩展 injection_log） → S6B 旧默认关功能逐项 auto 门控 → S7 路径规则（仅带路径证据候选 + 自动项目 scope + S6A 统一账本） → S8 立场护栏 → S9 artifact 演化器 → S10 人格慢沉淀 → S11 Pareto 修剪 → S12 B 任务队列 → S13 B 自动维护运行器 → S14 本地校准与后端/自动链路总验收 → S15 前端观察与控制层（S14 后必做，不改自动链路）。
- **§4.3 支撑索引 E01–E22**：RRSI、GEPA/ACE/SkillWeaver、CriticGPT/Self-Preference/Huang、Zheng/ANCHOR、LongMemEval/MemoryBank/Zep、SSGM/Audience-Bound、Howard/Hyperband、RAIL Guard/Progent/SafeHarbor/AgentSpec、AGENTS.md/Instruction Files/Claude Code、Self-RAG/Adaptive-RAG/SKR/Lost in the Middle/ExpeL/AWM/ACE/Dynamic Cheatsheet/Voyager、CleanRM/Gao/Skalse/Doubly Robust/HAI/Adaptive Personalization/Pluralistic Alignment、RouteLLM/FrugalGPT、文章 HL、本地代码/测试/发布事实、E16 预注册（Nosek 2018 PNAS）/ NeurIPS 2019 可复现计划与 ML Reproducibility checklist（Pineau 2020）、E17 OpenFeature/RouteLLM/FrugalGPT（S1）、E18 RRSI 开源 history.py / Fowler Event Sourcing / Pro Git Git Objects（S2）、E19 CleanRM/DRIFT/LaMP/Adaptive Personalization/Garivier–Moulines（S3）、E20 RRSI calibrate.py / LongMemEval MIT 仓库（S4）、E21 RRSI 开源 critic.py/selection.py/loop.py（S5）、E22 Self-RAG（MIT）/Adaptive-RAG（Apache-2.0）开源实现（S6A；raw LICENSE 2026-12-28 核对）；E09 更新：Gloaguen 等 2602.11988v3 / Shanto 等 2611.02383v2（预印本、负结果）+ Claude Code/Copilot path-specific instructions 公开产品文档（非开源实现/非收益证据，S7）。
- 每条外部支撑都标边界（不是本插件收益/不是 RSI）；本地研究记录与代码行可直接回查。**执行顺序与验收以 §4.2 的 S0–S15 为准（S6 拆为 S6A/S6B）**；P1–P4 只作阶段归类；无惰性模块要求（除 B 布尔开关与既有反思挡位外无手动步骤）贯穿每步验收，S14 做总验收。


---

## 19. 支撑开源/引用规则、S1 补支撑、S15 前端（2026-12-28）

用户口径：「记住一下这个升级支撑也要开源的，要写引用」「s1升级，记得查支持」「对了s14之后前端需不需要改变一下」。

**支撑开源+引用规则（硬性，后续每步都遵守）**：所有外部支撑必须开源可查并写规范引用——论文/标准给作者/机构、年份、标题、venue/arXiv/DOI 或公开全文（PMC）链接，预印本标明；开源项目给仓库 URL + 实际核对的许可证（如 Apache-2.0，标注核对日期）；闭源/付费墙且无公开版本的材料只能作背景、不能作唯一支撑；新增支撑先补 E 索引（引用、链接、用于步骤、边界）再写进步骤；不拿外部数字当本插件收益，无本地实验就明说未验证。

**S1 补支撑 E17（均开源可查）**：

- **OpenFeature Specification**（OpenFeature / CNCF Incubating Project，访问 2026-12-28）：[规范](https://openfeature.dev/specification/) · [仓库](https://github.com/open-feature/spec)（Apache-2.0，GitHub API 2026-12-28 核对；文档页脚 CC BY 4.0）。开放、厂商中立的 feature flagging 规范；Evaluation Context 用于 targeting/overrides/fractional rollout。边界：不规定本插件的 `auto` 语义，不是收益证据。
- **RouteLLM: Learning to Route LLMs with Preference Data**（Ong, Almahairi, Wu, Chiang, Wu, Gonzalez, Kadous, Stoica）：[arXiv:2406.18665v4](https://arxiv.org/abs/2406.18665)（v4 2025-02-23；DOI 10.48550/arXiv.2406.18665）· [代码](https://github.com/lm-sys/RouteLLM)（Apache-2.0，GitHub API 2026-12-28 核对）。按需在强弱模型间路由，摘要称部分场景成本降低 >2×；边界：模型路由/偏好数据，不是本插件功能开关收益。
- **FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance**（Lingjiao Chen, Matei Zaharia, James Zou）：[arXiv:2305.05176](https://arxiv.org/abs/2305.05176)（2023）· [代码](https://github.com/stanford-futuredata/FrugalGPT)（Apache-2.0，GitHub API 2026-12-28 核对）。预算受限的 LLM 应用/级联；边界：模型级联，不是本插件收益。
- S1 的本地代码先例仍是 `src/plugin_config.ts` 的 `normalizeReflectionMode`/`normalizeConfig` 与 `src/settings.ts` 的 `InjectMode`/`LearnLevel` 三档（E14）；E17 补的是“开放规范 + 开源自动选择先例”的外部方法支撑。

**前端：S14 之后需要改 → 新增 S15 前端观察与控制层（S14 后必做，不阻塞自动链路）**：

- 复查现状：`client.js` 是单入口主从面板，当前 10 组/11 页（GROUPS 见 `client.js:247-258`），没有 RSI/升级页；设置页现有控件是真模型/自动反思/思考强度等（`client.js:735-747`）；README 面板页清单为 11 页。后端尚无 RSI 路由。
- S15 改动：在 `client.js` 新增「升级」页（建议归入观察组，现有 11 页→12 页，不引前端框架），只作观察/纠正，不放自动链路的启用前置；新增对应 POST 路由（全 POST+query string、沿用鉴权/显式锁）。
- 页面内容：A 自动状态与最近决策/原因/insufficient；每用户 S_i 维度/证据（不显示总分）；最近 ledger 与 rollback；B 开关 `rsiSourceEvolveEnabled`（默认关，唯一新手动开关，带警告）与 B 候选报告列表（ready_for_review/failed）；现有设置页的反思挡位保持原样。**不提供「启用 A/确认/应用补丁/合并」按钮**。
- 页面数据只读、不进模型上下文、不耗 token；无数据/无模型/B 关显示明确空态与原因；XSS/长文本/空态/截图或 e2e 验收；S15 通过才算完整升级。


---

## 20. S2 补支撑 E18（2026-12-28）

用户口径：「s2升级，记得查支撑」。

S2（演进账本与不可变快照）在 E01/E05/E14/E15 基础上新增 **E18**，均开源/公开可查并写引用：

- **RRSI 开源实现**：Google Research, `rrsi/history.py`，[文件](https://github.com/google-research/rrsi/blob/main/rrsi/history.py) · [仓库](https://github.com/google-research/rrsi)（Apache-2.0，GitHub API 2026-12-28 核对；文件头含 Apache-2.0）。docstring 明确“One JSONL record per EDIT”，候选若在测量前被丢弃（critic reject/smoke fail/invalid eval）也以 $\Delta S=None$ 记录、不进入 tried/yield。支撑：append-only 逐 edit 账本、失败也留证。
- **Martin Fowler, Event Sourcing（2005-12-12）**：[martinfowler.com/eaaDev/EventSourcing.html](https://martinfowler.com/eaaDev/EventSourcing.html)（公开网页；作者注明 draft）。所有状态变更存为事件序列；可完整重建、时间查询、事件重放；事件日志+快照；反转事件需保存旧值；外部交互/外部查询使重放复杂。支撑：账本+快照+回放/回退的设计；边界：公开草稿非实验证据，且有复杂度提醒。
- **Pro Git, 2nd ed.（2014）** — Scott Chacon & Ben Straub, Apress；[Git Internals — Git Objects](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects)（在线全文，CC BY-NC-SA 3.0，git-scm.com 2026-12-28 核对）。内容寻址对象库用哈希键标识对象，章节示例 `git hash-object`/`git cat-file`。支撑：sha256/内容寻址快照与不可变对象思想；边界：版本控制对象模型类比，本插件不依赖 Git、不做版本库替代。
- 边界：RRSI 依赖 Python/Vertex/git worktree，我们只借记录模式不引依赖；三者都不是本插件收益证据，Fowler 为草稿、Pro Git 为类比。

工程方案当时 v0.7 的 S2 行已引用 E18；当前 §4.3 为 E01–E22（见 §25）。


---

## 21. S3 补支撑 E19（2026-12-28）

用户口径：「s3升级，记得查支撑」。

S3（个人 profile 与自动信号）在 E01/E03/E05/E06/E14 基础上新增 **E19**，全部公开/开源可查、写引用与边界：

- **CleanRM: Reward Modeling from Noisy Feedback with a Few Clean Feedback for RLHF** — Licheng Pan, Haocheng Yang, Yuzhou Chen, Yichen Sun, Yuan Lu, Yunfei Teng, Jiajun Fan, Guangyi Liu, Zhixuan Chu, Hao Wang；[arXiv:2610.21138v1](https://arxiv.org/abs/2610.21138)（2026-10-15；DOI 10.48550/arXiv.2610.21138；arXiv 预印本开放阅读）。摘要：反馈噪声普遍且是样本级（主观判断、标注错误、不完美 LLM judge）；少量 clean feedback 可校准噪声比、目标对 clean risk 无偏。支撑“显式高质量信号权重 > 行为推断；不要把一次 ok 当 clean label”。边界：RLHF 奖励建模，不是本插件 S3 的实验。
- **DRIFT: Learning from Abundant User Dissatisfaction in Real-World Preference Learning** — Yifan Wang 等；[arXiv:2510.02341v2](https://arxiv.org/abs/2510.02341)（v2 2026-01-30；CC BY 4.0）。摘要：真实部署产生大量隐式用户不满（DSAT：refinements/corrections/expressed preferences），显式满意 SAT 稀缺；可从 DSAT 学习。支撑“隐式信号要采集但权重要低；纠正/改稿是重要信号”。边界：后训练方法，非插件收益。
- **LaMP: When Large Language Models Meet Personalization** — Alireza Salemi, Sheshera Mysore, Michael Bendersky, Hamed Zamani；[arXiv:2304.11406v4](https://arxiv.org/abs/2304.11406)（v4 2024-06-05；CC BY-NC-SA 4.0；ACL 2024）；[LaMP Benchmark](https://lamp-benchmark.github.io/)。7 个个性化任务、每用户 profile 多条历史；profile 检索增强个性化输出。支撑“每用户独立 profile/多条目历史”。边界：个性化 NLP benchmark，非自进化；仓库 LaMP-Benchmark/LaMP 公开但 LICENSE 元数据 2026-12-28 未检测到，只作论文/benchmark 支撑，不作代码实现支撑。
- **Adaptive Personalization Under Preference Epistemic Uncertainty** — Priyanka Dey, Rajarshi Das, Vikas Bahirwani, Qi Zeng, Julia Kruk, Qi Qi；[arXiv:2610.40930v1](https://arxiv.org/abs/2610.40930)（2026-10-29；CC BY 4.0）。偏好会变、可能不确定或被显式修改；八模型出现 recognition-generation gap、默认 exploit-first 过度依赖旧偏好。支撑“时间窗/不确定状态/显式纠正覆盖旧推断”。边界：预印本 benchmark/用户研究，不是本插件实验。
- **On Upper-Confidence Bound Policies for Switching Bandit Problems** — Aurélien Garivier, Éric Moulines，ALT 2011，pp.174–188，DOI [10.1007/978-3-642-24412-4_16](https://doi.org/10.1007/978-3-642-24412-4_16)；扩展预印本 [arXiv:0805.3415](https://arxiv.org/abs/0805.3415)（2008）。D-UCB/SW-UCB 面向非平稳奖励，支撑折扣/滑动窗口。边界：bandit 理论，不是本插件证据。
- S3 的“自动采集/不加手动录入/不读 human”仍由本地代码事实 E14 与隐私支撑 E06 约束；S3 行已引用 E19。


---

## 22. S4 按用户确认调整（2026-12-28）

用户对 S4 反查的回复：「1①」「3对」。按此及上一轮建议同步调整（工程方案 v0.9）：

- **1① 两层门**（按 §23 分级口径修订）：①确定性硬门（正确性/回归/安全/隐私/成本）独立于 S_i；②S_i 门仅在 profile 有足够分级证据、权重/confidence 自动非零时启用。权重/confidence 初始 0，按 S3 分级可靠性自动推导（显式高权，隐式不满/改稿/被动接受按级别降权但仍自动累积，不设永久 off 级），证据不足→`profileGate=insufficient`、不把 S_i=0 当通过；无手动填权重路径（§3.1/§3.2/S4）。
- **3对 LongMemEval 只做本地夹具**：五维模板（信息抽取、多会话推理、时序推理、知识更新、拒答）用本地已有会话/夹具做确定性检查；官方 LongMemEval benchmark 需 GPT-4o judge + 外部数据，另列外部可选评测，不进门控、不冒充本地收益。
- **2 代理指标**：S4 自动指标全部标为代理（重复纠正率、改稿/重做、工具失败率、显式确认率、有害/误拒、成本）；不声称“任务成功”真值；`ab_test`/`cpe` 只作输入信号；真正任务成功率只在外部确定性 evaluator 给出时另标来源。
- **4 支撑收窄 + E20**：S4 支撑改为 E01 + E20 + E05 + E14 + E15；E07（Howard/Hyperband）移到 S5/S14，E11 的 HAI/Doubly Robust 等归 S15/评估边界。新增 **E20**：RRSI 开源 `rrsi/calibrate.py`（Apache-2.0，GitHub API 2026-12-28 核对；`delta = z * sd(null ΔS)`，z 默认 2.0、重复基线或 bootstrap；注明 97.5% 是 RRSI 默认情境，不是我们的阈值）；LongMemEval（Wu et al., ICLR 2025；仓库 MIT LICENSE 已核对；README：500 题五类能力、官方 `evaluate_qa.py gpt-4o` 用 GPT-4o judge）。
- **5 userId**：事件 schema 的 `userId?` 改为必填 `userId`，由数据目录/OS 用户自动生成稳定本地 ID（单 dataDir=一个用户），不用手动填、不跨 dataDir 共享/比较、同 dataDir 多会话归同一用户（§3.2/S4 验收）。
- 注意：S3 的 6 条反查问题仍未收到确认，本轮不改 S3 行（仅 S4 调整涉及 §3.1/§3.2 共用契约）。

工程方案 v0.9：S4 行、§3.1/§3.2、§4.3 E20 已更新；E01–E20 全量对齐；S0–S15 16 步不变。

---

## 23. S3 按用户确认调整（2026-12-28）

用户回复：「1可以分级可靠性，但是必须不能导致惰性模块，之后所有分级不能导致惰性模块；2可；3可；4可；5A；6可」。

- **1 分级可靠性（但不得惰性）**：S3 事件 `reliabilityTier` 分级为 explicit_directive / explicit_confirm / explicit_reject / implicit_dissatisfaction / implicit_accept / passive / unknown；每一级都自动采集并进入自动加权/累积；显式高权，隐式不满/改稿/被动接受按级别降权但不丢；**任何分级不得成为永久 off、无调用路径或必须手动开启的惰性模块**。**这条对之后所有分级/可靠性分层生效**（工程方案 §2.5 新增硬规则、§5 验收追加、§3.2/§6 同步）。
- **2 时间窗/衰减**：S3 只记时间戳、证据有效期、uncertain 状态与衰减就绪字段；**不写死衰减率/窗口常数**，留 S4 本地校准；不宣称时间窗已在插件验证。
- **3 LongMemEval 归位**：S3 支撑的 E05 只保留 MemoryBank 时间/重要性；LongMemEval 五维归 S4（本地五维夹具/确定性检查；官方 benchmark 需 GPT-4o judge + 外部数据，另列外部可选、不进门控）。
- **4 隐私**：事件只存 signalKind、归一化 signal/reliability/weight/confidence、source、sessionId/topicId/evidenceHash/evidenceRef；不存用户原文、不写 `injection_log.TurnFeedbackTracker` 的 `reaction.slice(0,60)` 截断片段；设保留期/按用户 scope/跨用户隔离。
- **5 选 A**：允许公开论文/benchmark 作为方法支撑，许可证未核实的代码（如 LaMP 仓库）不冒充开源实现；E19 引用仍保留公开论文链接与许可/边界。
- **6 覆盖范围**：现有 `injection_log.classifyFeedback`（correction/confirmation/neutral/implicitOk）与 `TurnFeedbackTracker`（turn/end）已有自动 hook；用户明确**不把 implicitOk 当 confirmation**（injection_log.ts:277-279）；`rollback/undo` 需按 persona/stance/playbook 等模块接适配器，未接上的标 not-covered，不假装已采集。
- **S4 联动**：§3.1/§3.2/S4 的权重来源从‘只从显式用户证据’修订为‘按分级可靠性自动加权（显式高权、隐式/被动按级别降权但仍自动累积；不设永久 off 级）’；初始 0、证据不足→profileGate=insufficient、不把 S_i=0 当通过、无手动填权路径不变。
- 工程方案 v0.10：S3 行、§3.1/§3.2、§2.5、§5、§6、E19 边界已同步；E01–E20、S0–S15 不变。

---

## 24. S5 按用户确认调整（2026-12-28）

用户回复：`1可；2可；3可，不要产生惰性模块就行；4可，不要产生惰性模块就行；5可，不要产生惰性模块就行`。

- **1 critic 独立模型配置**：新增可选 `criticProvider`/`criticModel`；只有与主 `resolveModel()` 的 provider 或 model 不同才算独立 critic、自动调用；同 provider+同 model 仅换提示不算独立（Self-Preference Bias）；未配置/相同→跳过 LLM critic，确定性+统计门照常自动运行，不是 gate 关闭或惰性模块；无手动 critic 开关。
- **2 critic 失败/弃权规则**：未配置/无独立模型→跳过 LLM critic（确定性+统计门照常）；已调用但失败/超时/无法解析→fail-closed；主动弃权或无可核对证据→不否决仅记风险；拒绝必须引用 diff 可核对证据（幻觉 bug 不作为有效拒绝）；同模型自评永不作最终 S_i。
- **3 门控拆分（不产生惰性）**：S5 逐候选门=确定性 + δ_i floor（S4）+ 成本/频率/隐私 + critic 有效证据；`anytime-valid` 移 S14 在线监控/回滚；Hyperband 式多保真评估调度归 S14 自动执行；Pareto 归 S11/候选池；这些路径自动调度、不要求手动触发、不设永久 off/空壳。
- **4 逐 artifact 确定性校验**：S5 新增 §4.4 表：persona（lint/budget/snapshot/drift/replay/隐私）、playbook（detectConflict/checkToolCall/证据/访问门/cpe）、skill（validateSkillCandidate/回放/预算）、path_rules（schema/glob/`..`防护/冲突/重复/预算/回放）、context_note/文本产物（schema/长度/边界/隐私/禁词/回放）；无校验器或未覆盖 artifact→fail-closed、绝不自动 accepted，不能只靠 LLM 或默认放行。
- **5 支撑**：新增 **E21**（RRSI 开源 `rrsi/critic.py`、`rrsi/selection.py`、`rrsi/loop.py`；仓库 Apache-2.0，GitHub API 2026-12-28 核对；critic=precheck+LLM review/reject/repair，selection=δ floor+cost rule/domain guard，loop δ 来自 calibration）；S5 支撑改为 E01/E21/E03/E06/E14/E15（E07 移出，由 S11/S14 使用；E02 归 S11；E06 给隐私门）；E21 行边界写清“不是本插件/个人 S_i 验证、critic 是特定强模型 reviewer”。
- 工程方案 v0.11：S5 行、§2.1/§2.3 流程、§2.5、§3.7、§4.3 E21、§4.4、S14/GRW-15 同步；E01–E21、S0–S15 不变。

---

## 25. S6 按用户确认调整（2026-12-28）

用户回复：`1可；2可，不要导致惰性模块；3A，不要导致惰性模块；4可，不要导致惰性模块；5可`。

- **1 结构化渲染明细**：扩展纯函数 `renderInjectedContextImpl` 返回 `blocks`（block/chars/included/reason）、`budget`、`dropped`，与 `text`/`dynamicText` 同一次计算；`commitInjectedStep` 冻结同一份明细，账本只从冻结快照派生，不再另算。
- **2 写入点固定（不产生惰性）**：账本只在 `commitInjectedStep` 成功提交后写；render 保持纯读；`/state` 每 2 秒轮询、`/injected` 读取、未提交步骤不增行。现有 `injection_log.record` 实际在 `turn/end`（`turn_tracking.ts:294-299`）根据 `lastInjectedByAgent` 记一行——按本确认改为 **commit 成功后写一行**，`turn/end` 不再另写；提交轮无注入也写空结果。自动记账不是可选开关，不存在惰性入口。
- **3 选 A（不产生惰性）**：**不新建 `context_ledger.ts`，不新建 `cognition-context-ledger.jsonl`**；复用并扩展既有 `src/injection_log.ts`（`cognition-injection.jsonl`，append-only，同 `agentId/sessionId/turn` key；原 `ruleIds/chars/verdict/feedback` + 新 `agentId/blocks/budgetTotal/budgetUsed/dropped`，schema 版本递增）；`markVerdict` 反馈回写沿用现有 append-only 同 key 方式；`cognition-last-injection.json` 快照同步扩展。验收：账本 == 冻结快照 == 实际注入 == 面板；`/state` 轮询 N 次不增行；同 turn 重复 commit 幂等。
- **4 拆为 S6A / S6B（不产生惰性）**：
  - **S6A 自动注入门控与上下文账本**：`auto_gate.ts` 注入门控部分；注入类旧开关 `contextNotesEnabled`/`skillsEnabled`/`episodesInject` 缺省 auto；门控不额外调 LLM；无数据/不相关/超预算→不注入且原因可见。
  - **S6B 旧默认关功能 auto 门控（逐功能）**：`episodesEnabled`/`wikiIncremental`/`autoReflect`/`sedimentEnabled`/`petLink`/`recordOnly`/`learnLevel`/`autoRevise` 缺省 auto（显式旧值保留）；确定性规则 + 已有 `usage`/`budget`/`round_budget`/`cooldown`/`requireAuth` 计数，门控不额外调 LLM；每功能决策写审计/账本原因 + 最近触发 + 成本；`learnLevel` 自动选档；`autoRevise` 复用 `shouldAutoRevise` 上限/冷却/回滚；`reflectionMode`/`reflectionEffort` 仍为用户可设的既有反思挡位例外。逐功能表见工程方案 §4.5。S0–S15 编号保留，S6 拆后共 17 步。
- **5 收窄 E10、补 E22**：S6A 的 E10 仅用 Self-RAG/Adaptive-RAG/SKR/Lost in the Middle/Dynamic Cheatsheet（ACE/ExpeL/AWM/Voyager 归 S9/S11，不作注入门控直接证据）；E12 标“自动/成本方向类比”。新增 **E22**：Self-RAG（Akari Asai 等，arXiv:2310.11511，代码 `AkariAsai/self-rag`，MIT，raw LICENSE 2026-12-28 核对）与 Adaptive-RAG（Soyeong Jeong 等，arXiv:2403.14403，NAACL 2024，代码 `starsuzi/Adaptive-RAG`，Apache-2.0，raw LICENSE 2026-12-28 核对）；Dynamic Cheatsheet 仓库未查到可核对 LICENSE，只作 E10 公开论文支撑，不作开源实现。边界：二者是开放域 QA/检索增强方法，不是本插件注入门控/默认 auto 的收益证据。
- 工程方案 v0.12：标题/版本、§2.1/§2.2/§2.4/§2.5、§3.4、§4.2（S6A/S6B）、§4.3（E10/E12/E15/E22）、§4.5、§5、§6、§7.1、§8 同步；E01–E22 对齐；仍无源码改动。

---

## 26. S7 按用户确认调整（2026-12-28）

用户回复：`1-7按你建议，但是不要产生惰性模块`。

- **1 支撑边界**：E09 明确为负结果+产品先例、不是路径规则收益证据；S7 行/§3.5 写明不宣称收益，auto 默认不变，S14 本地 `auto/on/off` 与无规则/全量注入对照验证；恢复“只认明确路径、不猜语义、shell 间接修改第一版不触发并写账本”。
- **2 自动候选**：只从带路径证据的重复信号生成候选（同一归一化路径命中 + 同轮/同会话显式纠正/反馈或有路径证据的注记；最小次数/时间窗/`evidenceRef`）；`correction.ts`/`context_note.ts` 现无路径字段，路径关联是新增高精度逻辑、标为待验证假设；不存原文、不复制用户文本、无语义挖掘；语义候选留 S9；无路径证据不出规则。
- **3 路径采集与生效时点**：先核对 DSH 事件契约（`agent/session/cwd/workspace`）；只认已验证结构化字段（当前 `path`/`file_path`）；shell/patch/未知字段不解析并标 `path-unsupported`；相对路径无可信根不猜（`path-unresolved`）；只对放行调用记正向证据；**首触不能预注入，下一渲染起生效**；路径捕获独立于 `installToolGuards` 的无准则早退（`index.ts:963-1009`），S8 合并时保持单入口顺序（`index.ts:1036` 是 `tools.guard`，不是 pre-execute）。
- **4 项目作用域与隐私**：规则 schema 加自动派生的 `scope`（工作区/项目标识哈希，无需手填），只匹配同 scope，未知 scope 不注入；只存规范化相对路径/哈希、保留期，不存绝对 home/原文/命令；`human` 不读写；S7 支撑加 E06；跨项目隔离测试。
- **5 注入接入 S6A**：路径规则作为动态段块走 `renderInjectedContext` 统一 `blocks/budget/dropped` 与 commit-only `injection_log`（规则 id、命中路径摘要、包含/原因/字数），不另开注入/账本；冲突规则 fail-closed 不注入并记原因；不调 LLM。
- **6 冷启动与无惰性**：S7 定义路径规则离线回放/证据 + S4/S5 硬门；无证据 `insufficient` 只本次不生效并写原因，模块继续自动采集/累积；证据足后自动过门启用，无手动开关、无 shadow 默认、无空壳；验收含“无数据→不生效有原因，有证据→自动过门生效”。
- **7 引用修正**：E09 补全作者/年份/完整标题/arXiv 版本与预印本标注；Claude Code 官方文档标公开产品文档、非开源实现；新增 GitHub Copilot path-specific instructions 官方文档（公开产品文档）作第二产品先例（URL 2026-12-28 访问核对）；E10 在 S7 收窄到 Lost in the Middle/Dynamic Cheatsheet 并标间接，ACE/ExpeL/AWM/Voyager 不作 S7 直接证据。
- 工程方案 v0.13：标题/版本、第十二轮 bullet、§2.1 `path_rules.ts`、§2.2 工具链、§2.5 `path_rules`、§3.5、§4.1 GRW-07、§4.2 S7、§4.3 E06/E09/E10/E15、§4.4 path_rules 校验、§5、§6、§7.1 同步；E01–E22、11 个新增运行时模块、17 步不变；仍无源码改动。
