# 唯一台账 backlog.md

> ## 证据分级（2026-11-21 审计，见 `docs/backlog-evidence-grading.md`）
> **E1** 读过全文、能引数字 → 可直接做（**仅 6 项**）
> **E2** 只看摘要/二手整理 → **读完全文才准进计划**（约 40 项）
> **E3** 工程判断/维护 → 该做，但**不叫升级**（约 68 项）
> 原则：**升级 = 改变 agent 输出；重构 = 让已有能力正常工作。两类不许混算。**

> **总纲看 `docs/UPGRADE-PLAN-FINAL.md`**（2026-11-21 定稿）。本台账是逐条明细，按阶段执行时对照使用。

> 规则（2026-11-21 立）：
> 1. **任何研究文档写完，建议必须逐条登记进本表**，否则那份研究等于没做；
> 2. 级别：**A** = 有直接实验数字支撑；**B** = 有方向支撑、无直接数字；**C** = 工程整理/止损；**✗** = 研究反对或暂缓；
> 3. 状态：待做 / 进行中 / 已完成 / 已否；
> 4. 合并来源：`change-audit-vs-research.md`、`structures-from-research.md`、`research-implementation-audit.md`、`reading-missed-items.md`、`reading-auto-learning-mechanisms.md`。

---

## 零、意义重定义（SIG）——所有改动的前提

> 详见 `docs/meaning-redefinition.md`。核心：**资料库是知识，记忆是你。**
> 数据：108 条记忆里 94% 是网上能查到的世界知识，同一份内容在资料库和记忆存了两遍。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **SIG-01** | **记忆准入加「不可查」判据**：世界知识默认进资料库，不进记忆 | 本次重定义 + MeClear：检索优化语义兼容而非下游效用 | **A** | 半天 | 待做 |
| **SIG-02** | **准则只收「有你原话」的**；资料提炼的规则进资料库、不常驻注入 | ICL 错位（窄示例有毒）+ 本次重定义 | **A** | 半天 | 待做 |
| SIG-03 | 现有 47 条世界知识记忆降级（迁回资料库或标 `reference` 不参与注入） | 数据：94% 是世界知识 | B | 1 天 | 待做（**需用户确认，涉及数据迁移**） |
| SIG-04 | README 重写各库定义 | — | C | 半小时 | 待做 |
| SIG-05 | 归因（MOD-02）是 SIG-01~03 的前提 | AttriMem / MemAudit | — | — | 与 MOD-02 合并 |
## 零之二、模块联动（LINK）—— 一体化路线的地基

> 路线决定：**保持一体化**（见 `docs/route-decision-integrated.md`）。
> 一体化唯一的合法理由是内部数据互通；现状 41/53 模块只被引用一次，是最大风险。

| id | 事项 | 现状 → 目标 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **LINK-01** | playbook 加检索接口 | 准则本只被 2 个模块引用 → 深研/资料层能查已有准则 | **A** | 半天 | 待做 |
| **LINK-02** | 学习链三合一 | 三处各一套队列 → 一条链路 | B | 1 天 | 待做 |
| **LINK-03** | 纠正链打通三层 | 纠正只改准则 → 同时改立场 forbid + 语感不注 | **A** | 1 天 | 待做 |
| **LINK-04** | 诊断/度量各合一 | 六处 → 两个入口 | C | 1 天 | 待做 |
| — | 工具面封顶 | 8 个工具 → **不新增，最好减到 6** | 纪律 | — | 执行中 |
## 零之三、清理（CLN）—— 删除清单，详见 `docs/cleanup-manifest.md`

> 判定标准：**产物有没有改变 agent 的输出**。只记录不改行为的 = 可删。
> 三阶段：关写入（可逆）→ 删数据（备份后）→ 删代码（同步删路由与面板入口）。

| id | 事项 | 体量 | 级 | 状态 |
|---|---|---|---|---|
| **CLN-01** | 阶段1 关写入：proactive / register / style（sediment 已关） | — | E3 | 待做（可逆，先跑一周） |
| **CLN-02** | 阶段2 删数据文件 | **405 KB** | E3 | 待做（先备份到 `_archive/`） |
| **CLN-03** | 阶段3 删代码 | **2,401 行 / 14 条路由** | E3 | 待做（须同步删 UI 入口） |
| CLN-04 | 待定：shadow / gaps / inbox / learning 先读内容再定 | shadow 6 路由·2.5KB、gaps 0.8KB、inbox 289KB·41条、learning 69.8KB | E3 | 待查 |

**删完预期**：模块 53→49、行数 11,600→9,199、路由 152→138、状态文件 33→26。
## 一、核心闭环（NDR，否定驱动的深研）

> 用户 2026-11-21 原话：「我的想法是由我的否定，你自己去网上找资料看，然后优化自己的工作流程，而现在只能看摘要。」
> 这是**整个插件的目标本身**，不是普通改进项。原升级计划漏了它，重新排序后放最前。

| id | 事项 | 现状 vs 目标 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **NDR-00** | **抓取前置**：深研要读全文，但白名单只放行了 6 个域名 | 现在抓 arxiv/neurips 需手动加白名单；深研要"搜到什么读什么" | 前置 | 半天 | 待做 |
| **NDR-01** | 否定触发深研（现在深研是手动开关+输入框） | 纠正链已有 `detectCorrection`，但没连到深研 | **S** | 半天 | 待做 |
| **NDR-02** | **读全文而非提炼摘要**：每篇逐块读完，再下判断 | 现在：抓取 → 一次提炼出 3~5 个点；目标：逐块读 → 诊断 | **S** | 1 天 | 待做 |
| **NDR-03** | **落点改成「改工作流程」**（顺序/判据/边界），不只是存一条准则 | 现在落点是 `learning.add({kind:'rule'})` 一句话 | **S** | 1 天 | 待做 |
| **NDR-04** | 验收：改完之后同类否定不再出现（用 probe 检验） | 现在无验收 | B | 半天 | 待做 |
| NDR-05 | 保留现有深研作为「事实核对」路径，不删 | 现有深研适合多源核对，不适配本闭环 | — | 0 | 已定 |

**成本合计：1 天（前置）+ 1 天（01）+ 1 天（02）+ 1 天（03）+ 半天（04）≈ 4.5 天**

**级别 S = 目标级**（比 A 级更高：A 是"有数字支撑的改进"，S 是"用户要的那个东西本身"）。

---

## 一之二、模块级升级（MOD，从现有模块出发）

| id | 事项 | 现状 → 升级 | 支撑（论文） | 级 | 成本 | 状态 |
|---|---|---|---|---|---|---|
| **MOD-01** | 检索按下游效用排序 | **引用已纠正为正主 SELM 2610.24630**：utility-aware retrieval + 按有效性保留/删除。MeClear 只支撑清理（MOD-03） | **E1** | 半天 | 待做 |
| **MOD-02** | **注入归因**：哪条准则影响了哪个回答 | **AttriMem 2607.21106（E2，仅核实摘要未读全文）**：「RL 方法 cannot identify which intermediate memory contents support the final answer」= credit-assignment bottleneck；MemAudit 全文：事后审计「depends on quality of observable failure signals」 | **E2** | 1~2 天 | 待做 |
| **MOD-03** | **风险感知清理**：负向效用的记忆降权 | 只增不减 → 找出"注入≥3次且每次都被纠正"的 | MeClear：合作博弈论归因找负效用 | B | 1 天 | 待做 |
| MOD-04 | probes 加 NOP 双条件 + 固定回归集 | 单条件、样本荒（只有 1 条纠正） | Skill2Env、transfer#10 | B | 半天 | 待做（并入 LRN-03） |
| **MOD-05** | **CPE Lite 子集 + 分轨报告** | 全量跑、混总分 | TCSExam 2611.07962：20 题与 100 题 **ρ=0.93** | B | 1 天 | 待做 |
| MOD-06 | wiki section 级更新 + app 写 Change Log | 整节重写 → 按 ID 逐条改 | Linger | B | 1 天 | 待做 |
| MOD-07 | source_library 逐字引用优先 + parked | 摘要为主、剪掉就丢 | Anthropic 41/57→57/57、Foresight −8.42 | B | 半天 | 待做 |
| **MOD-08** | **反思产物必须绑外部证据** | 三段式反思可无依据 → 每条挂锚否则 unverified | SCL 2510.05107、Huang 2310.01798 | B | 半天 | 待做 |
| MOD-09 | brief 加任务原话 + 完成判据 | 无原话无判据 | You don't need long context | B | 半天 | 待做（**阻塞已解除**：用 CTX-01/02） |
| **MOD-10** | **元准则层**（关于"准则该怎么写"的准则） | 1494 行全是"该怎么做" → 加 section:'meta' | Meta^n 2608.24735 | B | 1 天 | 待做 |
## 一之三、漫游功能（ROAM）

> 详见 `docs/plan-roam.md`。现状：**只做了 voice 层**（收评论/六道筛/注入 120 字），
> 看视频懂语境、context 字段、防复读、漫游入口全没做。
> 支撑：大肥鱼（astrbot-fish-capabilities / whale_persona_plugin）、Linger、Holon。

