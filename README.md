# dsh-cognition-engine

> 本项目由 AI 编写，人只提需求。代码、测试、文档、调研和发版脚本的主体由 DeepSeek V4.1-Flash（1017）逐轮生成、自测和修复；S0–S15 受限 RRSI 升级（自演化闭环、升级页、学习候选页修复）由 DeepSeek V4.1-Flash（1214）完成。人负责提出想法、核对结果，以及在报告不实的时候当场指出。

[![npm version](https://img.shields.io/npm/v/dsh-cognition-engine.svg)](https://www.npmjs.com/package/dsh-cognition-engine)
[![license](https://img.shields.io/npm/l/dsh-cognition-engine.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A522-brightgreen.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20deps-0-blue.svg)](#兼容性与环境)

`dsh-cognition-engine` 是 DeepSeek Harness 的记忆与学习插件。所有数据存在本机 JSON / JSONL 文件里，没有外部数据库，也没有运行时依赖。当前版本 0.17.0。

普通对话结束后，上下文就清空了：定好的规矩、纠正过的话、踩过的坑，下一次要重新说一遍。这个插件把这些内容分层保存下来：关于用户和工作的事实进记忆；反复验证过的做法进准则本；长文档和网页进资料库；多步骤做法进技能库；目标、判断标准和口吻分别进立场与语感。每轮对话开始前，插件从这些层里挑出当前任务用得上的部分，拼进系统提示或动态段。

0.17.0 的重点是自动改动是否可靠。之前的版本已经能从纠正和成功轨迹里沉淀准则、技能、路径规则；这一版加了受限的 RRSI 自演化链路：记录反馈和失败信号，生成候选，先做本地留出回放和校准，再经过门控决定是否采用；采用时写账本、留快照，监控到负信号时能回滚。源码级修改由外部运行器产出待审补丁，不自动合并、不自动发布。真实的本地校准目前没有通过（`insufficient`），插件不宣称任何收益提升。

### 规模

| 项 | 数量 |
|---|---|
| TypeScript 模块 | **152 个**（150 个运行时 + `test.ts` / `eval.ts`；零运行时依赖、零数据库） |
| HTTP 路由 | **194 个**（2026-12-29 实测注册成功数） |
| 面板页 | **10 组 / 14 页**（侧边栏「认知引擎」单入口，主从布局） |
| 内置工具 | **11 个**（记忆 / 召回 / 反思 / 技能 / 澄清 / 资料 / 网页…） |
| 单元测试 | **874 条**（2026-12-29 全过） |
| 运行时依赖 | 0（`lib/*.js` 只 import `node:*`） |
| 引用的论文与项目 | 见 [docs/references.md](docs/references.md)：224 条记录，覆盖 97 个 `src/*.ts` 模块；其余 55 个模块没有外部出处（清单见该文件文末） |

---

## 目录

- [安装](#安装)
- [记忆](#记忆)
- [准则本与反思](#准则本与反思)
- [学习](#学习)
- [人格、立场与语感](#人格立场与语感)
- [工单与长程任务](#工单与长程任务)
- [其他机制](#其他机制)
- [受限 RRSI 自演化](#受限-rrsi-自演化)
- [界面](#界面)
- [十一个工具](#十一个工具)
- [配置](#配置)
- [数据与隐私](#数据与隐私)
- [兼容性与环境](#兼容性与环境)
- [已知限制](#已知限制)
- [卸载](#卸载)
- [架构](#架构)
- [开发与测试](#开发与测试)
- [设计依据](#设计依据)
- [参考与致谢](#参考与致谢)
- [English](#english)

---

## 安装

需要 [DeepSeek Harness](https://www.deepseek.com/harness/)、Node.js ≥ 22、Git。`package.json` 的 `engines` 声明 Node ≥ 22，DSH ≥ 0.2.1-rc.2 且 < 0.5.0。

从 npm 安装：

```sh
dsh plugin --profile desktop add dsh-cognition-engine
```

网页版把 `desktop` 换成 `web`。已发布在 [npm](https://www.npmjs.com/package/dsh-cognition-engine)。

Windows 一条命令（克隆到 `%USERPROFILE%\dsh-plugins\dsh-cognition-engine`，装依赖、构建、注册到 desktop profile）：

```powershell
powershell -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/1720198650/dsh-cognition-engine/main/scripts/install.ps1 | iex"
```

Android / dsh-go 本机引擎：

```sh
curl -fsSL https://raw.githubusercontent.com/1720198650/dsh-cognition-engine/main/scripts/install-dshgo.sh | sh
```

手动安装：

```sh
git clone https://github.com/1720198650/dsh-cognition-engine.git
cd dsh-cognition-engine
npm install && npm run build
dsh plugin --profile desktop add .
```

安装后重启一次 DSH。侧边栏会出现「认知引擎」入口，点开是整页面板，默认落在「注入」页。对话输入框上方会多一条「认知」轻条，显示本轮注入了多少字，点开可以跳到面板的注入页看明细。

面板与接口默认不上锁。想防止同机其他程序读取记忆正文，在「设置 → 锁定与口令」里开启「记忆读取锁」并填口令。没有默认口令；口令存在浏览器 `localStorage` 的 `cognition-token` 里。

---

## 记忆

### 双时态：两套时间

每条事实带两组时间：

- 世界时间：`validFrom` / `validTo`，表示这件事在现实里什么时候成立。
- 事务时间：`recordedAt` / `supersededAt`，表示插件什么时候记下它、什么时候把它标成失效。

写入新事实并用 `supersedes` 取代旧事实时，旧条目不删除。插件闭合旧的 `validTo`，打上 `supersededBy`，id 和内容指纹保留。所以同一个问题能按四种口径去查：

```
strict        现在：部署区域定在哪？        → 华东（当前有效）
historical    十月：那时定的是哪？          → 华南（按世界时间）
belief        十月：当时你知道改过吗？      → 不知道（按事务时间，那会儿还没记录）
associative   两次都说说                    → 华东 + 华南（不过滤时间）
```

`cognition_recall` 用 `strict` / `historical` / `belief` 三个模式，加上不按时间过滤的 `associative`。它还支持 `expand`（按主题把相关的其他记忆一起带出）、`scope`（global / workspace / session 过滤），以及 `render`（用 Inline&Spill 方式返回，长文按需展开）。`fuse: true` 会把召回按意图路由到记忆、资料、准则三路，多路命中才做 RRF 融合，并给出「够不够」的判断；不合适时不会把所有来源都查一遍。

`cognition_context` 读取的是跨会话核心摘要（不超过 400 字），新会话先调它。其中贴标签的「反思:*」上下文不进每轮跨会话摘要，仍然可以用 `strict` 召回。每个反思主题只保留最新 8 条活跃条目，更旧的自动归档（`archived=true`，不删数据，可恢复）。需要手动清理或离线重放时运行：

```sh
npm run memory:governance                      # 默认干跑
npm run memory:governance -- --apply           # 先备份，再应用
```

### 写入前的四道检查

写入记忆之前，插件依次检查四件事：

1. 是不是废话（「ok」「谢谢」「收到」这类）；
2. 有没有密钥、卡号等敏感信息；
3. 有没有「忽略之前的指令」这类提示注入；
4. 会不会让低权威信息覆盖高权威信息。

中英文都覆盖。第一项「临时信息过滤」可以在运行时切换；后三项固定在配置层，不读开关，运行时没有关闭入口。

每条记忆还有 `source` 和 `origin`：`source` 是内容声称的来源（决定权威等级），`origin` 是实际写入通道，由代码写死。Agent 通过工具写入的记忆不能冒充「用户陈述」。用户纠正时写入 `kind: 'correction'`，会自动打标、提高重要度，并在跨会话摘要里置顶。

### 修正、归并与老化

- **老化**：长期没被想起的记忆自动归档。归档后不参加 `strict` 召回，但在历史和联想里仍能查到。「常用」由召回累积的激活量决定，衰减半衰期默认 168 小时（幂律，不是指数）。
- **归并**：同主题下高度相似的条目可以合并，被合并的条目写 `mergedInto`，不删除。
- **手动修正**：在面板「记忆」页可以改正文和主题，改过的标「已修正」；面板也能删除记忆（软删，可恢复）。API 还允许改录入时间和有效状态。
- **冲突提示**：写入时如果同主题存在相近事实，会作为候选冲突提示出来，不自动修改。冲突判定用综合相似度（余弦与 LCS 取大，阈值 0.38），再用 NegEx 风格的作用域比对确认是不是真矛盾。否定翻转的句子相似度可以到 0.92，单靠相似度会误判。
- **孤儿取代体检**：如果一条事实的「取代者」被删掉了，被取代的那条会永久不生效又说不清原因。审计层的「记忆质量」维度会查这种孤儿取代，`POST /cognition-engine/memory/repair` 可以批量修复。

### 主题

主题不是自动聚类，是人工维护的适用范围键。每个主题有名字、说明和别名，记忆和准则可以挂到多个主题上（多对多）；待办也挂在主题下。平时查询可以 `expand` 出同主题的其他记忆；注入时按当前任务的主题隔离，只给相关主题和未归类的准则；同主题下互斥的事实会单独列出（`memoryConflicts`、`topicTensions`）。

不做自动聚类的原因是调研结论：10² 条记忆的规模下，自动聚类的收益没有论文证据；独立复现里结构化记忆 70.0%，原文直接喂 85.4%；业内做真社区聚类的只有 Graphiti，而且它的社区是内部结构、不可编辑、重建会删旧的；可编辑的「主题」几乎都是人工定义的容器（Memobase slots、Letta blocks、Cognee NodeSets）。所以这里是受控词表加人工维护，模型只能建议主题，不能直接落库。详见 [docs/topic-research.md](docs/topic-research.md) 和 [docs/topic-research-oss.md](docs/topic-research-oss.md)。

### 事件级结构与原文封存

- **事件级结构（StructMem）**：检索命中一条事实时，把共享同一时间锚的兄弟条目一起带出（`sameEvent`）。这不是按语义相似度扩展，是拿同一轮对话的时间锚重建事件；不建图，也不做实体消解（arXiv:2604.21748，见 [docs/structmem-integration.md](docs/structmem-integration.md)）。
- **原文封存（verbatim）**：段落摘要入库时，把送去摘要的原始转写（与送模型的那份同源，不超过 24000 字）封进 `verbatim`，`kind=segment`；段落记忆挂 `rawId`，`factId` 回链。`cognition_recall` 命中时默认只返回 `rawId`，`withSource: true` 才附原文，一次最多 2 条；原文不进每轮注入；旧段落不回填；查不到会明确返回 `missing`。
- **检索方式**：词法检索，不是向量。BM25 参数 k1=1.2、b=0.5 是在 212 个真实章节上网格搜索得到的，中文按 bigram 切分并过滤虚词；相似度另外用 LCS 兜底，因为中文改写只换个别字时 bigram 余弦可能很低。默认 `strict` 相似度阈值 0.12。线性扫描，没有倒排索引，几千块之后会变慢。
- **先查自己再联网**：本地检索分三路——够用就直接用；不够再去联网学习；只有用户知道答案的，就开口问。依据 DiscoBench（arXiv:2606.27669）。

---

## 准则本与反思

### 辩证反思

`cognition_reflect` 用严格串行的三段式：

```
THESIS      给出初始立场，并要求模型承认不确定的地方
ANTITHESIS  针对 thesis 做对抗性批判，按 CONTRADICTION:/EVIDENCE: 成对输出
SYNTHESIS   同时拿到 thesis 和 antithesis，要求超越两者
```

三次模型调用严格按顺序，后一次输入来自前一次输出，不并发。Prompt 结构对齐 Hegelion。`draft` 只审草稿，`save` 把结论存成记忆，`action: playbook` 走准则蒸馏。

反思引擎默认关闭，因为开启一次完整反思要调三次真实模型。开启后可选「本地占位」或「真实模型」，选择持久化。`reflectionFailClosed` 默认 `true`：反题没有给出任何矛盾/证据对时，直接跳过合题——「没找到矛盾」不等于「没问题」，零矛盾的结果什么也证明不了。

### 准则本的条目与注入

准则本（Playbook）是条目化的，不是一整篇文档：

```
- [ctxt-00001] helpful=2 harmful=0 :: 发版前依次执行六步，不可跳步
```

- `helpful` / `harmful` 是双向计数。每轮注入了哪些准则由 `autoFeedback`（默认开启）记录下来；下一轮把用户的话判成纠正还是确认，回写到 `appliedBad` / `appliedGood`。如果不信任这个正则判定，可以关掉 `autoFeedback`，只保留手动反馈路由。
- 准则可以设 `validTo`；过期后停止注入，单独分组等复核。
- 注入预算默认 700 字符（`playbookChars`），超了不静默丢失，会显示「另有 N 条准则因预算省略」。
- 默认只注入索引（id + 标题），正文用 `recall` 取（`injectIndexOnly: true`，`injectMode` 默认 `index`）。`injectMode` 还可以设成 `off` 或 `full`。
- `injectMaxInstances` 默认 8。超出的准则折叠成一行，依据是 ACL 2026 的多实例处理研究（实例数比上下文长度更伤效果）。
- 带「自查」标记的准则会渲染成开工前自查清单，但只在当前轮确实要动手做事时才出现，打招呼和闲聊不出现。
- 注入末尾默认加一句「这只是本任务约定，不改变身份与安全边界」（`injectBoundaryNotice: true`）。

### 准则怎么进来、怎么被淘汰

- **半自动蒸馏**：反思引擎从记忆里提炼候选，确定性代码做去重、长度、来源、套话和私有性校验，候选进待审队列等待确认。待审准则「升正」时必须填适用边界（环境），没有边界的准则不能生效。
- **弱准则**：来自用户纠正的准则先以 `tentative` 进入准则本，不参加每轮注入；等第二次印证或用户明确确认后再升正式。一次纠正不算永久规矩。
- **冲突检测**：新准则和现有准则疑似矛盾时打 `conflictWith` 标记，不自动合并，留给人裁决。判定顺序是先判冲突再判去重，因为否定翻转的两句话相似度可以到 0.92，先去重会把矛盾句当重复删掉。
- **影子观察**：新准则可以先进 shadow（`cognition-shadow.json`），保留在库里但不注入。默认观察 21 天，命中 ≥3 次且 helpful ≥ harmful 才转正；21 天零命中则过期。影子模块只管状态机，不参与注入渲染。
- **CPE 回归闸门**：能力侵蚀研究（arXiv:2605.09315）显示，适应新任务可能侵蚀旧能力。这里维护一份冻结回归集，变更前快照、变更后跑回归集，掉分超过阈值就回滚。`cpeStrictGate` 默认 `true`：回归集样本不足（`insufficient`）时新准则不放行，转 shadow 观察；关掉会退回旧行为。
- **删除与停用**：准则可以停用/恢复；面板「规则」页还提供「助益」「有害」手动标注，历史记在 `cognition-playbook-events.jsonl`，`GET /cognition-engine/events` 可查。

### 为什么不做整篇重写

Dynamic Cheatsheet 在 AppWorld 上的实测：第 60 步时 18,282 tokens、准确率 66.7%；下一步只写 122 tokens 的「Previous content [...] preserved」，准确率掉到 57.1%，比不 adapt 的 63.7% 还低。论文自己也建议改成外部结构化存储。ACE 的增量方案比整篇重写高 13.4 个点，离线延迟低 82%。所以这里用条目化存储、单条增删，渲染时再拼起来。

---

## 学习

学习在这里分几个入口：对话里的纠正和确认、成功轨迹、资料库里的文档、网页检索、重复出现的任务。它们都只产出候选或有待验证的内容，自动采用是否生效由开关和门控决定。

### 纠正识别

`classifyCorrection` 把「用户是不是在纠正我」分成四类：替换型（「A 要改成 B」）、判据型（「有黑料的才算施工后」）、意图型（「我是说…」）和非纠正（提问、讨论、征询）。非纠正不触发学习；分不清时给二选一的具体问题，不抛开放问题。

追问前先算成本比（`shouldAskForClarification`）：「问了招人烦」和「不问做错」哪个代价大。只有误报代价明显更高（超过 2 倍）而且没有强证据时才不问（依据 PRISM，arXiv:2602.01532）。

纠正发生时，`buildContrast` 会找「上次被认可、中间没再被纠正」的轮次，对比两次注入的准则差集，分清三种情况：这次多了哪条（嫌疑）、上次有这次没有（缺失）、两次完全一样（问题在场景，不在准则措辞）。

### 成功轨迹与技能

- **成功轨迹**：用户明确说「对」时记一条 `cognition-success-traces.json`。只能拿到助手的最终输出，拿不到完整推理过程；所以 `steps` 是规则抽取的动作线索，不是思维链，接口返回会带这条说明。
- **技能库**：多步骤流程固化成技能，存在 `cognition-skills.json`。技能是自然语言步骤，不是可执行代码；没有代码沙箱，也就没有「执行错误」这个反馈通道。选择用 Thompson 采样而不是按成功率排序——后者容易锁死在早期运气好的那个。
- **自动蒸馏的技能**：来自成功轨迹的重复模式，先过 5 类缺陷检查（名字模糊、缺语义、上下文不完整、冗余、结果错位），再走候选、门控、账本/快照后入库。选择用双编码匹配：`surface`（触发词命中）+ `structure`（步骤结构重合），`final = 0.7×surface + 0.3×structure`；结构分低于阈值判为灰区，只给名字和分数、不注入步骤，避免「关键词对上了但做法不适配」的负迁移。
- **外部技能**：SKILL.md 导入或从 skills.sh 抓取（搜索 API 单次上限 100 条，前 12 条并发抓简介）都先解析 frontmatter，进 `pending`，必须人工审查才启用。面板技能页走 `skill-review` 路由通过、否决或删除。
- **重复工作检测**：历史用户消息里 3 次以上同类任务会产出候选清单，告诉你这件事反复在做。只记录不执行；重复 3 次不等于应该自动化，有些事每次都需要人判断。

### 资料库与联网学习

- **来源账本**：`cognition-sources.jsonl` 只追加，不修改。每次导入一条来源，带 `contentHash` 和前一条哈希，形成链；后来的提炼写在块、笔记和 wiki 里，来源只作为证据被引用。落盘后写 `.sha256` 侧车，加载时校验。
- **切块与笔记**：长文切块（`cognition-source-blocks.jsonl`），摘要和结论放 `cognition-source-notes.json`，结论带 `src:<id>` 引用；检索按 bigram 打分。资料不参加每轮注入，只在被查到时出现；`cognition_source` 按关键词返回原文片段和结论摘要。
- **web_fetch 自动收录**：宿主 `web_fetch` 抓到的正文会自动写进资料库（`kind: web` + url + locator）再切块、提炼。门槛是只收 http(s)、正文 ≥400 字、`contentHash` 去重。`autoArchive: false` 可以关。
- **主动抓取**：`cognition_web` 只抓白名单里的域名，遵守 robots，拒绝本机回环和内网地址；解析并校验本次要连接的地址，只连接 DNS 校验过的 IP（用于防 DNS rebinding 的 TOCTOU）；`fetchTimeoutMs` 默认 15 秒，单页最大 2MB。
- **快学与深研**：联网学习分三档（关 / 快学 / 深研）。快学把一篇资料压成 3–6 条结论，不核对；深研是带着问题去查多个来源，交叉核对后产出带出处、反例和边界的知识条目。判据分两档：token-F1 加数字/极性的硬规则；单源不算数。自动学习记录在 `cognition-autolearn.jsonl` 和 `cognition-research.jsonl`，学到的内容必须带来源（url + 来源 id），不写没来源的事实。

### 学习候选与过滤

学习候选分三类，去向不同：

- **fact**：关于用户或工作的事实 → 记忆（会参与注入，占 token）；
- **rule**：怎么做事的一条简短规矩 → 准则本（必须带适用边界）；
- **skill**：可复用的做法或步骤 → 技能层，只在被调用时载入。

每条候选必须能指回一段具体原文（`sourceId#块` + 引文）。锚解析不了就直接不入队，不给用户增加审核负担。终局失败（重复、套话、过长、锚核不到、违反判据）直接落为 rejected 并记理由，队列不会越堆越长。

自动采用默认开启（`autoAccept`），资料进来后经过切块、提炼、生成候选就会采用，不需要一条条点。候选和状态都在 `cognition-learning.json`；面板「学习候选」页显示全量统计（总数、待审、已采用、已丢弃、事实、准则）和筛选，待审为 0 但有历史时显示历史，不会出现空白页。采用和拒绝走 POST JSON body。

**不学清单（`notlearn`）** 分两级：

- 硬拒：无用户依据、含密钥/密码、一次性事实、与环境绑定；
- 软拒（可学但标注）：超粒度、与已有准则平手冲突、同轮先纠正又收回、投机主题。

软命中会带一条 `note` 交给人看。宁可少学，不把一次性事实和错准则送进每轮注入。

**学习预算（`budget.ts`）**：每周学习的名额用 `W = clamp(ceil(N×1%), 4, 12)` 计算，在修旧、学新和预留之间分配；还有五条停止信号。预算是为了防上下文被塞满、同一个主题反复翻烙饼。

**自动修订**：改之前先把旧版本写进 `cognition-revisions.jsonl`（append-only，先存档再改），改完把 AUTO 标注写进内容本身，换界面也不会丢；冷却 24 小时、每天最多 5 次（经验值，可配置）。

**跨会话经验**：成功、失败、部分成功、受阻、进行中的经验记在 `cognition-episodes.jsonl`，带可信度、生命周期和权重；采集（`episodesEnabled`）和注入（`episodesInject`）分开，都走 auto 门控。

---

## 人格、立场与语感

这三层决定 AI「怎么说话、按什么判断」，和事实记忆分开保存，可读、可改、可回滚。

### 人格

人格是轻人格，不是角色扮演。分两块：人格块（它是什么样的助手，字数预算 600）和用户画像（你是谁，字数预算 500）。推荐写法是身份 1 句、风格 3 条 if-then、价值观 3 条取舍、边界 3 条；`traits` 只用于审计，不参与注入。

四条硬规则：

1. `traits` 不注入；
2. 锁定短语（以 `边界：…` 开头的那行）被删除或改写时，`confirm` 直接拒绝保存；
3. Agent 只能 `propose`，用户 `confirm` 才生效；`human` 块 Agent 永远不能改；
4. 每次修改留快照，记录 revision 和 parentHash，可回滚，也可按 `asOf` 查某个时刻的内容。

当前面板「人格」页只读，展示版本、字数、渲染预览。编辑已有 `persona` 提案/确认等路由（写操作需要二次确认），面板内的编辑入口留到下次前端升级。

### 立场

立场是项目层面的目标与判据，写在 `cognition-stance.json`，分三类：

- `goal`：往哪走；
- `prefer`：判据，比如「可验证 > 好听」；
- `forbid`：禁止项，带命中词。

立场不打分：没有权重、没有总分、没有倾向百分比，测试里专门检查 `render()` 输出里不出现百分比、score、评分。生效点有两个：一是注入在系统提示最前面，和用户要求冲突时先说明分歧；二是自动学习入库前过一遍，违反 `forbid` 的候选直接拒收，不先学进来再说。判定只做明确词命中，不做语义推断，宁可漏判也不误杀正常内容。

`stance_guard` 对工具命中做护栏：旧规则缺省 `audit`（只记），`deny > ask > audit`；`ask` 在没有审批宿主时转 `deny`；审计日志脱敏。`tools/pre-execute` 只有一个入口，顺序是路径采集 → playbook 检查 → stance。

### 语感

语感层只学「怎么说」，不学「说什么」。数据只从 B 站公开接口取（视频信息、弹幕、评论），不登录、不点赞、不评论、不运营账号。知乎和贴吧对匿名访问返回 403，没有做绕过。

样本要过六道筛：太短、太长、赞太少、纯应援、脏话、表情过多；入库和输出各筛一次，规则改严后旧样本不能凭「已经存了」绕过新规则。按具体出处去重，不是按平台名——三条都来自同一个视频，学到的是那个圈子的腔调，不是「人说话的样子」。注入预算 120 字 / 3 条，是调味，不挤占事实和准则。评论里的立场一律不可信，只取句式。

### 能自定义什么，不能自定义什么

DSH 的 `systemPrompt/assemble` 是 waterfall，技术上能拦截修改。但改系统提示在 MITRE ATT&CK 里归类为 AML.T0081 `Modify AI Agent Configuration`，而且提示词层的防护无法产生「拦了什么」的审计记录（AEGIS）。所以插件只开放下面的范围：

| 项 | 能改吗 | 原因 |
|---|---|---|
| 人格（怎么说话、按什么判断） | 能 | 属于用户偏好 |
| 立场 / 工作准则 / 语感 | 能 | 同上 |
| DSH 是谁做的 | 不改 | 事实，不是偏好 |
| 当前日期 | 不改 | 宿主注入，改了对时间判断有害 |
| 有哪些工具能用 | 不改 | 写了实际没有的能力会让人做无效操作 |
| 权限 / 审批策略 | 不改 | 等于绕过用户设的闸门 |

代码层的保护是：删边界短语要留 warning、写审计、可撤销；改动进 history，能查任意时刻；人格快照可回滚；来源要能校验。这些不防恶意，是保证事后说得清。完整说明见 [docs/capability-boundaries.md](docs/capability-boundaries.md)，也能通过 `/cognition-engine/capability-boundaries` 查询。

---

## 工单与长程任务

待办只回答「做没做」，工单回答「卡在哪、下一步该谁动」。工单有五个阶段：

| 阶段 | 含义 |
|---|---|
| 草稿 | 还没想好，先记下 |
| 待办 | 确定要做 |
| 进行中 | 正在做 |
| 待验收 | 做完了，等人确认 |
| 已完成 | 验收完毕 |

多一个「待验收」，是因为只有三档时「做完等人确认」只能塞进已完成然后没人验收，或者挂在进行中假装还在做。

工单还可以带产物（做完要交什么）、背景（为什么做、卡在哪）和依赖（要等哪件事先完成）。依赖检查会真的拦：前置未完成时推进阶段会被拒绝，并说明差哪一条；某条完成时会报告解开了哪些下游。阶段允许任意跳转（草稿可以直接到已完成），但从已完成改回去要留痕。工单跟提醒联动：点「好，我去处理」会把关联任务转为进行中；点「不用管」会删除关联任务（「不打算做」和「已经做过」是两回事）。

`manage_long_task` 的 `COMPLETED` 状态必须带可核对的 `evidence`，否则只能停在 `IN_PROGRESS`。

---

## 其他机制

这些模块不单独占一个主节，但都在实际运行。

**分维度审计**（`GET /cognition-engine/audit/dimensions`）四个维度各自独立报告，并标注评测者：

| 维度 | 评测者 | 看什么 |
|---|---|---|
| 记忆质量 | 代码（确定性） | 总数/当前/已取代/孤儿取代/冲突；检索 Top-1、Top-3 |
| 说话风格 | 代码（只存统计量） | 样本轮数与相似度 |
| 能力回归 | 代码（冻结回归集） | 用例数/基线/上次通过率/事故数 |
| 反馈与采纳 | 用户 | 注入轮次、说不对/说没错的次数、采纳率 |

故意不合成总分：四个维度不是同一种东西，混在一起会把代码算的跟人说的混为一谈。

**场合判定（register）**：判「干活 / 闲聊 / 模糊」分三层——关键词精确命中（置信度 1.0，不参与后续打分）、表层特征（短句率、语气词、第一人称、表情）、双阈值兜底（最高分不够，或前两名太接近）。分不清时按干活处理，因为把闲聊判成干活的代价只是难听，反过来会耽误事。当前只记录：每轮写 `cognition-register.jsonl`（只存前 40 字摘要，不存原文），注入内容一个字不改；可以用 `POST /cognition-engine/register/label` 标「判错了」，等样本够了再决定要不要真的按场合切换。

**假设台账（assumptions）**：记录模型自己下的、用户还没确认的假设，下一轮摆在它面前让它确认或撤回；用户说「不对」就清空。按会话隔离，只在内存里，不落盘。

**开工前澄清与自动化交接卡**：`cognition_clarify` 先做规则层面的需求歧义检查（词汇、句法、语义、模糊四类），命中就只问一个问题。如果用户是在要求「以后都这样做 / 自动化 / 定时 / 长期交给你」，再附带 `handover`：按目标、流程、留意点、怎么验完成、信息来源、反馈来源、工具、冲突时信谁、待定怎么跟、真实例子的顺序，一次只问缺的第一个字段；字段齐了先给复述卡，用户确认前不执行、不建技能和 routine。`brief` 由调用方把已答字段带进来。

**知识缺口（gaps）**：准则记的是「已经学会的」，缺口记的是「还没学会但知道该学的」，写入 `cognition-gaps.json`，出现在下一轮注入里。`cognition_reflect` 和 `cognition_state` 能查到。

**主题 wiki（wiki.ts）**：只写四节——现行口径、该避开、完成判定、未决问题；不作为检索来源，也不改排序，只在命中某条事实之后作为附注出现（最多 600 字）。总体积不超过其来源事实字数之和的 1.0 倍。增量维护走 `wikiIncremental`（auto），只有关键内容变了才重算，人工改过的字段会进审批队列。

**离线做梦（dreaming）**：按固定规则回看记忆和笔记，做三件事的检测并出建议：拿笔记跟原始转录对账改错、合并重复笔记、该上浮的条目顶到注入层。当前版本只出建议，绝不自动改数据。

**主动提示（proactive）**：只针对单人长期助手场景里的几类事——待办逾期、未解决缺口、证据链断裂的准则、过期准则。分三阶段：P1 只记录本来会提醒什么，默认停在这里；P2 用户明确写了规则（比如「每天 9 点提醒待办」）才发；P3 采纳率 ≥70% 且样本 ≥20 才允许自主判断。`recordOnly` 默认开启。

**上下文注记（context_note）**：按会话隔离的注记本，模型可以写「这段该保留 / 这段可以丢」，下一轮出现在动态段（hidden note）里，不进系统提示，不破坏前缀缓存。S1 后走 auto 门控。

**战略监察（strategic_monitor）**：规则版，只看最近一小段工具调用的「工具名 + 参数指纹 + 是否报错」。两条规则：同一工具同样参数出现 ≥3 次，提示换法；最近连续 ≥3 次工具报错，提示先核对或换工具。不做「收尾」提示，因为没有可靠的规则信号。

**用量与预算**：`cognition-usage.jsonl` 只记元数据（用途、字符数、模型名），不记提示词正文。估算按中文 0.75 token/字，单价默认 ¥2 / 百万 tokens，仅用于看板。预算记录里还有每次调用的实际输出和是否撞上限，`/usage/budget` 给判定；超过阈值反而会退化，所以不会盲目加预算。

**沉积层（sediment）**：四维（retention / caution / openness / attachment）加五分类，只追加的哈希链（`cognition-sediment.jsonl`），不生成人格描述，不回写记忆。这些维度是自造概念，检索不到同构工作，`docs/audit-evidence.md` 判为弱支撑；S1 后按 auto 门控运行，可以显式 `off`，关掉只停写新事件，已有哈希链保留。面板「沉淀」页能看到事件和链校验结果。

**自我检查（self_check）**：从回复里找「说了但没做」的证据，比如「都验证过了」实际上没跑。这是 2026-11-29 一次真实违规后加的：查 1790 道题库时只跑了 20 道，却断言「全是前沿难题」。

---

## 受限 RRSI 自演化

0.17.0 加入的部分，按 [docs/plan-engineering-upgrade.md](docs/plan-engineering-upgrade.md) 实现。前面各节的记忆、准则、技能、立场、人格都是数据基础；这一节讲这些数据怎么被自动修改、怎么判断修改是否可信、怎么退回。

### 链路构成

- **A：自动演化链路**。在插件进程内，跟随对话和工具调用自动运行。信号从双时态记忆里的反馈和失败里来：显式纠正、隐式接受或不满、注入反馈、路径纠正、脱敏后的工具命中、成功轨迹。信号不会存原文，只存归一化信号、哈希和引用，写到 `cognition-rsi-profile.json`（另有 `cognition-rsi-events.jsonl` 事件流）。候选有五类：准则 retire/revive、技能 add/archive、路径规则、立场规则、人格小改（只改 persona，`human` 字节不变，锁定短语和边界删改硬拒，乐观并发用 revision/parentHash）。
- **本地评估与校准**（`rsi_measure.ts`）：评估记录写 `cognition-rsi-evals.jsonl`，校准写 `cognition-rsi-calibration.jsonl`。对 playbook、path_rule、stance_rule、skill 各有确定性的本地留出回放代理评估器：playbook 用注入反馈的时间留出，路径规则用路径纠正观察的时间留出，立场规则用脱敏工具命中的时间留出，技能用成功轨迹的时间留出。写 `EvalRecord` → 自动校准 → 门控。persona 的显式纠正按契约立即覆盖，但仍走硬门、human 和并发校验。校准估计 δ_i 与保守的 anytime-valid 区间，L0/L1/L2 多保真自动调度，证据不够就回退。相关模块有 `rsi_ledger.ts`、`rsi_profile.ts`、`rsi_measure.ts`、`rsi_gate.ts`、`rsi_evolve.ts`、`rsi_persona.ts`、`rsi_pruner.ts`、`rsi_tests.ts` 等。
- **门控**（`rsi_gate.ts`）：每个 artifact 做确定性校验，可选的独立 critic（配置了与主模型不同的 `criticProvider` / `criticModel` 才会调用），再加画像、δ_i、成本、频率的门。结果写账本。
- **账本与快照**（`rsi_ledger.ts`）：`cognition-rsi-ledger.jsonl` 记每一次决策；`cognition-rsi-snapshots/` 存内容寻址 blob + sha256 manifest，写前快照，fail-closed 校验。
- **自动回滚**：在线监控的 anytime-valid 负信号会触发真实的反向操作——playbook retire/revive、skill/path_rule archive/revive、stance 停用、persona 快照回滚——并在账本里写 `rolled_back`。persona 如果已经被用户手改（afterHash 不一致），回滚不覆盖，只记录冲突并回显原因。

### 三态开关与自动门控

S1 起用 `featureModes` 统一控制自动链路的行为：`auto` / `on` / `off`，缺省 `auto`。优先级是新字段（`featureModes[name]`）高于旧显式布尔（`true→on`、`false→off`），再高于缺省 `auto`。两个例外：`rsiSourceEvolveEnabled` 默认 `false`；`reflectionMode` / `reflectionEffort` 保留原有挡位。

走 `auto` 的功能有：`autoReflect`、`skills`、`episodesInject`、`episodesEnabled`、`wikiIncremental`、`sedimentEnabled`、`contextNotes`、`petLink`、`recordOnly`、`autoRevise`、`learnLevel`。`auto` 的意思是确定性门控按数据、需求、能力、凭据、预算决定这一次是否生效；缺数据或证据不足只让这一次不生效，并把原因写下来，模块继续自动采集，不需要用户手动开。唯一新增的默认关的手动开关是 B `rsiSourceEvolveEnabled`。

### B：源码级候选（外部运行器）

- 脚本：`scripts/source-evolve/run.mjs --tick|--watch`。每个用户通过 `install-scheduler.mjs` / `uninstall-scheduler.mjs` 注册或移除计划任务。
- `--tick` 先读 `cognition-settings.json` 的 `rsiSourceEvolveEnabled`：为 `false` 立即退出，不读队列、不调模型、不建候选目录；为 `true` 时自动 claim 任务 → 隔离的 git worktree → 跑基线和回归 → 产出候选包。只有 `ready_for_review` 的候选包会写 `cognition-source-evolve-latest.json` 通知。
- 队列与失败记录：`cognition-source-tasks.jsonl`、`cognition-source-attempts.jsonl`（归一化失败尝试）。队列生成不依赖 B 开关。
- 候选包只是待审补丁，不自动合并、不自动发布。运行器依赖 `dsh headless` 的权限预设和审批策略，以及 profile 和模型可用；审批自动完不成、profile 或模型不可用时会标 failed 并写报告，不挂起。计划任务注册失败会明确报错，不假装启用。

### 升级页

面板「观察 → 升级」页（`client.js` 的 `upgPage`，只读汇总，不调模型、不耗 token；数据来自 `POST /cognition-engine/upgrade/overview`）：

- **A · 自动状态与最近决策**：画像证据状态、最近最多 50 条自动门控决策、回滚信号和最近回滚、费用（有 C 值时显示，没有精确记录写「无费用记录」，不编数字）。
- **每用户 S_i 维度与证据**：显示维度聚合值和证据计数，不显示总分，不提供手填权重，也不能手动标注；证据引用只显示哈希/引用短串（最多 20 条）。
- **最近账本与回滚**：最近最多 50 条；纠正式回滚只对已接受的自动产物显示，persona 被用户手改时不覆盖。
- **B 外部自动维护**：开关默认关闭并带警告；候选包摘要、S12 队列、失败报告。页面上的开关只写 settings 和审计，不启动 runner，不建计划任务，不调模型。对应路由 `POST /cognition-engine/upgrade/source-evolve/toggle`、`POST /cognition-engine/upgrade/rollback`。

### 当前真实情况

- 真实数据校准尚未通过：启动自动校准记录为 `sampleCount=0 / calibrated=false`（`insufficient`），本地真实 holdout 样本需要至少 10 条。之前在临时目录用真实注入反馈做的离线回放得到 44 条 holdout，ΔS≈0.045、δ≈0.979，区间包含 0，仍然未校准。
- 未校准前统计门不放行新产物。S1–S15 保证的是确定性自动链路、安全边界和受限闭环结构；没有宣称代码质量或收益提升，也没有用论文结果当本插件收益证据。
- 面板「学习候选」页在 S15 一并修了误报空态：拉全量 `/learn/list`，顶部给总数/待审/已采用/已丢弃/事实/准则和筛选；`pending=0` 但有历史时显示历史，只有 `total=0` 才显示空态；待审行的采用/拒绝走 POST JSON body。`client.js` 的 `postAction` 也改成把参数从 query 转成 JSON body。
- 新增的 3 条路由（`upgrade/overview`、`upgrade/rollback`、`upgrade/source-evolve/toggle`）都是 POST + JSON body，默认鉴权；路由总数从 191 变为 194。

---

## 界面

侧边栏只有「认知引擎」一个入口。面板是主从布局：左列分组导航，右侧内容。当前 10 组 / 14 页：

| 分组 | 页 | 内容 |
|---|---|---|
| 注入 | 注入 | 显示这一轮往上下文里放了多少字、稳定段和动态段各占多少；数字来自最近一次**已提交**的注入快照（冻结在宿主接受 enter 的时刻），不是当前临时渲染出来的。还没提交过时显示 `—`；重启后先显示上次提交的快照，标「重启前」，新一轮提交后更新。点「看全部」展开稳定段和动态段。库存单独列出，不算作注入。 |
| 漫游 | 漫游 | 「认知引擎群聊」：反思、学到、成功、梦、未解、规则史、想起，7 个模块各有头像，按时间混排，显示最近最多 150 条。顶部「群主置顶」是只读统计：已载入条数、各模块计数，按数据点名异常。不调模型。页面底部是桌面悬浮窗控件：显示/关闭、背景透明度、气泡透明度；窗口隐藏时停止主动吐槽，不调模型、不写消息。 |
| 记忆 | 记忆 | 左侧列表（内容摘要、现行/已失效、主题），右侧详情。可以展开全文、编辑正文和主题、删除（二次确认）。显示「已修正」「已并入」状态标记。 |
| 规则 | 规则 | 准则本条目列表：状态（生效/停用/待审等）、分类、助益/有害计数、id。操作有助益、有害、停用、恢复、晋升（tentative）、升正（pending，需要填适用边界，例如 `本插件` 与 `Windows`，用竖线分隔）。 |
| 经验 | 经验 | 跨会话经验台账（`cognition-episodes.jsonl` 里 active 的部分）：成功/失败/部分/受阻/进行中、可信度（已验证/仅参考/推断）、生命周期（生效/候选/过期/已剪）、可自动注入标记、权重。 |
| 收件 | 资料库 · 学习候选 | **资料库**：资料篇数/块数，每条来源的提炼状态（已提炼/提炼中/未提炼/失败）、字数、块数、主题、摘要、原文链接；可以重新提炼或删除。**学习候选**：顶部显示总数/待审/已采用/已丢弃/事实/准则，可按全部/待审/已采用/已丢弃筛选；待审为 0 但有历史时显示历史候选，不显示空白或误报空态；只有待审行能采用或拒绝，全部走 POST JSON body。 |
| 观察 | 沉淀 · 人格 · 超级代理 · 升级 | **沉淀**：沉积层事件（记忆被改写、推翻时记一条）和链校验结果。**人格**：人格文件版本、人格/用户字数、注入字数、渲染预览（只读）。**超级代理**：dsh-superagent 只读镜像与派活，见下节。**升级**：A 自动状态与最近决策、回滚信号、本地校准、每用户 S_i 维度、最近账本与纠正式回滚、B 开关/候选包/队列/失败报告。 |
| 技能 | 技能 | 技能索引（已通过/待审）、SKILL.md 导入、skills.sh 联网检索、抓取并待审；技能详情显示来源、成功率、审查状态。 |
| 高级 | 诊断 | 25 个只读诊断接口浏览器，分 6 组：预算与用量（5 项）、准则诊断（3 项）、记忆诊断（4 项）、学习诊断（3 项）、资料与检索（5 项）、其它（5 项：做梦、审计维度、能力边界、工单、备份）。只读，不改数据，不给总分。 |
| 设置 | 设置 | 真模型（真模型/本地/关闭、思考强度自动或多档）、记忆规则（临时信息过滤可改；密钥/敏感信息、注入攻击防护、权威伪造三条固定）、数据与快照（合并记忆、导出数据、导入 JSON、恢复快照、看审计）、锁定与口令（上锁/解锁、口令保存）、危险操作（清空记忆、清空全部，均不可撤销）。 |

面板里所有数据都走 HTTP 接口，不进模型上下文，不消耗 token。

### 与 dsh-superagent 对接（可选）

dsh-superagent 是另一个进程（默认 WSL `127.0.0.1:3082`），管把活干完；本插件管别每次从零开始。面板「超级代理」页做四件事：

| 做什么 | 怎么做的 | 风险 |
|---|---|---|
| 只读镜像 | 读它的 `state` / `tickets`，展示工单（按「需要你 / 进行中 / 等待」分组）、健康、并发占用 | 只读；字段可能随它改版，缺字段显示「—」 |
| 少量写动作 | 只放行它文档认可的 `executor/pause` 与 `tickets/<id>/retry` 或 `tickets/<id>/stop` | 白名单，其他动作直接拒绝 |
| 工单关联 | 本地工单加 `linkedTicket` 字段指向它的 Ticket | 只关联不合并：它的是带 Mandate/Policy 的授权工单，我们的是本地待办 |
| 派活入口 | 生成派单文本可复制；配了 `superagentRepo` 可以打开新建 Issue 页 | 不存任何 GitHub 凭据，走用户已经登录的浏览器 |

不可达时页签显示「未连接」，不影响插件其他功能（超时默认 3 秒）。配置项：`superagentBaseUrl`（默认 `http://127.0.0.1:3082`）、`superagentTimeoutMs`（默认 3000）、`superagentRepo`（`owner/name`，可选）。

superagent 的执行器会话是冷启动的，而且实测不继承 host 级 `systemPrompt.section`，挂进 worker preset 的 `plugins` 也到不了该 agent 的提示。能用的通道是 `$DSH_HOME/AGENTS.md`：开 `agentsFileSync: true`（默认 false）后，插件把人设和准则同步进受控块，只替换 `<!-- cognition-engine:begin -->` 和 `<!-- cognition-engine:end -->` 之间的内容，标记外一个字不动；标记残缺就不猜不删，追加到末尾并返回 `malformed: true`；内容没变不写盘；写入用临时文件加 rename，返回旧内容可回滚。`GET /cognition-engine/agents-sync` 预览，`POST /cognition-engine/agents-sync/apply` 应用。自检：

```sh
node scripts/check-worker-injection.mjs --home <DSH_HOME>
```

---

## 十一个工具

| 工具 | 作用 |
|---|---|
| `cognition_context` | 新会话先调它：读取跨会话核心记忆（≤400 字摘要） |
| `cognition_remember` | 写入记忆；`supersedes` 取代旧事实，`source` 标记来源并决定权威等级，`scope` 选 global / workspace / session，`kind: correction` 记纠正 |
| `cognition_recall` | 按 `strict` / `historical` / `belief` 召回；`render` 走 Inline&Spill，`expand` 按主题扩展，`scope` 过滤作用域；命中带 `rawId` 的（段落记忆或记住时封过原文的）默认只给 `rawId`，`withSource: true` 才附封存原文（一次最多 2 条；查不到返回 `missing`）；`render` 和 `fuse` 分支不附原文；`fuse: true` 走三路融合 |
| `cognition_forget` | 删除记忆：按 id、按来源（如 `test`、`reflection`）、按主题；默认软删可恢复，`purge: true` 才物理删除 |
| `cognition_reflect` | 三段式反思：`draft` 审草稿，`save` 把结论存成记忆，`action: playbook` 做准则蒸馏（需要真实模型） |
| `cognition_state` | 记忆、主题、任务、准则统计和跨会话摘要 |
| `manage_long_task` | 长程任务：create / update / list / due / delete；标 `COMPLETED` 必须带可核对的 `evidence`，否则只能停在 `IN_PROGRESS` |
| `cognition_clarify` | 开工前查需求歧义，命中只问一个问题；对「以后都这样做 / 自动化 / 定时 / 长期交给你」类请求附带 `handover` 交接卡（一次只问缺的第一个字段；字段齐了给复述卡，确认前不执行）；已答字段放在 `brief` 里再调 |
| `cognition_skill` | 技能库：list / match / pick（Thompson 采样选一个）/ record / add / propose；技能是自然语言步骤，不是可执行代码 |
| `cognition_source` | 查资料库（论文、文档、网页）：按关键词取回原文片段和已提炼的结论摘要 |
| `cognition_web` | 把白名单内的网页抓进资料库（切块、提炼后可检索）；域名不在白名单会拒绝并提示加哪个 |

---

## 配置

配置写在 `cordis.patch.yml` 的插件条目里。下面是常用项和默认值（完整定义在 `src/plugin_config.ts`）：

```yaml
- insert:
    - id: cognition-engine
      name: 'dsh-cognition-engine'
      config:
        decayHalfLifeHours: 168        # 记忆衰减半衰期（小时）
        assimilateThreshold: 0.55      # 同化阈值
        overlapThreshold: 0.42         # 重叠聚类阈值
        maxClusterSize: 8              # 单簇上限
        heartbeatHours: 6              # 多久没更新算超时
        patrolIntervalHours: 3         # 后台巡视间隔
        recordOnly: true               # 主动发言只记录不发送
        reflectionFailClosed: true     # 反题零矛盾就不出合题
        cpeStrictGate: true            # 回归集不足时新准则转 shadow，不放行
        conflictHintThreshold: 0.55    # 写入时同主题相近度超过它给候选冲突提示
        injectMaxInstances: 8          # 每轮注入实例数软上限
        injectBoundaryNotice: true     # 注入末尾加「不改变身份与安全边界」
        injectTopicScoped: true        # 按当前任务主题隔离注入
        injectIndexOnly: true          # 只注入索引（id+标题），正文靠 recall 取
        playbookChars: 700             # 准则本注入预算（字符）
        maxInjectChars: 6000           # 注入总预算（字符）
        autoArchive: true              # web_fetch 正文自动入资料库
        featureModes:                  # S1 三态：auto / on / off，缺省 auto
          autoReflect: auto
          skills: auto
          episodesInject: auto
          episodesEnabled: auto
          wikiIncremental: auto
          sedimentEnabled: auto
          contextNotes: auto
        rsiSourceEvolveEnabled: false  # B 外部维护开关，默认 false
        agentsFileSync: false          # 同步进 AGENTS.md 受控块
        # 以下都是经验值、未经标定，可用配置覆盖：
        # anchorStrictCoverage: 0.9
        # anchorLooseCoverage: 0.6
        # briefMinRelevance: 0.15
        # reviseCooldownHours: 24
        # reviseMaxPerDay: 5
        # conflictRatio: 1.2
        # voiceMaxChars: 120
        # superagentBaseUrl: http://127.0.0.1:3082
        # superagentTimeoutMs: 3000
        # superagentRepo: owner/name
        # lockToken: 你的固定口令
        # llmProvider: deepseek
        # llmModel: deepseek-chat
```

- `featureModes`：`auto` 表示由确定性门控按数据、需求、能力、凭据、预算决定本次是否生效，缺数据只本次不生效并写原因；`on` 表示跳过自动选择，但仍走硬门、安全、预算和回滚；`off` 表示显式停用。优先级是新字段高于旧显式布尔（`true → on`，`false → off`），再高于缺省 `auto`。
- 运行时开关在 `cognition-settings.json` 里（B 开关、学习模式、`autoAccept` 等），可以通过对应 HTTP 路由或面板操作；上面的 `cordis.patch.yml` 是启动配置。
- 路径开头的 `~` 展开到用户主目录；相对路径按进程 cwd 解析，换工作区可能指向不同文件，建议一律写 `~/...` 或绝对路径。默认落盘位置是 `~/.dsh/cognition-engine/`。
- 两个防伪开关默认开启，设 `false` 退回旧行为：`reflectionFailClosed`（零矛盾不出合题）和 `cpeStrictGate`（回归集不足不放行新准则，转 shadow）。

---

## 数据与隐私

> 日志本身是敏感数据。`cognition-*.jsonl` 里的审计、注入和快照记录会包含真实正文，不要直接贴进 issue、聊天或仓库。分享排障信息前，先用导出脚本脱敏（只留结构 + 前 N 字）：
>
> ```bash
> node scripts/redact-export.mjs ~/.dsh/cognition-engine ./redacted --keep 8
> ```

| 项 | 说明 |
|---|---|
| 落盘位置 | `~/.dsh/cognition-engine/`，可用环境变量 `DSH_COGNITION_DATA_DIR` 覆盖 |
| 核心状态 | `cognition-state.json`（记忆）、`tasks.json`（待办）、`cognition-playbook.json`（准则）、`cognition-topics.json`（主题）、`cognition-persona.json`（人格）、`cognition-stance.json`（立场）、`cognition-voice.json`（语感）、`cognition-episodes.jsonl`（经验）、`cognition-skills.json`（技能）、`cognition-sediment.jsonl`（沉积）、`cognition-context-notes.json`（上下文注记）、`cognition-settings.json`（开关） |
| 资料与原文 | `cognition-sources.jsonl`、`cognition-source-blocks.jsonl`、`cognition-source-notes.json`（资料层）、`cognition-verbatim.jsonl`（段落原文封存） |
| 审计与日志 | `cognition-audit.jsonl`（审计）、`cognition-injection.jsonl`（注入日志）、`cognition-last-injection.json`（最近一次已提交的注入快照，重启后恢复）、`cognition-playbook-events.jsonl`（准则事件）、`cognition-usage.jsonl`（用量）、`cognition-recall.jsonl`、`cognition-learning.json`（学习候选）、`cognition-revisions.jsonl`（自动修订存档，改前先写）、`cognition-corrections.jsonl`、`cognition-autolearn.jsonl`、`cognition-research.jsonl`、`cognition-style.jsonl`（风格统计量，不存原文）、`cognition-register.jsonl`（场合判定，只存前 40 字摘要） |
| 自演化（RRSI） | `cognition-rsi-ledger.jsonl`、`cognition-rsi-snapshots/`、`cognition-rsi-events.jsonl`、`cognition-rsi-profile.json`、`cognition-rsi-evals.jsonl`、`cognition-rsi-calibration.jsonl`、`cognition-rsi-evolve-state.json`、`cognition-rsi-pruner-state.json`、`cognition-path-rules.json`、`cognition-path-observations.jsonl`、`cognition-stance-observations.jsonl`、`cognition-source-tasks.jsonl`、`cognition-source-attempts.jsonl`、`cognition-source-evolve-latest.json` |
| 其他 | `cognition-entities.json`（实体）、`cognition-gaps.json`（缺口）、`cognition-dream.json`、`cognition-proactive.json`、`cognition-inbox.json`（候选收件）、`cognition-shadow.json`、`cognition-cpe.json`、`cognition-budget.json`、`cognition-cross-event.json`、`cognition-skills.json` 等，以 `src/` 实际写入路径为准 |
| 快照 | `.snapshots/`（自动快照，设置页可恢复）；`cognition-rsi-snapshots/`（RRSI 内容寻址快照） |
| 导出/导入 | 设置页「导出数据」下载整库 JSON（`GET /cognition-engine/export`）；「导入 JSON」整体替换（`POST /cognition-engine/import`） |
| 清理控制台 | `localStorage.removeItem("cognition-token")`（清除本机保存的上锁口令） |

**POST 协议**：写请求的参数**只走 JSON 对象请求体**（`content-type: application/json`）；POST 带 query 参数一律返回 `400 QUERY_NOT_ALLOWED`。错误语义：`400` 参数或 JSON 非法、`405` 方法不对、`413` 请求体超过 8MB、`500` 只回 `{error:"internal error",code:"INTERNAL"}`（细节只写宿主日志，不回客户端）。GET 查询保持用 query。

**本轮注入（面板）**：`GET /cognition-engine/injected` 只读**最近一次已提交**的注入快照（`turn`/`at`/`source`/`systemText`/`noteText`/`chars`），来自 pre-step 在宿主接受 enter 后冻结的原文；快照落盘到 `cognition-last-injection.json`，重启后恢复并返回 `restored: true`。轮询、`turn/end`、live render 变化都不会改这份快照。

**记忆读取锁**：开启后除 `state` 外所有路由都要求请求头 `x-cognition-token`；未开锁时行为不变。`state` 是唯一公开的只读计数端点。

> ⚠️ 不设 `lockToken` 且未上锁时，本机任意进程都能读取记忆正文。多人或多程序共用一台机器时请先上锁。

**外部请求**：默认零外部请求。只有三种情况会出网：① 打开联网学习（快学 / 深研），走宿主检索服务，费用见面板；② 语感取样，只访问 `api.bilibili.com` 公开接口，只读不登录；③ 资料库手动抓取，只抓白名单域名并遵守 robots。三者都关着时，插件不发任何外部请求。

---

## 兼容性与环境

设计原则是只做特性探测，不做版本判断；宿主能力缺失就降级。

| 场景 | 行为 |
|---|---|
| 与其他插件工具重名 | 跳过该工具并记警告，其余照常注册 |
| HTTP 路由被占用 | 跳过该路由，插件继续加载 |
| 宿主没有 `webServer` / `events` / `effect` | 对应功能静默关闭，不抛错 |
| `agent/pre-step` 的 `next` 缺失 | 返回 `undefined`，不阻断模型步骤 |
| 宿主更新导致工具 schema 不被接受 | 该工具注册失败，不影响其他工具 |

刻意不做的事：不修改全局 patch、不覆写系统提示、不接管 `tools/post-execute`、不声明 `peerDependencies`（避免 pnpm 的 `ERESOLVE`）。

已验证环境：Windows、Node 22.23.2、DSH 0.4.x（desktop profile），2026-12-29 发版 v0.17.0。`npm test` 874 条、`tsc --noEmit`、`npm run eval`、`npm ci --ignore-scripts`、`npm run e2e:host` 都通过。Linux / macOS 与旧宿主这一轮未验证。`engines` 声明 Node ≥ 22、DSH ≥ 0.2.1-rc.2 且 < 0.5.0。

运行时依赖为 0。`lib/*.js` 的 import 全部是 `node:*`（path / fs / crypto / os / url）。`devDependencies` 只有 TypeScript、tsx、@types/node 和 js-tiktoken。

---

## 已知限制

| 限制 | 说明 | 影响 |
|---|---|---|
| 真实数据校准尚未完成 | 启动自动校准 `sampleCount=0 / calibrated=false`（`insufficient`，需 ≥10 条本地真实 holdout）；之前离线回放 44 条 holdout 得 ΔS≈0.045、δ≈0.979、区间含 0 | 统计门不放行；继续自动采集；不宣称收益 |
| B 外部维护默认关闭 | `rsiSourceEvolveEnabled` 默认 `false`，`--tick` 读到即退出；升级页的开关只写设置和审计，不启动 runner，不建计划任务，不调模型。源码级演化只产 `ready_for_review` 候选补丁，不自动合并/发布 | 需要时手动打开并运行 `install-scheduler.mjs` 注册计划任务 |
| 计划任务依赖宿主配置 | 运行器依赖 `dsh headless` 权限预设/审批策略，以及 profile 和模型可用；审批自动完成不了或 profile/模型不可用时任务标 failed 写报告，不挂起；注册失败明确报错 | 需在安装/升级阶段注册并校验 |
| 单实例写入 | 文件锁能防止两个进程同时写坏文件，但不防后写覆盖：两个 DSH 实例各持一份内存快照时，后写的会盖掉先写的；状态里会告警 | 多开 DSH 时只在一个窗口里写记忆 |
| 单机存储、无增量同步 | 本地 JSON 文件，没有服务端和团队共享；导出是整库快照，导入是整体替换，不做合并 | 多人协作不适用；跨设备先导出再导入 |
| 语义损坏检测不到 | 校验和能发现字节级损坏，但文件被写成合法 JSON 却语义错误（比如被清空）只能靠快照回滚 | 建议定期导出备份 |
| 上锁不是加密 | `lockToken` 只是 HTTP 层的共享口令（`x-cognition-token`）；本地数据是明文，能读同一文件的同机进程仍然能读；口令泄露即失效 | 不要把上锁当数据加密；多人共用机器时先上锁 |
| 反思引擎默认关闭 | `reflectionMode` 默认 `off`（既有显式挡位）；开启后调真实模型，单次反思三次模型调用 | 对 token 敏感就保持关闭 |
| 语感只能读 B 站，样本可能太少 | 知乎和贴吧对匿名访问返回 403，不做绕过；5 条样本可能被筛到只剩 1 条可注入，一句样本加 120 字预算对说话方式影响很小 | 来源单一；要在意效果得从多类型视频取样 |
| 沉积层支撑弱 | 四维（retention / caution / openness / attachment）和五分类是自造概念，没有同构工作；`docs/audit-evidence.md` 判为弱支撑。S1 后按 auto 门控运行，可以显式 `off`；关掉只停写新事件，已有哈希链不删 | 别把四维当成本地已标定的心理模型 |
| 一批阈值未标定 | 锚校验 0.9 / 0.6、简报相关性 0.15、修订冷却 24h / 每日 5 次、准则冲突 1.2×、`injectMaxInstances` 8、`conflictHintThreshold` 0.55 等是经验值 | 效果可能不是最优，需要实测；可用配置覆盖 |
| 检索是词法的，不是向量 | 同义改写召回弱；线性扫描、没有倒排索引，几千块后退化 | 不要把它当语义搜索用 |
| 技能是自然语言步骤 | 不是可执行代码，没有代码沙箱，也就没有「执行错误」这个反馈通道；外部技能永不自动信任，导入进 `pending` 等人工审查 | 技能只能作为指令注入 |
| 不做跨项目知识迁移 | 按语义相似挑经验会引负迁移（AWM 实测 39.34% vs 不注入 44.78%，49.5% 的 workflow 来自失败轨迹）；需要「实测增益」字段，留给下一大版本 | A 项目学的东西不会自动用到 B 项目 |
| 场合判定只记录 | 每轮判定写 `cognition-register.jsonl`（只存前 40 字摘要），注入内容一字不改；阈值参考 Rasa（英文意图分类），中文分布未验证 | 人机味还在，等样本够了再决定是否切换 |
| 人格页编辑未接 | `persona` 的提案/确认路由已有，面板「人格」页目前只读展示 | 面板内编辑随下次前端升级接入 |
| 记忆/资料/规则/技能页没有搜索和批量筛选 | 页面内容是列表加详情，只有「学习候选」和「升级」页带筛选/分区 | 数据量大了要靠诊断接口或 API 查；前端搜索筛选留给下次前端升级 |
| `index.ts` 仍偏大 | 单文件 4,002 行（2026-12-19，原 11,525）：路由在 `routes.ts`，轮次跟踪在 `turn_tracking.ts`，注入渲染在 `render_injected_context.ts`，配置类型在 `plugin_config.ts`，事件接线在 `event_observers.ts` / `event_hooks.ts`。 | 维护成本：拆出的模块通过机械生成的 api 对象取外层绑定（`api: any`），类型约束弱于原闭包；逻辑改动优先改具名模块，别加回 `index.ts` |

### 数据备份建议

- 设置页「导出数据」可以随时导出整库；「导入 JSON」是整体替换。
- `.snapshots/` 和 `cognition-rsi-snapshots/` 保留自动快照。
- 重要数据同时保留一份外部备份。

---

## 卸载

插件运行时注册的东西（11 个工具、194 条 HTTP 路由、后台巡视定时器、侧边栏入口和面板）卸载时会自动撤销。磁盘数据不会自动消失，需要显式清理：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall-cleanup.ps1 -Workspace "<工作区目录>"
```

> 注意：`uninstall-cleanup.ps1` 需要带 UTF-8 BOM 保存，否则 Windows PowerShell 5.1 读中文会乱码；仓库里的脚本已经是 BOM 编码。

然后移除插件本体：

```text
plugin_manager remove_bundle target=dsh-cognition-engine
```

最后在页面控制台执行 `localStorage.removeItem("cognition-token")`，刷新页面。

如果之前开启过 `agentsFileSync`，`$DSH_HOME/AGENTS.md` 里的受控块也要一并检查清理，否则它还会指示模型调用已经卸载掉的 `cognition_context`（卸载脚本会处理这一项，执行时看输出）。

不在 `dispose` 里自动删数据，是因为 `dispose` 在 HMR 热重载和插件重启时也会触发，自动删会把记忆每改一次代码就清空一次。运行时资源自动撤销，磁盘数据交给显式脚本，这是有意分开的。

---

## 架构

一次对话的大致流向：

```
用户输入
  │
  ├─ user_text · session_watch · register · correction · ambiguity · assumptions · notlearn
  ↓
【组装注入】renderInjectedContext()
  ├─ 稳定段（systemPrompt section / context）：
  │    人格 · 立场 · 语感 · 缺口 等低频变化内容
  ├─ 动态段（hidden note 进 messages）：
  │    准则本 · 资料提示 · 主题 wiki 附注 · 假设台账 · 技能提示 · 语用模式
  ├─ 预算控制：round_budget / budget / injectMaxInstances / maxInjectChars
  ↓
模型输出
  ↓
工具执行：tools · tool_when · tool_risk · tool_signals · session_watch
          · 工具护栏顺序（tools/pre-execute）：路径采集 → playbook 检查 → stance
          · web_fetch 内容自动入资料库
  ↓
轮末结算：injection_log · usage · audit · success_trace · episode · repeat_pattern
          · reflection · learning · rsi_evolve · rsi_gate / rsi_measure / rsi_ledger
  ↓
离线：dreaming · source-evolve（B 外部运行器，默认关）· pruner · backup
```

几个实现上的约束：

- `renderInjectedContext()` 是纯函数。系统提示段、`systemPrompt.context` 动态段和面板的注入数据走同一次计算。历史上两套代码各写一遍时，出现过面板显示正在注入准则本、模型实际只看到记忆摘要的问题，所以现在必须同源。
- 渲染阶段只读不写盘。宿主每次装配提示都可能多次调用渲染，如果在这里记日志，就会把注入账本写成轮询计数器。注入记账只在 pre-step 收到宿主 enter 之后的提交点（`commitInjectedStep`）写，带当轮 `payload.turn`。
- 稳定段只放低频变化的内容（立场、语感、缺口等），高频变化的内容放动态段，避免每轮改 system prompt 导致前缀缓存失效（Linger 的做法：总结作为 hidden note 随消息走，不进 system prompt）。
- 外部运行器（B）在独立进程里工作，候选包落地后由升级页读取摘要；插件主进程不启动它。
- 模块清单：152 个模块按职责分组见 [docs/module-inventory.md](docs/module-inventory.md)。每个模块是否有外部依据、依据什么，见 [docs/references.md](docs/references.md)：224 条记录覆盖 97/152 个模块，其余 55 个模块没有外部出处（工程实现、装配、配置、测试，或只引用内部方案文档），清单在 `references.md` 文末。

---

## 开发与测试

```sh
npm install
npm run build      # tsc → lib/
npm test           # 874 项单元测试
npm run eval       # 评测用例 + token 预算门禁
npm run e2e:host   # 真宿主多轮 E2E（本机 DSH 安装 + 临时 DSH_HOME + 本机 mock 模型，不碰真实数据）
npm run check:docs # README 防漂移：规模数字（模块/行数/路由/工具/测试数）+ 本地链接 + 关键能力覆盖
```

`npm run eval -- --update` 在确认结果变好后重写基线。

测试覆盖宿主契约、路由鉴权、POST JSON 协议、SSRF 钉 IP（抓取前解析并只连接 DNS 校验过的 IP）、事件接线、已提交注入快照；`e2e:host` 跑两轮加工具调用，并断言快照和 id 唯一性。TypeScript 开了全严格模式：`strict`、`noUncheckedIndexedAccess`、`noUnusedLocals`、`noUnusedParameters`、`verbatimModuleSyntax`、`erasableSyntaxOnly`。工具 schema 的固定开销和单次调用输出上限由 `eval` 卡。

本地安装或升级：

```sh
node scripts/deploy.mjs          # build → pack → 清 pnpm 缓存 → 装进 desktop profile → 逐文件 sha256 自检 → 补 profile bundles
node scripts/deploy.mjs --check  # 只自检，不改文件
```

`deploy.mjs` 在装进 profile 后会检查 `dsh.profile.bundles` 是否包含 `dsh-cognition-engine`，缺了自动补上。装完需要重启 DSH。CI 在 `.github/workflows/ci.yml`（windows-latest）上跑 `npm ci --ignore-scripts` → `npm run build` → `tsc --noEmit` → `npm test` → `npm run eval` → `npm run check:docs`；`e2e:host` 需要本机 DSH，不进 CI，发版前手动跑。

发版前按六步走，不可跳步：① 卸载验证 ② 兼容性检查 ③ 代码优化 ④ README 覆盖检查 ⑤ 在真实入口点一遍 ⑥ 发布。第⑤步是硬性要求，测试全绿不等于功能能用；0.9.0 就因为准则本的按钮没接、只写了接口，测试全绿发出去之后 40 分钟内补发了 0.9.1。详细清单见 [PUBLISH.md](PUBLISH.md)。

---

## 设计依据

设计决策的调研、实验和没采纳的方案都在 `docs/` 里。几条影响比较大的：

- **准则不能整篇重写**：Dynamic Cheatsheet 在 AppWorld 上逐轮整篇重写，准确率从 66.7% 掉到 57.1%（低于不 adapt 的 63.7%），结论是改外部结构化存储。ACE 的增量方案比整篇重写高 13.4 个点，离线延迟低 82%。所以是条目化存储加单条增删。
- **坏条目的伤害大于好条目的收益**：ACE 每轮注入有害反思时准确率 66.7%，低于基线 70.7%；改成每 5 轮注入一次回到 76.1%。所以蒸馏只产候选，有门控和待审/影子观察。
- **套话的增益为零**：Dynamic Cheatsheet 的 DC-∅ 对照里，只换指令格式、不给任何经验就能涨十几到三十个点（AIME24 从 23.3 到 36.7；等式配平从 50.0 到 88.0）。所以每条准则必须带只有这个用户或项目才知道的信息；评测台里 `playbook.gate` 检查套话写不进去。
- **阈值不直接照搬论文**：去重从 0.70 一刀切改成三档（归一化完全相同直接拒；差几个字：余弦 0.759 / LCS 0.87；同义改写：0.694 / 0.60；意思相同措辞不同：0.522 / 0.59；无关：0.000 / 0.16）。冲突阈值取综合相似度 0.38，同一句改否定词可达 0.915，而项目里真实准则两两最高 0.173；再加 NegEx 式作用域比对。
- **RRSI 只借机制**：论文给的是机制方向；本机真实校准仍未通过，论文结果不是本插件的收益证据。

常用文档：

| 文档 | 内容 |
|---|---|
| [docs/plan-engineering-upgrade.md](docs/plan-engineering-upgrade.md) | S1–S15 受限 RRSI 升级的工程方案与范围 |
| [docs/plan-s15-frontend-upgrade.md](docs/plan-s15-frontend-upgrade.md) | S15 前端升级页与学习候选页的约束、只读/隐私/验收 |
| [docs/release-0.17.0.md](docs/release-0.17.0.md) | v0.17.0 发版记录：六步门禁、市场核对、实际边界 |
| [docs/DESIGN-RATIONALE.md](docs/DESIGN-RATIONALE.md) | 设计依据汇总（阈值、段边界、注入同源等） |
| [docs/module-inventory.md](docs/module-inventory.md) | 152 个模块按职责清点 |
| [docs/references.md](docs/references.md) | 224 条记录（主表 + RRSI 升级补充 + 2026-12-29 补齐），覆盖 97/152 个模块；其余 55 个无外部出处 |
| [docs/capability-boundaries.md](docs/capability-boundaries.md) | 能自定义什么、不能自定义什么，以及代码层的边界 |
| [docs/topic-research.md](docs/topic-research.md) / [docs/topic-research-oss.md](docs/topic-research-oss.md) | 为什么删掉自动聚类 |
| [docs/register-research.md](docs/register-research.md) | 场合判定的依据和踩过的两个坑 |
| [docs/structmem-integration.md](docs/structmem-integration.md) | 事件级结构（StructMem）的接入说明 |

---

## 参考与致谢

机制设计来自下面的论文和项目。只借鉴了思想，没有复制代码，所有实现都是重新写的；源码注释里逐条标注了哪段逻辑依据哪篇。`docs/references.md` 是完整索引：224 条记录（主表 130 + RRSI 升级补充 5 + 2026-12-29 补齐 69 + 20），覆盖 97 个 `src/*.ts` 模块；其余 55 个模块没有外部出处（工程实现、装配、配置、测试，或只引用内部方案文档），没有硬凑引用。`test.ts` 注释中的论文编号与已有条目重复，不按测试文件单列。

### 记忆与存储

| 来源 | 借了什么 |
|---|---|
| [LongMemory](https://github.com/CaviraOSS/LongMemory) | 双时态模型：`validFrom/validTo` 与 `recordedAt/supersededAt` 两条时间轴；半开区间判定；闭合区间不改内容指纹与 id |
| [StructMem](https://arxiv.org/abs/2604.21748)（ACL 2026） | 事件级结构：共享时间锚的兄弟条目一并带出（`sameEvent`） |
| [MemGPT / Letta](https://github.com/letta-ai/letta) | 记忆分层与分页（对照参考） |
| [A-MEM](https://arxiv.org/abs/2502.12110)（NeurIPS 2025） | 卡片盒式动态链接；`linkedBy` 记录为什么连上它 |
| [MemoryBank](https://arxiv.org/abs/2305.10250)（AAAI 2024） | 遗忘曲线 +「被召回即增大强度」；公式从指数改成幂律 |
| [FSRS](https://github.com/open-spaced-repetition/fsrs4anki) | 记忆强度衰减公式 `R=(1+19/81·t/S)^(−0.5)`，加 0.2 下界 |
| [SoMem](https://arxiv.org/abs/2611.11929) | 不可变 Source 层只追加；改写发生在 Topic 文档，Source 只作为证据被引用 |
| [Doyle, A Truth Maintenance System](https://dspace.mit.edu/handle/1721.1/6197)（AI 1979） / [W3C PROV-O](https://www.w3.org/TR/prov-o/) | 撤回信念沿依赖网络传播（准则的 `evidence` 状态：intact / weakened / orphaned）；推导关系一等化 |

### 准则、学习与反思

| 来源 | 借了什么 |
|---|---|
| [ACE: Agentic Context Engineering](https://arxiv.org/abs/2510.04618)（ICLR 2026） | 一条式条目 + 双向计数；LLM 只产候选，合并、去重、淘汰交给确定性代码 |
| [Dynamic Cheatsheet](https://arxiv.org/abs/2504.07952)（EACL 2026） | 分节 + 使用计数 + 长度预算；DC-∅ 对照引出套话和私有性校验 |
| [Mem0](https://arxiv.org/abs/2504.19413) | ADD / UPDATE / DELETE / NOOP 四分类；写入前先检索候选 |
| [ExpeL](https://arxiv.org/abs/2308.10144)（AAAI 2024） | 从经验对比提取「洞察」并带计数 → 准则本与 `helpful/harmful` |
| [Voyager](https://arxiv.org/abs/2305.16291) | 技能必须验证才能入库；外部导入进 `pending` 人工确认 |
| [ReasoningBank](https://arxiv.org/abs/2509.25140)（ICLR 2026） | k=1 检索就够；降级门槛「样本 ≥5 且好评率 <0.3」 |
| [Hegelion](https://github.com/Hmbown/Hegelion) | 三段式 THESIS → ANTITHESIS（矛盾/证据成对）→ SYNTHESIS |
| [Self-Refine](https://github.com/madaan/self-refine) / [Reflexion](https://arxiv.org/abs/2303.11366) | 生成 → 自评 → 重写；反思写回记忆供下次使用 |
| [Generative Agents](https://arxiv.org/abs/2304.03442) | 记忆 → 反思 → 回写记忆的闭环 |
| [memoripy](https://github.com/caspianmoon/memoripy) | 准入管线：噪声过滤、敏感数据隔离、指令注入拦截、权威冲突判定 |
| [Oblivion](https://arxiv.org/abs/2604.00131) / [PATH-Bench](https://arxiv.org/abs/2608.01149) | 衰减驱动激活、规则类记忆不删除；FGT（遗忘）指标和「加了记忆反而变差」的实测证据 |
| [s1](https://arxiv.org/abs/2501.19393) / [PRISM](https://arxiv.org/abs/2602.01532) / DiscoBench (arXiv:2606.27669) | 纠正识别与追问成本比的依据；检测和澄清是两种能力 |
| [COMPASS](https://arxiv.org/abs/2510.08790) | 规则版战略监察（loop / failure 两类提示；不做收尾判断） |
| [Rasa FallbackClassifier](https://github.com/RasaHQ/rasa/blob/main/rasa/nlu/classifiers/fallback_classifier.py) / [KeywordIntentClassifier](https://github.com/RasaHQ/rasa/blob/main/docs/docs/components.mdx) | 场合判定：关键词命中置信度 1.0 不进打分；双阈值兜底 |
| [Chat Discrimination for Intelligent Conversational Agents](https://aclanthology.org/W18-3004/)（ACL RepL4NLP 2018） | 场合判定的任务定义（未用其模型） |

### 检索与文本

| 来源 | 借了什么 |
|---|---|
| [BM25 — Robertson & Zaragoza (2009)](https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf) / [Lucene LUCENE-6789](https://issues.apache.org/jira/browse/LUCENE-6789) | `bm25Score()` 的 IDF、TF 饱和、长度归一；参数在 212 个真实章节上网格搜索定为 k1=1.2 / b=0.5 |
| [Lucene CJKBigramFilter](https://lucene.apache.org/core/9_0_0/analysis/common/org/apache/lucene/analysis/cjk/CJKBigramFilter.html) | 中文按二元组切分；`tokenize()` 的 bigram 加虚词过滤 |
| [NegEx — Chapman et al. 2001](https://doi.org/10.1006/jbin.2001.1029) / [ConText — Harkema et al. 2009](https://pmc.ncbi.nlm.nih.gov/articles/PMC2757457/) | 否定触发词、作用域、终止规则；时间性/假设性/经验者三个维度 |
| [Wixted & Ebbesen 1991](https://doi.org/10.1111/j.1467-9280.1991.tb00175.x) / [Rubin & Wenzel 1996](https://doi.org/10.1037/0033-295X.103.4.734) | 幂函数比指数拟合更好 |

### 自演化与个人化（RRSI 升级，0.17.0）

| 来源 | 借了什么 |
|---|---|
| [RRSI: Regularized Recursive Self-Improvement of Agent Harnesses](https://arxiv.org/abs/2609.24972v3) / [google-research/rrsi](https://github.com/google-research/rrsi)（Apache-2.0） | 受限 RRSI 的机制方向：反馈驱动候选、留出评估与噪声下限 δ、成本/频率/隐私门、anytime-valid 监控与回滚边界。只借机制，未复制代码；本插件是 TypeScript 零依赖本地实现；论文结果不是本插件收益证据，本机真实校准仍未通过（`insufficient`） |
| [LongMemEval](https://arxiv.org/abs/2410.10813)（ICLR 2025） | 五维个人化评估维度（信息抽取 / 多会话推理 / 时序推理 / 知识更新 / 拒答）作本地夹具设计参考；官方 judge benchmark 不进门控 |
| [Hyperband](https://arxiv.org/abs/1603.06560)（JMLR） | 多保真评估调度方向（L0/L1/L2 回退）；不是候选接受或回滚收益的证明 |
| [OpenFeature](https://openfeature.dev/) | 开关状态/评估上下文规范参考（S15 B 开关的只读展示与严格布尔校验）；不是运行时依赖 |
| [HAI Guidelines](https://doi.org/10.1145/3290605.3300233)（CHI 2019） | 界面可忽略、可纠正、后果可见的方向（回滚按钮、账本与原因可见）；不是后端校准证据 |

### 特别说明

- 作者是 AI：本项目主体由 DeepSeek V4.1-Flash（1017）完成；S0–S15 受限 RRSI 升级（自演化后端、升级页、学习候选页修复）由 DeepSeek V4.1-Flash（1214）完成。
- 上述项目仅用于理解机制；代码、测试与文档均为原创实现，没有包含它们的源码片段。如果某位作者认为借鉴过度，请开 issue，会调整或移除。

---

## License

MIT

---

## English

> This repository was written by an AI. The main body — design, code, tests, research, docs, release steps — was produced by **DeepSeek V4.1-Flash (1017)** in a "wishful programming" loop; the **S0–S15 constrained-RRSI upgrade** (self-evolution loop, Upgrade page, Learning Candidates fix) was done by **DeepSeek V4.1-Flash (1214)**. The human proposed the wishes and checked the claims.

`dsh-cognition-engine` is a memory and learning plugin for DeepSeek Harness. It keeps everything in plain JSON/JSONL files under `~/.dsh/cognition-engine/`, uses no external database and has zero runtime dependencies. Current version: 0.17.0.

The plugin is organised in layers: bitemporal facts in memory, verified rules in a playbook, long documents and web pages in a source library, multi-step procedures in a skill library, and goals / judgment criteria / voice in stance and voice stores. Before each turn it assembles the relevant parts into the system prompt or a hidden dynamic note.

### Install

Requires DeepSeek Harness, Node.js ≥ 22 and Git. `engines`: Node ≥ 22, DSH ≥ 0.2.1-rc.2 and < 0.5.0.

```sh
dsh plugin --profile desktop add dsh-cognition-engine
```

After a restart the sidebar shows a single **认知引擎** entry. Everything is unlocked by default; a memory read lock can be enabled in Settings with a user-chosen token.

### Memory

Each fact has two time axes: world time (`validFrom` / `validTo`) and transaction time (`recordedAt` / `supersededAt`). Superseding a fact closes the old interval and marks `supersededBy` without deleting the old row, so `cognition_recall` can answer four ways: `strict` (currently true), `historical` (true at a time), `belief` (what was known then), `associative` (no time filter). `fuse: true` routes recall across memory, sources and playbook with RRF.

Before writing, four admission checks run: filler, secrets/card numbers, prompt injection, and low-authority overriding high-authority. `source` is the claimed origin and `origin` is the actual write channel, fixed by code. Memories decay with a half-life of 168 hours by default (power law), can be merged (`mergedInto`) or manually corrected, and are organised under human-defined topics. Conflict hints use combined similarity (threshold 0.38) plus NegEx-style scope checks. Segment summaries seal the raw transcript in `verbatim`; `withSource: true` returns up to two originals, and raw text is never injected each turn. StructMem adds event-level grouping by shared time anchor (`sameEvent`). Retrieval is lexical (BM25 with Chinese bigrams plus LCS), not vector search.

### Playbook and reflection

The reflection engine runs THESIS → ANTITHESIS → SYNTHESIS strictly in sequence (three model calls), is off by default, and has a fail-closed rule: no contradiction/evidence pair means no synthesis. Playbook entries look like `[id] helpful=n harmful=m :: text`; feedback is written back from the next user turn (`autoFeedback`, on by default). Rules can expire (`validTo`), must carry an environment to be promoted, start as `tentative` when they come from a single correction, are checked for conflicts before deduplication, and can go through a shadow period (default 21 days) before injection. The CPE regression gate (`cpeStrictGate`, on by default) keeps new rules in shadow when the regression sample is insufficient. A bounded character budget (default 700) is used for playbook injection and omitted entries are reported, not dropped silently. By default only the index (id + title) is injected; full text is fetched via recall.

### Learning

Corrections are classified as replacement, criterion, intent or non-correction; questions and discussions do not trigger learning. A cost ratio decides whether to ask before acting. Contrast evidence compares rule diffs against a previously accepted turn. Success traces are stored on explicit user confirmation (final output only, no chain-of-thought). Skills are natural-language steps, distilled from successful traces after a five-class defect check and gated; selection uses Thompson sampling, and matching uses surface triggers plus step structure (`0.7×surface + 0.3×structure`) with a grey zone that shows names and scores without injecting steps. External skills imported from SKILL.md or skills.sh land in `pending` and require human review.

Sources are append-only with a sha256 chain. `web_fetch` pages are auto-archived (http(s), ≥400 chars, deduplicated by content hash; `autoArchive: false` disables), and `cognition_web` only fetches whitelisted domains respecting robots. Online learning has three levels: off, quick study, and deep research (multi-source cross-checking with token-F1 and numeric/polarity rules; a single source is not enough). Learning candidates are typed fact / rule / skill, each anchored to a quote (`sourceId#block`); unresolvable anchors never enter the queue. Auto-accept is on by default (`autoAccept`); failed candidates become `rejected` with a reason. The "do not learn" filter has hard and soft classes, and a weekly learning budget uses `W = clamp(ceil(N×1%), 4, 12)`.

### Persona, stance and voice

Persona has a persona block (budget 600 chars) and a user profile block (500 chars); changes need a proposal and a user confirmation, keep snapshots and can be rolled back. The `边界：…` line is locked. Stance contains goals, preferences and prohibitions; it is never scored. Prohibitions reject violating learning candidates before storage. Voice samples come only from Bilibili public endpoints (read-only; Zhihu/Tieba return 403 and are not bypassed), go through six filters, are deduplicated by source, and are injected within 120 chars / 3 items.

### Constrained RRSI self-evolution (0.17.0)

A feedback/failure signals → candidate (playbook retire/revive, skill add/archive, path rule, stance rule, small persona diff) → local holdout replay / calibration → gate → ledger + snapshots → automatic rollback on anytime-valid negative signals. Evaluation records are written for playbook, path_rule, stance_rule and skill; persona explicit corrections are applied per contract after hard gates, human and concurrency checks. Candidates that are accepted auto artifacts can be rolled back; a persona modified by hand (`afterHash` mismatch) is not overwritten.

Feature switches use `featureModes` with `auto` / `on` / `off` (default `auto`; a deterministic gate decides per run and records the reason; missing data only means this run does not act). The single new manual switch that defaults to off is B: `rsiSourceEvolveEnabled` (default `false`).

B is an external runner (`scripts/source-evolve/run.mjs --tick|--watch`, scheduled via `install-scheduler.mjs`): it reads the switch and exits immediately when false; when true it claims a queued task, creates an isolated git worktree, runs baseline and regression, and produces a candidate package. Only `ready_for_review` packages are announced; nothing is auto-merged or auto-published. It depends on a working `dsh headless` profile and approval setup; failures are reported rather than left hanging.

Real-data calibration has **not** passed: startup auto-calibration reports `sampleCount=0 / calibrated=false` (`insufficient`, needs at least 10 local real holdout samples). An earlier offline replay of 44 holdouts gave ΔS≈0.045, δ≈0.979, interval containing 0. The statistical gate admits nothing until calibrated; no benefit claims are made.

### Interface

Sidebar entry: 认知引擎. 10 groups / 14 pages: 注入, 漫游 (group chat view with desktop floating window controls), 记忆, 规则, 经验, 收件 (资料库, 学习候选), 观察 (沉淀, 人格, 超级代理, 升级), 技能, 高级 (25-item read-only diagnostics browser), 设置. Page data goes over HTTP and is not added to model context; the Upgrade page is a read-only summary and does not call a model. The 学习候选 page shows total / pending / accepted / rejected counts and filters; when pending is zero but history exists it shows history instead of an empty state.

### References and coverage

The full citation index is [docs/references.md](docs/references.md): 224 records (130 in the main table + 5 in the RRSI supplement + 69 + 20 added on 2026-12-29), covering 97 of the 152 `src/*.ts` modules. The remaining 55 modules have no external source (engineering implementation, wiring, configuration, tests, or only internal design docs); the list is at the end of that file. No citations are invented for modules that do not have them.

### Honest limits

- Real-data calibration is not through; no benefit claims.
- B is off by default; source-level evolution produces `ready_for_review` candidates only.
- Single-writer storage: a file lock does not prevent lost updates from two DSH instances holding separate memory snapshots. Write from one window.
- Single-machine local JSON files; export is a full snapshot, import replaces everything.
- Checksums catch byte corruption, not semantic corruption; snapshots are the fallback.
- The lock is an HTTP shared secret, not encryption; data on disk is plaintext.
- Reflection is off by default (three model calls per reflection when enabled).
- Voice sampling only reads Bilibili public APIs; samples may be scarce.
- The sediment layer is weakly supported (self-invented dimensions); it runs under `auto` gating and can be turned off.
- A batch of thresholds is empirical, not calibrated.
- Lexical retrieval, not vector; degrades past a few thousand blocks.
- Skills are natural-language steps, not executable code; external skills require human review.
- No cross-project knowledge transfer yet.
- Character register classification only records (40-char prefix) and does not change injection.
- `index.ts` is still large: 4,002 lines (2026-12-19; down from 11,525).
- Verified on Windows + Node 22.23.2 + DSH 0.4.x (desktop profile), 2026-12-29, v0.17.0; Linux/macOS and older hosts were not verified this round.

### License

MIT.
