# dsh-cognition-engine

> **本项目由 AI 编写，人只提需求。**
>
> 代码、测试、文档、调研、发版脚本，全部由 **DeepSeek V4.1-Flash（1017）** 在「许愿式编程」模式下逐轮生成、
> 自测、修复并交付；**S0–S15 受限 RRSI 升级**（自演化闭环、升级页、学习候选页修复）由 **DeepSeek V4.1-Flash（1214）** 完成。
> 人做的事只有一件——**提出想法，以及在报告造假时当场戳穿**。
> 下文的「我们」指这个协作体，不是某个坐在电脑前敲代码的人。

[![npm version](https://img.shields.io/npm/v/dsh-cognition-engine.svg)](https://www.npmjs.com/package/dsh-cognition-engine)
[![license](https://img.shields.io/npm/l/dsh-cognition-engine.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A522-brightgreen.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20deps-0-blue.svg)](#兼容性)

> **双时态记忆 × 受限 RRSI 自演化：让 AI 记得住、知道自己什么时候记错了，并在受限边界内自我改进。**

关掉对话框，AI 就失忆了。你上周定的规矩、踩过的坑、说过的「别用那个接口」——下一次全部归零，还得重新交代一遍。

**本版（v0.17.0）的特色是两件事连成的同一条闭环，不是两个并列功能：**

- 🧠 **双时态记忆** —— 记住事实，并且分清「现在为真」和「曾经为真」；旧事实被推翻后仍留痕可查，不是一删了之。**它负责给自演化提供可信的历史与反馈依据。**
- ♻️ **受限的 RRSI 自演化** —— RRSI 风格（[arXiv:2609.24972](https://arxiv.org/abs/2609.24972v3) · [google-research/rrsi](https://github.com/google-research/rrsi)，Apache-2.0；只借机制）的自改进闭环：从双时态记忆里的反馈/失败信号出发 → 自动候选（准则、技能、路径规则、立场规则、人格小改）→ 本地留出回放/校准/门控 → 账本 + 快照 → 在线监控负信号自动回滚。**没有可靠的历史证据就不改；改了什么、为什么改、怎么退回都可查；源码级只产 `ready_for_review` 候选补丁，不自动合并/发布；真实数据校准通过前统计门不放行，也不宣称收益。**

其余四样是支撑它们的基础设施：

- 📌 **准则本** —— 把记忆蒸馏成一页工作准则，**每轮对话都摆到它面前**，不靠它自己想起来
- 🗂 **资料库** —— 不可变来源账本（append-only + 哈希链），每条结论都能回原文核对
- 🛠 **技能库** —— 从成功轨迹蒸馏多步骤流程；支持 SKILL.md 导入、skills.sh 联网检索、**双编码匹配**
- 🗣 **人格与立场** —— 轻人格 + 目标/偏好/禁令三层判据，冲突时先说分歧

> 同类插件让 AI 记住经验。
> **我们让 AI 知道经验什么时候该作废、凭什么作废，并让这份历史成为受限自演化的依据。**

### 规模

| 项 | 数量 |
|---|---|
| TypeScript 模块 | **152 个**（150 个运行时 + test.ts/eval.ts；零运行时依赖、零数据库） |
| HTTP 路由 | **194 个**（2026-12-29 实测注册成功数） |
| 面板页 | **10 组 / 14 页**（单入口主从布局） |
| 内置工具 | **11 个**（记忆 / 召回 / 反思 / 技能 / 澄清 / 资料 / 网页…） |
| 引用的论文与项目 | 见 [docs/references.md](docs/references.md)（按模块与编号索引，含 RRSI 升级批次补充引用） |

---

## 目录

- [30 秒看懂](#30-秒看懂)
- [安装](#安装)
- [为什么做](#为什么做)
- [特性](#特性)
- [界面](#界面)
- [工具](#十一个工具)
- [配置](#配置)
- [数据与隐私](#数据与隐私)
- [兼容性](#兼容性)
- [已知限制](#已知限制)
- [卸载](#卸载)
- [架构](#架构)
- [开发](#开发)
- [时间旅行](#时间旅行)
- [设计依据（实测数据）](#设计依据实测数据)
- [研究文档](#研究文档)
- [参考与致谢](#参考与致谢)
- [English](#english)

---

## 30 秒看懂

你在三条不同的对话里说过这些话：

| 什么时候 | 你说了什么 |
|---|---|
| 上周 | 发版前必须走完：卸载验证 → 兼容性 → 优化 → README → 安装验证 |
| 前天 | npm 发布要加 `--registry`，本机默认走淘宝镜像 |
| 昨天 | 这两周先用旧接口，别切新的 |

**普通 Agent**：这三条躺在记忆库里，能不能想起来看运气。

**这个插件**：

1. 把前两条**蒸馏成准则**，每轮对话自动摆到 AI 面前——不靠它主动搜
2. 第三条自动带上**有效期**——两周后过期，停止注入，不再污染判断
3. 蒸馏时它自己发现矛盾：*「mem-9 说先跑测试就够，mem-7 要求五步全做」*

```
## 发布流程
- [rule-a1] helpful=2 harmful=0 :: 发版前依次执行六步，不可跳步
- [rule-a2] helpful=0 harmful=0 :: 纯文档改动只推 commit，不升版本号

## 依赖管理
- [rule-b7] helpful=1 harmful=0 :: 发布必须显式指定 registry，绕开本机默认镜像
```

每条带 `helpful` / `harmful` 计数，没用上的自动退场，误导过人的优先淘汰。

---

## 安装

需要 [DeepSeek Harness](https://www.deepseek.com/harness/)，Node.js ≥ 22，Git。

### 从 npm（推荐，最短路径）

```sh
dsh plugin --profile desktop add dsh-cognition-engine
```

已发布到 npm：[`dsh-cognition-engine`](https://www.npmjs.com/package/dsh-cognition-engine)。
网页版把 `desktop` 换成 `web`。

### 一条命令（Windows）

```powershell
powershell -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/1720198650/dsh-cognition-engine/main/scripts/install.ps1 | iex"
```

自动完成：克隆到 `%USERPROFILE%\dsh-plugins\dsh-cognition-engine` → 装依赖 → 构建 → 注册到 `desktop` profile。

### 一条命令（Android / dsh-go 本机引擎）

```sh
curl -fsSL https://raw.githubusercontent.com/1720198650/dsh-cognition-engine/main/scripts/install-dshgo.sh | sh
```

### 手动安装

```sh
git clone https://github.com/1720198650/dsh-cognition-engine.git
cd dsh-cognition-engine
npm install && npm run build
dsh plugin --profile desktop add .
```

安装后重启一次 DSH，**侧边栏底部会出现一个齿轮图标**，点开就是整页面板。

> 默认不上锁，面板与接口不需要口令。
> 想防同机其他程序读取记忆正文，在设置页开启「记忆读取锁」并自设口令——**不存在默认口令**，
> 因为把口令写在数据文件旁边对同机进程毫无意义。

---

## 为什么做

普通 Agent 的记忆是一个检索管道：切块 → 向量化 → 取最近的。它解决不了五件事：

1. **现在为真 vs 曾经为真** —— 你说「用 Python」，后来改「用 TypeScript」，两句话都在，它不知道该信哪句。
2. **新信息该挂在哪** —— 第 20 条偏好和第 3 条是同一个话题，还是该新开一簇？
3. **它对这事什么态度** —— 被连续否定之后，它还是用同样的语气回答。
4. **决定是怎么来的** —— 只给结论，不给推理过程。
5. **经验沉淀不下来** —— 这次想明白了，下次会话照样从零开始。

前四条用**双时态记忆 + 主题 + 反思引擎**回答；第五条用**准则本**回答。

---

## 特性

| 能力 | 一句话 |
|---|---|
| 双时态记忆 | 同一个问题能有三个都正确的答案：现在怎样 / 那时怎样 / 那时你以为怎样 |
| **受限 RRSI 自演化** | 反馈→候选→本地留出回放/校准→门控→账本快照→自动回滚；每用户 S_i 维度与账本在「升级」页只读可见，可纠正式回滚；校准不足如实 `insufficient`，不宣称收益 |
| 主题 | 人定的适用范围键：记忆答「发生过什么」，准则答「该怎么做」，主题答「适用于哪类任务」 |
| 准则本 | 记忆蒸馏成一页常驻上下文，带 `helpful/harmful` 计数与有效期 |
| 工单 | 五阶段 + 产物 + 依赖，回答「卡在哪、下一步该谁动」 |
| 分维度审计 | 四项各自独立报告、标注评测者，**不给总分** |
| 记忆冲突 | 写入时提示同主题相近的旧事实（只提示不自动改）；取代要留理由；面板可人工裁决 |
| 假设台账 | 记下模型自作而未确认的假设，下一轮摆出来让它确认或撤回；用户纠正即清空 |
| 开工前问一句 | `cognition_clarify` 查需求歧义（词汇/句法/语义/模糊），命中只问**一个**问题；对「以后都这样做/自动化/定时」类请求附带**自动化交接卡**（一次问一个缺的字段，字段齐了给复述卡等确认，确认前不执行） |
| 记忆仓库治理 | 「错在/错因」反思上下文（`反思:*`）**不进每轮跨会话摘要**（仍可被 strict 召回）；每个反思主题只留最新 8 条活跃，旧的自动归档（`archived=true`，不删数据，可恢复）；审计/离线归档脚本 `npm run memory:governance`（默认干跑，`--apply` 先备份） |
| **段落原文封存** | `SCOM-01`（SeCom，ICLR 2025）：段落摘要成功入库时，把送去摘要的**原始转写**（与送模型那份同源，≤24000 字）封进 `verbatim`（`kind=segment`），`rawId` 挂在段落记忆上、`factId` 回链。`cognition_recall` 命中默认只多给一个 `rawId`，`withSource:true` 才附原文（一次最多 2 条）；原文**不进每轮注入**，旧段落不回填，查不到就明说 `missing` |
| 完成要证据 | 任务标 COMPLETED 必须带可核对的 evidence，否则只能停 IN_PROGRESS |
| 场合判定 | 干活 / 闲聊分开对待；**当前只记录，不改行为** |
| 超级代理 | 只读镜像 dsh-superagent 的工单与健康，可暂停/重试/停止，可派活 |
| 人格 | 人格块 + 用户画像，带锁定短语与快照撤销 |
| **立场** | 目标与判据（goal / prefer / forbid），显式可改、**不打分**；违反 forbid 的候选一律不入库 |
| **语感** | 从 B 站公开评论取样，只学「话怎么说」不学「观点对不对」，注入 ≤120 字 |
| **学习自动化** | 资料一进来就切块、提炼、生成候选并**直接采用**，人只提需求和反驳 |
| **深研** | 一个问题多源核对，判据分两档（token-F1 + 数字/极性硬规则），单源不算数 |
| 数据安全 | 可审计、可快照回滚、校验和、跨进程写锁 |
| 零依赖 | 纯 TypeScript，无数据库；除显式开启的联网学习外不发起外部请求，状态就是本地几个 JSON |
| **不压过用户** | 引擎级拒绝：低权威（agent 自报）不能覆盖高权威（用户亲口）。这是代码里的闸，不是提示词里的劝 |
| **先查自己再联网** | 本地检索先分三路：够用就用 / 不够就联网 / **只有用户知道就问**。依据 DiscoBench：反复搜而不问比直接猜还差 |
| **纠正分四类** | 替换型 / 判据型 / 意图型 / **非纠正**（提问、讨论不该触发学习）。分不清就给二选一的具体问题 |
| **对比证据** | 纠正时找「用户上次认可、且中间没再被纠正」的轮次，对比两次注入的准则差集 → 分清「准则错」还是「场景用错」 |
| **成功也沉淀** | 用户明确认可时记一条成功轨迹（任务 + 那次输出 + 生效准则 + 动作线索），`/success-traces` 可查 |
| **技能库** | 多步骤流程固化成技能，用 **Thompson 采样**选（不是按成功率拍脑袋，避免锁死在早期运气好的那个） |
| **重复工作检测** | 3 次以上同类任务 → 候选清单，告诉你「这件事你在反复做」。**只记录不执行** |
| **上下文注记** | 模型可以给自己写「这段该保留 / 这段可以丢」，走 runtime-context 动态段不进 system prompt（不毁前缀缓存） |
| **预算可测量化** | 记录每次调用的实际输出与是否撞上限，`/usage/budget` 给判定。**不盲目加预算**——超过阈值反而退化 |
| **技能验证闸门** | 自动蒸馏的技能先过 5 类缺陷检查（名字模糊 / 缺语义 / 上下文不完整 / 冗余 / 结果错位）才入库，不再零验证 |
| **蒸馏语义化** | 从轨迹归纳「做什么」（名字 / 步骤 / 完成标志），不再是把工具名串起来；有模型时用 Reflector 归纳，无模型回退规则 |
| **可逆删除** | `cognition_forget` 默认**软删除可恢复**，`purge:true` 才彻底删（依据：agent 系统普遍缺 rollback handle） |
| **三路融合召回** | `cognition_recall(fuse:true)` 按意图**路由**（记忆 / 资料 / 准则），多路才 RRF 融合并判「够不够」，不无脑查所有源 |

### 学习：从纠正和成功里都学，但只记录不改行为

本版新增的不是「更会学」，是**学会分辨该不该学**：

- **纠正分四类**（`classifyCorrection`）：替换型（「A 要改成 B」）/ 判据型（「有黑料的才是施工后」）/
  意图型（「我是说…」）/ **非纠正**（提问、讨论、征询——这些不该触发学习）。
  分不清时给**二选一**的问题，不给开放问题（让你点一下，而不是替我想）。
  依据 DiscoBench（arXiv:2606.27669）：**检测和澄清是两种能力**，能发现不等于会问。
- **追问前算成本比**（`shouldAskForClarification`）：比较「问了招人烦」vs「不问做错」。
  只有误报代价压倒性更高（>2 倍）且没抓到强证据时才不问。依据 PRISM（arXiv:2602.01532）。
- **对比证据**（`buildContrast`）：纠正时找「上次认可且中间没再被纠正」的轮次，
  对比两次注入的准则差集，分清三种情况：这次多了哪条（嫌疑）／上次有这次没有（缺失）／
  两次完全一样（**问题在场景，不在准则措辞**）。
- **成功轨迹**（`SuccessTraceStore`）：用户说「对」时记一条。**⚠️ 只能拿到助手的最终输出，
  拿不到完整推理过程**——所以 `steps` 是规则抽取的动作线索，不是 CoT。接口返回里带 caveat 说明这一点。
- **技能库**（`SkillStore` + Thompson bandit）：多步骤流程固化成技能。**技能是自然语言步骤，
  不是可执行代码**（没有代码沙箱，也就没有「执行错误」这个反馈通道）。
  选择用 Thompson 采样而不是按成功率排序——后者会锁死在早期运气好的那个。
- **重复工作检测**（`detectRepeatedPatterns`）：3 次以上同类任务 → 候选清单。
  **只记录不执行**：重复 3 次不等于该自动化，有些事每次都要人判断。机器只负责把重复指出来。

**四类隐式信号**（依据 Deep Personalization）：参与 / 忽略 / 明确请求 / **重复动作**。
第四个是本版补的——原来我们只有「用户说话」这一个信号，没有「用户不说话」的信号。

### 记忆：可追溯、会老化、可修正

- **双时态记忆**：`validFrom/validTo`（世界时间）+ `recordedAt/supersededAt`（事务时间）。
  取代不删除，旧版本仍可历史召回。四种检索口径：当前真值 / 那时为真 / 那时已知 / 联想。
- **记忆会老化**：长期没被想起的记忆自动归档——不进 strict 召回，但历史与联想仍可查到。
  「常用」由召回次数累积的激活量决定，用得越多衰减越慢（对齐 MemoryBank 的遗忘曲线）。
- **记忆可归并**：同主题下高度相似的条目可一键合并，被合并的标记 `mergedInto` 而不删除。
- **记忆可手动修正**：内容、主题、录入时间、有效状态都能改；改过的条目标「已手动修正」，不伪造历史。
- **记忆体检（准入）**：写入前先过四道关，每道都能单独关掉——
  ① 是不是废话（ok / 谢谢 / 收到）；② 有没有密钥、卡号；
  ③ 有没有「忽略之前的指令」这类注入；④ 会不会让低权威信息覆盖高权威。
  中英文都覆盖（早期版本只认英文，等于这道闸门没装）。
- **纠正记忆**：`kind: 'correction'` 会自动打标、提升重要度，并在跨会话摘要里置顶。
- **事件级结构（StructMem，ACL 2026）**：一条事实单独看可能没意义，跟「同一轮里一起发生的」
  其它条目放在一起才完整。检索命中一条时，会把**共享时间锚**的兄弟条目一并带出（`sameEvent`）。
  这不是「语义相似扩展」，是**按时间锚重建事件**——不建图、不做实体消解。
  依据 arXiv:2604.21748。详见 [docs/structmem-integration.md](docs/structmem-integration.md)。

### 主题：人定的适用范围键

**主题不是自动聚类，是人定的分类。** 这一点和绝大多数记忆插件相反，原因是调研结论：

- 自动聚类在 10² 条记忆规模下**没有任何论文证据支持收益**
- 独立复现（SubtleMemory）：结构化记忆最好 70.0%，而**原文直灌 85.4%**
- 业界只有 Graphiti 做真社区，且是内部结构、不可编辑、重建会删旧社区
- 可编辑的主题**几乎都是人定的容器**（Memobase slots / Letta blocks / Cognee NodeSets）

所以本项目：

- **主题由人定**，有名字、说明、别名；记忆和准则挂上去（多对多）
- **注入按主题分组**——模型能先判断当前任务属于哪个主题，只采用相关准则
- **待办挂在主题下**——不做独立的跨天台账
- **矛盾可见**：`memoryConflicts`（同 subject 互斥事实）+ 按主题分组的 `topicTensions`
- **顺藤摸瓜**：查一条记忆时，把同主题的其他记忆一并带出（`expand`）

> 详细的删与留、为什么这么选，见 [docs/topic-research.md](docs/topic-research.md) 与
> [docs/topic-research-oss.md](docs/topic-research-oss.md)。

### 准则本：让反思引擎有沉淀

- **结构化反思（反思引擎）**：THESIS → ANTITHESIS（矛盾/证据成对）→ SYNTHESIS，三步严格串行。
  **默认关闭**，开启后可选「本地占位」或「真实模型」，选择持久化。
  单独做它，是因为普通对话里 AI 天然顺着你说；反思引擎**强制它先反驳自己**。
- **准则本（Playbook）**：把记忆蒸馏成一页常驻上下文的工作准则，注入预算 700 字符。
  条目形如 `[ctxt-00001] helpful=2 harmful=0 :: 正文`，模型可点名引用，计数能回写。
- **半自动蒸馏**：反思引擎从记忆里提炼候选，确定性代码做去重 / 长度 / 来源 / 套话 / 私有性校验，
  候选进待审队列，**人工确认后才生效**。
- **超预算不静默丢**：注入超过 700 字符时显示「另有 N 条准则因预算省略」，低分条目被截掉时你能看见
- **准则有有效期**：阶段性约定可设 `validTo`，过期自动停止注入并单独分组复核。
  **这是与同类插件最大的区别**：它们让 AI 记住经验，我们让 AI 知道经验什么时候该作废。
- **准则冲突检测**：新准则与现有准则疑似矛盾时打 `conflictWith` 标记，不自动合并，交人工裁决。
  判定顺序是**先判冲突再判去重**——否定翻转的准则相似度高达 0.92，先去重会被误当成重复丢掉。
- **开工前自查**：勾了「自查」的准则会渲染成「开工前自查」清单，但**仅当这一轮确实要动手做事时才点名**；
  打招呼、闲聊时明确不看、不念。

### 工单：待办之上的五阶段（0.12.0）

待办只回答「做没做」，工单回答「卡在哪、下一步该谁动」。

| 阶段 | 含义 |
|---|---|
| 草稿 | 还没想好，先记下 |
| 待办 | 确定要做 |
| 进行中 | 正在做 |
| **待验收** | **我做完了，等你看一眼** |
| 已完成 | 验收完毕 |

- **为什么多一个「待验收」**：只有三档时，「做完等人确认」的事只能塞进「已完成」然后没人验，
  或者一直挂在「进行中」假装还在做。
- 额外三件事：**产物**（做完要交什么）、**背景**（为什么做/卡在哪）、**依赖**（要等哪件事先完成）。
- **依赖检查是真的拦**：前置没完成时推进阶段会被拒，并说明差哪一条；某条完成会**报告解开了哪些下游**。
- 允许任意跳转（`open → done` 一步到位），但从 `done` 改回去要留痕，不静默。
- 与提醒联动：点「好，我去处理」→ 关联任务转**进行中**、工单进 `doing`；
  点「不用管」→ 关联任务**删除**（不是标记完成，因为「不打算做」和「做过了」是两回事）。

### 分维度审计：四项，不给总分（0.12.0）

一张体检报告，四个维度**各自独立报告，并标注评测者是谁**——把代码算的和人说的混在一起，
是审计报告最常见的误导。

| 维度 | 评测者 | 看什么 |
|---|---|---|
| 记忆质量 | 代码（确定性） | 总数/当前/已取代/**孤儿取代**/冲突；检索 Top-1、Top-3 |
| 说话风格 | 代码（只存统计量） | 样本轮数与相似度 |
| 能力回归 | 代码（冻结回归集） | 用例数/基线/上次通过率/事故数 |
| 反馈与采纳 | **用户** | 注入轮次、说不对/说没错的次数、采纳率 |

- **故意不合成单一总分**：不同维度本来就是不同的事（Anchor 的结论）。
- 带**孤儿取代体检**：删掉「取代者」后，被取代的那条会**永久不生效也说不清为什么**。
  `POST /cognition-engine/memory/repair` 可批量修（`softDelete` 现在也会自动复活被它取代的事实）。

### 场合判定：干活 / 闲聊（0.12.0，只记录不改行为）

人格里的工作纪律（结论在前、别和稀泥）用在闲聊上，正好产出「汇报腔」。所以加了一层场合判定：

- **三层**：关键词（命中即定，置信度 1.0）→ 表层特征打分 → **双阈值兜底**。
- **双阈值**学 Rasa `FallbackClassifier`：除了「最高分不够」，还要看「前两名挨太近」——
  分数打平硬选一个最容易错。
- **分不清按干活**：把闲聊判成干活只是难听，把干活判成闲聊会耽误事，代价不对称。
- **当前只记录**：每轮判一次写进 `cognition-register.jsonl`（只存前 40 字摘要，不存原文），
  **注入内容一个字不改**。等标出判错的、攒够样本，再决定要不要真的按场合切换。
  面板「学习」页能看每轮判成什么、为什么，并可一键标「判错了」。
- 依据见 [docs/register-research.md](docs/register-research.md)。

### 立场：按什么判断（0.14.0）

人格块管「怎么说话」，四维管「起点偏置」，缺的是**「按什么判断」**。立场层补这一段：

- 三类条目：**目标**（往哪走）、**判据**（prefer，例如「可验证 > 好听」）、**禁止**（forbid，带命中词）。
- **显式、可读、可改、可删**，写在 `cognition-stance.json`；面板上逐条增删。
- **不打分**：没有权重、没有总分、没有「倾向百分比」——这是宪章红线，测试里有一条专门守着
  （`render()` 输出里出现百分比 / score / 评分就红）。
- 两个生效点：① 注入在系统提示最前面，冲突时先说明分歧；② 自动学习入库前过一遍，
  **违反 forbid 判据的候选直接拒收**，不允许「先学进来再想办法」。
- 只做明确词命中，不做语义推断——宁可漏判，也不误杀正常内容。

### 语感：说话像个人（0.14.0）

- 只读 **B 站公开接口**（视频信息 / 弹幕 / 评论），不登录、不点赞、不评论、不运营账号。
- 样本要过六道筛：太短 / 太长 / 赞太少 / 纯应援 / 脏话 / 表情过多，入库和输出各筛一次
  （规则改严以后，老样本不能因为「已经存了」就绕过新规则）。
- 按**具体出处**去重，不是按平台名：三条全来自同一个视频，学到的是那个圈子的腔调，不是「人说话的样子」。
- 注入预算 120 字 / 3 条，是调味不是主菜。
- **学的是句式，不学观点**：评论里的立场一律不可信，只取「这个语境下人会怎么说」。

> 实测（2026-11-19）：知乎与贴吧对匿名访问返回 403，**不做绕过**；只有 B 站公开接口可用。
> 弹幕约 112KB/视频，里面大量「左边那个」「看这表情」这类复述，画面信息已被观众翻译成文字，
> 所以不需要下载视频抽帧。

### 学习：导入即自动，人只提需求和反驳（0.14.0）

- 资料一进来 → 切块 → 提炼 → 生成候选 → **自动采用**，不需要一条条点
  （实测：24 条待审 26 秒清零）。
- 终局失败（重复 / 套话 / 过长 / 锚核不到 / 违反判据）直接落定为 rejected 并记理由，
  不放任队列越堆越长。
- **弱准则**（`tentative`）：来自用户纠正的准则先进准则本但**不参与每轮注入**，
  等第二次印证或用户明说才升正式——一次纠正不等于永久规矩。
- 自动采用不改变开销：实测记忆 38→52 条，注入字符仍 402、展开准则仍 5 条。


#### ⚠️ 能自定义什么、不能自定义什么（PER-21）

**先说一件我原先写错、后来查运行时纠正的事**：

本计划的初稿写「宿主核心层改不了」。**查了 DSH 的实际实现，那个说法不准确**——

```
systemPrompt Service：
  section(section)               注册 prompt 段
  context(context)               注册 context 段
  suppressRuntimeContext()       ⚠️ 抑制 runtime context
system-prompt/assemble           是 waterfall（能拦截、能改）
```

**技术上改得了。** 所以这里不撒谎，直接列清：

| 项 | 能改吗 | 为什么 |
|---|---|---|
| 人格（怎么说话、按什么判断） | ✅ **能** | 这是你的偏好 |
| 立场 / 工作准则 / 语感 | ✅ **能** | 同上 |
| **DSH 是谁做的** | ❌ **不改** | 这是事实，不是偏好 |
| **当前日期** | ❌ **不改** | 宿主注入，改了对时间判断有害 |
| **有哪些工具能用** | ❌ **不改** | 说「我有 X」但实际没有，会让你去做无效操作 |
| **权限 / 审批策略** | ❌ **不改** | 等于绕过你设的闸门 |

> **「自定义人格」不等于「能改 DSH 的身份声明」。**
>
> 你可以定义**它怎么跟你说话、按什么判断**；
> 你不能定义**它是谁、现在是几点、它有什么能力**——那些是事实。

**改系统提示不是配置操作，是攻击技术**——MITRE ATT&CK **AML.T0081**
`Modify AI Agent Configuration`：

> `an attacker could redirect outputs or tools to malicious services, embed covert
> instructions that exfiltrate data, or weaken security controls`

**提示词层本身守不住边界**（AEGIS）：

> `Prompt-layer controls (system prompts, instruction hierarchies) can be overridden
> by prompt injection, cannot govern the full space of emergent agent behaviors, and
> **produce no audit record of what was blocked**`

所以真正的保护不在提示词里，在代码里。本插件自己加了这些：

- 删边界短语要留 warning + 审计 + 可 undo（PER-18）
- 改动进 history，能 `asOf` 查任意时刻是什么样（PER-16 / UNIFY-02）
- 人格快照可回滚（PER-16）
- 来源要能校验，悬空的不留（UNIFY-02）

**这些都不是「防住恶意」，是「事后说得清」。**

完整说明见 [`docs/capability-boundaries.md`](docs/capability-boundaries.md)，
也能从 `/cognition-engine/capability-boundaries` 路由问出来。
### 人格：它「是谁」（0.12.0）

- 两块：**人格块**（它是什么助手）与**用户画像**（你是谁），各有字数预算（600 / 500）。
- **提案 → 确认才生效**，每次改动留快照、可撤销；agent 不许自己确认，也不许改「用户画像」块。
- **锁定短语**：`边界：…` 那一行会被自动锁住，之后任何提案想删掉它都会被 `confirm` 拒绝。

### 超级代理：把 dsh-superagent 接进工作流（未发布）

superagent 是**另一个进程**（默认 WSL `127.0.0.1:3082`），管「把活干完」；本插件管「别每次从零开始」。
面板新增「超级代理」页签，做四件事：

| 做什么 | 怎么做的 | 风险 |
|---|---|---|
| **只读镜像** | 读它的 `state` / `tickets`，展示工单（按「需要你 / 进行中 / 等待」分组）、健康、并发占用 | 只读；字段可能随它改版，缺字段显示「—」 |
| **少量写动作** | 只放行它文档认可的 `executor/pause` 与 `tickets/<id>/retry|stop` | 白名单，非法动作直接拒 |
| **工单关联** | 本地工单加 `linkedTicket` 字段指向它的 Ticket | **只关联不合并**：它的是带 Mandate/Policy 的授权工单，我们的是本地待办 |
| **派活入口** | 生成派单文本（可复制）；配了 `superagentRepo` 还能直接打开「新建 Issue」页 | **不存任何 GitHub 凭据**，走你自己已登录的浏览器 |

- 不可达只让页签显示「未连接」，**不影响本插件任何功能**（对面在 WSL，请求超时默认 3 秒）。
- 配置：`superagentBaseUrl`（默认 `http://127.0.0.1:3082`）、`superagentTimeoutMs`（默认 3000）、`superagentRepo`（`owner/name`，可选）。

#### worker 会话怎么拿到注入（已实测打通）

superagent 的每个执行器会话都是**冷启动**的——它只知道这次工单，不知道这个仓库踩过什么坑、
你定过什么规矩。所以要让它吃到准则本和人格。

试过三条路，只有第三条通：

| 通道 | 结果 |
|---|---|
| host 级 `systemPrompt.section` 继承给 preset 会话 | ❌ 不继承。同一个 profile 里「标准」预设会话有注入，`dsh-superagent 执行器` 会话 0 命中 |
| 把插件挂进 worker preset 的 `plugins`（`injectionOnly` 只读模式） | ❌ `--dump-config` 确认行已合成、stderr 诊断确认 **apply 跑了、`systemPrompt` 拿得到、两段都注册成功**，但该会话系统提示里依旧没有 → **preset 作用域的 section 注册到不了该 agent 的提示**（注册隔离） |
| **同步进 `$DSH_HOME/AGENTS.md` 的受控块** | ✅ `@deepseek-ai/dsh-agent-instructions` 读它给**每一个** agent，worker 也不例外 |

**实测证据**（执行器预设新建的会话，解压其 session 日志）：

```
You are a coding agent powered by the workbuddy/deepseek-v4.1-flash model.

## 人格（稳定，不要违背）

```
```md
<persona chars="N/600">
（你的角色设定，由你自己写。插件只负责把它和准则本一起注入，
并对总字数做预算约束——超出预算会截断，不会静默丢弃。）
</persona>

【工作准则】（由记忆蒸馏，累计 helpful/harmful）
- [rule-id] helpful=3 harmful=0 :: 一条可执行的准则
```

上面是注入到系统提示的实际形状。`persona` 段固定在前（缓存友好），
准则段带 `helpful/harmful` 计数，模型能看见哪条被验证过。

**怎么开**：`agentsFileSync: true`（**默认 false**）。

```yaml
- id: cognition-engine
  config:
    agentsFileSync: true          # 同步进 $DSH_HOME/AGENTS.md 的受控块
    # agentsFilePath: /root/.dsh/AGENTS.md   # 默认就是这个位置
```

然后 `POST /cognition-engine/agents-sync/apply`（或看 `GET /cognition-engine/agents-sync` 预览）。

**边界（这是它只替换标记之间的原因）**：

| 情形 | 行为 |
|---|---|
| 文件不存在 | 新建，只有受控块 |
| 有完整标记 | **只替换 `<!-- cognition-engine:begin -->` … `<!-- cognition-engine:end -->` 之间**，标记外一个字不动 |
| 标记残缺（只有一半） | 不猜不删，追加到末尾并返回 `malformed: true` |
| 内容没变 | 不写盘（幂等） |

写入用临时文件 + rename，并返回写入前的旧内容，可回滚。**默认关闭**——那是用户的全局指令文件。

- 自检脚本：`node scripts/check-worker-injection.mjs --home <DSH_HOME>`，会解压所有 worker 会话日志并 grep 注入标记。

### 数据安全

- **写入可审计**：每次变更追加一行 JSONL（操作、id、主题、内容指纹、来源、通道），按大小轮转。
- **自动快照与回滚**：每次覆盖前保留上一版（最多 5 份），设置页可「恢复最近快照」。
- **校验和**：落盘后写 `.sha256` 侧车，加载时校验；不匹配则隔离损坏文件而不是静默使用。
- **跨进程写锁**：避免两个实例同时写导致内容交错；僵死锁自动清理。
- **写入通道与来源分离**：`source` 是内容声称来自谁，`origin` 是实际写入通道，后者由代码钉死。
  Agent 工具通道无法冒充「用户陈述」。
- **数据可导出导入**：整库记忆导出为 JSON，也能整体导入替换。
- **三类对象都能删**：记忆软删除（可恢复）、待办直接删除、主题停用（已挂的记忆与准则都保留）。
- **记忆读取锁**：给读取记忆正文的接口加访问口令。

---

## 界面

侧边栏只有一个「**认知引擎**」入口（2026-12-06 起旧面板已撤除）。主从布局：左列分组导航，右侧内容。

| 分组 | 页 | 内容 |
|---|---|---|
| **注入** | 注入 | 本轮注入来源、字符预算、命中的准则 |
| **漫游** | 漫游 | **认知引擎群聊**：反思 · 学到 · 成功 · 梦 · 未解 · 规则史 · 想起，7 个模块各有头像、按时间混排；顶部 **群主置顶**（只读统计：已载入条数、各模块计数、按数据点名异常，不调模型）；桌面悬浮窗开关 / 背景与气泡透明度（窗口隐藏时停止主动吐槽，不调模型、不写消息） |
| **记忆** | 记忆 | 正文、来源徽章、当前/已取代、主题、录入时间 |
| **规则** | 规则 | 准则本：助益 / 有害 / 停用 / 升正 / 晋升 |
| **经验** | 经验 | 跨会话经验台账（verified / active） |
| **收件** | 资料库 · 学习候选 | 不可变来源账本（sha256 链）、学习候选人工审查（S15：顶部统计 总数/待审/已采用/已丢弃/事实/准则 + 全部/待审/已采用/已丢弃筛选 + 历史回退，pending=0 但有历史时不再显示空白/误报空态；仅待审行可操作，采用/拒绝走 POST JSON body） |
| **观察** | 沉淀 · 人格 · 超级代理 · 升级 | 沉积层、人格块与字数预算、dsh-superagent 只读对接；**升级页（S15）**：A 自动状态/最近决策/回滚信号/本地校准、每用户 S_i 维度（不显示总分）、最近账本与纠正式回滚、B 外部自动维护开关（默认 false + 警告）/候选包摘要/队列/失败报告；只读汇总不调模型、不耗 token |
| **技能** | 技能 | 技能索引 + SKILL.md 导入 + skills.sh 联网检索 |
| **诊断** | 诊断 | 22 项分维度诊断（不给总分） |
| **设置** | 设置 | 真模型、记忆规则、数据与快照、锁定与口令、危险操作 |

页面上所有数据走 HTTP，**不进入模型上下文，不消耗 token**。
输入框上方还有一条「认知」轻条（本轮注入多少字），点开看明细。

### 技能页（0.16.42+）

- **联网检索**：调 skills.sh 搜索 API（单次上限 100 条），前 12 条并发抓简介
- **抓取并待审**：抓详情页 → 解析 frontmatter → 进 `pending`，**必须人工审查才启用**
- **双编码匹配**（0.16.61）：`surface`（触发词命中）+ `structure`（步骤结构重合），
  `final = 0.7×surface + 0.3×structure`；结构低于阈值判为**灰区**——
  **只给名字和分数、不注入步骤**，避免「关键词对上了但做法不适配」的负迁移
  （依据 Cross-Domain Transfer of the Procedural Skill Cache, IEEE）

### 资料库自动收录（0.16.37+）

`web_fetch` 抓到的正文会**自动写进来源账本**（`kind: web` + url + locator），
然后切块、异步提炼。门槛：只收 http(s)、正文 ≥400 字、`contentHash` 去重。
配 `autoArchive: false` 可关。

---

## 十一个工具

| 工具 | 作用 |
|---|---|
| `cognition_context` | **新会话先调它**：读取跨会话核心记忆（≤400 字摘要） |
| `cognition_remember` | 写入记忆；`supersedes` 取代旧事实，`source` 标记来源并决定权威等级，`scope` 选 global / workspace / session，`kind: correction` 记纠正 |
| `cognition_recall` | 按 `strict` / `historical` / `belief` 召回；`render` 走 Inline&Spill，`expand` 按主题扩展，`scope` 过滤作用域；命中带 `rawId` 的（段落记忆 / 记住时封过原文的）默认只给 `rawId`，`withSource:true` 才附封存原文（一次最多 2 条；查不到明说 `missing`；`render:true` / `fuse:true` 分支不附原文） |
| `cognition_forget` | 删除记忆：按 id、按来源（如 `test`、`reflection`）、按主题 |
| `cognition_reflect` | 三段式反思；`draft` 审草稿，`save` 把结论存成记忆；`action: playbook` 改为**准则蒸馏**（需真实模型） |
| `cognition_state` | 记忆/主题/任务/准则统计与跨会话摘要 |
| `manage_long_task` | 长程任务：create / update / list / due / delete |
| `cognition_clarify` | 开工前查需求歧义（词汇/句法/语义/模糊），命中只问**一个**问题；不歧义返回 ambiguous=false。若用户是在要求「以后都这样做/自动化/定时/长期交给你」，再附带 `handover`：按目标→流程→留意点→怎么验完成→信息来源→反馈来源→工具→冲突信谁→待定怎么跟→真实例子的顺序，**一次只问缺的第一个字段**（`stage=ask, field, question`）；字段齐了给复述卡（`stage=restate, card`），确认前不执行、不建技能/routine。用户答完的字段放进 `brief` 再调一次，原有 `ambiguous/findings/question` 字段不变 |
| `cognition_skill` | 技能库（多步骤流程）：list / match / **pick（Thompson 采样选一个）** / record / add / propose。**技能是自然语言步骤，不是可执行代码** |
| `cognition_source` | 查用户放进来的资料（论文/文档/网页）：按关键词取回原文片段与已提炼的结论摘要 |
| `cognition_web` | 把白名单内的网页抓进资料库（切块+提炼后可按需检索）；域名不在白名单会拒绝并提示加哪个 |

---

## 配置

`cordis.patch.yml`：

```yaml
- insert:
    - id: cognition-engine
      name: 'dsh-cognition-engine'
      config:
        decayHalfLifeHours: 168        # 记忆衰减半衰期
        assimilateThreshold: 0.55      # 同化阈值
        overlapThreshold: 0.42         # 重叠聚类阈值
        communityThreshold: 0.3        # 社区连边阈值
        maxClusterSize: 8              # 单簇上限
        heartbeatHours: 6              # 多久没更新算超时
        patrolIntervalHours: 3         # 后台巡视间隔
        recordOnly: true               # 主动发言只记录不发送
        reflectionFailClosed: true     # 反题零矛盾就不出合题（默认 true）
        cpeStrictGate: true            # 回归集样本不足时新准则转 shadow，不放行（默认 true）
        conflictHintThreshold: 0.55    # 写入记忆时，同主题相近度超过它就作为候选冲突提示（只提示不改数据）
        injectMaxInstances: 8          # 每轮注入的实例数软上限，超出的准则折叠成一行（ACL2026: 实例数比字数更伤）
        injectBoundaryNotice: true     # 注入末尾加一句「只是本任务约定，不改变身份与安全边界」
        injectTopicScoped: true       # 按当前任务主题隔离注入：只给相关主题 + 未归类的准则
        injectIndexOnly: true         # 默认 true：注入只给索引（id+标题），正文靠 recall 取；false 才注入全文
        # ---- 0.14.0 新增 ----
        # 下面这些数值都是**经验值、未经标定**，可用配置覆盖：
        # anchorStrictCoverage: 0.9     # 锚校验：覆盖率到这条线算逐字引文
        # anchorLooseCoverage: 0.6      # 锚校验：0.6~0.9 算转述，放行但提示补原文
        # briefMinRelevance: 0.15       # 任务简报的事实相关性下限
        # reviseCooldownHours: 24       # 自动修订冷却小时
        # reviseMaxPerDay: 5            # 自动修订每日上限
        # conflictRatio: 1.2            # 准则冲突裁决倍率（新条 ≥ 旧条 × 该值才取代）
        # voiceMaxChars: 120            # 语感注入预算（0 = 关闭语感）
        # sedimentEnabled: false        # 沉积层总开关，默认关（弱支撑 + 观察期大概率不达标）
        # lockToken: 你的固定口令
        # llmProvider: deepseek
        # llmModel: deepseek-chat
```

> **运行时开关在面板「学习」页**，不在这个文件里：`联网学习`（三档：关 / 快学 / 深研）、
> `自动修订`、`自动采用`。三档合并了原来的两个开关（自动联网 + 深研），因为两者前五步
> 完全同构，深研只是多走引文核验与交叉核对。

> 路径开头的 `~` 会展开到用户主目录；相对路径按进程 cwd 解析（换工作区会指向不同文件），
> 所以配置里建议一律写 `~/...` 或绝对路径。默认落盘位置 `~/.dsh/cognition-engine/`。
>
> 最后两项是 2026-11-09 加的防伪开关，依据见
> [docs/research-reflection-and-gates.md](docs/research-reflection-and-gates.md)：
> **`reflectionFailClosed`** 让「反题没找到任何矛盾」时不产出合题（零矛盾什么都证明不了）；
> **`cpeStrictGate`** 让「回归集测不出来」时不放行新准则、改转 shadow 观察（测不出来的闸门等于没有闸门）。
> 两者都是**默认开启**；把它们设成 `false` 会退回旧行为。

---

## 数据与隐私

> **日志本身就是敏感数据。** arXiv:2608.09867 从公开仓库的 315,320 个推理块里解出
> 367 条 PII 和 182 个凭据。`cognition-*.jsonl`（审计/快照）和会话日志都含真实正文，
> **不要直接贴进 issue、聊天或仓库**。
>
> 要分享排障信息，用导出脚本先把正文打码（只留结构 + 前 N 字）：
>
> ```bash
> node scripts/redact-export.mjs ~/.dsh/cognition-engine ./redacted --keep 8
> ```

| 项 | 说明 |
|---|---|
| 落盘位置 | `~/.dsh/cognition-engine/`（可用环境变量 `DSH_COGNITION_DATA_DIR` 覆盖） |
| 落盘文件 | `cognition-state.json`（记忆）、`tasks.json`（待办）、`cognition-playbook.json`（准则）、`cognition-topics.json`（主题）、`cognition-persona.json`（人格）、`cognition-audit.jsonl`（审计）、`cognition-injection.jsonl`（注入日志）、`cognition-last-injection.json`（最近一次已提交的注入快照，重启后恢复）、`cognition-style.jsonl`（风格统计量，**不存原文**）、`cognition-register.jsonl`（场合判定，**只存前 40 字摘要**）、`cognition-cpe.json` / `cognition-shadow.json` / `cognition-budget.json` / `cognition-gaps.json` / `cognition-recall.jsonl`、`.snapshots/`（快照） |
| 0.14.0 新增落盘 | `cognition-stance.json`（立场：目标与判据）、`cognition-voice.json`（语感样本 + 出处）、`cognition-settings.json`（开关）、`cognition-learning.json`（学习候选）、`cognition-revisions.jsonl`（自动修订存档，**改前先写**）、`cognition-corrections.jsonl`（纠正审计）、`cognition-autolearn.jsonl`（联网学习记录）、`cognition-research.jsonl`（深研记录）、`cognition-sources.jsonl` + `cognition-source-blocks.jsonl` + `cognition-source-notes.json`（资料层） |
| HTTP | 读：`/cognition-engine/{state,detail,injected,stance/list,voice/list,learn/list,autolearn/status,correction/list,research/list,sources/list,sediment/log,playbook,persona,style,cpe,budget,shadow,retrieval,gaps,events,tickets,register,usage,audit/dimensions}`；写：`POST /cognition-engine/{clear,model,lock,autolearn/toggle,learn/*,stance/*,voice/*,research/run,corrections/*,sources/*,playbook/*,persona/*,task/*,proactive/*,tickets/*,cpe/*,retrieval/*,register/label,snapshot/*,memory/repair}` |
| POST 协议 | 写请求的参数**只走 JSON 对象请求体**（`content-type: application/json`）；POST 上带 query 参数一律 `400 QUERY_NOT_ALLOWED`。错误语义：`400` 参数/JSON 非法、`405` 方法不对、`413` 请求体 >8MB、`500` 只回 `{error:"internal error",code:"INTERNAL"}`（细节只写宿主日志，不回给客户端） |
| 准则事件 | `GET /cognition-engine/events` 默认最近 20 条；`limit=1..5000` 可取更多，`omitUsage=true` 滤掉 `RuleUsageRecorded`，只看采纳 / 停用等变更；带 `ruleId` 查单条准则的事件 |
| 本轮注入（面板） | `GET /cognition-engine/injected` 只读**最近一次已提交**的注入快照（`turn`/`at`/`source`/`systemText`/`noteText`/`chars`），来自 pre-step 在宿主接受 enter 后冻结的原文；提交快照落盘到 `cognition-last-injection.json`，重启后恢复并返回 `restored:true`（面板标「重启前」），从未提交过才返回 `committed:false, source:"none", chars:0`。轮询、turn/end、live render 变化都不会改快照 |
| 记忆读取锁 | 开启后**除 `state` 外**的所有路由都要求 `x-cognition-token`（默认拒绝；`/state` 是唯一公开只读计数端点）。未开锁时行为不变 |
| 外部请求 | **默认零外部请求**。只有这三种情况会出网：① 打开「联网学习」（快学 / 深研）——走宿主检索服务，费用见面板；② 语感取样——只访问 `api.bilibili.com` 公开接口，**只读**，不登录；③ 资料库手动抓取——只抓白名单里的域名，遵守 robots。三者都关着时，插件不发任何外部请求 |

> ⚠️ 不设 `lockToken` 且未上锁时，本机任意进程都能读取记忆正文。多人或多程序共用一台机器时请先上锁。

---

## 兼容性

**设计原则**：只做特性探测，不做版本判断；任何宿主能力缺失都降级而不是报错。

| 场景 | 行为 |
|---|---|
| 与其他插件工具重名 | 跳过该工具并记警告，其余照常注册 |
| HTTP 路由被占用 | 跳过该路由，插件继续加载 |
| 宿主没有 `webServer` / `events` / `effect` | 对应功能静默关闭，不抛错 |
| `agent/pre-step` 的 `next` 缺失 | 返回 `undefined`，不阻断模型步骤 |
| 宿主更新导致工具 schema 不被接受 | 该工具注册失败，但不影响其他工具 |

**刻意不做的事**（避免和其他插件打架）：不修改全局 patch、不覆写系统提示、不接管 `tools/post-execute`、不声明 `peerDependencies`（避免 pnpm 的 `ERESOLVE`）。

**已验证环境**：DSH **0.4.0-alpha.1**（desktop profile）+ Node **22.23.2** + Windows（2026-12-29 发版 v0.17.0）。`npm test` **874** 条通过、`tsc --noEmit`、`npm run eval`、`npm ci --ignore-scripts`、`npm run e2e:host`（真宿主 headless 两轮 + 工具调用 + 快照/id 唯一性断言）均通过。Linux/macOS 与旧宿主本轮**未验证**。

**运行时依赖：0。** `lib/*.js` 的 import 全部是 `node:*`（path / fs / crypto / os / url）。

---

## 已知限制

| 限制 | 说明 | 影响 |
|---|---|---|
| **单实例写入** | 用文件锁防止两个进程同时写坏，但**不防后写覆盖**：两个 DSH 实例各持一份内存快照时，后写的会盖掉先写的。检测到会在状态里告警。 | 多开 DSH 时请只在一个窗口里写记忆 |
| **单机存储** | 数据是本地 JSON 文件，没有服务端、没有团队共享。 | 多人协作场景不适用 |
| **无增量同步** | 导出是整库快照，导入是整体替换，不是合并。 | 跨设备迁移请先导出再导入 |
| **反思引擎默认关闭** | 开启后调用真实模型会产生额外 token 消耗，单次反思三次模型调用。 | 对 token 敏感时保持关闭 |
| **语义损坏检测不到** | 校验和能发现字节级损坏，但文件被写成合法 JSON 却语义错误（例如被清空）只能靠快照回滚。 | 建议定期导出备份 |
| **上锁是共享口令** | 不是账号体系；口令泄露即失效。 | 不要把口令发给别人 |
| **场合判定只记录** | 0.12.0 只攒样本，不改注入行为；阈值抄自 Rasa（英文意图分类），中文分布未验证。 | 人机味还在，等样本够了再调 |
| **上锁不是加密** | `lockToken` 只是 HTTP 层的共享口令（`x-cognition-token`）；本地数据是明文，能读同一文件的同机进程仍可读。 | 不要把上锁当数据加密 |
| **`index.ts` 仍偏大** | 单文件 4,002 行（2026-12-19，原 11,525）：路由 → `routes.ts`（5,313 行）、轮次跟踪 → `turn_tracking.ts`、注入渲染 → `render_injected_context.ts`、配置/类型 → `plugin_config.ts`、事件接线 → `event_observers.ts` / `event_hooks.ts`，另有 35 个函数模块（pet/研究/导入/反馈等）。`index.ts` 只剩装配与宿主接线。 | 维护成本：拆出的模块通过机械生成的 api 对象取外层绑定（`api: any`），类型约束弱于原闭包；逻辑改动优先改具名模块，别加回 `index.ts` |
| **语感只能读 B 站** | 知乎/贴吧对匿名访问返回 403，**不做绕过**（2026-11-19 实测）。 | 语感样本来源单一 |
| **语感样本少了没用** | 5 条样本被「同视频去重 + 长度 + 脏话」筛到只剩 1 条可注入；一句样本、120 字预算，对说话方式影响很小。 | 要真起作用得从多个不同类型的视频取样 |
| **沉积层默认关** | 四维（retention/caution/openness/attachment）与五分类是自造概念，检索不到同构工作（`docs/audit-evidence.md` 判为弱支撑）。 | 关掉只停写新事件，已有哈希链不删 |
| **一批阈值未标定** | 锚校验 0.9/0.6、简报相关性 0.15、修订冷却 24h/每日 5 次、准则冲突 1.2× 都是**经验值**，可用配置覆盖。 | 效果可能不是最优，需要实测标定 |
| **不做跨项目知识迁移** | 按语义相似挑经验会引负迁移（AWM 实测 39.34% vs 不注入 44.78%，49.5% 的 workflow 来自失败轨迹）；要做需要「实测增益」字段，属下一个大版本。 | A 项目学的东西不会自动用到 B 项目 |

### 数据备份建议

- 设置页「导出」可以随时导出整库
- `.snapshots/` 目录保留最近 5 份自动快照
- 重要数据建议同时保留一份外部备份

---

## 卸载

插件**运行时注册的东西**（11 个工具、全部 194 条 HTTP 路由、后台巡视定时器、侧边栏图标与面板）会在卸载时自动撤销。

但磁盘上的数据不会自动消失，需要显式清理：

| 残留 | 说明 |
|---|---|
| `cognition-state.json` / `tasks.json` | 记忆与待办 |
| `cognition-playbook.json` / `cognition-topics.json` | 准则本与主题 |
| `cognition-persona.json` | 人格 |
| `cognition-audit.jsonl` / `cognition-injection.jsonl` / `cognition-style.jsonl` / `cognition-register.jsonl` | 各类日志 |
| `.snapshots/` | 自动快照 |
| `AGENTS.md` 第九节 | 会继续指示模型调用已不存在的 `cognition_context` |
| 浏览器 `localStorage['cognition-token']` | 上锁口令 |

清理脚本：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall-cleanup.ps1 -Workspace "<工作区目录>"
```

然后移除插件本体：

```text
plugin_manager remove_bundle target=dsh-cognition-engine
```

最后在页面控制台执行 `localStorage.removeItem("cognition-token")`，刷新页面。

> 为什么不在 `dispose` 里自动删数据：`dispose` 在 HMR 热重载和插件重启时也会触发，自动删会把记忆每改一次代码就清空一次。运行时资源自动撤、磁盘数据交给显式脚本，是刻意的分工。

---

## 架构

### 一次对话经过哪些模块

```
用户输入
  │
  ├─ user_text        这真的是用户说的吗（滤掉运行时注入块）
  ├─ session_watch    turn/start / tool/call / turn/end / user/message
  ├─ register         场合判定：干活 or 闲聊（决定注入多少）
  ├─ correction       「你觉得不对」→ 自动学习链的扳机
  ├─ ambiguity        歧义检测      ├─ assumptions  假设台账
  └─ notlearn         八类不学过滤器
  ↓
【组装注入】index.ts:renderInjectedContext()   ← 整个插件唯一的「大脑」
  │
  ├─ 记忆：memory(双时态) · retrieval · recall_guidance · context_note · segment
  ├─ 准则：playbook · distill · events(事件溯源)
  ├─ 人格：persona · persona_drift · bias_audit · style · voice · voice_source
  ├─ 立场：stance(goal/prefer/forbid) · boundary
  ├─ 知识：topics · entity×3 · wiki×2 · episode_recall · skill · skill_index
  │        event_memory · sediment×2 · conflict · contrast · verbatim · gaps
  └─ 预算：round_budget · budget · effort   ← 决定「放多少进去」
  ↓
  注入两处：系统提示段（低频/稳定）+ systemPrompt.context 动态段（宿主物化为 runtime-context 快照）
  ⚠️ 必须是同一个纯函数算出来的，否则「面板显示」与「实际注入」会不一致
  ↓
模型输出
  ↓
【工具执行】
  ├─ tools(11 个) · tool_when(条件注册) · cards
  ├─ tool_risk         调用前风险分级 → 高风险走 requireAuth
  ├─ tool_signals      tools/result → 环境信号（成功/失败/路径）
  ├─ 自动落库           web_fetch 正文 → sources 账本 → 切块 → 异步提炼
  └─ 技能蒸馏闸门       轨迹→技能前先过 5 类缺陷检查（S2a），蒸馏出「做什么」而非工具名拼接（S2a-6）
  ↓
【轮末结算 turn/end】
  ├─ 证据：injection_log · usage · budget · audit · read_failure
  ├─ 沉淀：episode · episode_store · success_trace · repeat_pattern · self_check
  └─ 学习：reflection · learning · candidate(三路融合→recall) · admission · bandit · intent_entropy(意图稳定度熵)
           autorevise · conflict · cpe · eval · probes · shadow · ab_test
  ↓
【离线整合·patrol 自动跑】dreaming · distill · skill(轨迹→技能,过验证闸门) · wiki_incremental · purge · backup
```

**存储、面板、外部联动是三条旁路**，不属于主链：

```
存储（所有层都写）  persist · memory · sources · source_library · source_note
                    extract · verbatim · audit · events · sediment
面板 / API          views + 194 个 HTTP 路由 + client.js（单入口主从布局）
外部联动            pet_link · pet_window_* · superagent · task_manager
                    task_memory · brief · agents_file · proactive*
```

---

### 152 个模块分别在干什么

按数据流分层。每层给出**模块 → 职责 → 它依据什么**。完整引用见 [docs/references.md](docs/references.md)。

#### ① 输入与理解层（10 个）

| 模块 | 干什么 | 依据 |
|---|---|---|
| `user_text` | 判断一段文本是用户说的，还是运行时注入的块 | — |
| `session_watch` | 观察四类会话事件，给「说话频率」调度用 | — |
| `register` | 场合判定：干活 / 闲聊 / 模糊，只记录不改行为 | 三层判定（关键词 / 表层特征 / 双阈值） |
| `correction` | 识别「你觉得不对」，是自动学习链的唯一扳机 | DiscoBench (2606.27669)、PRISM (2602.01532)、s1 (2501.19393)、Mirage (2506.04210) |
| `ambiguity` | 开工前查需求歧义，命中只问一个问题 | arXiv:2604.21505 |
| `handover` | 自动化交接卡：字段定义、一次一问、复述卡（纯函数，不调模型） | lauren @poteto《Automate Anything with Grok Bot》（结构，无实验数据；见 docs/acon-poteto-analysis.md） |
| `assumptions` | 抓模型自己下的、用户还没确认的假设 | arXiv:2505.06120 |
| `notlearn` | 八类不该学的东西（硬拒 / 软拒） | — |
| `user_text` / `read_failure` | 读失败要显式标记，不假装成功 | OPS-03 |

#### ② 组装注入层（29 个）

**记忆**

| 模块 | 干什么 | 依据 |
|---|---|---|
| `memory` | 双时态存储（`validFrom` + `recordedAt`）、四种召回、冲突检测 | LongMemory（双时态）、A-MEM (2502.12110)、CAM (2510.05520) |
| `memory_governance` | 记忆仓库治理：识别反思上下文（`反思:*`/tag `reflection`，不看 origin，免得误伤语用模式）、每主题封顶归档（可逆）、审计汇总；`scripts/memory-governance.mjs` 的纯函数后端 | 2026-12-17 真实数据审计（反思:发布流程 32 条）+ backlog MEM-02；上限 8 是工程默认，未做实验比较 |
| `retrieval` | 检索打分与人工标注评测 | 词法打分（非向量） |
| `recall_guidance` | 召回结果的「解读层」：告诉模型这条为什么相关 | — |
| `context_note` | 模型自己的 context 注记 | CLM (2609.37725)、CTXAgent (2610.34425) |
| `segment` | 段落摘要，压缩前保留最后机会；ACON-01 补强提示词（保留失败尝试、无损失接着干、结构化 artifacts），`summarize_segment` 成功入库后把上一段摘要接力进同一会话下一段提示词；**CTX-06b**：用户消息间隔 ≥30 分钟也算段落边界（空档前那段先收尾），`session/disposed` 时把未摘要的段收尾（不足 3 条不调模型） | TierMem（write-before-query barrier）、ACON（ICML 2026，PMLR 306:55321–55375） |
| `verbatim` | 原文封存，用于核对摘要有没有写歪；**SCOM-01**：新增 `kind='segment'`（上限 24000 字，普通来源仍 4000）、`verbatimIdOf`（先算 rawId 再入库、成功后封存，入库失败不留孤儿）、`sealSegmentText`；`renderVerbatimCitation` 标「对话段转写」 | BM25 类出处校验思路；SeCom（ICLR 2025）段原文优于摘要 |

**准则**

| 模块 | 干什么 | 依据 |
|---|---|---|
| `playbook` | 准则本：条目化、确定性合并、预算渲染、过期与冲突 | — |
| `distill` | 记忆 → 准则的提炼（Reflector 五字段） | ExpeL (2308.10144) |
| `events` | 准则事件日志（append-only JSONL） | 事件溯源 |

**人格与立场**

| 模块 | 干什么 | 依据 |
|---|---|---|
| `persona` | 轻人格（不是角色扮演）：persona / human 两段 + 字数预算 | Mind the GAP (2602.16943)、TSUBASA (2604.07894) |
| `persona_drift` | 人格快照与偏移检测 | PER-16 |
| `bias_audit` | 五维度偏差审计，不给总分 | GAMA-Bench (2606.14068) |
| `style` | 风格指纹与语域分桶（只存统计量，不存原文） | — |
| `voice` / `voice_source` | 语感层：学「怎么说」不学「说什么」 | — |
| `stance` | 立场三层：goal / prefer / forbid | — |
| `boundary` | 边界维护检查 | PER-18 |

**知识与经验**

| 模块 | 干什么 | 依据 |
|---|---|---|
| `topics` | 主题注册表：人定的适用范围键（不是自动聚类） | — |
| `entity` / `entity_extract` / `entity_inject` | 实体层：抽取 → 聚合 → 按实体注入 | Mem++ (2610.02002)、SpectRAG (2610.36991) |
| `wiki` / `wiki_incremental` | 主题 wiki 与增量维护 | — |
| `episode` / `episode_store` / `episode_recall` | 跨会话经验台账：记录 → 存储 → 召回 | The Log is the Agent (2605.21997)、2603.02473 |
| `skill` | 技能库：`match` / `pick`(Thompson) / `record` / `add` / `propose` + **双编码匹配** | Voyager (2305.16291)、MAGE (2605.10064)、Subgoal-aware (2610.31307) |
| `skill_index` | 技能索引与 SKILL.md 解析（frontmatter 校验 + 冲突检测） | Anthropic Skills 规范 |
| `event_memory` | 事件级结构化记忆 | StructMem (ACL 2026) |
| `sediment` / `sediment_judge` | 沉积层：哈希链落盘 + 语义判定 | — |
| `conflict` | 判断两条记忆是不是「真冲突」 | SKG-Eval (2605.16650)、规则式冲突优先级 (2508.07742) |
| `contrast` | 对比证据：错例 + 时间相邻的对例 | ExpeL (2308.10144)、PATH-Bench (2608.01149) |
| `gaps` | 知识缺口登记簿（「我不知道」） | — |

**预算**

| 模块 | 干什么 | 依据 |
|---|---|---|
| `round_budget` | 每轮成本上限 + 选择性花 | OPS-06 / PRISM (2602.01532) |
| `budget` | 学习预算 + 五条停止信号 | — |
| `effort` | 按用途挑推理档位 | 2610.34491 |

#### ③ 工具执行层（8 个）

| 模块 | 干什么 | 依据 |
|---|---|---|
| `tools` | 11 个工具的参数表与执行体（状态靠依赖注入；具名对象返回） | — |
| `tool_when` | 条件注册判据：什么时候才挂这个工具 | TOOLS-01 |
| `tool_risk` | 调用前风险分级（destructive / write / read） | GUARD-03 |
| `tool_signals` | 工具结果 → 环境信号（环形缓冲，按会话） | E2 |
| `cards` | 原生工具卡渲染 | — |
| `web_fetch` | 白名单抓取（**唯一主动联网的模块之一**）；逐跳校验，连接钉死 DNS 校验过的 IP（`makePinnedLookup`，不复用第二次解析） | L2 白名单 |
| `deepresearch` | 「深研」：像子代理调研那样学，不压成摘要 | — |
| `lookup_route` | 先查自己，再决定联网还是问人 | Self-RAG (2310.11511)、DiscoBench (2606.27669) |
| `autolearn` | 「工作 → 不对 → 反思 → 联网学 → 解决」的确定性零件 | — |

#### ④ 轮末结算层（16 个）

| 模块 | 干什么 | 依据 |
|---|---|---|
| `injection_log` | 注入快照 + 反馈判定 + 轮次跟踪 | ExpeL (2308.10144)、OPS-04 |
| `usage` | 用量账本（成本看板） | Mirage (2506.04210)、s1 (2501.19393) |
| `audit` | 每次记忆变更写一行 JSONL，只追加 | — |
| `success_trace` | 成功轨迹：**记录工具序列**（不是从回复文本抽） | MAGE (2605.10064)、Subgoal-aware (2610.31307)、2609.22120 |
| `repeat_pattern` | 重复工作模式检测 | 3 次才算模式（AceClaw / memorylane / JP5928165B2 三处独立同口径） |
| `self_check` | 从回复里找「说了但没做」的证据 | Agent Behavioral Contracts (2602.22302) |
| `reflection` | 三段式辩证反思 | — |
| `learning` / `candidate` | 三候选（事实/准则/技能）+ RRF 融合 + 充分性判断 | — |
| `admission` | 准入判定：可信度分级 + 敏感信息脱敏 | RAIL Guard (2607.16215)、memoripy |
| `bandit` | Thompson sampling 选技能 | MAGE (2605.10064)、Voyager (2305.16291) |
| `autorevise` | 自动修订的安全内核：先存档 → 改 → 标注 → 可回滚 | — |
| `cpe` | 能力回归闸门：改了不能变差 | The Attribution Blind Spot (2605.26778) |
| `eval` | 四条评测原则 | lm-evaluation-harness / SWE-bench / Inspect / promptfoo |
| `probes` / `shadow` / `ab_test` | 准入前试跑 / 试运行 / A/B | P4-2、S6、PER-23 |

#### ⑤ 离线整合层（8 个）

| 模块 | 干什么 |
|---|---|
| `dreaming` | 离线整合（纯规则，不调模型） |
| `distill` | 记忆 → 准则 |
| `skill` | 成功轨迹 → 技能（**自动蒸馏**：LCS 聚类 ≥3 条同簇 + 30 分钟冷却） |
| `purge` | 按会话清派生数据 |
| `backup` | 备份与恢复 |
| `persist` | 原子 JSON 快照（写临时 → rename） |
| `agents_file` | 把「人格 + 准则本」同步进 `$DSH_HOME/AGENTS.md` 的受控块 |

#### ⑥ 存储层（12 个）

零数据库、零外部依赖，全部 JSON / JSONL：

| 模块 | 干什么 |
|---|---|
| `sources` | 不可变来源账本（append-only + sha256 链） |
| `source_library` | 资料库：长文 → 可查知识（切块 + 索引） |
| `source_note` | 从一条来源提炼「讲什么 + 几条结论」 |
| `extract` | 外部文本抽取（HTML/PDF/纯文本） |
| `inbox` | 候选材料收件箱 |
| `candidate` / `verbatim` / `audit` / `events` / `sediment` / `persist` / `memory` | 见上文 |

落盘位置：`~/.dsh/cognition-engine/`

#### ⑦ 展示层（4 个 + 前端）

| 模块 | 干什么 |
|---|---|
| `views` | 从插件入口拆出的纯展示逻辑（状态 → 页面 JSON） |
| `settings` | 少量运行时可改设置 |
| `index` | 装配：建实例、注册工具、194 个路由、生命周期 |
| `client.js` | 单入口主从面板（10 组 / 14 页）+ 输入框上方认知轻条 |

#### ⑧ 外部联动（10 个）

| 模块 | 干什么 |
|---|---|
| `pet_link` | 与 dsh-pet 联动（观察 → 说话频率调度） |
| `pet_window_electron` / `pet_window_script` | 桌面对话悬浮窗（Electron / WPF，内联源码） |
| `superagent` | 与 dsh-superagent 只读对接 |
| `task_manager` / `task_memory` | 长程任务五阶段 + 任务↔记忆互连 |
| `brief` | 任务简报生成（确定性版） |
| `proactive` / `proactive_scan` | 主动发言闸门（默认关闭） |

---

### 注入段为什么必须同源

`renderInjectedContext()` 是**纯函数**，系统提示段、`systemPrompt.context` 动态段、面板的「注入来源」都调它。

这不是洁癖：历史上曾经有两套各写一遍的代码，结果**面板显示「正在注入准则本」，而模型实际只看到记忆摘要**。这类 bug 测试抓不到，只能靠同源根治。

面板的「本轮注入」不现渲染：`/injected` 只返回 `commitInjectedStep` 在宿主接受 enter 时冻结的快照（含 `turn/at`、稳定段与动态段原文）。还没提交过就显示「未提交」、数字为 `—`，不会拿此刻的 live render 冒充上一轮实际注入的内容。

### 一条实测的坑

`systemPrompt.text()` / `context.text()` 每次装配都会被调用（可能一轮多次）。v0.11.0 曾在这里写日志，结果**把注入表写成了轮询计数器**。所以渲染必须纯读；注入记账只在 pre-step 收到宿主 enter 之后的显式提交点写（`commitInjectedStep`），带上当轮 `payload.turn`。

## 开发

```sh
npm install
npm run build      # tsc → lib/
npm test           # 874 项单元测试
npm run eval       # 评测用例 + token 预算门禁
npm run e2e:host   # 真宿主多轮 E2E（本机 DSH 安装 + 临时 DSH_HOME + 本机 mock 模型，不碰真实数据）
npm run check:docs # README 防漂移：规模数字（模块/行数/路由/工具/测试数）+ 本地链接 + 关键能力覆盖
```

`npm run eval -- --update` 在确认变好之后重写基线。

### 质量门禁

- 单元测试 **874 / 874**（含宿主契约、路由鉴权、POST JSON 协议、SSRF 钉 IP、事件接线、已提交注入快照）
- 真宿主 E2E：`npm run e2e:host`（两轮 + 工具调用 + 快照/id 唯一性断言）
- TypeScript 全严格模式：`strict` + `noUncheckedIndexedAccess` + `noUnusedLocals` + `noUnusedParameters` + `verbatimModuleSyntax` + `erasableSyntaxOnly`
- 工具 schema 固定开销与单次调用输出上限在 `npm run eval` 里卡

本地安装/升级：`node scripts/deploy.mjs`（build → pack → 清 pnpm 缓存 → 装进 desktop profile → 逐文件 sha256 自检 → 检查 profile 的 `dsh.profile.bundles` 是否包含 `dsh-cognition-engine`，缺了自动补上；`--check` 只自检不改文件）。装完需重启 DSH 才加载新代码。

CI：`.github/workflows/ci.yml`（windows-latest）跑 `npm ci --ignore-scripts` → `npm run build` → `tsc --noEmit` → `npm test` → `npm run eval` → `npm run check:docs`。`e2e:host` 需要本机 DSH 安装，不进 CI，发版前手动跑。

发版前按六步走，不可跳步：**① 卸载验证 ② 兼容性检查 ③ 代码优化
④ README 覆盖检查 ⑤ 在真实入口点一遍 ⑥ 发布**。

第 ⑤ 步是硬性要求——**测试全绿不等于功能能用**。0.9.0 就因为准则本的按钮没做、
只写了接口，测试全过后发出去，40 分钟后被迫补发 0.9.1。详细清单见 [PUBLISH.md](PUBLISH.md)。

---

## 时间旅行

双时态意味着同一个问题可以问三次，得到三个**都不一样但都正确**的答案：

```
现在：部署区域定在哪？        → strict       → 华东（当前真值）
十月：那时定的是哪？          → historical   → 华南（那时为真）
十月：你当时知道改过吗？      → belief       → 不知道（那时还没记录）
两次都说说：                  → associative  → 华东 + 华南（不过滤时间）
```

旧值不会消失——被取代的记忆保留 id 与 hash，只闭合 `validTo`、标记 `supersededBy`，
所以「上次是怎么说的」永远查得到。

这是别的记忆插件做不到的部分：它们记住**结果**，我们连**变迁过程**一起记住。

---

## 设计依据（实测数据）

这一节记录「按论文做了，但实测对不上」的地方——参数不能直接搬。

### 去重阈值

**曾经**是 0.70 一刀切。2026-11 改成三档，因为二元阈值两头都不对：

| 情况 | 处置 | 度量 |
|---|---|---|
| 归一化后完全相同（全半角/标点/空白差异） | 直接拒 | 文本哈希 |
| 只差几个字 | 0.759 / 0.87 | 余弦 / LCS |
| 同义改写 | 0.694 / 0.60 | 余弦 / LCS |
| 意思相同、措辞不同 | 0.522 / 0.59 | 余弦 / LCS |
| 完全无关 | 0.000 / 0.16 | 余弦 / LCS |

### 冲突判定阈值

相似度阈值取 **0.38**（用的是综合相似度 = max(余弦, LCS)）。标定：

| 场景 | 相似度 |
|---|---|
| 同一句话改否定词 | 0.915 |
| 「必须跑」→「不要跑」 | 0.786 |
| 「不可跳步」→「可以跳步」 | 0.933 |
| **本项目真实准则两两（最高）** | **0.173** |

但**光有相似度不够**：否定词是「有没有」而不是「管到哪」，会把
「不可跳步」和「不必执行」判成同极性而漏检。所以加了 NegEx 式的作用域比对——
一方否定 X、另一方肯定 X 才算矛盾。冲突只打标记给人工看，误报代价远小于漏报。

### 为什么「准则」不能整篇重写

Dynamic Cheatsheet 在 AppWorld 上的实测轨迹：

```
第 60 步   18,282 tokens   准确率 66.7%
下一步        122 tokens   准确率 57.1%   ← 比不 adapt 的 63.7% 还低
```

论文自己的结论是「模型会偷懒写 Previous content [...] preserved，小抄逐轮退化，
建议改外部结构化存储」。ACE 的增量方案相对整篇重写，AppWorld 上高 **13.4 个点**，
离线延迟低 82%。所以本项目：**条目化存储 + 单条增删 + 渲染时拼装**。

### 为什么候选必须人工确认

ACE 的对照：每轮都注入有害反思 → 准确率 **66.7%**，低于基线 **70.7%**；
改成每 5 轮注入一次才回到 76.1%。

**坏条目的伤害大于好条目的收益。** 所以蒸馏只产候选，进待审队列。

### DC-∅ 对照：增益要减掉「指令本身」

Dynamic Cheatsheet 的消融有一列「空小抄」——给同样的解题指令但不给任何经验：

| 任务 | 原始 | 空小抄 | 最佳 |
|---|---|---|---|
| AIME24 (Claude) | 23.3 | **36.7** | 50.0 |
| 等式配平 (GPT-4o) | 50.0 | **88.0** | 100 |

光换指令格式就能涨十几到三十个点。由此推出本项目的一条硬约束：

> **每条准则必须携带「只有这个用户/这个项目才知道」的信息。**
> 判定问法：这条换成任何项目还成立吗？成立就不该写。

评测台里 `playbook.gate` 用例检查的就是这条：套话必须写不进去。

---

## 研究文档

设计决策背后的调研都在 `docs/` 里，**包括没采纳的方案和为什么没采纳**：

| 文档 | 内容 |
|---|---|
| [docs/register-research.md](docs/register-research.md) | **场合判定依据**：Chat Discrimination（ACL 2018）、Rasa 三组件（Keyword / LexicalSyntactic / FallbackClassifier 双阈值）、意图分类级联、我们踩的两个坑 |
| [docs/persona-research.md](docs/persona-research.md) | **Persona 层精读**：Letta block 结构、Anchor 人格卡与探针、Assistant Axis 漂移、MaiBot 三分法、SillyTavern 字段、`cognition-persona.json` schema |
| [docs/research-persona-hci-philosophy-npc.md](docs/research-persona-hci-philosophy-npc.md) | **HCI / 哲学 / 游戏 NPC 深挖**：CASA、拟人化实证、信任三维、恐怖谷、人格一致性倒 U、Locke/Parfit、Sartre、言语行为、Sims/OCC/PAD/Façade、操纵 vs 服务 |
| [docs/research-persona-memory-landscape.md](docs/research-persona-memory-landscape.md) | **专业项目/论文横向对比**：4 张总表（商业/开源/中文/评测）、证据分级 S–E、7 个审计方向、人格 Git 空白、7 条伪需求、借 3 避 3、8–12 周 MVP |
| [docs/persona-cross-disciplinary.md](docs/persona-cross-disciplinary.md) | **Persona 跨学科扫描**：心理学/神经科学/语言学/HCI/哲学/游戏 NPC，能用/不能用总表 + 20 个项目对比 |
| [docs/persona-format-and-style-metrics.md](docs/persona-format-and-style-metrics.md) | **Persona 格式与中文风格度量**：Character Card V2 完整字段表、MaiBot expression/turn_trigger 源码拆解、`cognition-persona.json` 正式 JSON Schema、26 项中文风格指纹与可运行 JS |
| [docs/persona-audit-research.md](docs/persona-audit-research.md) | **Persona 审计机制**：Anchor 论文逐节拆解、Identity Probe 与 Trajectory Probe 全量还原、CharacterEval/CharacterBench/InCharacter/PersonaMem/LongMemEval/HorizonBench 对比、三层审计方案 + 20 题题库 + 月度自检清单 |
| [docs/research-self-evolving-papers.md](docs/research-self-evolving-papers.md) | **自我进化论文精读**：SEAgent(11.3%→34.5%) / Mem2Evolve(+18.53%) / CPE(能力侵蚀 41.8%→52.8%) / COVE 双通道 + 三套 taxonomy |
| [docs/research-cpe-mechanism.md](docs/research-cpe-mechanism.md) | **CPE 机制拆解**：能力侵蚀的形式化 `L_<t(R_t) > L_<t(R_{t-1})`、曲率机理、`Ω` 正则、四通道；以及我们的纯 JSON 版（回归集 + 变更闸门） |
| [docs/research-event-sourcing.md](docs/research-event-sourcing.md) | **事件溯源深挖**：Fowler 原始定义三大能力、MS 的六条警告、8 种准则事件设计、与双时态的关系、结论：先写事件别改存储 |
| [docs/research-learning-budget.md](docs/research-learning-budget.md) | **学习预算设计**：`W=clamp(ceil(N×1%),4,12)`、修旧/学新/预留分配、5 条停止信号、shadow 试运行、8 类不学清单、伪代码 + 8 条验收 |
| [docs/research-memobase-update-policy.md](docs/research-memobase-update-policy.md) | **Memobase 更新策略**：`update_description` 是自然语言指令（不是枚举）、两种官方示例、validate_mode vs strict_mode |
| [docs/research-memobase-profile-model.md](docs/research-memobase-profile-model.md) | **Memobase 画像模型**：两层 topic→sub_topics、slot 白名单、`profile_delta` 必填、`update_description` 更新策略 |
| [docs/research-agent-skills-spec.md](docs/research-agent-skills-spec.md) | **Agent Skills 规范核验**：`name` 必须 ASCII 小写且与目录同名、description 1–1024、三级披露 token 预算、validate 用法 |
| [docs/research-agent-projects-deep-read.md](docs/research-agent-projects-deep-read.md) | **19 个 Agent 项目精读**：只有 8 个有运行时学习机制、L4 为 0；编排≠学习；Super-agent 的 P50/P95 不是 SLA；star 可信度提醒 |
| [docs/research-learning-theory-deep-read.md](docs/research-learning-theory-deep-read.md) | **学习理论深读**：控制论/神经科学/心理学/教育学/经济学/进化生物学/安全对齐，7 条设计准则（含字段与验收） |
| [docs/self-learning-agent-landscape.md](docs/self-learning-agent-landscape.md) | **自我学习 Agent 2026 全景**：四层框架、三个综述、SEAgent/Mem2Evolve/CPE、热门项目、能用/不能用、我们的位置 |
| [docs/upgrade-plan-v3.md](docs/upgrade-plan-v3.md) | **升级方案 v3.0（执行版）**：四个支柱、十个阶段、数据布局、风险对策、五个里程碑、不做清单；含 S1–S10 实现状态 |
| [docs/vision-and-roadmap.md](docs/vision-and-roadmap.md) | **愿景与路线图**：五个张力、四层能力、六个阶段、北极星指标 |
| [docs/research-bm25-retrieval.md](docs/research-bm25-retrieval.md) | BM25 / IDF / 中文分词：实测 MRR、参数网格搜索、显著性检验（含可复现基准 `docs/bench-bm25/`） |
| [docs/research-negex-and-ranking.md](docs/research-negex-and-ranking.md) | NegEx 完整规则表（16 伪否定 / 15 后置否定 / 终止词）、中文否定 12 条规则、双重否定统计、多信号排序（RRF / Generative Agents 对比） |
| [docs/research-humanlike-agents-and-autonomy.md](docs/research-humanlike-agents-and-autonomy.md) | 拟人化机制拆解（人设/记忆/时机/风格）、B 站自动化真实流水线、QQ bot 可控记忆四层、LLM 自主行动与学习论文清单 |
| [docs/research-super-agent-and-persona.md](docs/research-super-agent-and-persona.md) | Super-agent 项目清单 + 人格块设计 + 「自我学习」四层辨析（L1 上下文 / L2 记忆 / L3 工具自造 / L4 权重更新） |
| [docs/research-frozen-weight-learning.md](docs/research-frozen-weight-learning.md) | 冻结权重下的学习与遗忘：ExpeL / Voyager / AWM / Reflexion / ReasoningBank / ACE / PATH-Bench / Oblivion |
| [docs/VISION.md](docs/VISION.md) | **愿景**：三本账（记忆/准则/倾向）、差异化只有"可验证"、对称的成功/失败判据、底线 |
| [docs/ab-brief-result.md](docs/ab-brief-result.md) | **P5 离线 A/B**：10 任务金标准 16 条，简报召回 **93.8%**、体积仅全量 **4.9%**；准则 0 入选（因无边界） |
| [docs/p5-task-brief.md](docs/p5-task-brief.md) | **P5 任务简报**：给子代理/超级代理的工作集（确定性选材、≤800字、每条带 id）；替代被闸门挡下的全局概念层 |
| [docs/c0-concept-labels.md](docs/c0-concept-labels.md) | **C0 闸门（不通过）**：23 条事实人工标概念，两种标法重叠 <40% → 概念层暂缓，等数据够 |
| [docs/plan-concept-layer-v1.md](docs/plan-concept-layer-v1.md) | **概念层可行性**：反思引擎不能当压缩器（漂移/不可复现/贵）；可行方案=确定性概念格(FCA)+指针+按需展开；含 rate-distortion 警告与 C0–C3 |
| [docs/p4-3-subagent-redaction.md](docs/p4-3-subagent-redaction.md) | **子代理报告脱敏**：委派话术模板 + `scan-sensitive.mjs` 9 条规则；全仓 0 命中 |
| [docs/research-skillhone-pybot.md](docs/research-skillhone-pybot.md) | **两份材料评估**：PyBot（agent swarm 写 63 万行）价值低仅作反例；**SkillHone（EMNLP 2026）值得抄"决策历史"与准入前试跑** → P4 三项 |
| [docs/MANUAL.md](docs/MANUAL.md) | **小白版使用说明书**：九页签/八个工具/六件自动行为/数据与备份/常见问题/限制/速查表 |
| [docs/UPGRADE-PLAN.md](docs/UPGRADE-PLAN.md) | **⬅ 升级总表（唯一事实来源）**：现状/待做 P0–P3/观察期裁决/发版节奏/不做清单 |
| [docs/upgrade-plan-memory-v5.md](docs/upgrade-plan-memory-v5.md) | **记忆 v5**：Anthropic 记忆四层 + dreaming 离线整合 + HarnessMM 的 token 经济；开源对照（Mem0/Zep/Letta/A-MEM）+ P0/P1/P2 |
| [docs/analytic-mind-sourcebook.md](docs/analytic-mind-sourcebook.md) | **分析心灵哲学：只选不拖累实现的**（功能主义/BDI/GWT/CTM/HOT/自我模型/IIT 逐流派取舍；ACT-R 幂律衰减、pyphi、pymdp、Soar/SPADE 工程对照） |
| [docs/phenomenology-sourcebook.md](docs/phenomenology-sourcebook.md) | **现象学清单（10 条，逐条标注取/不取）**：Husserl 滞留/前提/被动综合、Merleau-Ponty 习性、Zahavi 最小自我、Gallagher 自我模式、Heidegger 在世、Dreyfus 技能应对、Seth 具身自我、Varela 神经现象学 + 概念→计算翻译表 |
| [docs/tri-phenomenology-engineering-refs.md](docs/tri-phenomenology-engineering-refs.md) | **胡塞尔/舍勒/拉康的工程化参考**：胡塞尔有（2208.09058、PCM、ITCMA）、拉康有（2403.07664 + LacanAgent 代码）、**舍勒零实现**（方法论上自相矛盾） |
| [docs/charter-phenomenological-persona.md](docs/charter-phenomenological-persona.md) | **理念与方向（宪章）**：三条不可让渡承诺、五个"不是"、四维操作定义、术语翻译表、跑偏自查清单 |
| [docs/decision-reuse-vs-build.md](docs/decision-reuse-vs-build.md) | **要不要原创？** 三条判据 × 7 个候选的对照矩阵；结论：机制不必原创，只剩「哈希链不可逆 + 检索消融验收」这一处薄增量；给出 A/B/C 三条路线 |
| [docs/m0-findings.md](docs/m0-findings.md) | **M0 实测**：真实语料上正则召回 0/3；「取代」≠「翻案」比例 1/3；据此改准入/分类/证据三条 |
| [docs/VISION.md](docs/VISION.md) | **愿景**：三本账（记忆/准则/倾向）、差异化只有"可验证"、对称的成功/失败判据、底线 |
| [docs/ab-brief-result.md](docs/ab-brief-result.md) | **P5 离线 A/B**：10 任务金标准 16 条，简报召回 **93.8%**、体积仅全量 **4.9%**；准则 0 入选（因无边界） |
| [docs/p5-task-brief.md](docs/p5-task-brief.md) | **P5 任务简报**：给子代理/超级代理的工作集（确定性选材、≤800字、每条带 id）；替代被闸门挡下的全局概念层 |
| [docs/c0-concept-labels.md](docs/c0-concept-labels.md) | **C0 闸门（不通过）**：23 条事实人工标概念，两种标法重叠 <40% → 概念层暂缓，等数据够 |
| [docs/plan-concept-layer-v1.md](docs/plan-concept-layer-v1.md) | **概念层可行性**：反思引擎不能当压缩器（漂移/不可复现/贵）；可行方案=确定性概念格(FCA)+指针+按需展开；含 rate-distortion 警告与 C0–C3 |
| [docs/p4-3-subagent-redaction.md](docs/p4-3-subagent-redaction.md) | **子代理报告脱敏**：委派话术模板 + `scan-sensitive.mjs` 9 条规则；全仓 0 命中 |
| [docs/research-skillhone-pybot.md](docs/research-skillhone-pybot.md) | **两份材料评估**：PyBot（agent swarm 写 63 万行）价值低仅作反例；**SkillHone（EMNLP 2026）值得抄"决策历史"与准入前试跑** → P4 三项 |
| [docs/MANUAL.md](docs/MANUAL.md) | **小白版使用说明书**：九页签/八个工具/六件自动行为/数据与备份/常见问题/限制/速查表 |
| [docs/UPGRADE-PLAN.md](docs/UPGRADE-PLAN.md) | **⬅ 升级总表（唯一事实来源）**：现状/待做 P0–P3/观察期裁决/发版节奏/不做清单 |
| [docs/upgrade-plan-memory-v5.md](docs/upgrade-plan-memory-v5.md) | **记忆 v5 方案（含 §8 新证据）**：Anthropic 四层 + dreaming；§7 ARPM；**§8 arXiv:2611.05306「You don't need long context」→ 推翻 wiki 前置检索、改"事实→wiki 附注"、wiki 写执行简报而非编年史** |
| [docs/l1-injection-regression.md](docs/l1-injection-regression.md) | **L1 注入回归**：`extractText` 四步 + 7 类标记 + 12 样本；`npm run check:injection`；收件箱入库前自动抽取 |
| [docs/l0-inbox.md](docs/l0-inbox.md) | **L0 候选收件箱**：Zettelkasten 三段流 + Mem0 显式写操作 + 分级审批；三级判重、重要度排序、采用才写事实 |
| [docs/m2-fish-observer.md](docs/m2-fish-observer.md) | **M2 只读观察器**：给 dsh-fish（或任意事件流 agent）算独立哈希锚 + 沉默率/重复率；只读不写 |
| [docs/notes-somem.md](docs/notes-somem.md) | **SoMem 学习笔记**（arXiv:2611.11929）：Source/Topic/Core + Graph/Timeline/Recent 派生视图 + 校验更新；三条可落地；**警示：对手是全量上下文（84.22 vs 88.96）** |
| [docs/notes-hy-memory.md](docs/notes-hy-memory.md) | **学习笔记：腾讯混元 Hy-Memory**（Apache-2.0，2067★，EMNLP 2026）——8 层记忆/三档模式/事实与经验双层/diff 链"装饰器而非检索器"；可借 4 条、不借 3 条、差异化只剩"可验证性" |
| [docs/plan-autonomy-v1.md](docs/plan-autonomy-v1.md) | **自动采集/自动学习升级方案**：三件事划界（采集可做、学习需人批、自动改自己不做）；注入回归、去重、限速、外部锚；L0–L3 |
| [docs/plan-hybrid-v4.md](docs/plan-hybrid-v4.md) | **融合方案 v4（现行）**：LLM 判语义、确定性算状态的分工依据（LLM-Modulo / 自我验证失效 / judge 偏差）；与 dsh-fish 的四层对接；哈希锚/消融报告/视角窗三件差异化；M0 闸门 |
| [docs/plan-sediment-v3.md](docs/plan-sediment-v3.md) | **实施方案 v3（怎么做）**：接口/哈希链规范/四个公式/三处钩子/Step 0–5 与五条验收；最短 3 周含两段观察期 |
| [docs/plan-persona-v2.md](docs/plan-persona-v2.md) | **方案 v2（现行）**：先做先行工作诚实对照（ARPM/Melissa/Project Sue/Pae/ITCMA/AutoPersonas/Sawyer），再给 4 维+哈希链+检索消融的工程方案与 M0–M3 |
| [docs/plan-sediment-layer-v1.md](docs/plan-sediment-layer-v1.md) | **原创方案：沉积层**（4 维偏置 + 哈希链只追加轨迹 + 检索消融判据）；含与 Pae/ITCMA/yogacara 的差异对照 |
| [docs/upgrade-plan-persona-phenomenology.md](docs/upgrade-plan-persona-phenomenology.md) | **人格：现象学偏置层**（含材料真伪甄别：ITCMA/Pae/AutoPersonas/yogacara 为真，Sawyer/ARPM/Melissa/Sue 查无记录）+ 单文件原型与影子期方案 |
| [docs/upgrade-plan-v4.md](docs/upgrade-plan-v4.md) | **升级计划 v4**：15 篇论文速览（多实例崩塌、ICL 外溢失准、多轮掉 39%、null model 骗过 86.5% 基准、思维链日志泄 PII）+ P0/P1/P2 路线 |
| [docs/research-reflection-and-gates.md](docs/research-reflection-and-gates.md) | **反思与闸门的防伪修正**：自评不可靠的实证（2607.28576 中 18/18 自检比较为负、Reflexion 静默退化为单链）、自偏好与 wireheading、金丝雀/质量门的「测不出即不放行」 |
| [docs/research-philosophy-engineering.md](docs/research-philosophy-engineering.md) | 哲学工程化项目逐项核实：GRACE / SCL / LeAP / ITEM / HADES / cognee，**含两个被证伪的引用** |
| [docs/topic-research.md](docs/topic-research.md) / [topic-research-oss.md](docs/topic-research-oss.md) | 为什么删掉自动聚类：论文证据 + 开源项目对比 |
| [docs/in-context-learning-research.md](docs/in-context-learning-research.md) | 「学习」在这个插件里到底指什么；四类记忆我们占哪几格 |
| [docs/upgrade-plan-v2.1.md](docs/upgrade-plan-v2.1.md) | 可信度治理的完整设计方案（六条机制 + 八阶段路线 + 验收标准） |
| [docs/evaluation-review-and-learning.md](docs/evaluation-review-and-learning.md) | 对外部评估备忘的逐条核实与反驳（含「哪三条说错了」） |
| [docs/checkpoint-2026-11-05.md](docs/checkpoint-2026-11-05.md) | **存档：2026-11-05**：完成事项、设计决策、还差什么、下次第一件事 |

**取证原则：查不到的写「未找到」，不补全。** 上面几份文档里明确标注了几处查不到的东西：

- 「veritas-tms」**这个项目不存在**（GitHub 搜索 0 结果）；
- HADES 的 `anchoredTo` 字段在其仓库 201 个文件里 **0 命中**；
- 中文「规则/指令文本」否定识别的论文**未找到**；
- 成熟的中文 NegEx + 作用域开源实现**未找到**。

---

## 参考与致谢

本项目的机制设计来自以下工作。**只借鉴思想，未复制任何代码**——所有实现均为重新编写。

> 源码注释里逐条标注了「哪段逻辑依据哪篇论文」。完整清单见 **[docs/references.md](docs/references.md)**，
> 按模块和 arXiv 编号索引（含 RRSI 升级批次补充引用）。

### 记忆与主题

| 项目 | 借了什么 |
|---|---|
| [LongMemory](https://github.com/CaviraOSS/LongMemory) | 双时态模型：`validFrom/validTo` 与 `recordedAt/supersededAt` 两条时间轴；半开区间判定；闭合区间不改变内容指纹与 id |
| [CAM: A Constructivist View of Agentic Memory](https://arxiv.org/abs/2510.05520)（NeurIPS 2025） | 借鉴同化/顺应概念。**实现已移除**：面向长文档阅读理解，不适合跨会话个人记忆（见 docs/topic-research.md） |
| [A-MEM: Agentic Memory](https://arxiv.org/abs/2502.12110)（NeurIPS 2025） | 卡片盒式动态链接：新笔记写入时分析历史笔记并建语义连接。本项目 `linkedBy` 记录「为什么连上它」即源于此 |
| [MemGPT / Letta](https://github.com/letta-ai/letta) | 记忆分层与分页（对照参考） |
| [GraphRAG](https://github.com/microsoft/graphrag) | 社区摘要参与检索。**已移除**：社区检索伤害细节型 QA |
| [RAPTOR](https://arxiv.org/abs/2401.18059) | 递归聚类 + 逐层摘要的树状检索。**已移除**：10² 条规模无需压缩 |
| [HippoRAG](https://arxiv.org/abs/2405.14831)（NeurIPS 2024） | PPR 在知识图上传播相关度。**已移除**：作者自认在基础事实记忆上不如标准 RAG |

### 准则与上下文工程

| 项目 | 借了什么 |
|---|---|
| [ACE: Agentic Context Engineering](https://arxiv.org/abs/2510.04618)（ICLR 2026） | **一条式条目 + 双向计数**（`[ctxt-00001] helpful=2 harmful=0 :: …`）；**LLM 只产 ADD 候选，合并/去重/淘汰交给确定性代码**——这是增量比整篇重写高 13.4 个点的根因 |
| [Dynamic Cheatsheet](https://arxiv.org/abs/2504.07952)（EACL 2026） | 分节 + 使用计数、长度预算写进提示词；**DC-∅ 对照**说明「换成任何项目都成立」的套话增益为零，据此加了私有性校验 |
| [MemoryBank](https://arxiv.org/abs/2305.10250)（AAAI 2024） | 遗忘曲线 + 「被召回即增大强度」。**公式已改**：从指数换成幂律（指数在 90 天只剩 0.0001） |
| [Mem0](https://arxiv.org/abs/2504.19413) | ADD / UPDATE / DELETE / NOOP 四分类；token −73%、延迟 −92% 的数据支撑「蒸馏优于堆上下文」 |

### 反思与信念修正

| 项目 | 借了什么 |
|---|---|
| [Hegelion](https://github.com/Hmbown/Hegelion) | 三段式 Prompt 编排：THESIS → ANTITHESIS（`CONTRADICTION:` / `EVIDENCE:` 成对）→ SYNTHESIS |
| [Self-Refine](https://github.com/madaan/self-refine) / [Reflexion](https://github.com/noahshinn/reflexion) | 生成→自评→重写；反思写回记忆供下次使用 |
| [Generative Agents](https://arxiv.org/abs/2304.03442) | 「记忆 → 反思 → 回写记忆」闭环；近期性/重要性/相关性三因子检索 |
| [memoripy](https://github.com/caspianmoon/memoripy)（★693） | **准入管线**：噪声过滤、敏感数据隔离、指令注入拦截、权威冲突判定；「不可变版本 + 完整历史」 |
| [Graphiti](https://github.com/getzep/graphiti)（★32k） | 时序边建模（事实随时间为真/失效） |
| [Kumiho](https://arxiv.org/abs/2603.17244) | **typed dependency edges** 的理论依据；AGM 信念修正与图原生记忆的对应 |
| [Doyle, *A Truth Maintenance System*](https://dspace.mit.edu/handle/1721.1/6197)（AI 1979） | **撤回信念不是删一行**：信念携带 justification，撤回沿依赖网络传播。本项目准则的 `evidence` 状态（intact/weakened/orphaned）就是它 |
| [W3C PROV-O](https://www.w3.org/TR/prov-o/) / [AGM](https://doi.org/10.2307/2274239) | `prov:wasDerivedFrom` 作为一等推导边；expansion / revision / contraction 三分与确信度排序 |

### 经验学习与准入

| 项目 | 借了什么 |
|---|---|
| [LeAP](https://zenodo.org/records/21029662) | **四层认识类型**（observation → claim → fact → belief）+ 写权限分离：agent 不能自封为 fact |
| [SCL](https://arxiv.org/abs/2510.05107) | **propose vs verified state** 分离：模型只提候选，外部记忆存已验证状态 |
| [ExpeL](https://arxiv.org/abs/2308.10144)（AAAI 2024） | 从经验对比提取「洞察」并带计数 → 本项目的准则本与 `helpful/harmful` |
| [Voyager](https://arxiv.org/abs/2305.16291) | 技能必须验证才能入库；本项目「候选 → 人工确认 → active」同构 |
| [ReasoningBank](https://arxiv.org/abs/2509.25140)（ICLR 2026） | k=1 检索就够；判官仅 72.7% 准确但 70–90% 噪声下不敏感 → 降级门槛设为「样本 ≥5 且好评率 <0.3」 |
| [forge_dc](https://openreview.net/forum?id=7XhMLOsQoA)（NeurIPS 2026 PALM） | **带触发点的祈使规则合规 95%，描述性文本 55%，token 少约 10 倍**——本项目每条准则带 `when` 的直接依据 |
| [MemPrompt](https://arxiv.org/abs/2201.06009) | 让模型先输出「它对用户意图的理解」，用户纠正理解而不是纠正答案 |

### 场合判定（0.12.0）

| 来源 | 借了什么 |
|---|---|
| [Rasa — KeywordIntentClassifier](https://github.com/RasaHQ/rasa/blob/main/docs/docs/components.mdx) | 第 0 层：关键词**精确子串匹配**、命中即给 `confidence 1.0`、**不进打分**——明确的和模糊的混在一起算必然互相污染 |
| [Rasa — FallbackClassifier 源码](https://github.com/RasaHQ/rasa/blob/main/rasa/nlu/classifiers/fallback_classifier.py) | **双阈值**：除了 `threshold`（最高分不够），还有 `ambiguity_threshold`（top-2 分差太小 → 分不清）。单阈值抓不到「两个候选都很像」 |
| [Rasa — Fallback and Human Handoff](https://legacy-docs-oss.rasa.com/docs/rasa/fallback-handoff/) | 「置信度低就走兜底而不是硬猜」的总体思路 |
| [Chat Discrimination for Intelligent Conversational Agents](https://aclanthology.org/W18-3004/)（ACL RepL4NLP 2018） | 任务定义：判定一句话是 task-oriented 还是 chit-chat。**该走训练路线，我们没有标注数据，故不采用其模型** |
| [A Few-shot Approach to Task-oriented Dialogue Enhanced with Chitchat](https://aclanthology.org/2024.sigdial-1.50/)（SIGDIAL 2024） | 两者混合对话的处理（对照参考） |
| [大多数 Agent 路由器跳过的意图分类层](https://tianpan.co/zh/blog/2026/04/16/intent-classification-agent-routers) | 生产上的**级联**做法：关键词（亚毫秒）→ 嵌入路由 → 小模型 → LLM 兜底；以及 `>0.8 / 0.5–0.8 / <0.5` 的置信度分档 |

### 工单阶段机（0.12.0）

| 项目 | 借了什么 |
|---|---|
| [dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype) | **Ticket 状态机**（阶段由「在等什么」决定，而不是「做没做」）与「人不需要动就不占空间」的取舍；本项目把它的 External Ticket 概念落到本地待办上 |
| [dsh-context](https://github.com/bowenliang123/dsh-context) | **UI 结构参考**：`main` 放面板主体（keyed）、`sidebar.panellist` 只放图标——我们最初把整块面板塞进 panellist，结果盖住了工作区列表，正是照它的分层才修对 |

### 检索与相似度

| 来源 | 借了什么 |
|---|---|
| [BM25 — Robertson & Zaragoza (2009)](https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf) | `bm25Score()` 的全部公式：IDF 非负、TF 饱和（k1）、长度归一（b）。参数在本项目 212 个真实章节上网格搜索定为 **k1=1.2 / b=0.5** |
| [Lucene LUCENE-6789](https://issues.apache.org/jira/browse/LUCENE-6789) / [Xapian BM25](https://xapian.org/docs/bm25.html) | TF-IDF → BM25 是工业界已验证的升级；短文档语料 b 取低（b=0.5 与此一致） |
| [Lucene CJKBigramFilter](https://lucene.apache.org/core/9_0_0/analysis/common/org/apache/lucene/analysis/cjk/CJKBigramFilter.html) | 中文按二元组切分；本项目 `tokenize()` 的 bigram + 虚词过滤源于此 |
| LCS（最长公共子序列） | 中文改写只换个别字，bigram 余弦抓不住（「发版前要跑测试」vs「发布版本之前要先跑测试」：余弦 0.107，LCS 0.600） |

### 否定识别与遗忘曲线

| 来源 | 借了什么 |
|---|---|
| [NegEx — Chapman et al. 2001](https://doi.org/10.1006/jbin.2001.1029) | **否定触发词 + 作用域 + 终止规则**；伪否定必须最长匹配后整段跳过 |
| [ConText — Harkema et al. 2009](https://pmc.ncbi.nlm.nih.gov/articles/PMC2757457/) | 时间性/假设性/经验者三维；本项目冲突判定用「时间不同是取代、条件不同是例外」 |
| [Wixted & Ebbesen 1991](https://doi.org/10.1111/j.1467-9280.1991.tb00175.x) / [Rubin & Wenzel 1996](https://doi.org/10.1037/0033-295X.103.4.734) | 幂函数比指数拟合更好；210 个数据集元分析 |
| [FSRS](https://github.com/open-spaced-repetition/fsrs4anki) | `R=(1+19/81·t/S)^(−0.5)`，t=S 时 R=0.9；本项目照此实现并加 0.2 下界 |

### 评审基准与评测方法

| 来源 | 借了什么 |
|---|---|
| [PATH-Bench](https://arxiv.org/abs/2608.01149)（2026） | **FGT（遗忘）指标**；「加了记忆反而变差」（负 FGT）的实测证据。SEU 准入三档来自它的 preserve/abstract/ignore |
| [Oblivion](https://arxiv.org/abs/2604.00131) / [Lifelong Learning Roadmap](https://arxiv.org/abs/2501.07278) | 衰减驱动激活、规则类记忆永不删除；记忆四分与稳定性-可塑性两难 |
| [Is In-Context Learning Learning?](https://arxiv.org/abs/2409.15790) / [LLM 不能自我纠错推理](https://arxiv.org/abs/2310.01798) | 「反馈必须来自外部结果」的理论依据 |
| [lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness) / [SWE-bench](https://github.com/princeton-nlp/SWE-bench) / [Inspect AI](https://github.com/UKGovernmentBEIS/inspect_ai) / [promptfoo](https://github.com/promptfoo/promptfoo) | 数据集+prompt+指标绑定；容器化复现与缓存键；Task/Solver/Scorer 分层；声明式用例 + 断言 + 基线对比 |

### 自演化与个人化（RRSI 升级，0.17.0）

| 来源 | 借了什么 |
|---|---|
| [RRSI: Regularized Recursive Self-Improvement of Agent Harnesses](https://arxiv.org/abs/2609.24972v3) / [google-research/rrsi](https://github.com/google-research/rrsi)（Apache-2.0） | 受限 RRSI 的机制方向：反馈驱动候选、留出评估与噪声下限 δ、成本/频率/隐私门、anytime-valid 监控与回滚边界。**只借机制，未复制代码**；本插件是 TypeScript 零依赖本地实现，**论文结果不是本插件收益证据**，本机真实校准仍未通过（`insufficient`） |
| [LongMemEval](https://arxiv.org/abs/2410.10813)（ICLR 2025） | 五维个人化评估维度（信息抽取 / 多会话推理 / 时序推理 / 知识更新 / 拒答）作本地夹具设计参考；官方 GPT-4o judge benchmark 不进门控 |
| [Hyperband](https://arxiv.org/abs/1603.06560)（JMLR） | 多保真评估调度方向（L0/L1/L2 回退）；不是候选接受或回滚收益的证明 |
| [OpenFeature](https://openfeature.dev/) | 开关状态/评估上下文规范参考（S15 B 开关只读展示与严格布尔校验）；非运行时依赖 |
| [HAI Guidelines](https://doi.org/10.1145/3290605.3300233)（CHI 2019） | 界面可忽略/可纠正/后果可见的方向（回滚按钮、账本与原因可见）；非后端校准证据 |

### 特别说明

- **作者是 AI**：本项目由 **DeepSeek V4.1-Flash（1017）** 在「许愿式编程」模式下逐轮完成主体；
  **S0–S15 受限 RRSI 升级**（自演化后端、升级页、学习候选页修复）由 **DeepSeek V4.1-Flash（1214）** 完成——
  设计、编码、测试、调研、修 bug、写文档、发版全是模型干的；人只提需求。
  （详见文首那段说明。）
- 所有参考项目仅用于理解机制；代码、测试与文档均为原创实现，未包含上述项目的源码片段。
- 若你是上述项目的作者并认为某处借鉴过度，请开 issue，我会调整或移除。

---

## License

MIT

---

## English

> **Written by an AI.** Everything in this repository — design, code, tests, research, docs and release
> steps — was produced by **DeepSeek V4.1-Flash (1017)** in a "wishful programming" loop, one turn at a
> time; the **S0–S15 constrained-RRSI upgrade** (self-evolution loop, Upgrade page, Learning Candidates
> fix) was done by **DeepSeek V4.1-Flash (1214)**. The human's only job was to state the wish and to
> call out any claim that did not hold up. "We" below means that collaboration, not someone typing at a
> keyboard.

`dsh-cognition-engine` is a DeepSeek Harness plugin with **zero runtime dependencies and no external
database** — everything is plain JSON/JSONL on local disk. Its v0.17.0 headline is one loop, not two
separate features: **bitemporal memory × constrained RRSI self-evolution**.

- 🧠 **Bitemporal memory** — keeps "true now" apart from "was true then"; four recall modes (current
  truth / true at a time / what it knew then / associative). Superseded facts stay traceable, not erased.
  This is the trusted history/feedback source for self-evolution.
- ♻️ **Constrained RRSI self-evolution** — starts from feedback/failure signals in the bitemporal history,
  builds candidates (playbook, skill, path rule, stance rule, small persona diff), runs local holdout
  replay / calibration / gate, records ledger and snapshots, and rolls back automatically on negative
  monitor signals. No reliable historical evidence → no change; every change and rollback is auditable.
  Source-level evolution only proposes `ready_for_review` patches (no auto-merge/release), and the
  statistical gate stays `insufficient` until real-data calibration passes — no benefit claims.

The remaining four are the supporting layers:

- 📌 **Playbook** — memories distilled into one page of rules **injected before every turn**, with
  `helpful/harmful` counts and expiry dates. The agent does not have to remember to look it up.
- 🗂 **Source library** — an append-only ledger with a sha256 hash chain; every conclusion can be traced
  back to the original passage.
- 🛠 **Skill library** — multi-step procedures distilled from successful traces; supports `SKILL.md`
  import, `skills.sh` search, and **dual-encoding matching** (surface keywords + step structure).
- 🗣 **Persona and stance** — a light persona plus goal / preference / prohibition criteria; on conflict
  it states the disagreement first instead of quietly picking one side.

### Scale

| Item | Count |
|---|---|
| TypeScript modules | **152** (150 runtime + test/eval; no runtime deps, no database) |
| HTTP routes | **194** |
| Panel pages | **10 groups / 14 pages** (single entry, master–detail) |
| Built-in tools | **11** (memory / recall / reflection / skills / clarification …) |
| Papers and projects cited | see [docs/references.md](docs/references.md) (includes the RRSI upgrade batch) |

### Architecture in one diagram

```
user input
  │
  ├─ user_text · session_watch · register · correction · ambiguity · assumptions · notlearn
  ↓
【assemble context】index.ts:renderInjectedContext()   ← the plugin's only "brain"
  ├─ memory:  memory · retrieval · recall_guidance · context_note · segment
  ├─ rules:   playbook · distill · events
  ├─ persona: persona · persona_drift · bias_audit · style · voice · voice_source
  ├─ stance:  stance · boundary
  ├─ knowledge: topics · entity×3 · wiki×2 · episode_recall · skill · skill_index
  │             event_memory · sediment×2 · conflict · contrast · verbatim · gaps
  └─ budget:  round_budget · budget · effort   ← decides how much goes in
  ↓
model output
  ↓
【tool execution】tools · tool_when · tool_risk · tool_signals · auto-archive of fetched sources
  ↓
【turn end】injection_log · usage · audit · success_trace · episode · repeat_pattern
             reflection · learning · candidate · admission · bandit · cpe · eval
  ↓
【offline】dreaming · distill · skill · wiki_incremental · purge · backup
```

Full per-module map (152 modules across 8 layers, each with the paper it rests on) is in the
[架构](#架构) section — Chinese, but the tables are mostly identifiers and arXiv numbers.

### Why this exists

A conventional agent memory is a retrieval pipe: chunk → embed → take the nearest. It cannot answer
five things:

1. **True now vs. used to be true** — you said "use Python", later "use TypeScript"; both are stored,
   it has no idea which one wins.
2. **Where new information attaches** — is the 20th preference the same topic as the 3rd, or a new cluster?
3. **What its stance is** — after being corrected repeatedly it answers in the exact same tone.
4. **How a decision was reached** — conclusions only, no reasoning trail.
5. **Experience does not accumulate** — figured out this session, starts from zero next session.

The first four are answered by **bitemporal memory + topics + a reflection engine**; the fifth by the
**playbook**; all of them are auditable because every write goes through the append-only ledger.

### Install

```sh
dsh plugin --profile desktop add dsh-cognition-engine
```

Requires DeepSeek Harness, Node.js ≥ 22, Git. Published on npm as
[`dsh-cognition-engine`](https://www.npmjs.com/package/dsh-cognition-engine). Restart once; the sidebar
gains a single "认知引擎" (cognition engine) entry.

### Honest limits

- **Skills store natural-language steps, not executable code.** Voyager's skill library is runnable JS;
  ours can only be injected as instructions. There is no "execution error" signal to learn from.
- **Retrieval is lexical, not vector.** It cannot recall paraphrases, and it is a linear scan with no
  inverted index — it degrades past a few thousand blocks.
- **Learning is off by default.** `reflection`, `learning`, `autolearn`, `proactive` and `dreaming` are
  opt-in; the plugin does not silently change its own behaviour.
- **External skills are never auto-trusted.** Anything imported lands in `pending` and needs a human
  review pass.
- **Zero external database is a hard constraint**, not an optimisation — it is why everything is JSON.

### License

MIT.

## 升级后端与 S15 前端模块（2026-12-29，S1–S15 已实现）

按 `docs/plan-engineering-upgrade.md`（v0.20）实现的后端与自动链路。除 `rsiSourceEvolveEnabled`（B 外部运行器开关，默认 `false`，唯一新增默认关开关）和既有反思挡位外，不引入默认 off/只读/shadow 的惰性模块：`auto` 由确定性门控按数据/需求/能力/凭据/预算自动决定本次是否生效，无数据或证据不足只让**本次**不生效并写原因，模块继续自动采集。

- 三态开关：`src/feature_mode.ts`（新字段 `featureModes` > 旧布尔 > auto）；注入类 `contextNotesEnabled`/`skillsEnabled`/`episodesInject` 与 `episodesEnabled`/`wikiIncremental`/`autoReflect`/`sedimentEnabled` 缺省 auto，显式旧值保留。门控不额外调 LLM。
- 账本与快照：`src/rsi_ledger.ts`（`cognition-rsi-ledger.jsonl`；`cognition-rsi-snapshots/` 内容寻址 blobs + manifest sha256，支持写前快照与 fail-closed 校验）。
- 信号与画像：`src/rsi_profile.ts`（`cognition-rsi-events.jsonl` / `cognition-rsi-profile.json`；只存归一化信号/哈希/引用，不存原文）。
- 评估与校准：`src/rsi_measure.ts`（`cognition-rsi-evals.jsonl` / `cognition-rsi-calibration.jsonl`；δ_i 估计、保守 anytime-valid 区间、L0/L1/L2 多保真自动调度与回退、在线监控回滚信号、自动本地校准）。
- 门控：`src/rsi_gate.ts`（逐 artifact 确定性校验 + 可选独立 critic + profile/δ_i/成本/频率门；结果写 ledger）。
- 注入门控与账本：`src/auto_gate.ts` + 扩展 `src/injection_log.ts`/`render_injected_context.ts`/`commit_injected_step.ts`（`blocks/budget/dropped` 可复算；`cognition-injection.jsonl` 只在 commit 成功后从冻结快照派生写入，轮询不写盘，同 turn 幂等）。
- 路径规则：`src/path_rules.ts`（只采结构化 `path`/`file_path`；cwd 解析、scope 隔离、归一化相对路径/哈希；重复证据候选走 `rsi_gate`；首触下一轮渲染生效）。
- 立场护栏：`src/stance_guard.ts` + `stance.ts` 可选 `enforcement`/`match`（旧规则缺省 audit；`deny>ask>audit`；`ask` 缺审批宿主转 deny；审计脱敏）；`index.ts` 唯一 `tools/pre-execute` 入口顺序为 路径采集 → playbook 检查 → stance。
- 演化与队列：`src/rsi_evolve.ts`（已判定反馈累积→pre-gate 候选→门控→apply；AutoScheduler 自动技能改走候选；`cognition-source-tasks.jsonl` 队列 + `cognition-source-attempts.jsonl` 归一化失败尝试；队列生成不依赖 B 开关）。
- 人格自动入口：`src/rsi_persona.ts`（只 persona 小 diff；human 字节不变；锁定短语/边界删改硬拒；乐观并发 revision/parentHash；原子写+快照+账本；history.by='auto'；自动回滚 persona-only）。
- 修剪：`src/rsi_pruner.ts`（只归档显式 auto 来源的 playbook/skill/context_note/path_rule；软归档可恢复；冷却/单写锁/快照；`SkillStore.archive/revive`、`ContextNote` 逐条归档扩展）。
- 外部运行器：`scripts/source-evolve/run.mjs --tick|--watch`、`install-scheduler.mjs`/`uninstall-scheduler.mjs`（每用户计划任务；tick 先读 `cognition-settings.json` 的 `rsiSourceEvolveEnabled`，false 立即退出不读队列/不调模型/不建候选目录；true 自动 claim → 隔离 git worktree → 基线/回归 → 候选包；只有 ready_for_review 写 `cognition-source-evolve-latest.json` 通知 sink）。
- **S15 前端观察/控制层**（2026-12-29）：`client.js` 在「观察」组新增 **升级** 页（10 组 / 14 页），只读汇总 A 自动状态与最近决策/回滚信号、本地校准、每用户 S_i 维度（无总分、无手填权重）、最近账本（不返回 diff）与仅对已接受自动产物显示的纠正式回滚、B 开关（默认 false + 警告；只写 settings 与审计，不启动 runner/不建计划任务/不调模型）、候选包摘要/S12 队列/失败报告；反思挡位保持设置页原样。新增路由（POST + JSON body，默认鉴权）：`POST /cognition-engine/upgrade/overview`、`POST /cognition-engine/upgrade/rollback`、`POST /cognition-engine/upgrade/source-evolve/toggle`。既有 **学习候选** 页改为拉全量 `/learn/list`（含 stats），顶部显示 总数/待审/已采用/已丢弃/事实/准则 与 全部/待审/已采用/已丢弃 筛选；`pending=0` 且 `total>0` 默认看历史/已采用，筛选为空时回退显示最近历史，只有 `total=0` 才显示空态；待审行「采用/拒绝」走 POST JSON body。`client.js` 的 `postAction` 显式改为 query→JSON body（`postJson`/`readJsonResponse` 统一错误处理，401 不显示成空成功）。

### 已知限制（如实）

- **S14B 真实数据校准尚未完成**：2026-12-29 本机已产生 `cognition-rsi-*` 真实运行文件，但启动自动校准记录为 `sampleCount=0 / calibrated=false`（`insufficient`：本地真实 holdout 样本不足，需 ≥10）；用此前真实注入反馈在临时目录做的离线回放得到 44 条 holdout、ΔS≈0.045、δ≈0.979、区间含 0 → 仍未校准。δ_i/阈值保持未校准默认（如 `z=2.0` 为 RRSI 默认工程取值，不是本地已校准阈值），不宣称收益，不阻断模块自动运行。
- **S15 前端已随 0.17.0 发布**：`client.js` 升级页/学习候选页修复已落仓库、过测试并随 0.17.0 部署到 profile；需重启 DSH 应用后加载新版。B 开关仍由 `cognition-settings.json` 的 `rsiSourceEvolveEnabled` 驱动（默认 false），外部运行器每 tick 读取；页面开关只写设置与审计，不启动 runner。
- **运行器依赖宿主配置**：`dsh headless` 的权限预设/审批策略按本机 0.4.0-rc.1 CLI 帮助与契约实现；若审批无法自动完成或 headless profile/模型不可用，任务标 failed 并写报告，不挂起。计划任务需在安装/升级阶段运行 `install-scheduler.mjs` 注册并校验，注册失败明确报错（不假装启用）。
- **不宣称代码质量/收益提升**：S1–S15 只保证确定性自动链路、安全边界与受限自演化闭环结构；S14A 夹具/单测覆盖，真实数据校准未通过前不写“已提升”。
- **已补自动闭环**：技能候选可经真实成功轨迹的时间留出回放（代理指标：成功轨迹覆盖率，只写聚合分数/哈希、不含原文）写 `EvalRecord` → 自动校准 δ_i → 门控；真实留出样本不足时仍按 `insufficient` 继续自动采集，不伪造通过。anytime-valid 回滚信号已能对已接受的自动产物执行真实反向操作（playbook retire/revive、skill/path_rule archive/revive、stance 停用、persona-only 快照回滚）并写 `rolled_back` 账本。
  - 补充（全部后端项）：已为 playbook（注入反馈时间留出）、path_rule（路径纠正观察时间留出）、stance_rule（脱敏工具命中观察时间留出）、skill（成功轨迹时间留出）提供确定性本地回放代理评估器并写 EvalRecord/自动校准；persona 显式纠正按契约立即覆盖（硬门/human/并发校验仍执行），回滚前校验 afterHash（用户手改则记冲突不覆盖）。