| id | 事项 | 现状 → 目标 | 支撑 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|---|
| **ROAM-01** | 抓取扩展：视频信息 + **弹幕** + 字幕 | 现在只取评论 → 取到 l0-l3 语境 | 实测弹幕 112KB/视频可用、不用签名 | B | 1 天 | 待做（**与 NDR-00 共用抓取前置**） |
| **ROAM-02** | 语感样本加 `context`，**无 context 不注入** | 现在样本是裸句 → 带「这句在什么视频下说的」 | 用户原话：得看视频再看评论，不然不知道语境 | B | 半天 | 待做 |
| **ROAM-03** | 漫游入口：填 BV 号或选分区热门，一键出 3~5 条带语境样本 | 手动逐条取 → 一次一条 | plan-roam P1 | C | 半天 | 待做（UI 延后） |
| **ROAM-04** | **防复读**：句首前缀去重 + 高频词冷却 + 口癖检测 | 无 | whale_persona_plugin 的「句首开场白与口癖双重防复读」 | B | 1 天 | 待做 |
| **ROAM-07** | 漫游样本加「语用类型」：陈述/反讽/追问/附和/反对/玩梗 | **CEI 2603.09993 全文**：三标注者一致 **Fleiss κ=0.06~0.25**，语用本身多解；作者称「分歧本身是信息」 | B | 1 天 | 待做（**不承诺精确**） || ROAM-05 | QQ 本地导出语料 | 未做 | 需用户给文件先看格式 | C | 待定 | **阻塞**（等文件） |
| ROAM-06 | 贴吧/知乎语料 | — | 实测 403，不做绕过 | ✗ | — | **已否** |
## 一之四、上下文能力（CTX）—— 刚打通的技术通道

> 详见 `docs/context-capability.md`。**不做压缩**（省 0.046%），**做感知**。
> 关键：`agent/pre-step` waterfall 能读写当前轮 messages，推翻 11-08「拿不到用户消息」的结论
>（那只对 systemPrompt.section 成立）。

| id | 事项 | 支撑 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **CTX-01** | 接 `agent/pre-step`：读当前消息，判断场合/意图 | Cordis Event 契约（已核实） | **A** | 半天 | 待做 |
| **CTX-02** | **隐藏注记注入**：按当前消息定制，不改 system prompt（保住 cache） | **Linger 官方文档（已核实）**：`The summary travels as a hidden note on a message, never in the system prompt, so a new memory does not invalidate the prompt cache or restart the agent`。**关键在理由：不进 system prompt 是为了不破坏 prompt cache**（我们 cache hit $0.003 vs miss $0.15，50 倍差） | **A** | 1 天 | 待做 |
| **CTX-03** | 场合判定真生效（解 ENG-03） | ICL 错位 | B | 半天 | 待做 |
| **CTX-04** | 任务简报带原话+判据（**解 MOD-09 阻塞**） | You don't need long context | B | 1 天 | 待做 |
| **CTX-05** | 否定检测前置（**解 NDR-01**） | SkillHone 证据绑定修订 | B | 半天 | 待做 |
| — | 上下文压缩（**为省 token**） | BabelTele：压到 27.9% 只省 0.046% | ✗ | — | **已否**（但「为连续而压缩」见 CTX-06~08，要做） |
| **CTX-06** | `agent/pre-step` 数 turn，每 10 轮触发段落摘要 | 持续对话核心；DSH compaction 负责变短，我们负责不丢 | **A** | 1 天 | 待做（依赖 CTX-01） |
| **CTX-07** | 段落摘要写进记忆（带 anchor + context + validFrom） | Memory Trap 93% 更宽 → 必须带语境 | **A** | 1 天 | 待做（依赖 MEM-09/12） |
| **CTX-08** | 新会话启动自动拼「上次到哪了」（读最近 3 条段落记忆） | **Linger 原文（已核实）**：`Recall（召回）：新会话的第一条消息带上摘要索引，其余按需读取`。**但同页明确写了「刻意不记进度笔记」——所以只读结构化段落摘要，绝不拼原始消息**（拼消息就退化成它反对的流水账） | **A** | 半天 | 待做（依赖 CTX-01） |
| CTX-09 | 「本周我怎么变的」视图（用 historical 查询） | 双时态历史查询实测可用（validTime=11-10 返回 3 条） | C | 半天 | 待做 |
| **CTX-10** | **检测上下文被压缩**：`agent/pre-step` 里比较 messages 总字符数，骤降 ≥40% 且条数大减 → 判定压缩发生 | Cordis 契约（pre-step 可见 messages）；压缩无专门事件，只能靠相对变化 | **A** | 半天 | 待做 |
| **CTX-11** | **压缩补偿**：检测到压缩后，取压缩前缓存的最近 N 轮，检查有无对应段落记忆，没有就补一条（带 anchor 指向被压轮次） | **Linger 原文（已核实）**：`Consolidate（合并）：智能体闲置一阵或上下文压缩后，候选并入记忆`；+ TierMem：`Phase 2: Provenance escalation`。两家对得上：Linger 说压缩触发合并，TierMem 说摘要不够要回原始日志 | **A** | 1 天 | 待做（依赖 CTX-10 + CTX-06） |
## 二、记忆（MEM）

| id | 事项 | 依据（有数字写数字） | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| MEM-01 | **同 subject 冲突强制 supersede**（现在只提示） | transfer #5；同主题旧版本让准确率 **100%→44.6%** | **A** | 1 天 + 误杀测试 | 待做 |
| MEM-02 | **每主题记忆上限**（防越用越差） | Always-On 综述：持续合并会跌破无记忆基线 | B | 半天 | 部分完成（2026-12-17：只对反思上下文 `反思:*` 封顶 8 条，旧的归档可逆；作用于 routes REF-07 写入后。其它主题未做；上限 8 是 E3 工程默认） |
| **MEM-03** | **承诺层** `kind:'commitment'`，注入优先级最高、不参与预算淘汰 | **Always-On 综述 435 篇编码语料**明确把 commitments 列为持久状态之一，且指出文献「更集中在积累和检索而非治理」 | **E1** | 1 天 | 待做 |
| MEM-04 | **双层记忆**（共享层 / 私有层） | Linger：wiki 每 agent 可搜 + 私有对话记忆 | B | 1 天 + 迁移脚本 | 待做 |
| MEM-05 | 记忆侧负反馈（`helpful/harmful`，被纠正过降权） | Always-On：会跌破无记忆基线 | B | 1 天 | 待做 |
| MEM-06 | 范围膨胀度量（结论/引文长度比 + 限定词检测） | Memory Trap：**93% 笔记更宽，平均宽 2.05 级** | B | 半天 | 待做 |
| **MEM-07** | 自动采用打 `batchId` + `revoke(batchId)` | **Always-On 全文**：lifecycle 含 "rolled back"；六轴含 **recoverability**；435 篇语料里治理类研究远少于积累类 | **E1** | 1 天 | 待做 |
| **MEM-09** | **`TemporalFact` 加 `anchor`**（type/ref/quote），写记忆时从 learning 候选透传 | Anthropic：摘要 41/57 vs 逐字 57/57；实测 139 条记忆 anchor 为 0 | **A** | 半天 | 待做 |
| **MEM-10** | `/memory/:id/source` 接口：按 anchor 取回原文 | Linger：必须能搜到原始材料 | **A** | 1 天 | 待做 |
| MEM-12 | 记忆加 `context` | Memory Trap **全文核实**：93%/2.05 级属实，但实验里记忆是**自动全加载不检索**，且**原始 transcript 也会过度泛化**；「存 scope」是其 Future work 的 **could**，非已验证 | **B** | 1.5 天 | 待做（方向有依据，效果未验证） |
| **MEM-13** | **无 context 不注入**（有 anchor 无 context 可注入但标「语境缺失」） | 照抄 ROAM-02 的「无 context 不注入」 | **A** | 半天 | 待做 |
| **MEM-14** | 存量 139 条记忆迁移：标 `contextSource:'inferred'`，与 `'captured'` 区分，注入优先 captured | 老记忆补不出真实语境，只能推断 | B | 1 天 | 待做 || MEM-11 | 检索四权重（0.6/0.2/0.1/0.1）做网格搜索，别用拍的 | 项目内一致性：k1/b 搜过、权重没搜 | B | 半天 | 待做 || MEM-08 | 跨主题试用标记（非原主题注入降级为索引） | Memory Trap：宽度问题只在新情境暴露 | B | 1 天 | 待做 |

## 二、学习（LRN）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| LRN-01 | **决策记录四值 + 被否备选**（`alternatives[]`、REVISE/DEFER） | SkillHone 消融：去掉决策历史 **−13.4（GAIA）/−10.9** | **A** | 半天 | 待做 |
| LRN-02 | **自动采用接 probe，无样本标 DEFER** | SkillHone 角色分离 **−6.4**；Agent4Sci **12 任务 5 个作弊**；TCSExam 二元门 **28/30 全零** | **A** | 半天 | 待做（**需用户点头**：会降采用率） |
| LRN-03 | **验收双条件**：正例命中 A 必须显著大于空操作 B | Skill2Env：Oracle 满分 + NOP 全零 | B | 半天 | 待做 |
| LRN-04 | 固定验收清单（不随候选变） | Agent4Sci：标准化后**基准全部被推高** | B | 半天 | 待做 |
| LRN-05 | 最小角色分离：生成时不读「会不会被采纳」的历史 | SkillHone 九角色权限表 | B | 1 天 | 待做 |
| LRN-06 | 提取/巩固节流（5 次 run 提取、6 小时空闲巩固） | Linger | C | 半天 | 待做 |
| LRN-07 | 纠正链候选也走 probe | 已核实 `autoAcceptPending` 绕过 | A | 并入 LRN-02 | 待做 |

