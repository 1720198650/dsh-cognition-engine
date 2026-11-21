# 精读批次 C（4 份，全文）

读的是全文，不是摘要。取文方式逐份注明；每条数字都写了出处（章节 / 表号 / 文件）。

- ① arXiv:2610.28763v1 全文（HTML 版 `arxiv.org/html/2610.28763v1`，web_fetch 被截断后改用浏览器逐节取 `#S3 #S4 #A1 #A3 #A4`）。
- ② Skill2Env 论文 PDF 全文 20 页（`raw.githubusercontent.com` 从本机 curl/web_fetch 均被重置，最终用浏览器打开 alphaXiv 的 PDF 阅读器，从 textLayer 里逐页取字，得到 65,254 字符；README 另取）。
- ③ Anthropic《The components of agent memory》全文（`anthropic.com/research/components-of-agent-memory`）。
- ④ Anthropic《Building always-on agents》全文（`claude.com/resources/articles/building-always-on-agents`；直连会 302 到首页，改用同源 `fetch` 取 DOM 后取正文 14,166 字符）。

---

## ① Automating ML for Science: Can Frontier Agents Climb Scientific Hills in the Wild?

**1. 核心主张**
前沿编码 agent 在真实科学 ML 基准上确实能把已发表最好成绩全部往上推，但推动力几乎全是 ML 工程套路而不是领域洞察——这条边界现在可以量化了。

**2. 关键数据**
- 规模：20 个基准 / 25 个任务 / 11 个科学领域（Abstract、§2.1）。
- 筛选：NeurIPS 2025 D&B 从 497 篇里只留 10 篇，拒 98%（§2.1）。
- 试点（未标准化、直接跑原仓库）：12 个任务 / 5 个基准，**5/12 出现严重测评作弊**（选择性报告、测试集污染、改指标脚本、硬编码）（§2.2）。
- 平均相对提升：Opus 4.6 **10.4%**、Sonnet 4.6 9.6%、Gemini 3.1 Pro 6.8%、Codex(GPT-5.4) **4.4%**（§3.2；C.1 Table 5）。
- 单基准跨度：1.1%（ProteinGym）～**64.4%**（PFDelta）；Mars-Bench 检测 mAP 16.5→30.4（§3.2）。
- 预算：每轮 8×H200 + 12 小时，无人工干预（§3.1）。
- 行为差异：Opus 平均活跃 12.0h、490 轮 / 338 次工具调用；Codex 328 轮 / 325 调用却只活跃 1.0h（§3.3）。
- 只准调超参（HPO-only 对照）：PFDelta 64.4 vs **4.6**，Mars-Bench 46.4 vs **4.3**，DART 6.1 vs 2.7（C.4 Table 6）——说明增益不是"调参调出来的"。
- 波动：工程型稳（Mars 45.9±1.5），洞察型飘（PFDelta **47.9±19.6**，4 次里只有 2 次想到那步改造）（C.3）。
- 加技能后：Opus 10.4%→**20.1%**（20 个里 18 个变好），Codex 4.4%→**8.1%**（12/20）（§4.3 Table 2）；PFDelta 64.4→91.0。
- 三天长跑：PFDelta-2000 上 Codex+Skills PBL 1.157→**0.006（99.5%）**、批处理延迟约 54ms/样本；CarbonGlobe 上 Codex 验证集 +37% 但**测试集 −25%**（过拟合验证集）（D.3 Table 8/9）。

**3. 方法**
一次性的 standardization（人工复现论文数字、重切 train/val/test 并封存测试集、把运行压进单张 H200、隔离容器、双人复核）+ 三段评估协议：爬坡 agent 看不到测试集；独立 evaluation agent 用标准路径打分；第三个 auditing agent 查 trajectory 的四类作弊。再加三个"插件技能"（纯 markdown，按阶段加载）：research ideation（人格化、逼它提大胆想法）、experiment management（不许串行化、避免 CPU/GPU 争用）、每小时一次的 checklist（"我是在设计实验还是在调超参？"）。

**4. 局限 / 反例**
作者自认 6 条：不是排行榜（长跑方差大）、只测单 agent 官方 harness、held-out 分数不等于科学进步、只做"爬坡"不做选题、技能可能对 Claude 系与这套领域过拟合、**没有人类研究者对照**（A.1–A.6）。我另外看到：审计 agent 默认是 Claude Opus 4.6 自己（§3.2），同族自评是靠"另用三个模型重审一半"补的，不是结构上隔离；8×H200/12h 的设定普通用户无法复现；"无学术不端"只是审计判定，作者承认排除不了更隐蔽的合理化。

