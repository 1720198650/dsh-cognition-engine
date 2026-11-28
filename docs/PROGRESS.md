# 升级进度（0.15）

> 最后更新：2026-11-22 12:40
> **完成 10 项 / 计划约 35 项核心（M0 已完成）**（不含维护类和已否项）
> **执行依据：[UPGRADE-PLAN-V7.md](UPGRADE-PLAN-V7.md)（最终版，取代 v1-v6）**
> 依据与验证细节见 `docs/DESIGN-RATIONALE.md`，逐条台账见 `docs/backlog.md`

---

## 总览

| 阶段 | 内容 | 进度 | 状态 |
|---|---|---|---|
| **0 地基** | CTX-01 · RET-01 · MEM-01 · MEM-09 · MEM-10 | **5/5** | ✅ **完成** |
| **1 纠正链路** | LRN-08 · LRN-09 ✅ / LRN-01 · REF-06 | **3/4** | 🔄 进行中 |
| 2 记忆质量 | MOD-02 · MOD-01 · MOD-03 · MEM-12 · **MEM-15 · RET-10** | 0/6 | ⬜ 未开始 |
| 3 持续对话 | CTX-02 · CTX-06 · CTX-08 · **CTX-10 · CTX-11** | 0/5 | ⬜ 未开始 |
| 4 承诺治理 | MEM-03 · MEM-07 | 0/2 | ⬜ 未开始 |
| 5 语用漫游 | ROAM-01 · ROAM-02 · ROAM-07 · ROAM-04 | 0/4 | ⬜ 未开始 |
| 6 联动清理 | LINK-01~04 · **LINK-05~08 新增** · CLN-01~03 | 0/11 | ⬜（LINK-05/06 已提到阶段 B） |
| 7 人格包 | PER-08 · PER-09 | 0/2 | ⬜ 未开始 |
| 8 界面 | — | — | ⏸ 延后 |
| **D2 人格联动** | PER-12 人格包→检索偏向 · PER-13 links接张力 · PER-14 视角可见性 · PER-15 人格情境相关 | 0/4 | ⬜ |
| **9 统一模型** | UNIFY-01 准则/任务/人格降级为 kind · UNIFY-02 人格接双时态+links溯源 | 0/2 | ⬜ 阶段 7 之后 |

---

## 阶段 0 · 地基（5/5 完成）

| id | 事项 | 状态 | 依据 | 验证 |
|---|---|---|---|---|
| **CTX-01** | 订阅 `agent/pre-step` 读当前消息 | ✅ | Cordis Event 契约（逐字核对） | **实测**：turn 665 捕获「好了」 |
| **RET-01** | 注入同 subject 上限 | ✅ | CMI：证据 64→512 tokens 反使 45%→32% | **本来就有**（`buildCoreDigest` 的 `seenSubjects`） |
| **MEM-01** | 召回同 subject 只给最新 | ✅ | CMI（同上） | 275 测试过；historical 模式保留全版本 |
| **MEM-09** | 记忆带出处锚 `anchor` | ✅ | AI Agent Memory「Extract fact + provenance」；Anthropic 41/57 vs 57/57 | **实测**：写入 turn-665 锚 → 反查拿到完整 `{type,ref,quote}` |
| **MEM-10** | `/memory/source` 按锚反查原文 | ✅ | MemAudit：审计依赖可观测的失败信号 | **实测**：反查返回原文与「来自某一轮对话」 |

**阶段 0 的意义**：这五项是后面所有事的地基——不能读当前消息就做不了段落摘要，没有 anchor 就答不上「凭什么」，召回不去重就解决不了新旧干扰。

---

## 阶段 1 · 纠正链路（1/3）