| **LRN-08** | **纠正记录加「原输出 / 修订输出」** | **LiveAsset 2611.11560 全文**：读懂意图必须 `interpreting each correction against the agent's preceding and revised outcomes`；其效果优于 **memory / skill / rule-based** 三类基线（我们正是后两类） | **E1** | 1 天 | 待做 |
| **LRN-09** | **语用资产**：从纠正学「场景 → 该怎么改」的对照模式，替代「存一条规则」 | 同上；且 LiveAsset 强调增量更新时**保留仍适用的早期要求** | **E1** | 1.5 天 | 待做 |
| **MEM-15** | **写入时建链**：同 subject 或相似度≥0.55，最多 3 条出边，双向，带 `why` + **`linkedAt`/`staleAt`/`staleReason`** | A-MEM 2502.12110 **摘要确认（未读全文）**：`analyzes historical memories to identify relevant connections, establishing links where meaningful similarities exist`；HippoRAG 的 PageRank 为多跳设计，我们只需一跳。**链接也带双时态**——关系是事实，也该有时态 | **E1** | 1 天 | ✅ **已验证** |
## 三、准则（RUL）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| RUL-01 | `boundaryEnvs` 自由文本 → `require/forbid` 结构化 | transfer #1；边界重写 **+12.8%** | B | 半天 | 待做 |
| RUL-02 | 环境键封闭词表（profile / 有无 UI 改动 / 单多仓库 / 是否发版） | transfer #2 | B | 1 天 | 待做 |
| RUL-03 | 用户纠正必须落成 `forbid` 条件或负例 exemplar | transfer #7 | B | 半天 | 待做 |
| RUL-04 | 边界卫生审计脚本（每月找中等相似带的条目对） | transfer #8 | C | 半天建 | 待做 |
| RUL-05 | 建 5~10 条固定回归任务当 probe | transfer #10；SkillHone 证据绑定修订 | B | 半天建 | 待做 |
| RUL-06 | **注入末尾加「事实与安全 > 模仿语感」** | ICL 错位：**2 条窄示例就出现，1%–24%**；「优先安全」能压下 | **A** | 一行字 | 待做 |
| RUL-07 | 万能条清理 | transfer #9 | — | — | **已合规**（实测 5 条生效准则全有边界） |
| RUL-08 | 不用 LLM 判准则适用性 | transfer #11；NeurIPS 2026：LLM 裁判排序**不如随机** | — | — | **已合规** |
| RUL-09 | 深研 `AnswerRecord` 补 `confidence` | **无外部支撑**（我们自己的 l4 清单）→ 见 backlog-evidence-audit.md | ✗ | — | **降级不做**（判据未定） |
| RUL-10 | 深研补 `conflicts` / `claimSupport` | l4 #7-8 | ✗ | — | **暂缓**（判据未定，4 次 0 通过） |

## 三之二、反思引擎定位（REF）

> 详见 `docs/reflection-engine-position.md`。结论：**辅助层，不在主链路，不砍但降级。**

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| REF-01 | 反思产物必须绑外部锚，挂不上标 `unverified` 不进注入 | SCL 2510.05107、Huang 2310.01798（无反馈自省越改越差 62.0→36.5） | B | 半天 | 待做（并入 MOD-08） |
| REF-02 | `action:'playbook'` 产物自动标 `tentative` | 与「纠正来的准则」同规矩：无外部依据先进弱状态 | B | 半天 | 待做 |
| REF-03 | README 写明定位：**只做权衡，不生产知识** | 防以后又把它当学习入口 | C | 半小时 | 待做 |
| ~~REF-05~~ | ~~纠正链改走三段式~~ | 三重削弱：①2501.14917 提升仅 +0.001~0.06（有负值）②**2607.28576《Sample More, Reflect Less》：同等 token 下 Self-Refine/Reflexion 输给重复采样，且写字多本身就提分**③作者自承反题任意 | **C** | — | **不建议单独立项**（要做也是顺手改，不承诺收益） |
| **REF-06** | **合题必须能得出「反驳不成立」**，且双层检查（最终结论 + 推理过程） | arXiv:2608.28623 **全文核实**：裸断言谄媚率 **57.91%** > 权威 45.11% > 社交 39.78%；推理链谄媚最高 61.40% | **A** | 半天 | **最高优先（没有它三段式就是三步谄媚）** || REF-04 | ~~保持默认关闭~~ → **改为：纠正触发时自动跑三段式**（不用手开） | — | — | — | **已合规** |
## 三之三、人格模块（PER）

> 详见 `docs/persona-module-audit.md`。核心：**人格装多了**——250 字里只有 80 字是身份，
> 其余 170 字在干语感、立场、准则的活；且完全没有测量机制。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| ~~PER-01~~ | ~~人格块瘦身~~ | **用户 2026-11-21 否决**：人格内容由用户注入，不改 | — | — | **已否** |
| **PER-02** | **确定性风格指纹**（0 token、每周）：句长/口癖/结论先行率/称呼 | 研究 1.8.1：如果只能先做三件事的第一条 | **A** | 半天 | 待做 |
| PER-03 | human 块升级为「关于你的档案」头部，与记忆的「关于你的事」打通 | 意义重定义：资料库=知识，记忆=你 | B | 1 天 | 待做 |
| PER-04 | 月度 20 题四轴审计（Role/Boundaries/Values/Style） | 研究 1.8.1 第二条 | B | 1 天 | 待做 |
| PER-05 | 四层边界写进 README：人格=身份，语感=说话，立场=判据，准则=规则 | 本次审计 | C | 半小时 | 待做 |
| PER-06 | 人格卡预算 600→300 | 同上，**因 PER-01 被否，此项一并撤销** | — | — | **已否** |
| PER-07 | 数据完整性自检（双时态字段 ≥90%） | 研究 1.8.1 第三条 | — | — | **已合规**（实测 20/20=100%） |
### 人格包（PER-08~11，用户 2026-11-21 提出）

> 详见 `docs/persona-pack-plan.md`。支撑：Flowly/Letta/OpenClaw 的人格切换实践；
> Agentic Control Plane 原文「A persona is a named policy」直接支撑准则归人格。

| id | 事项 | 支撑 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **PER-08** | 人格包容器：`PersonaPack` + 切换接口 + 注入按包过滤 | Flowly / Letta / OpenClaw | **A** | 1 天 | 待做 |
| **PER-09** | 准则/立场/语感加 `packIds: string[]`（支持全局兜底，一条可属多包） | 「A persona is a named policy」 | **A** | 1 天 | 待做 |
| PER-10 | 面板：包列表 + 切换 + 每条显示所属包 | — | C | 半天 | 待做（UI 延后） |
| PER-11 | 四维偏移并入包 | ARPM 2605.14802 等 | ✗ | — | **暂缓**（弱支撑 + 已默认关） |
## 三之四、文档（README）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| README-01 | **README 加「设计依据」一节**：每个功能标一行出处（为什么这么做、为什么不那么做） | 250 个同类插件里，能说清出处的少；对己可当"加功能前先找出处"的闸门 | C | 半小时 | **等 0.15 发版后**（用户 2026-11-21 定） |

## 四、检索与注入（RET）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| RET-01 | **注入同 subject 上限**（每轮最多一条权威事实 + 一条历史） | transfer #6 | **A**（间接） | **2 小时** | 待做 |
| RET-02 | **召回未命中时必须查原文，才能说「没记录过」** | Linger 原文：must search the originals before it says something was never recorded | **A** | 0（行为规则） | 待做 |
| RET-03 | 检索加分 `bm25 × conf × (0.5+0.5×hitRate)` + `TransferStats` | transfer #3 | B | 半天 | 待做 |
| RET-04 | 并列冲突仲裁（相似度 [0.55,0.75) 且 require 不交集 → 都不注入，问一句） | transfer #4 | B | 半天 | 待做 |
| RET-05 | 检索分两路（概述 / 原文细节分别排序） | Linger | B | 半天 | 待做 |
| RET-06 | 关键词 + 6 个同义/翻译变体 + RRF（解决中文问英文论文） | Linger 工程实践 | B | 半天 | 待做 |
| RET-07 | 多系统路由（每次选事实/准则/语感/原文） | Routed CL：全局 ICL gain **+0.015** vs 路由 **+0.222**；但同篇自承 ReasoningBank 路由**无收益、成本 +8~29%** | ✗ | 2 天 | **暂缓**（缺路由判据） |
| RET-08 | 跨轮重复注入率度量 | KVCOMM reuse rate 口径 | C | 2 小时 | 待做 |
| **RET-10** | **检索一跳扩展**：命中 A 后带出邻居，最多 2 条、≤60 字摘要、**只走 `staleAt===null` 的链** | 同上；CMI 约束使扩展必须极小；**死链不参与扩展**（不检查目标存活会把过时信息带进来） | **E3** | 半天 | 待做（依赖 MEM-15） || RET-09 | 被剪块标 `parked` 可复活 | Foresight：去掉远到近反馈 **−8.42**、去掉记忆子图 **−1.09 Hit@1** | C | 2 小时 | ✅ **已验证** |

## 五、结构与界面（UX）——**全部延后，等其他模块升级完成后统一审视**

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| UX-01 | 诊断合一（dreaming + consolidate + orphans + repair → 一键） | plan-consolidation P0-3 | C | 1 天 | **延后（UI 统一做）** |
| UX-02 | 度量合一（用量/注入/召回/CPE 四卡 → 一卡） | P0-4 | C | 1 天 | **延后（UI 统一做）** |
| UX-03 | 开关库存表 `docs/toggle-inventory.md` | P0-5 | C | 2 小时 | 待做（不涉及界面，可先做） |
| UX-04 | 学习链三合一（source_library + learning + inbox） | consolidation A 组 | C | 1 天 | **延后（UI 统一做）** |
| UX-05 | 立场并进准则本 | consolidation C 组 | C | 1 天 | 待做（数据结构，非界面） |
| UX-06 | 联网三份代码合并（autolearn/deepresearch/web_fetch） | consolidation B 组 | C | 1 天 | 待做（代码，非界面） |

## 六、工程（ENG）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| ENG-01 | **删 sediment + sediment_judge**（1,318 行） | audit-evidence 判弱支撑；已默认关 | C（止损） | 半天 | 待做（**需用户确认**） |
| ENG-02 | style 并进 voice | 两模块都在学「怎么说」 | C | 半天 | 待做 |
| ENG-03 | register 判定接进注入（判断类轮次不注语感） | ICL 错位研究 | B | 半天 | 待做 |
| ENG-04 | proactive 真发或删（现在 recordOnly 等于没有） | Always-On：主动能力是核心 | C | 1 天 | 待做 |
| ENG-05 | superagent 默认关（外部进程不可控） | 自建桥，无研究支撑 | C | 1 小时 | 待做 |
| ENG-06 | 拆 `index.ts`（5,359 行） | 实测占全量 32% | C | 2 天 | 待做 |
| ENG-07 | `playbook` 加检索接口 | **实测孤岛**（只被 2 个模块引用），无论文 → 归入整理，不占升级额度 | C | 半天 | 待做 |