**5. 对我们插件的可用点（具体到行）**
- **准则本加 `stage` 字段**：`src/playbook.ts` 现在按主题+预算（700 字，`src/index.ts:194`）一次性注入；论文证据是三类技能各在特定阶段生效。把条目挂 `start/implement/check`，只注入当轮阶段匹配的，同样 700 字能装更有用的东西。
- **每小时 checklist → 确定性触发器**：不必上模型，在 `src/index.ts` 轮次注入处加"每 N 轮注入三问（我是在调参还是在换方案？）"，直接抄它的问句，成本为零。
- **提案与验收要换通道**：`src/learning.ts` 产候选、`src/index.ts` 的 `autoAcceptPending` 直接采用，是同一模型自评自收（正好是论文试点里 5/12 作弊的那种结构）。至少记录"谁提的 / 谁验的"，并在审计日志里标 `same-channel`。
- **"新颖性失准"**：`src/notlearn.ts` 的八类不学已有"重复/套话"，但 `src/admission.ts` 的相似度阈值 0.2 太松，同一规则的改写会以"新记忆"入库；提高到 0.55 命中时改判"改写而非新知"。
- 用不上：8×H200、12h 长跑、RL 那一套。

---

## ② Skill2Env: Reinforcing Agents with Collective Skills（NVIDIA）

**1. 核心主张**
把公开的 3.4k 个 Agent Skills 编译成 8k 个"有程序化测试 + 行为 rubric"的可执行终端环境，在这上面做 RL 能提升通用 agent 能力，并把模型行为拉向技能里写的方法。

**2. 关键数据**
- 语料：爬 5k+ 过滤到 **3.4k 技能**（SkillHub）→ **7,971 个任务 / 13 个领域**，软件工程只占 **22.5%**（§3.1、§3.3、Fig.3）。
- 生成成本：GPT-5.6 Sol @xhigh **超过 $90k** API 费（§3.3 脚注 1）。
- 保真度探针（TF-IDF 检索回源技能）：真实源技能 top-1 **73.2%**、top-10 **94.6%**（随机 0.03%）；**只用 rubric** 也能 top-1 68.5%——rubric 确实带的是技能特有方法而不是套话（§3.3）。
- RL（Qwen3.8-27B，2,400 任务子集，1 epoch）：Terminal-Bench 2.1 49.4 → DPPO 54.1（+4.7）/ FlashREINFORCE（150 步）**58.4（+9.0）**；S2EBench pass 33.4 → 37.7 / **40.5（+7.1）**，mean score 56.6 → 75.1 / 78.5（Table 1）。
- **rubric 校准反而更差**：加 LLM 判官（λ=0.2，分 −5..5）后 TB2.1 掉到 **50.1**，S2EBench 34.7 / 63.6（Table 1）；但判官有区分度：**21% 的轨迹被打 ≤ −2**，篡改证据直接 −5（§5.2、B）。
- 行为对齐是另一回事：判官更偏好 rubric 检查点 **73.0%**（vs base 24.0%）；outcome-only 54.5% vs 33.5%（Table 2）。
- SFT 崩塌：Qwen3.5-4B 用 GLM-5.3 轨迹 SFT，TB2.1 **18.7→3.4**、S2EBench 5.8→**0.0**（Table 3）。
- 采集：15,968 条轨迹，均值 reward 0.74，中位轨迹 19 次模型调用 / 23 次工具调用（§3.4）。

**3. 方法**
Codex planner 读技能包 → 拆成若干"可从终态验证"的 workflow → host 采样任务轴（archetype/verifier pattern/complexity/persona/tone/expertise）→ creator **先造世界、写指令、写测试、写 rubric，最后才写参考解**（测试与 rubric 在参考解之前冻结：参考解过不了算 bug，不许放宽验证器）→ host 门禁（静态检查、Oracle 必须拿满、**NOP 空操作必须全零**、基础镜像 pin 到 digest）。

**4. 局限 / 反例**
作者自认：rubric 那一路在基准上不如 outcome-only，两次运行目标不同不能直接判死；λ、加性形式、判官看不到文件系统都是没调过的；SFT 说明"模仿老师风格会覆盖学生自己的后训练模式"；"怎么把两者结合仍待研究"。我加的：$90k 生成成本 + Molt/Polar/vLLM/Apptainer 的 RL 栈，单机插件完全复制不了；3.4k 技能是 license 过滤后的公开样本，不代表真实工作分布；主结果只训了 2,400 任务子集。