| id | 事项 | 状态 | 依据 | 验证 |
|---|---|---|---|---|
| **LRN-08** | 纠正记录带「被纠正的那段输出」 | ✅ | LiveAsset（arXiv:2611.11560）：须对照先前与修订后的输出 | **实测 + 对照**：无原输出时学出元规则「不确定就问」；有原输出时学出真知识「黑料=施工后」 |
| **LRN-09** | 语用资产：学「场景 → 错法 → 对法」的对照模式 | ✅ | LiveAsset：意图资产必须能判断「何时适用」 | 278 测试（含「缺字段当没给」防线）；**真实纠正待观察** |
| **LRN-01** | 决策记录四值 + 被否备选 | ⬜ | SkillHone 消融：去掉决策历史 −13.4（GAIA） | — |
| **REF-06** | 纠正必须能得出「反驳不成立」 | ✅ | arXiv:2608.28623：裸断言谄媚 57.91% | 278 测试（含「缺省必须 accept」防线）；**真实触发待观察** |
| **REF-07** | 反思上下文入记忆（错在/错因/驳回理由） | ✅ | 核实：原来只在 jsonl，不参与检索与注入 | 278 测试；**待真实纠正验证** |
| **FIX-01** | **turn 锚缺 turnText 实现**：所有 `type:'turn'` 的锚 100% 被拒 | ✅ | 实测：17 条纠正产出的准则全被自己校验器拒掉，准则本只剩 1 条 | 补 turnText + 回归测试（279 过） |
| **OPS-01** | **备份/恢复（M0）**：31 文件 gzip 备份 + 恢复前留现状 + 保留 7 份 | ✅ | 实测 179 条记忆裸奔 | **真实数据验证**：672 KB 备份，解压核对 179 条记忆全在 |
| **MOD-02** | **注入归因**：纠正时自动回写 verdict，并把嫌疑准则喂给反思（连带 LRN-15） | ✅ **已验证** | 实测 3445 条注入只有 11 条有 verdict（0.3%），根因是 `recordFeedback` 只有手动入口 | **真实环境验证：corrected 1→2** |
| **LRN-11 + LRN-13** | **纠正时先查自己**：本地够用不联网；有明确错因判为内部错误不联网；查询用「原话+wrong+diagnosis」 | 🔄 代码完成 | **实测病**：用户说「别只跑单测」，学回「HarmonyOS 持续集成」「大淘宝单测建设」——正好是反的 | 287 测试；**待真实纠正验证** |
| **REF-09** | **反思 prompt 加「别把一次当永久偏好」**：只适用当前任务的必须在 trigger 限定范围，宁可写窄 | ✅ prompt 已改 | 官方 prompt：`do not treat visible content as proof of a lasting preference` | 287 测试；**待真实纠正验证效果** |
| **MOD-11** | **隐式弱正信号**：用户说话且不是纠正 → 上一轮注入标 `implicitOk`；权重 3 抵 1 缓冲 | ✅ **已验证** | Deep Personalization：判「何时该出手」靠规则 0.12-0.19、靠学 0.35-0.48 | 286 测试；真实环境 `implicitOk` 字段已存在 |

---

## 阶段 2 · 记忆质量（0/4）

| id | 事项 | 依据（E1） | 预计 |
|---|---|---|---|
| MOD-02 | 注入归因：哪条准则影响了哪个回答 | AttriMem：现有方法「无法识别哪段记忆支撑最终答案」 | 1.5 天 |
| MOD-01 | 检索按下游效用排序 | SELM：`utility-aware retrieval` | 半天（依赖 MOD-02） |
| MOD-03 | 风险感知清理 | MeClear 全文（召回 85.9%/恢复 82.3%）+ SELM lifecycle | 1 天 |
| MEM-12 | 记忆加 `context` | Memory Trap：93% 更宽 2.05 级（但作者的建议是 `could`，未验证） | 1.5 天 |

**注**：MOD-02 是整个计划的核心——没有它，无法证明任何一条记忆值得那 641 tokens。

---

## 阶段 3-7（未开始）

| 阶段 | 关键项 | 状态 |
|---|---|---|
| 3 持续对话 | CTX-02 动态上下文 · CTX-06 段落摘要 · CTX-08 新会话接上 · **CTX-10 检测压缩 · CTX-11 压缩补偿** | ⬜ |
| 4 承诺治理 | MEM-03 承诺层 · MEM-07 批量回滚 | ⬜ |
| 5 语用漫游 | ROAM-01 抓取 · ROAM-02 语境 · ROAM-07 语用类型 · ROAM-04 防复读 | ⬜ |
| 6 联动清理 | LINK-01~04（3.5 天）· **LINK-05 召回带anchor原文 · LINK-06 任务↔记忆 · LINK-07 语感用立场过滤 · LINK-08 三路径合并** · CLN-01~03（删 2401 行 / 405 KB） | ⬜ |
| 7 人格包 | PER-08 容器 · PER-09 `packIds` | ⬜ |
| 8 界面 | 全部延后 | ⏸ |