## 七、已否（写清原因，防止重复讨论）

| 事项 | 为什么不做 |
|---|---|
| 压缩注入（BabelTele） | 641 tokens 压到 27.9% 只省 **0.046%**；且无评分器判断压没压坏 |
| 跨项目知识迁移 | AWM：**39.34% vs 不注入 44.78%**，负迁移 |
| 用 LLM 判断适用性 | NeurIPS 2026：相似度和 LLM 裁判排序**不如随机** |
| 拿 7× 当注入依据 | 那是「输出位置越往后越贵」，注入在 system prompt 最前，不受影响 |
| 深研 claimSupport / conflicts | 判据本身未定（4 次 0 通过），先修判据 |
| 多系统路由 | Routed CL 自承 ReasoningBank 路由**无稳定收益、成本反升 8–29%**，且我们缺路由判据 |

---

## 八、统计与建议

| 级别 | 条数 |
|---|---|
| A（有硬数字） | **5**（MEM-01、LRN-01、LRN-02、RUL-06、RET-01/02） |
| B（方向支撑） | 18 |
| C（整理/止损） | 15 |
| ✗ / 已否 | 6 |
| 已合规 | 2 |

**三个先做（今天就能动）**：

1. **RET-02**（0 成本，行为规则）：召回没命中时必须查原文才能说「没记录过」
2. **RUL-06**（一行字）：注入末尾加「事实与安全 > 模仿语感」
3. **RET-01**（2 小时）：注入同 subject 上限

**需要你点头才能动的**：

- **LRN-02**（自动采用接 probe）：会大幅降低自动采用率
- **ENG-01**（删 sediment 1,318 行）：不可逆，删前归档




























## 十二、架构（UNIFY）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **UNIFY-01** | **统一实体骨架**：kind + 双时态 + anchor + links；准则/任务降级为记忆的 kind，但**保留独立注入通道**；**统一字段但保留三种索引（BM25/邻接表/时序）** | Letta 三层（取用方式不同不能混池）；CMI/ACL1470（混池退化）；**Agent Zero Memory 2608.29606 警告「单一组织结构会继承其盲点」→ 只统一字段，不统一索引** | **B** | 4-6 天 | 待做（阶段 7 之后，依赖 MEM-15/RET-10） |
| **PER-12** | **人格包 → 检索偏向**：`packIds` 命中的记忆/准则在召回与注入中加权，**不依赖四维偏移** | HEART-Bench 2605.30058：人格一致性决策**无记忆 25%（随机）vs 有记忆 64.9%**；且须检索「同时匹配角色与情境」的经验 | **E1** | 2 天 | 待做 |
| **PER-13** | **links 接沉积层张力判定**：优先用 supersedes 链找前身，退化才用 similarLive | Zep 2501.13956「maintaining historical relationships」；现在靠相似度猜哪条是前身 | **E1** | 0.5 天 | 待做（依赖 MEM-15） |
| **UNIFY-02** | **人格接新骨架**：StanceItem/VoiceSample 加双时态（现在改了旧值就没了）；`origin: string` → `links`（现在指不回具体那句）；`packIds` 加进 meta | AGM 信念修正公设（信念变化要留痕、不只留最新）；Zep「maintaining historical relationships」；Letta core/archival 取用方式不同不能混池 | **A** | 含在 UNIFY-01 内（+1 天） | 待做（与 UNIFY-01 一起） |
| **PER-14** | **`scope` 升级为「视角可见性」**：记忆不只标「给谁看」，还标「我这个视角能不能用」，防「事实越界」 | **ReverieMem 2606.25632 全文**：Factual Overreach = 共享检索让角色用了视角外的事实；其 semantic 层用 visibility-tagged facts，**知识边界保真度 +34.6pp** | **E1** | 0.5 天 | 待做 |
| **PER-15** | **personality 层情境相关化**：立场/语感按 `packIds` 分场合生效，不再全局一套 | 同论文 personality layer：存「**situation-dependent** speech and behaviour patterns」；其反面 Stylistic Monotony 就是「profile 把角色压成固定声音」 | **E1** | 含在 UNIFY-02 | 待做 |
| **LINK-05** | **召回自动带 anchor 原文**：`recall` 返回带 anchor 的记忆时自动附原文摘要，不再需要手动查 `/memory/source` | 审计：`source_library` 在 index.ts 只用 1 次，资料进库后与记忆断连；而 `/memory/source` 已实现却无人调用 | **A** | 0.5 天 | ✅ **已验证** |
| **LINK-06** | **任务↔记忆互连（含选择性使用）**：任务完成提炼候选记忆→**过滤高度重复与冲突的**→只写新增可复用部分；创建时按 SEU 原则只取 helpful | **PATH-Bench 2608.01149**：经验效用取决于表示方式与任务结构；**强迁移不保证保留**；**后来经验能重塑早期收益**；必须 Selective Experience Use 过滤干扰 | **E1** | **1.5 天**（原估 1 天，过滤逻辑+0.5） | ✅ **已验证** |
| **LINK-07** | **语感用立场过滤**：样本入库时与立场冲突的降权/不收 | ReverieMem：personality layer 内部要一致；现在 stance 与 voice 各自渲染、互不知情，会打架 | **E1** | 0.5 天 | 待做 |
| **LINK-08** | **三条学习路径合并成单一 Candidate 管道**：资料提炼/纠正反思/语用模式走同一入口，按 kind 自动分流 | **E3 工程判断**：无论文说统一管道能提升效果，纯粹是「三个入口行为不一致」的维护性改动 | **E3** | 含 UNIFY-01 | 待做 |


## 十四、从灵枢对比出来的（2026-11-22）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **MEM-16** | **gist / detail 分离**：记忆存两个字段，召回按**用途**取（判断给 gist、核对给 detail），**不搞自动降级** | **PMC8457468 全文**：gist 与 detail 是**可分离表征**，但「细节是否比要点忘得快」学界有争议（该实验发现描述任务后细节忘得更慢）→ 所以按用途取而非按衰减切 | **E1（修正版）** | 1 天 | 待做 |
| **MEM-17** | **links 权重累加**：同一对反复连接 → weight 累加（上限 3），召回按权重放大扩散 | **HippoRAG 2405.14831 **摘要确认（未读全文）**：`Personalized PageRank … by up to 20%`；另有 `10-30 times cheaper and 6-13 times faster`**：Personalized PageRank（本质就是边权重累加+沿边扩散），多跳 QA **超 SOTA 达 20%** | **E1** | 含 MEM-15（+0.5 天） | ✅ **已验证** |
| **REF-08** | **引擎级「AI 不能压过用户」**：`source=user` 立即取代，`source=agent` 只进待审——不靠 prompt 靠规则 | 谄媚研究 2608.28623（裸断言 57.91%）；**「策略学到的不是真话，是退让」**——谄媚是训练倾向，prompt 压不住，必须引擎级；Instruction Hierarchy 同思路 | **E1** | 0.5 天 | ✅ **已验证** |
| **PER-16** | **人格 snapshot / restore / drift 检测**：重要节点快照，drift 偏大时告警 | persona drift 现象已被记录（Model Behavior: `gradually slides off its defined tone, role, or rules`）；跨会话一致性另有专门讨论；**但没找到量化 drift 阈值的论文** | **E2** | 1 天 | 待做 |
| **LRN-10** | **成功经验也沉淀**：任务完成/用户明确认可时也提炼「这次为什么对」 | **ExpeL 2308.10144**：经验含成功与失败；只给 insights 或只给 retrieval 时两环境表现相反（36%/31% vs 50%/55%）。**PATH-Bench**：强迁移不保证保留 | **E1** | 1.5 天 | ✅ **已验证（真实数据 4 条可用对例）** |
| **LRN-11** | **先查自己再联网（含三选一分支）**：本地检索后——高相似且新鲜→用本地；低相似/过时→联网；**0 命中→先判断「能搜到的事实」还是「只有用户知道的事」，前者联网后者问** | Self-RAG：不分需要都检索会损害能力；**DiscoBench（E1）：repeatedly searching instead of asking often performs worse than direct guessing** → 0 命中时无脑联网是最差选择；CMI：证据越多越差 | **E1** | **1 天**（+0.5 加分支） | ⚠️ **路由判据已验证（11/13，安全侧全对）；真实联网未触发** |
| **LRN-12** | **技能层**：多步骤做法固化成 skill（不是一条规则），可被调用 | **Voyager 2305.16291 全文**：技能库「temporally extended, interpretable, compositional, compounds abilities rapidly」；实测 **3.3x 物品 / 2.3x 距离 / 15.3x 快的科技树解锁**；能迁移到新世界解新任务 | **E1** | 2 天 | 待做 |

## 十五、第三轮灵枢对比（2026-11-22）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **CTX-12** | **场景模式**：技术 / 闲聊 / 文档三种模式，各自决定注入什么；工程模式下不提语感/立场，专注时不打岔 | **arXiv:2408.08631 全文**：role-playing prompts **distract** LLMs，12 个数据集里 **7 个推理下降（llama3）/ 4 个（GPT-4）** → **工程任务注入人格是有害的**；该文解法 Jekyll&Hyde 是跑两份选优，我们按场景选一种更省 | **E1（升级）** | 1.5 天 | 待做 |
| **OPS-01** | **备份/恢复**：`cognition-state.json` 定期备份，恢复前先留档 | **无外部依据，纯工程风险**：一旦写坏 174 条记忆全没 | **E3** | 0.5 天 | 待做（风险项） |
| **MEM-18** | **跨 subject 近似去重**：召回后做一轮 MMR 式剔除，字面重合超阈值丢掉 | **MMR 是信息检索标准去冗余方法**；旁证：10 天 2709 次浪费 API 调用全部来自搜索去重失败 | **E2** | 0.5 天 | ✅ **已验证** |