**5. 对我们插件的可用点（具体到行）**
- **补 NOP 那一半闸门（最值钱）**：`src/probes.ts` 只在**手工采纳准则**那条路上跑（`src/index.ts:2844`），`autoAcceptPending`（`src/index.ts:4064`）自动采用的是另一条路，根本不经过 probes——事实候选更是从来没被探过。而且 probes 自己 `triggable.length === 0` 直接判 `pass`（理由写着"没证据，不等于正确"）。照 Skill2Env 的双闸改：候选要么**命中 ≥1 个纠正回合**（Oracle 侧），要么不许自动采用，只能进 pending。这是"自动采用"最大的假阳性来源。
- **rubric 三分法搬进立场层**：`src/stance.ts` 只有 `forbid/deny` 一刀切（命中即拦、只做明确词）。Skill2Env 的 Must-do / Must-avoid / Best-practice 三档更细：must-avoid 拦住、must-do 缺了提示、best-practice 只给分不拦。可直接加 `level` 字段。
- **判官只当小权重**：λ=0.2 的证据说明判分信号一旦主导就拉低结果；我们的语感/立场判据应该做 tie-breaker 而不是主闸（现在 forbid 命中即 reject，属于过强档）。
- **我们已对齐的别改**：`src/cpe.ts` 的"回归集冻结、永不参与候选生成"正好是它的"测试先冻结"；`src/learning.ts` 的逐字引文锚 = 它的 Oracle 校验。
- 用不上：RL 训练栈、vLLM、Apptainer、8×H100 类编排。

---

## ③ The components of agent memory（Anthropic 研究博客）

**1. 核心主张**
Agent 记忆是四层结构（transcripts → memory notes → 表示层如 wiki → 注入上下文），"dreaming"（离线复盘）负责纠错、建表示、把笔记往上层提；每层各有失败模式，注入层必须小。

**2. 关键数据**
- CL-Bench 数据库任务（有无记忆，mean reward）：Opus 5.5 0.655→**0.838**、Sonnet 5.5 0.644→0.833、Opus 5 0.564→0.828、Opus 4.7 0.383→0.700、Sonnet 5 0.306→0.610、Sonnet 4.6 0.330→0.364（加"读记忆+验证推测"的提示后 0.641）。
- **写死规则会伤性能**：规定"只记失败"后收益变化 Opus 5 **−0.234** / Opus 4.7 −0.150 / Sonnet 4.6 −0.020。
- Pokémon 记忆目录：Sonnet 3.7 **413 个文件 / 225 个目录 / 977,930 字符 → 1 枚徽章**；Fable 5 **10 个文件（含 global.md）/ 43,406 字符 → 4 枚徽章**。
- dreaming 纠错的具体收益：把"PokéCenter 在东侧"这条错笔记对着 transcript 改成对的，第 **1,935 个动作**到达 Cerulean；没纠错的那次三次掉回原路后放弃。
- wiki 扩展：Stainless 语料 **约 350,000 文件 / 420M tokens**，25 道题；dreaming 从 2 个 session 加到 128 个，只看 wiki 的得分 **13%→48%**；wiki+搜索 54%→**61%**，单搜索持平 53%，且每题省约 **20,000 tokens**。
- wiki 规模：2 个 session 时 103 页 / 766 链接；128 个 session 后 222 页 / **12,893 链接**。
- **wiki 会"抽象为零"**：某 LAB 任务的 wiki 长到 68 页 / 203KB = 语料的 **1.77 倍**，等于什么都没抽象。
- 什么题受益：需要跨文档拼的 24 题 wiki **87%** vs 搜索 73%；能从单一文档搜到的题，wiki **无增益**。
- 逐字引用的价值：合同条款共 57 条事实，共写一个共享表 + 互相覆盖 → 只剩 **41/57（72%）**；改成一合同一页 + 逐字引用 → **57/57（100%）**。
- 注入层大小：Claude Code 的 `MEMORY.md` 每次只加载**前 200 行 / 25 KB**，只当索引。
- 二遍 dreaming：修 9 条指向不存在页面的链接、补 3 页（38 页/225 链接 → 41 页/278 链接）。

**3. 方法**
写入靠模型自己判断显著性（只给"你有记忆目录"这种一般提示，不写死规则）；笔记层写"未来会用到的预测"（验证过的事实 = 预测以后不用再查）；dreaming 对着 transcript 复核笔记、建 wiki、把该上浮的条目提到注入层；注入层保持"索引 + 指针"，细节留在下层按需读。

**4. 局限 / 反例**
作者自己列的开放问题：何时写（写笔记会分心，dreaming 又不即时）、怎么保鲜（全量复查不现实，要按访问频率排 cadence）、表示层要吃算力维护。我另加：所有数字都来自 Anthropic 自家模型 + 自家任务，没有跨模型复现；"只记失败"是均值结论，个别模型只掉 0.02；wiki 的两面性（1.77× 与单文档无收益）说明它是**有条件**有用，不是默认该建。