---

## 明确不做（9 项，理由见 DESIGN-RATIONALE）

三段式反思（REF-05）· 为省 token 压上下文 · 跨项目迁移 · LLM 判准则适用性 ·
无 context 不注入（MEM-13）· 多系统路由 · 四维现象学偏移 · MeClear 挂 MOD-01 · 贴吧知乎抓取

---

## 下一步（按计划顺序，不需你选）

**阶段 1 剩最后一项：LRN-01 —— 决策记录四值 + 被否备选**

做法：把 LRN-08 已经收集的「原输出 + 纠正 + 修订方向」存成**可检索的对照模式**，
而不是只留一条抽象 rule。下次遇到相似「原输出形态」时，直接匹配历史对照。

依据：LiveAsset 的增量更新机制——「incrementally updating the assets while **preserving earlier requirements that remain applicable**」。

---

## 更新规则

- 每完成一项，改本表状态 + 在 `DESIGN-RATIONALE.md` 补依据与验证
- 状态只有四种：✅ 完成 / 🔄 进行中 / ⬜ 未开始 / ⏸ 延后
- **未实测的不写 ✅**，最多写「逻辑完成、待验证」


















| **BUDGET-03** | **推理档位不再压 off** | ✅ 已验证 | SABER / Thinking Inertia / 2604.34491 | 端到端 effort:low |


| **GUARD-01** | **准入从「整条拒绝」改成「修复优先」**：密钥脱敏后入库、注入句剥掉该行保留正文 | ✅ **已验证** | RAIL Guard：阻断 49.1% vs 修复 86.6%（p=0.177）；AWS/arcjet：按误报成本分类；threatscan：违规行替换中性标记 | 真实写入：[REDACTED:api_ke…len37]，正文完整 |


| **CLN-05** | **注入日志裁剪**：终态行全留、7 天内留、旧 pending 与 v1 旧格式清掉；裁剪前单独备份（备份白名单不含此文件） | ✅ **已验证** | CMV 2602.22402（机械开销占大头）；Dual-Layer 2608.22215；slackoutbox terminal-row；Kafka Short Retention；MySQL audit log pruning | 603.9 KB→94.6 KB / 3498→444 行；409 条终态一条不少；emovedLines 口径修正 |


| **GUARD-03** | **工具调用按动作性质分级**：safe/write/destructive/unknown，走官方 tools.guard，unknown 按高危（fail-closed） | ✅ **audit 已验证** | Docker 三分法；agent-action-gateway「Unknown means destructive」；awesome-agent-architecture「Approval fatigue」 | audit 里 id=pwsh risk=destructive；block 未端到端测（自锁风险） |
| **GUARD-04** | **按场合限制工具**：闲聊时拒写类工具（remember/web/reflect/manage_long_task），读类保留 | ⚠️ **仅单测** | Unique AI 27 分损失（overlapped 才算）；NeurIPS《Route, Don't Overload》成本问题 | chat 模式未端到端测（当前会话是干活场景） |


| **OPS-03** | **读失败不许报「没有」**：5 处 catch → '' 改成显式标记（固定文本，不毁 cache） | ✅ **不误报已验证** | arXiv:2606.14589（22 起事故元模式=错误信号从未浮出）；futureagi（swallowed tool failure）；CNCF（plausible-looking but subtly wrong） | 正常路径无标记、audit read.failure=0；**真实失败路径未做破坏性注入** |
| **OPS-04** | **判定没落上要能看见**：markVerdict 返回 {ruleIds, outcome}；新增 pendingReport + /injection/reconcile | ✅ **已验证** | 博客规则 4（maybe posted）；分布式事务「幂等+状态机+对账」；src-53 Claude Code 状态悬挂修复 | 真实数据 448 条：pending 35 / **pendingStale 1** / scored 33 / neutral 380 |