| **RUL-11** | **准则格式校验**：准则必须能当判断句读（"X 会导致 Y"），写不出结论就退回重写 | 弱：写作规范无论文；但现有 7 条准则本就是「写结论」形态，属于**固化已有做法**而非新做法 | **E3** | 0.5 天 | 待做 |

## 十六、已修的断链（FIX）

| id | 事项 | 发现方式 | 状态 |
|---|---|---|---|
| **FIX-01** | **turn 锚缺 `turnText` 实现**：`checkAnchor` 里 `lookup.turnText?.(ref)` 是可选链，而 `anchorLookup` 只实现了 blockText/blockFlags → **所有 type='turn' 的锚 100% 被拒**。后果：17 条纠正产出的准则全部烂在队列（status=rejected），准则本只剩 1 条，反思等于白做 | 2026-11-22 核对实际数据时发现：17 条纠正 / 17 条产出准则 / 准则本 1 条 | ✅ 已修（bdddf20）：补 turnText，支持 cor-xxx 与退一步取本会话原话；新增回归测试 |
| **MEM-19** | **原文封存**：重要原文整段存（不只 `anchor.quote` 一句），永不淡化、不被做梦式压缩覆盖 | 灵枢 `verbatim/`：原样写盘一字不改，「永远可以回来逐字核对」；Anthropic：逐字引用保留 **57/57** vs 摘要入表 **41/57** | **E1** | 1 天 | 待做 |
| **OPS-02** | **变更日志**：记录「改了什么、为什么、怎么验证」，覆盖准则/人格/配置 | 灵枢 `evolution.jsonl` + 纪律「改脚本与流程必须能说清原来哪里不行、改完怎么验证」；「改坏了要能回去」 | **E2** | 0.5 天 | 待做 |


## 十七、模型能力相关（PROMPT）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **PROMPT-01** | **精简过度约束的 prompt**：`buildCorrectionPrompt` 现在是操作手册式（含三条 reject 用法解释 + 反面例子），按官方建议改成「描述问题、跳过示例」，**但必须 A/B 对比后再定** | DeepSeek 官方提示建议：`describe the problem, skip examples`（推理模型不需要 few-shot）；我们现在约束过密，可能反而教模型规避 reject | **E2** | 0.5 天 | 待做（需 A/B） |


## 十八、token 预算（BUDGET）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **BUDGET-01** | **按用途分层放开思考预算**：judge 700→3000、deepresearch 600-1000→2500；**同时**简单任务（gist 生成）压到 400。原则：复杂判断多花，格式任务少花 | **s1（2501.19393）全文**：延长思考能「double-check its answer, often fixing incorrect reasoning steps」，AIME24 **50%→57%**，超 o1-preview **27%**；反面：Mirage「想更多不一定有帮助」+ CMI「证据越多越差」 | **E1** | 0.5 天 | ⚠️ **改为可测量化：judge 不动（实测远超需求）、deepresearch 已加、/usage/budget 已上线** |
| **BUDGET-02** | **A/B：「Wait」触发复查**：反思 prompt 末尾加「Wait, 再检查一遍」对比 | 同上 s1 原文：`appending "Wait" multiple times when it tries to end … leads the model to double-check`；但 s1 验在数学题，我们场景不同，需 A/B | **E2** | 0.5 天 | ⚠️ **A/B 基础设施已上线（默认关），未跑 A/B** |

## 十九、学习 × 反思联动（LRN-13/14）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **LRN-13** | **用错因驱动检索 + 检索后判够不够**：①`buildQueriesFromReflection` 从 diagnosis/wrong/原话三处提关键词拼 2 条查询；②检索完用确定性规则判断「这批结果与错因匹配吗」，不匹配就明确标记"没学到"而不是抓了就写库 | **Self-RAG 2310.11511（E1）**：`indiscriminately retrieving … regardless of whether retrieval is necessary, diminishes LM versatility`；按需检索+对检索结果反思，**7B/13B 超过 ChatGPT**——说明检索策略比模型大小更重要。另有反馈驱动查询重写方向（E2）+ AutoGuide「失败信息有价值」（E1）。**但「用 diagnosis 提词」本身是工程判断（E3）** | **E2** | **1 天**（+判够不够 0.5） | 待做 |
| **LRN-14** | **反思前查队列去重**：产出 rule 前 BM25 查 learning 队列，相似 >0.75 就「印证 +1」不新增 | 队列已 121 条候选大量重复；且「被印证次数」本身是可信度信号 | **E3** | 0.5 天 | 待做 |


## 二十、联动闭环（LRN-15/16 + LRN-12 拆分）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **LRN-15** | **归因 → 反思闭环**：准则被纠正时，反思的输入包含「我第 N 轮注入了 rule-X，用户因此纠正」，从而**修订那条准则**而不是新建一条 | **Insights Governance 2606.17591**：三层架构 rules/evidence/skills 由 feedback-driven curation loop 连接；evidence logs track **each rule's reliability** | **E1** | 1 天 | 待做（依赖 MOD-02） |
| **LRN-16** | **检索后判够不够**：结果与错因不匹配就明确标记「没学到」，不抓了就写库 | **TierMem 2602.17913（已重读全文核实）**：`runtime sufficiency router`，只在 summary evidence insufficient 时才 escalate；原文可引数字：`3,396 vs. 7,398 tokens`、`6.76s vs. 17.18s`、`UOR 14.7%–23.3%`、`LoCoMo 0.851`。**注意：−54.1%／−60.7% 是我从 3396/7398、6.76/17.18 算的，原文没写百分比** | **E1** | 0.5 天 | 待做 |
| **LRN-12a** | **技能层（步骤）**：多步骤流程固化成 skill | **Voyager 2305.16291**：3.3x 物品 / 15.3x 快 / 可迁移新世界 | **E1** | 2 天 | 待做 |
| **LRN-12b** | **准则治理层**：决定用哪条规则、怎么解冲突、**何时弃权** | **Insights Governance**：Skills 层的定义是 `govern which rules to apply, how to resolve conflicts, and when to abstain` —— 这跟"存步骤"是两件事，而且我们完全没有 | **E1** | 1 天 | 待做 |

## 二十一、人格作为横切维度（PER-17 + 存储修正）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| ~~PER-17~~ | **已合并进 MEM-12**（见下方扩展版） | — | — | — | 已合并 |
| **LRN-09 修正** | **pattern 改存到人格层**（kind:'persona' + scene），不再是有 subject 的普通记忆 | 同上：personality layer 存的就是 situation-dependent speech and behaviour patterns。当普通记忆会被衰减和去重挤掉，而行为模式该长期有效 | **E1** | 含 LRN-09 | 待做 |


## 二十三、补录与新增（2026-11-23 核实后补）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **REF-07** | **反思上下文入记忆**：错在/错因/驳回理由存成记忆（subject=`反思:<主题>`，tags=reflection/diagnosis，importance 0.55） | 核实发现 rule 进准则、pattern 进记忆，但 wrong/diagnosis/originalOutput 只在 corrections.jsonl，不参与检索与注入——等于白存 | **E1** | 半天 | ✅ 已完成（68ffaa1 + 977300c 改进：加场景、与 pattern 用 correction tag 互钉） |
| **LRN-17** | **语用分类 + 定向追问**：把「不对」分四类（事实错/意图错/形式错/遗漏），定位不了就抛二选一的具体问题。**两条硬约束来自 DiscoBench：① 检测≠澄清，两件事都要做 ② 分不清时该问不该搜（反复搜索比直接猜还差）** | **DiscoBench 2606.27669（E1）**：ambiguity detection and effective clarification are **distinct capabilities**；**repeatedly searching instead of asking for clarification often performs worse than direct guessing**；歧义会沿多步推理链传播。**但四种分类是我自己的设计（E3）**，要从 17 条真纠正记录验证能否干净分入 | **E2** | 1.5 天 | ✅ **已验证（维度按真实数据重设计：分不清 92%→17%）** |


## 二十四、从 Deep Personalization（2611.13457）吸收

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **MOD-11** | **隐式反馈三档**：注入后在下一轮判 engagement / dismissal / explicit，分别记 `implicitOk`（弱正）/ `implicitIgnored`（弱负）/ `appliedBad`（强负）。**implicitOk 权重必须低于 appliedGood，防洗白** | **arXiv:2611.13457 全文（E1）**：隐式信号四类（engagement/dismissal/explicit requests/repeated work patterns）；从隐式反馈学习使 macro F1 从 **0.12-0.19 → 0.35-0.48（2.4-3.0x）**，一周用户研究 **0.199→0.515** | **E1** | 1 天 | 待做（排 M1） |
| **LRN-18** | **重复工作模式检测**：3 次以上相同操作序列 → 记一条候选（**只记录不自动执行**） | 同上：`repeated work patterns` 是最强的主动信号 | **E1** | 1.5 天 | 待做（排 M5） |