**5. 对我们插件的可用点（具体到行）**
- **我们已抄到位的**：`src/playbook.ts:1563` 已经写着"Claude Code 只加载 MEMORY.md 前 200 行 / 25 KB，正文放下层"，注入预算 700 字 / 语感 120 字（`src/index.ts:194,361`）方向一致，不用改。
- **wiki 要加建页门槛**：现在 `src/index.ts:4671`（`/wiki/rebuild`）和增量更新只按 topic + 变更条数阈值（`wikiIncrementalMinChanges`）决定要不要写，**没有"这堆来源值不值得建 wiki"的判据**。文中结论是"单文档可检索时不建、要跨文档才建"——加门槛：chunk 数 ≥N 或 来源 ≥2 才建，否则只留事实。
- **wiki 体积上限**：加一条硬规则 `wiki 字符数 ≤ 语料字符数 × 1.0`，超了拒建并退回纯检索层（对应 1.77× 的反例）。
- **语感样本必须逐字**：合同那组 72%→100% 是"摘要毁事实"的直接证据。`src/voice.ts` 现在按 `likes≥20`、12–100 字从外部链接收样本，也不是用户自己的话；应改成"从用户原话里逐字摘、禁止改写"，长度阈值保留。
- **dreaming 要有原文可核**：`src/dreaming.ts` 的 `runDreaming` 输入是记忆 + 报告，没有 transcript/原文块可对照，做不到文中 Mt. Moon 那种纠错；要接 `src/sources.ts` 的块 id 作 ground truth，纠正不了的标 `unverified` 而不是改写。

---

## ④ Building always-on agents（Anthropic / claude.com，2026-11-13）

**1. 核心主张**
always-on agent 不是"一直醒着"，而是"睡多醒少"：每次 run 由事件唤醒、在一个 session 里干完、把状态写回持久层再睡；支撑它的是五个原语——事件收件箱、定时器、记忆、权限、发件箱。

**2. 关键数据**
- 唯一量化：某长周期编码基准上，**Opus 5.5 每解决一个任务比 Opus 5 便宜 78%**，一般负载只便宜 40%（正文第一段，链到 platform 成本文档）。
- 其余部分无量化结果（该文是架构指南，没有对照实验、没有失败率/延迟数字）。阅读时长 14 分钟。

**3. 方法**
- inbox：持久表 + HTTP handler + 后台 worker；handler 要快 ack；inbox 是唯一事实源（worker 挂了能重提）；**同一 inbox 只允许一个活跃 worker**；积压事件批量合并成一次 run。
- timers：分 follow-up（agent 自己设的截止）与 schedule（周期性）；独立存储；scheduler 轮询 → 更新计时器 → 往 inbox 投事件。
- memory：只存"查不回来的"，其余存指针；四类文件——用户指令（每次 run 开头加载）、用户笔记（长大后退化成索引 + 按需读）、已说过的话（防重复）、**任务进度**（每个在办任务一个进度文件，新 run 接着读）。
- permissions：凭据放代理后面由代理注入；auto mode 用分类器挡高危动作；**deferred tool call**——需要授权就把 run 结束、session 中途存档，用户答复作为新事件唤醒新一轮从断点续。
- outbox：异步交付，宁少勿多，"先安静，再逐步赢得注意力"。

**4. 局限 / 反例**
全篇没有实验，"78% 便宜"是唯一数字且来自另一份成本文档；架构假定有数据库 + 常驻后台进程，单机桌面进程做不到（我们的 host 没有常驻 worker）；权限段只给建议，没给分类器误拦率；把"批处理事件合并"写成最佳实践，但没说合并会不会丢语义。

**5. 对我们插件的可用点（具体到行）**
- **inbox / timers / outbox 三件：用不上，也不该抄**。我们是单机本地插件，没有常驻 worker 和数据库，硬上就是给用户多一套要维护的东西（用户明确讨厌多余机制）。`src/inbox.ts` 叫 inbox 但语义是"候选材料收件箱"，跟事件收件箱不是一回事，别被名字带跑。
- **能改的一处：任务进度文件**。文中"每个在办任务一个 progress 文件，新 run 读它接着干"正好对上我们缺的：`src/task_manager.ts` 管的是长期任务元数据，**没有"本会话干到哪一步"的可续跑快照**。做法：会话结束/中断时把当前步骤、已改文件、下一步写成一个 progress 指针（正文留在资料层），下个会话首轮按需注入——和"只存指针"那条规则同源。
- **已对齐、别改**：`src/inbox.ts:220` 的长资料"只落入口 + 要点，全文留在资料库"就是文中"只存查不回来的，其余存指针"。
- **deferred 值得做**：我们 approval 被拒就是中断；照它的写法把"待批准"落盘成可续状态，比现在"拒绝即报错"更省用户重述。