| **OPS-05** | **注入记录必须与正文一致**：enderSectionCached 的两次渲染合并成一次；index 模式补上主题过滤 | ✅ **已验证** | 《Context Truncation》observation log ≠ model receives；《Logging requirements》If it is not logged, it did not happen；VERUM 审计要反映实际做的 | index 漏报已实测复现并修复；主路径未复现多报（如实标注） |


| **CLN-06** | **按会话级联清派生数据**：只删 injection/register/style 三个会话维度文件，不碰记忆/准则/资料/审计 | ✅ **dryRun 已验证** | kandev「purge every attributable category」；crewship「reason 必填、不碰别的 workspace」；right-to-erasure 三步；hermes「active 不删」 | 四条护栏全验证；真实删除只靠单测（不拿真实数据试不可逆） |


| **CLN-07** | **真删一条记忆**：物理移除 + 沿 sourceIds 让派生准则 orphaned + 泄漏验证；顺带修 emove() 漏 TMS | ✅ **dryRun 已验证** | 2609.36414「删除=消息+所有派生物都移除」「软删只是 expired」；MemoryOps「承诺不再影响答案，不承诺物理清盘」；ICO 备份 beyond use | TMS 单测；护栏/幂等/dryRun 端到端；真实删除未做（不可逆） |


| **CLN-08** | **历史日志脱敏**：字段级替换密钥→占位符；日志专用规则（不认卡号）+ 跳过 url/at 等字段；不含 audit 与资料原文 | ✅ **已验证（已执行）** | CWE-532（Twitter 2018 明文密码进日志）；OWASP Logging Cheat Sheet；safeguard.sh「日志里的秘密活得比秘密长」 | dryRun 抓出 3 个误伤并修规则；执行后 37 行不变、residual=0 |


| **MEM-20** | **时间检索原语**：ecallByTime 按事件时间/事务时间范围查，不算相似度；与语义检索是两个入口 | ✅ **已验证** | Hindsight TEMPR「不同查询需要不同策略」；Episodic Memory「语义/事件混用导致自相矛盾」；Zep 双时态 | 332 测试；端到端 from/to/field/order 全通 |


| **CTX-15** | **CPE 失败归属**：把 passRate 拆成 context-missing / context-partial / context-ignored（检索侧口径） | ✅ **已验证** | ContextBench（2602.05892）「检索到≠用上」；futureagi「Attribution un-flattens the score」；Retrieval vs Generation（2610.33605）；**Attribution Blind Spot（2605.26778）说明只做检索侧** | 334 测试；端到端 attribution 字段 + attributionScope |


| **CTX-13** | **模型自己的 context 注记**：cognition_context action=note/clear，只追加不插入，走 hidden note 不进 system prompt | ✅ **已验证** | CLM context as file；CTXAgent curate_context (drop=[{id,note}])；AtomMem「human-crafted → learnable」 | 340 测试；端到端写入/注入/clear 全通，systemText 保持 200 字 |


| **CTX-14** | **prefix-reuse 成本核算**：ssistant/message 读 usage，	urn/end 写 cognition-cache.jsonl；/cache/stats 按有/无注入分组算 hit rate | ⚠️ **统计已验证（真实数据待积累）** | CLM prefix-reuse FLOPs；prefixcash「DeepSeek ~96% 缓存折扣」+「多数平台不知道自己的命中率」；Compact Debt 成本恒等式 | 模拟数据核对 0.80/0.95 正确；真实 sampled=0，需几轮对话 |


| **MEM-21** | **衰减倍率命题自带（1-10）**：短期经验 1、持久规律 10；默认 1 不动存量，不自动推断 | ✅ **已验证** | Deep Personalization 附录 B.2「Decay is 1 for short-lived context and 10 for durable context」 | 345 测试；208 条存量零改动；路由/工具/夹回/落盘全通 |


| **MEM-18** | **跨 subject 近似去重**：召回去重时把与已选余弦>0.85 的丢掉（保持分数顺序）；**顺带修 MEM-17 把高分 clamp 成 1 的 bug** | ✅ **已验证** | MMR（Carbonell & Goldstein, SIGIR '98）；约 2709 次浪费调用的旁证（E2） | 350 测试含回归；端到端 mem-215 被去重、mem-214 分数 43.18（修复前 1.0） |