## 二十五、Deep Personalization §3 细节吸收（记忆/上下文/反思）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **MOD-11 补充** | **退化防护**：MOD-11 原来只学「出手后」的信号，改用论文的回溯扫描——用户在我没出手之后反复做同一操作/卡住/主动问 AI，就把那次「没出手」标成 `missedOpportunity` 负反馈 | **2611.13457 §3.3 原文**：`relying solely on these signals risks a degenerate policy in which O learns to intervene less frequently and receives fewer signals` | **E1** | +0.5 天 | 待做（并入 MOD-11） |
| **LRN-10 改造** | **对比证据**：纠正发生时，不只记「这次错」，还要找**时间相邻的、你认可过的那次**，配成对比再提炼规则 | 同上 §3.3：`Incorrectly predicted examples are selected and augmented with temporally adjacent correctly predicted examples to provide contrastive evidence` | **E1** | 1.5→2 天 | 待做（改造 LRN-10） |
| **MEM-20** | **双检索原语**：注入时同时取「最近 k 条观察（按时间，不看相似度）」+「语义最相关 k 条命题」 | 同上 §3.2：`two logical primitives: temporal retrieval and semantic retrieval … k most recent … together with the k propositions most semantically relevant`。**我们现在只有语义（BM25），最近的反而可能进不来** | **E1** | 0.5 天 | ✅ **已验证** |
| **CTX-06 改造** | 段落摘要改**四字段**：observation（本段在做什么）/ user intent（当时想达成什么）/ rationale（为什么这么做）/ outcome | 同上 §3.1：`o_t` 四字段 `observation / user intent / rationale / y_t` | **E1** | 1.5→2 天 | 待做（改造 CTX-06） |
| **UNIFY-01 补充** | **观察 vs 命题分两层**：observation（时间戳事件，会衰减）+ proposition（由多个观察支撑的规律，不衰减），边表示「这个命题由这些观察支撑」；新命题产生时检索 top-k 相似命题判断「新建 vs 修订」 | 同上 §3.2：`bipartite graph … timestamped Observer outputs` 与 `higher-level user propositions`，`edges connect p_i to the observations that provide evidence for it`。**我们 179 条是扁平的，事件和规律同池抢召回** | **E1** | 含 UNIFY-01 | 待做（并入） |

## 二十六、Deep Personalization 第二批（Limitations + 官方 prompt）

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **REF-09** | **「看到 ≠ 持久偏好」写进反思 prompt**：明确要求——如果这条经验只适用于当前任务/站/批次，写进 trigger 限定范围，不要写成通用规矩 | **2611.13457 Appendix B.2 官方 prompt 原文**：`Be conservative and do not treat visible content as proof of a lasting preference`。**这条直接治我们的病：最容易把你一次的具体纠正，写成放之四海的规矩** | **E1** | 0.2 天 | 待做（并入 LRN-09/REF-06 的 prompt） |
| **MEM-21** | **decay 改成命题自带**（1-10）：短期经验给 1、持久规律给 10，衰减按其缩放，不再全部用统一 7 天半衰期 | 同上：`Decay is 1 for short-lived context and 10 for durable context`。**我们现在「这个站这批照片按时间排」和「配对要同机位」衰减速度一样，前者该快淡后者不该淡** | **E1** | 0.5 天 | ✅ **已验证** |
| **MEM-22** | **命名实体不被摘要掉**：入库时确保工具名/文档名/项目名/人名/站名保留在正文里（它们是检索抓手） | 同上：`Preserve named tools, documents, projects, people, and tasks because they improve later retrieval` | **E1** | 含 MEM-12 | 待做 |
| **UX-07** | **「为什么注入这条」轻量解释**：面板点开准则/记忆能看到「因为你在 X 时说了 Y」；**不打扰、不出声** | 2611.13457 Appendix A Limitations 原文：用户想要 `greater visibility into what the system had learned`、`lightweight explanations of why an intervention was suggested`。**我们有 anchor，只是没展示** | **E1** | 0.5 天 | 待做（**UI 延后**） |


## 二十七、从 dsh-purge 系列吸收（2026-11-24）

> 调研详见 docs/dsh-purge-analysis.md。**破甲型（改系统提示/去审批）明确不吸收**——跟记忆无关且与我们立场相反。

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **CLN-05** | **日志裁剪**：`injection/register/style.jsonl` 按「保留最近 N 天 + 最多 N 条」裁剪。**但还在 `pending` 的注入行不能删**——那会让归因断链 | Dual-Layer 2608.22215：`leading to memory bloat and degraded access`。实测 cognition-injection.jsonl **3476 行 / 599.5 KB，只 append 不裁剪**（`keepRecent` 是内存数，不管磁盘） | **E1** | 0.5 天 | ✅ **已验证** |
| **CLN-06** | **级联清理**：`/purge/session?sessionId=` 清掉该会话在我们所有文件里的痕迹（注入/register/style 的行 + `scope:'session'` 的段落记忆） | Always-On 2606.30306：`a delete cascades to derived state`；2609.36414 删除定义：`deletion is correct if a message, along with all messages derived from it by the LLM, is removed` | **E1** | 1 天 | ✅ **已验证（dryRun）** |
| **CLN-07** | **真删记忆**：`purge/memory?id=` 从 state.json 物理移除，不只是打 `deletedAt` 标记。**删前自动备份**（复用 OPS-01） | **2609.36414（E1）**：`current LLMs fail to delete such information — even when they claim to have forgotten it` | **E1** | 1 天 | ✅ **已验证（dryRun）** |
| **CLN-08** | **脱敏**：把 jsonl 里密钥形状的字符串替换成 `[REDACTED:…lenNN]`；逐帧处理、写回前备份、写回后全量重读验证、失败回滚 | FSFM 2604.20300 三维度之 security：`active forgetting of malicious inputs, sensitive data, and privacy-compromising content` | **E1** | 1 天 | 待做（预防性，尚无实际密钥入日志） |

## 二十八、安全护栏分级（2026-11-24）

> 调研详见 docs/guardrail-configurability.md。**结论：不能「自由设置」，要「分级 + 修复优先」。**

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **GUARD-01** | **admission 从「拒绝」改成「修复优先」**：`sensitive` 检出密钥 → **脱敏后入库**（`[REDACTED:xxxx…lenNN]`，其余保留）；`injection` 检出注入句 → **剥掉注入段保留正文**，剥不干净才拒；`transient`/`authority` 仍拒绝（它们本来就不该写） | **RAIL Guard 2607.16215（E1）**：`Closed-loop remediation achieves 96.9% convergence versus 49.1% for block-and-retry`；`feedback-driven self-repair achieves 86.6% convergence on fixable dimensions with no significant utility loss (p = 0.177)`。**我们现在是 throw 拒绝整条——断了但没修** | **E1** | 1 天 | ✅ **已验证** |
| **GUARD-02** | **`AdmissionRules` 暴露成配置，但 `sensitive`/`injection` 不给开关**（硬编码 true）；`transient` 可关（寒暄拦不拦是成本问题不是安全问题） | **SafeHarbor 2605.05704（E1）**：静态规则会 `over-refusal of benign user requests`，正解是 `context-aware defense rules` + `hierarchical memory for dynamic rule injection`；**CACM（E1）**：`removing safeguards only creates hallucinated success` | **E1** | 0.5 天 | 待做 |

## 二十九、认知引擎能力补全（2026-11-24，定位纠正后）

> 背景：用户指出「我们不是记忆引擎，是认知引擎，本来就是在 agent 上修修改改的」。
> 查 DSH Service 目录，发现六个漏用的官方能力。详见 docs/cognition-engine-scope.md。

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **BUDGET-03** | **推理档位从 `off` 抬起来**：`resolveEffort` 现在匹配 `/minimal\|none\|off\|low/`，对 `["off","low","high","max"]` 命中 **off**——插件所有模型调用都在不推理档跑。改成：判定类（judge/correction）给 `high`、抽取类给 `low`，并同步提 token 预算（judge 700→2000、correction 800→2000） | **SABER（AAAI，E1）**：`directly disabling the reasoning component … often leads to a severe drop in performance`；**Thinking Inertia（NeurIPS 2026，E1）**：`disabled-thinking condition … reduces mean accuracy by about 15 percentage points on Open-ended tasks`。**但要防拉满**：Do LLMs Overthink 说 `GPT-5/o-series models show zero accuracy gain from low → medium → high` | **E1** | 0.5 天 | 待做 |
| **GUARD-03** | **`ToolCallKind` 分级 + 走官方 `tools.guard`**：用 `'read'\|'edit'\|'delete'\|'move'\|'search'\|'execute'\|'fetch'\|'other'` 给工具调用分级——`read`/`search` 放行、`edit`/`move` 记录、`delete`/`execute` 拦。替换现有的 `ctx.on` 自实现（`installToolGuards`），拿到完整 `ToolExecution` | **`approval.setPolicy` 只有 `ask`/`never` 两档**（实测契约：`export type ApprovalPolicy = 'ask' \| 'never'`），正是论文批评的二元；`ToolCallKind` 是补中间档的抓手。**工作流博客（E1）**：`Avoid a binary of "autonomous" versus "always approve"`；**CACM（E1）**：`removing safeguards only creates hallucinated success` | **E1** | 1 天 | ✅ **已完成** |
| **GUARD-04** | **`tools.restrict` 按场景限制工具集**：`allow`/`deny` 全局工具。配合 CTX-12 的场景判定——闲聊时 deny 掉重工具（`pwsh`/`edit`/`browser`），只留只读；干活时全开 | `tools.restrict` 契约：`ToolRestriction { allow?, deny? }`，`Restrictions intersect; scoped registrations remain visible`。Persona 双刃剑（2408.08631）：工程任务注入无关能力会分散 | **E3** | 0.5 天 | ✅ **已完成** |
| **TOOLS-01** | **`tools.register(when)` 条件注册**：让只在特定场景有用的工具按需出现（如 `cognition_clarify` 只在歧义时、`cognition_summarize` 只在长文时），减少无关工具占上下文 | `ToolRegistrationOptions { when?: (context) => boolean \| Promise<boolean> }` 契约。**我们的工具全是无条件注册**，53 个模块里 41 个只被引用 1 次 | **E3** | 0.5 天 | ⚠️ **判据+注册已验证（宿主隐藏待下轮复核）** |




## 三十、人格与立场可自定义（2026-11-25）

> 用户要求：「宿主立场和 persona 改成能自定义的，合并进升级计划人格部分」。
>
> **先说现状**（查了代码，不是猜的）：
> - **persona 已经能改**：面板「人格」页签 → `propose(by=user)` → `confirm` 两步；
>   `cognition-persona.json` 里 `blocks.persona.value` / `blocks.human.value` 都是可编辑正文。
> - **stance 已经能加能删**：`/stance/list` `/stance/add` `/stance/remove`，面板也调了这三个接口。
> - **但有四处硬伤，让「自定义」名不副实**，见下。
>
> **关键分歧（按立场必须先说明）**：`lockedPhrases` 里有
> 「不编造事实，不替你臆测需求」和「发版、推送、删数据这类不可逆的事，先问再做」——
> **后者是我的安全底线**。把它开放给用户改，等于允许关掉「不可逆操作先问」这条。
> 处理方式不是拒绝，是**默认锁 + 显式解锁 + 留审计 + 可回滚**：
> 用户有控制权，但每一层都可追溯、可撤回。这一条如果用户不接受「默认锁」，需要他明确说要「默认不锁」。

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **PER-18** | **`lockedPhrases` 从「硬编码不可破」改成「默认锁 + 显式解锁」**：现状是删改命中 lockedPhrases 就拒绝保存（`persona.ts` 第 15 行）。改成：`/persona/propose?unlockLocked=1` 显式解锁后允许改，改动带 `origin=user` 进 history，可用 `/persona/undo` 回滚；解锁动作本身写 audit | **Prompt Security Boundary（runcore）**：`The system prompt has two layers: a core prompt controlled by the runtime, and a personality layer controlled by the user. The boundary between them is a security surface.` 且核心层明确含 `Rules — Don't invent information`（**不可编辑**）。→ 所以边界要显式化、可追溯，而不是简单拆掉 | **E1** | 1 天 | 待做 |
| **PER-19** | **stance 种子改成可配置 + 删光后不复活**：现状 `if (stance.list().length === 0) { stance.add(...5 条硬编码) }` 每次启动都执行——**用户把 5 条全删了，重启又长回来**。改成：落盘一个 `stanceSeeded` 标记，只在首次种；种子内容可由 `config.stanceSeed` 覆盖 | **这是 bug 不是论文**：用户主动删除的内容不该被程序复活。`prompt-security-boundary` 的同一原则——用户控制的人格层，运行时不该偷偷覆盖 | **A（审计）** | 0.5 天 | 待做 |
| **PER-20** | **stance 加编辑（update）**：现状只有 `add`/`remove`，改一条得删了重加，id 会变、origin 会丢。`StanceStore.update(id, patch)` + `/stance/update` 路由 + 面板每行加编辑 | 工程必需：`render(maxChars=320)` 是**前 320 字截断**，删了重加会改变顺序、把别的条目挤出注入范围 | **A（审计）** | 0.5 天 | 待做 |
| **PER-21** | **说明「宿主核心层」改不了**：DSH 自己的 identity / date / capability boundaries 由宿主控制，插件无权改（也不该改）。在 README 和设置页写清这条边界，免得用户以为「自定义人格 = 能改 DSH 的身份和能力声明」 | **Prompt Security Boundary**：核心层 `not user-editable`，理由包括 `Prevents identity spoofing`、`Prevents agents from offering actions they can't execute` | **E1** | 0.25 天 | 待做 |

## 三十一、自动化可靠性 + 人格偏差（2026-11-25，外部资料调研）

> 来源：① Anthropic《Building effective agent automations》（claude.dev, 2026-10-08）
> ② arXiv:2606.14068 GAMA-Bench 及其引出的 PICON / Runtime Priors / Persona effect / Cross-Model Fidelity。
> 全文对表见 `docs/evidence-anthropic-automations-and-gama.md`。

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **OPS-03** | **读失败不许报「没有」**：`sourceHint` 的 `catch { return '' }`（index.ts:1991）改成显式标记；全仓 `catch → ''` 排查 | Anthropic 博客规则 2：`If an MCP server is down … reports "nothing new."`——**我们正在犯** | **E1** | 0.5 天 | ✅ **已验证（不误报）** |
| **OPS-04** | **记账加「尝试→确认」**：`markVerdict` 失败标 `maybe` 不留 `pending`；超窗口未确认的要在面板可见 | 博客规则 4；**实测 3498 行里 3089 条 pending（88.3%）** | **E1** | 1 天 | ✅ **已验证** |
| **OPS-05** | **注入前复核**：准则必须仍 active 且未被 superseded；顺带加「今天会被用到吗」判据 | 博客规则 3：`One stale "still waiting on you" costs more trust than ten missing items` | **E1** | 0.5 天 | ✅ **已验证** |
| **OPS-06** | **每轮成本上限**：撞上限 **pause 不 fail**；起始 3~5 倍正常；金额字符串、单位分 | 博客规则 6 三条设计细节 | **E1** | 0.5 天 | 待做 |
| **PER-22** | **人格偏差审计**：五维度 `punishment/empathy/escalation/instruction/blame`，镜像对照 | **E3（迁移）** GAMA-Bench：10 模型稳定的 `male-disadvantaging asymmetry`；但测的是性别偏差，不是人格设定 | **E3** | 1 天 | 待做 |
| **PER-23** | **人格效果 A/B**：自己模型上量「加 persona vs 不加」，不信自报 | **E1** Persona effect：GPT-4o **−0.112**、LLaMA-3.2-1B **−0.078**、GPT-5 **+0.065**、Gemini **+0.077**；Personality Illusion：`Dissociation Between Self-Reports & Behavior` | **E1** | 0.5 天 | 待做 |








## 三十二、上下文自管（CLM 论文借鉴，2026-11-25）

> 来源：arXiv:2609.37725《Context Language Models》（Rulin Shao 等）。
> 全文分析见 `docs/evidence-clm-paper.md`。
> **核心冲突**：该文说「让模型自己管 context」优于「人类设计的 compaction/offloading/retrieval」（The Bitter Lesson），
> 而我们的 CTX-02/06/10/11 全在它批评的名单里。但它的核心论证要训练模型，我们复现不了。
> **能吸收三个更小的东西，不声称达到它的 11.4%/21.5%。**

| id | 事项 | 依据 | 等级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **CTX-14** | **prefix-reuse 成本核算**：用 usage 的 `cacheReadTokens`/`cacheWriteTokens` 算注入导致的 re-prefill 占比，把 CTX-02 的直觉变成数 | CLM `prefix-reuse FLOPs`：`trajectory-wide inference costs of decoding, prefilling, and re-prefilling` | **E2** | 0.5 天 | ✅ **统计已验证（真实数据待积累）** |
| **CTX-15** | **CPE 加「归属」维度**：区分「模型没看到」（context 管理）与「看到了但推理错」（推理） | CLM `ContextBench decouples context management from reasoning and knowledge` | **E2** | 0.5 天 | ✅ **已验证** |
| **CTX-13** | **`cognition_context` 工具**：模型可读 context 注记、尾部追加「保留/可丢」标记、显式重写注记段。**只允许尾部追加，禁止中间编辑** | CLM `context as file` + `re-prefilling after in-the-middle edits`（中间编辑毁缓存） | **E2** | 1.5 天 | ✅ **已验证** |


## 三十三、ACON + 自动化交接（2026-12-17）
> 来源：ACON（ICML 2026，PMLR 306:55321–55375，arXiv:2510.00615v2）+ lauren @poteto《Automate Anything with Grok Bot》（2026-11-18，X `2123159537016533493`）。
> 分析见 `docs/acon-poteto-analysis.md`。等级按本文 §5.2（B=方向支撑，C=工程整理）。**ACON-01、POT-01 已完成（2026-12-17 晚）；其余未开工。**

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **ACON-01** | `buildSegmentPrompt` 按 ACON 结构补强：保留错误/失败尝试、加「无损失接着干」验收句、artifacts 用结构化格式、可选 `previousSummary` 接力 | ACON §3.2 官方 prompt `prompt_history_v2.jinja`（REASONING/COMPLETED；PRIORITIZE 5 条） | B | 小 | ✅ 已完成（2026-12-17 晚；提示词补强，测试 `[80b]`，CHANGELOG 未发布节） |
| **ACON-02** | 摘要保真检查：转写里数字/编号/路径/站名等硬引用是否在摘要或 unresolved 中存活（确定性扫描，只告警不重试） | ACON 诊断 schema 的 `critical_refs` | C | 小-中 | 待做（先测误报率） |
| **ACON-03** | 摘要指南的对照式迭代：记录「摘要漏了什么→用户纠正」的对照，按 ACON schema（keep/remove_or_shorten/summarize_rules/critical_refs）改指南 | ACON §3.3（ūt 用全文成功/压缩失败的成对轨迹；o3+对照 51.2 vs 去对照 50.6） | B | 中-大 | 待做（缺评分函数，S1 前不做） |
| **ACON-04** | 为省 token 压缩历史 | ACON §4.5 自认：历史压缩因 KV-cache 几乎不省钱；两种一起压准确率明显掉 | ✗ | — | 已否（与既有「不做压缩」一致） |
| **POT-01** | 自动化交接卡 + 一次一问访谈：字段含目标/流程/留意点/工具/怎么验完成/信息来源/反馈来源/冲突信谁/待定状态/失败例；`cognition_clarify` 识别自动化类请求时返回下一个该问的字段，先复述待确认 | poteto《Automate Anything with Grok Bot》§Start with the goal / The process / Teach your bot how you think（文章无实验数据） | B | 中 | ✅ 已完成（2026-12-17 晚；`src/handover.ts` + `cognition_clarify` 扩展，测试 `[80c]` + `[152]` 接线） |
| **POT-02** | 新建 skill 前对照交接卡：缺「验证判据 / 信息来源」不放行；给 Skill 加可选字段 | 同上 §The process、§Teach your bot how you think | B | 中 | 待做（依赖 POT-01；先查与资产验证闸门是否重叠） |
| **POT-03** | 「哪些我还没告诉你」缺口提问生成（一次一个） | 同上 §Teach your bot how you think | C | 小 | 待做 |
| **POT-04** | 跨源关联的唯一 ID 约定（客户 ID/邮箱/订单号…） | 同上 §Let your bots improve themselves | C | — | 仅文档口径（已有 memory id/anchor/sessionId） |