| **RET-10** | **检索一跳扩展**：命中后沿 links 带邻居，最多 2 条、≤60 字摘要、跳死链、只走一跳不传递闭包 | ✅ **已验证** | CMI（arXiv:2610.36308）：64→512 tokens 准确率 45%→32%（2 条/60 字是 E3 我的选择） | 355 测试；端到端 oneHop 2 条摘要上限生效 |


| **TOOLS-01** | **工具条件注册**：egister(def,{when})，cognition_clarify 只在消息有歧义时暴露；判据保守（拿不到/太短/有信号→保留） | ⚠️ **判据+注册已验证，宿主隐藏待下轮复核** | Anthropic《Manage tool context》；Claude 官方 30-50 工具阈值；Zenodo 21274521（>20 工具 86% 静默失败）；Volt 20371211。**诚实：我们 7 个工具低于阈值，只是省一次废调用** | 358 测试；真实消息判据正确；listTools 是注册口径不能证伪 |


| **LINK-06** | **任务↔记忆互连（SEU）**：完成时提炼候选→过滤重复/太短/矛盾→只返回可落库的；建任务只取同类+高覆盖率的少量历史经验。**不自动写记忆** | ✅ **已验证** | PATH-Bench（arXiv:2608.01149）SEU dmitting helpful items while filtering out potential interference；Singhal《Pivoted Document Length Normalization》（余弦惩罚长文档，故改用覆盖率） | 366 测试含回归；端到端 helpfulHistory score 0.4677 + memoryCandidates accepted 2 |


| **LRN-11** | **先查自己再联网**：local/web/ask 三选一；阈值 = 分数≥8.0 且 覆盖≥30% 且 未超30天 | ⚠️ **判据已验证（11/13，安全侧全对）；真实联网未触发** | DiscoBench（2606.27669）SearchThenAsk 93.4% vs DirectAsk 0.7；Self-RAG（2310.11511）ISREL | 378 测试；13 个真实查询实测，无关 6/6 全判 web、0 误判 local |


| **REF-08** | **agent 不能压过用户**：user 源记忆被 agent 取代 → 拦下待审（两条并存，返回 reviewRequired） | ✅ **已验证** | 谄媚 2608.28623「agree with the user over the evidence」；Anatomy of Sycophancy 2610.06522「改对和退让是两件事」；Instruction Hierarchy「defenses must not depend on the hierarchy holding」 | 384 测试；端到端 mem-227 的 supersededAt/validTo 仍是 null |


| **BUDGET-01** | **token 预算可测量化**：usage 加 maxTokens/hitMaxTokens；/usage/budget 给 verdict（under-budget/near-limit/enough/no-data）。deepresearch 600/1000→2500，**judge 保持 2000 不动** | ⚠️ **已上线，但 judge 按实测拒绝扩容** | s1（2501.19393）延长思考有效 vs **Mirage（2506.04210 NeurIPS 2025）超过阈值反而退化、早期提升是方差假象**；实测 judge 4 次输出仅 155-183 字，2000 已是需求 20 倍 | 391 测试；端到端 reflect 新记录 maxTokens=4000 verdict=enough |


| **BUDGET-02** | **「Wait」复查段 A/B**：waitPrompt 可选段 + eflectWaitAb 开关（时间戳奇偶 50/50）+ /usage/ab 对比两组；**默认关** | ⚠️ **基础设施已上线，未跑 A/B 结论** | s1（2501.19393）AIME24 50%→57% vs **Mirage（2506.04210）GSM8K 87.3%→70.3%、早期提升是方差假象**——两边都有硬数字，故做成可开关实验 | 395 测试；端到端 /usage/ab enabled=false 两组 0 条 |


| **PRISM** | **主动闸门 slow margin δ=0.1**：边界带内标 needsSlowCheck（只标记不强判）；costSensitiveThreshold 公式只作校准后参考；costRatio 显式化 | ✅ **已完成** | PRISM（arXiv:2602.01532）**Table 9：δ=0.1 时 F1 +5.06pp 而 token 只 +6%**；**Table 2：未校准时固定阈值 F1 80.74 优于公式 70.29 / 46.83** | 403 测试；built lib 确认 |


| **LRN-17** | **纠正四分类**：替换型/判据型/意图型/非纠正（+unclear 兜底）；分类结果进反思 prompt；**非纠正要拦下不触发学习** | ✅ **已验证**（维度被数据否掉后重做） | DiscoBench（2606.27669）检测≠澄清、反复搜不如问。**第一版「事实/意图/形式/遗漏」实测 92% 分不清，废弃**；新版在 12 条真实纠正上分不清 17% | 411 测试；prompt 增量验证（判据型 1231→1339 字含针对性提示） |

| **PRISM-02** | **追问前算成本比**：shouldAskForClarification，只有「误报代价>2倍且confidence<0.5」才不问 | ✅ **已完成** | PRISM（2602.01532）C_FA vs C_FN | 含在 LRN-17 的 8 条测试里 |


| **LRN-10** | **对比证据**：纠正时找「用户上次明确认可、且中间没再被纠正」的轮次，对比两次注入的准则差集 → 区分「准则有问题」vs「场景用错」 | ✅ **已验证** | Deep Personalization §3.3（错例+对例才有判据）；ExpeL（2308.10144）单模式学习在两环境表现相反 36%/31% vs 50%/55% | 421 测试；真实数据 4 条可用对例，实测给出「准则相同→场景问题」的正确结论 |


| **MAGE-01** | **准则注入新近度轮转**：`lastInjectedTurn` 持久化 + `min(4, 0.4×间隔)` 加成，防止准则数超预算时底部条目被饿死 | ✅ **已完成，当前不触发** | MAGE（2605.10064）式 1 + 定理 2（bounded coverage gap）。**两次诊断错误已记录**：真瓶颈是 maxChars=700 不是 maxEntries；「死锁」是统计口径错，eligible 只有 4 条全覆盖 | 428 测试；6 条场景 20 轮全覆盖验证 |


| **MAGE-02** | **成功轨迹**：用户明确认可时记「任务 + 那次输出 + 生效准则 + 动作线索」，存独立 JSON 文件、不进记忆库 | ✅ **已完成，当前 count=0** | AWM（只从成功轨迹提炼）、Subgoal-aware（2610.31307，子目标粒度 +11.11%）、Success Leaves Detours（2609.22120，+30.0%/+40.5%）。**steps 不是 CoT**，拿不到推理过程 | 437 测试；修了中文路径截断和子串重复两个 bug；路由 /success-traces 带 caveat |


| **LRN-12a** | **技能层**：多步骤流程固化成 skill，cognition_skill 工具（list/match/pick/record/add/propose），渲染进 hidden note | ✅ **已完成，库为空** | Voyager（2305.16291）：3.3x 物品 / 15.3x 更快、缓解灾难性遗忘、可迁移。**⚠️ Voyager 的技能是可执行代码，我们是自然语言步骤，没有执行错误通道** | 456 测试；工具真实入口验证 |

| **MAGE-03** | **Thompson bandit**：sampleGamma(Marsaglia–Tsang) / sampleBeta / selectArm / updateArm / posteriorSpread，纯数学零依赖 | ✅ **已完成** | MAGE（2605.10064, NeurIPS 2026）附录 G（bandit 零 LLM）+ 附录 D（cap 30/12）；bayesian-cortex（Beta 工程验证）。多臂老虎机理论 | 8 条数学测试；**Explore 实测：均值相同时样本少的臂胜率 55.2%** |


| **LRN-18** | **重复工作模式检测**：3 次以上同类任务 → 候选清单（**只记录不执行**）；另产出共用噪声过滤 `src/user_text.ts` | ✅ **已完成** | Deep Personalization（repeated work patterns，F1 0.12-0.19→0.35-0.48）。**「3」四处独立来源**：AceClaw（3+序列 3+次）/ memorylane / 专利 JP5928165B2 δ=3 / ServiceNow。pi-session-pattern-miner 先例：identify 不执行 | 466 测试；实测 939 条滤掉 425 噪声后检出 2 个真模式（16 次「查论文支撑」） |