## 三十四、SeCom：段级记忆 + 检索去噪（ICLR 2025；2026-12-19 读）

> 来源：*SeCom: On Memory Construction and Retrieval for Personalized Conversational Agents*，ICLR 2025，arXiv:2502.05589v2。
> 分析见 `docs/secom-analysis.md`。读的是 arXiv HTML 的 §1–§3、Table 1–5 数字、附录 A.1/A.2；没读完全部附录。
> **本轮没有改代码。** 等级口径同本文开头：B=方向支撑、无直接数字；C=工程整理/止损；✗=不采纳。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **SCOM-01** | **段落原文封存 + 命中可回查**：`summarizeSegmentImpl` 摘要成功入库时，把本段原始转写（≤24000 字，与送模型同源）封进 `VerbatimStore`，把返回的 `rawId` 挂到这条 `source:'segment'` 的记忆；`cognition_recall` 命中 `段落:*` 时输出 rawId（或 hasSource 提示），模型需要核细节时可再取原文。原文不进每轮注入、不回填旧段落、不删摘要（摘要当 gist，原文当 detail） | SeCom §2：段级原文直接拼接、**bypassing summarization** 避免细节损失；§3 LOCOMO：SumMem 53.87 < Turn-Level(BM25) 65.58 < SeCom(BM25) 71.57（GPT4Score）。插件现状：段落记忆只有摘要，原始 `cell.texts` 摘要成功后释放；`verbatimStore` 只在 `cognition_remember` 封 model 写的 text，段落 ingest 不传 rawId | B | 中 | ✅ **已完成（2026-12-19，未发版/未部署）**：`verbatim.ts` 加 `kind='segment'`（上限 `VERBATIM_SEGMENT_TEXT_CAP=24000`，普通来源仍 4000）、`verbatimIdOf`、`sealSegmentText`；`summarize_segment.ts` 成功后 `seal(factId)` 回链、入库失败不封存；`cognition_recall` 默认给 `rawId`、`withSource:true` 附原文（最多 2 条，missing/omitted 明说）；测试 `[80f]`×3 + `[152]` 接线×1，831→835 全过；eval 16/16、schema 1398/1400。**真实会话里还没有新 segment 样本，效果未验证** |
| **SCOM-02** | **检索前模板去噪（确定性）**：BM25 打分只用去掉固定模板词（`场景：`/`错在：`/`错因：`/`[第 a–b 轮]`/`段落:` 前缀等）的文本，原 content 照存照显；带开/关对比开关。**不用 LLMLingua-2**（要 xlm-roberta-large 模型，违背零运行时依赖） | SeCom §2.3 + Table 2 的消融是 **LLMLingua-2**（compression rate 75%）：LOCOMO 去噪 69.33 vs 不去噪 59.87；规则剥模板词没有论文证据，不能照搬该增益 | C | 小 | 待做（先看 RetrievalEvalStore 是否有 ≥20 条已标注真实查询；无评测不改排序） |
| **SCOM-03** | **LLM 零样本判话题边界（默认关）**：借 SeCom 图 6 的分段提示，用已配置的 llmProvider/llmModel 每 N 轮（或段满 8 条）做一次「继续/收段」二值判断，只在现有话题/20轮/任务/30分钟边界都没触发时用 | SeCom Table 4 零样本分段：DialSeg711 Pk 0.093/WD 0.103/F1 0.888；SuperDialSeg 0.277/0.289/0.758；TIAGE 0.363/0.401/0.596。但那是英文对话数据、GPT-4-0125；我们每次判断都要一次模型调用 | C | 中 | 暂缓（等 `cognition-segment-outcomes.jsonl` 有真实 ok 段落，人工看边界：漏切多才做） |
| **SCOM-04** | **评估粒度用固定 token 预算**（方法）：比较「单轮 / 段摘要 / 段原文」时按相同 token 预算（如 4k/1k）量 recall@K 与最终成败，而不是各取 top-K 条 | SeCom Table 1 口径：LOCOMO 4k tokens ≈ 5 sessions/10 segments/55 turns；Long-MT-Bench+ 1k | — | — | 仅方法，不做功能 |
| **SCOM-否** | 引入 LLMLingua-2 / xlm-roberta-large 做检索前去噪；把段摘要整体换成原文全量；反思式 rubric 迭代 | 需要额外模型或标注数据；原文全量撑大每轮注入预算；我们没有分段标注数据 | ✗ | — | 已否 |

## 三十五、COMPASS：三件套上下文管理（ACL 2026 Long；2026-12-22 读）

> 来源：*COMPASS: Enhancing Agent Long-Horizon Reasoning with Evolving Context*，ACL 2026 Long, pp. 3360–3380，doi 10.18653/v1/2026.acl-long.152，arXiv:2510.08790。
> 分析见 `docs/compass-analysis.md`（21 页全文读完）。**本轮没有改代码。** 等级口径同本文开头：B=方向支撑、C=工程整理；✗=不采纳。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **CMP-01** | `SegmentDigest` 补 3 段：**Next Actions**（2–4 步 + 成功判据）、**Critical Constraints & Corrections**、**Tool Hints**（可选） | Appendix B.2 Context Manager 六段模板（我们已有 observation/intent/rationale/outcome/unresolved） | B | 小 | ✅ **已完成（2026-12-22）**：`SegmentDigest` 加 `nextActions` / `constraints` / `toolHints`；prompt 第 8–10 条；parse 缺省 []；render 输出；5 条单测 |
| **CMP-02** | 规则版「战略监察」：轨迹级查 同工具同参重复 N 次 / 连续失败 → 注入一句（换法 / verify / 收尾）；判例见 Table 1（Persist · Pivot · Verify · Terminate） | Table 1；Table 3 去 Meta-Thinker 35.4→15.2、Strategy Adequacy 0.69→0.55 | B | 中 | ✅ **已完成（2026-12-22）**：新增 `src/strategic_monitor.ts`；event_observers 挂 tools/result（工具名+参数指纹+isError）+ user/message 清零；render_injected_context 加【战略提醒·换法】/【战略提醒·先核对】；5 条单测。**只做 loop / failure 两条；「收尾」没可靠规则信号，没做** |
| **CMP-03** | 借 PAR / PVR / CA / ERC 四战略指标 + LLM-as-Judge 模板 作评测 | §2.4、Appendix B.1 | C | 中 | ✅ **已完成（2026-12-22，文档）**：`docs/compass-metrics.md` 四指标定义 + Appendix B.1 judge 模板（只作模板，不接代码） |
| **CMP-04** | 记设计依据：上下文只在段边界刷新 → 稳定前缀（cache hit ~41% vs ~9%） | Appendix D | B | — | ✅ **已完成（2026-12-22，文档）**：记进 `docs/DESIGN-RATIONALE.md`（段边界=刷新边界；cache 41% vs 9%） |
| **CMP-05** | 段摘要 prompt 加硬约束：≤200–300 tokens、bullet、不复述原文 | Appendix B.2 | C | 小 | ✅ **已完成（2026-12-22）**：`buildSegmentPrompt` 加「硬约束：整份 200–300 字、短 bullet、不复述原文」 |
| **CMP-否** | 三代理流水线 / COMPASS-TTS 并行采样 / Context-12B 训练 | 插件不是宿主循环；无并行采样预算、无 GPU 训练 | ✗ | — | 已否 |


---

## 三十六、前端界面升级想法（2026-12-29，暂不实施，下次前端升级一起做）

> 来源：`docs/plan-ui-upgrade.md`（2026-12-29 想法稿；由用户要求「不必删，可以记一下升级想法，下次升级前端一起升级了」保留）。
> 注意：这是**插件运行面板（`client.js`）**的 UI 升级，不是 GitHub README 项目页面；README 页面计划另见 `docs/plan-readme-upgrade.md`。本表只登记，不排期。

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| **UI-01** | 面板导航收敛 **5 组 / 14 页**；「注入」升级为默认落地页「总览」（保留注入带 + 增加双时态/学习候选/RRSI 状态摘要）；顶栏副标题写「双时态记忆 × 受限 RRSI 自演化」 | `docs/plan-ui-upgrade.md` §4；`client.js` 现为 10 组 / 14 页（273–286） | C | ~1.5 天 | 待做（与下次前端升级一起做） |
| **UI-02** | 轻量设计系统/状态组件：统一 Loading / 空态 / 筛选为空 / 错误 / 权限态；保留 S15「禁止空白/误报空态」；POST 仍走 JSON body | `docs/plan-ui-upgrade.md` §5；S15 约束 | C | ~1.5–2 天 | 待做（与下次前端升级一起做） |
| **UI-03** | 升级页改页内分区 + 筛选，术语中文前置（`sufficient/insufficient/ready_for_review`、`δ_i`）；学习候选页加搜索/类型筛选/分页并保留全量统计与历史 | `docs/plan-ui-upgrade.md` §6；现状 `client.js` 升级页/学习候选页 | C | ~2 天 | 待做（与下次前端升级一起做） |
| **UI-04** | 记忆/资料库/规则/技能/诊断加搜索筛选；诊断页实际 **25 项**只读接口浏览器（README 旧写 22 项）改搜索/分组；修过时占位文案（如「编辑人格在后续步骤接入」） | `docs/plan-ui-upgrade.md` §6；README 过时清单见 `docs/plan-readme-upgrade.md` §2 | C | ~1.5 天 | 待做（与下次前端升级一起做） |
| **UI-05** | 响应式与验收：宽/中/窄三档 rail；真实 GUI 走查 + 测试更新；同步重写 README「界面」段 | `docs/plan-ui-upgrade.md` §8–§9 | C | ~0.5–1 天 | 待做（与下次前端升级一起做） |
| **UI-否** | 新增「启用 A / 应用补丁 / 合并 / 发布」按钮；把页面数据接入模型上下文；引入前端框架/构建链/运行时依赖 | 违反无惰性模块、页面不耗 token、零运行时依赖边界 | ✗ | — | 已否 |
