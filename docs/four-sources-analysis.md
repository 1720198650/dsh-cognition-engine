# 四份来源的结构与数据（2026-12-11）

> 用户给了 4 个来源，要求「细细研究，有意思的结构、数据放进升级想法档案」。
> 已全部读完并落库：`src-140` ~ `src-143`
>
> | 来源 | 类型 | 核心 |
> |---|---|---|
> | arXiv:2604.10923 | ACL 2026 Main | **Mem²Evolve**：双记忆协同进化（资产 + 经验） |
> | arXiv:2512.18746 | 预印本 | **MemEvolve**：记忆架构的元进化（四组件基因型） |
> | MiniMax-AI/minimax-code | 开源项目 + arXiv:2612.13801 | **三层效率**（Token / Attention / Leverage） |
> | aoci-spec/aoci-code | 开源项目（Go） | **Git 版本化代码库索引**（F/R/A/S 一行一文件） |

---

## 一、MiniMax Code：三层效率框架（最有用的度量）

### 1.1 那个关键数据

> 同一 **M4 checkpoint**、**8 个主流 coding harness**、**230 个任务**：
> 顶尖分数收敛，但**每任务 token 成本相差近 3 倍**。

这句话直接否定了「harness 只是薄包装」。同一个模型换个壳，成本能差三倍，而分数差不多。

### 1.2 三层效率（原文定义）

```
whole-system efficiency = accepted work per unit of scarce resource
                          under a non-inferiority quality gate
```

注意「non-inferiority quality gate」——**先保证质量不劣于基线，再谈效率**。不然"省 token"可以靠偷懒做到。

| 层 | 定义 | 工程做法 |
|---|---|---|
| **Token Efficiency** | 消除**二次上下文重读**（quadratic context re-reading） | PTC + cache-friendly auto-compaction |
| **Attention Efficiency** | 通过**不对称模型协调**让开发者不必多窗口监督 | 子 agent 分工（explore/worker/verifier）、Bunny 协调器 |
| **Leverage Efficiency** | 把验证过的流程打包成**可复用 skills / plugins / Mini Apps**，跨任务复利 | 插件 + Skills + Mini Apps |

**结果**：用 **少 57% 的 token** 达到 Claude Code 的前沿质量（每任务成本不到一半），且**没有任何 harness 在更少 token 上得分更高**。

### 1.3 最值得抄的机制：PTC（Programmatic Tool Calling）

```
不再一轮一次工具往返 → agent 在 QuickJS WebAssembly worker 里写沙箱 JS 程序
→ 批量并发调 read/grep/glob/web_fetch
→ 在本地过滤大输出
→ 只把紧凑结构化结果送回模型上下文
```

配套：`store`/`load`（多步状态留在提示历史之外）、`scripts`（可复用脚本）。

**这就是「用代码代替往返」** —— 一次程序执行替代 N 次工具往返，token 省在"不用把中间结果搬进上下文"。

### 1.4 其他可抄的

- **cache-friendly auto-compaction**：摘要长轨迹时**保留可直接复制的命令**和**已排除的死路**（不是丢掉一切）
- **`/btw` 并发侧问题**：从**最新已提交的会话边界**问侧问题，不打断不污染主对话
- **Bunny 协调器**：SQLite working-state ledger + segment compaction + Spaces + 委派 Assignments + 交付物浏览器
- **渐进式工具披露**：MCP 工具 >64 个时用 `tool_search` 按需加载 schema
- **24 小时后台命令**

---

## 二、AOCI-CODE：一行一文件的索引格式（最值得抄的结构）

### 2.1 F/R/A/S 格式

真实条目（来自该项目自己的索引）：

```
atomic.go[CG9L]:
  F:Provides durable replace CAS, create CAS, atomic writes, and no-clobber recovery moves
  R:code:internal/fs/atomic_exchange_linux.go, atomic_exchange_windows.go, lock.go
  A:AtomicWrite, AtomicWriteCAS, AtomicCreateCAS, AtomicMoveCAS
  S:Native publication never degrades to an overwriting rename; on a race, unsafe type,
    or unverifiable bytes, preserve third-party state
```

| 字段 | 含义 |
|---|---|
| **F** | 这个文件**负责什么**（responsibility） |
| **R** | 必须和它**一起读什么**（强关联） |
| **A** | **调用方依赖什么**（公共契约） |
| **S** | **从代码推不出来、但绝不能搞错**的（约束/不变量） |
| **[CG9L]** | 标签：**层 / 域 / 重要性 / 大小** |

**S 字段是精髓** —— 它记录的是「代码里读不出来、但改坏了会出事」的东西。比如「原生发布永不退化成覆盖式 rename；遇到竞态、不安全类型或无法验证的字节时，保留第三方状态」。

### 2.2 规模数据（很实在）

| 项 | 数值 |
|---|---|
| 首次建索引 | **约 1 小时 / 20 万行代码** |
| 实用上限 | 是**索引大小**而非行数 |
| 实例 | **70 万行**商业系统 → 索引约 **300K tokens** |
| 能接管 | 约 **50 万行**以内的既有代码库 |

### 2.3 治理结构

```
aoci.txt         Root —— 声明索引构成与激活入口
aoci.meta.txt    Meta —— 标签字典 + FRAS 规则 + 撰写约束
aoci.code.txt    Code —— 模型撰写的条目
aoci.database.txt 可选 —— 表级条目
```

三阶段：**治理下建索引 → 动手前先读 → 验证后维护**。因为都是纯文本且在仓库里，**Git 天然版本化**（可 diff / review / 回滚）。

### 2.4 与 CodeGraph 的分工（这句话值得记住）

- CodeGraph = 符号/调用图，agent 提问时返回**精确源码与调用路径** → **精确查找工具**
- AOCI = 模型写「每文件一行，干什么/连着谁/什么不能坏」 → **先懂系统**
- **两个一起用**：索引懂系统，CodeGraph 干活时取精确代码

---

## 三、Mem²Evolve：资产必须过测试才入库

### 3.1 双记忆

**Asset Memory = Agent Bank + Tool Bank**

| Bank | 条目字段 |
|---|---|
| Agent Bank | `role`（身份）+ `expertise`（专长）+ `suggestions`（行为策略建议）+ `tools`（可用工具集）｜借鉴 Anthropic Agent Skills |
| Tool Bank | `name` + `description` + `implementation code` + `I/O docs`｜遵循 MCP |

**Experience Memory** 每条：`title` + `context` + `applicable use cases` + `core distilled knowledge`
其中 knowledge 分两类：**Agent Experience**（从轨迹反思来的战略洞见）+ **Tool Experience**（从工具创建/调试蒸馏的实现指南）

### 3.2 前向推理：Reuse first, Create on demand

```
任务规划（分解成子任务）
  → 资产招募（相似度 vs 置信阈值）
      超阈值 → 复用（agent 取 top-1；tool 取 top-k，避免文档撑爆上下文）
      低于阈值 → 创建（工具创建用「经验增强生成」：子任务 + 网页搜索 + 相关经验）
  → 执行（ReAct）
```

### 3.3 后向进化：**资产验证（最该抄的一条）**

> 「**正确回答不保证资产健壮**」→ 所以走 **Self-Correction Loop**：
> 用 critique **合成测试用例** → 执行资产验证 → 失败则按失败原因修订 → 重新生成测试 → **全过才入库**

这一条直接点破我们插件的漏洞（见第五节）。

### 3.4 经验进化：成功和失败分开处理

- 成功 → **成功泛化**：抽象高层指南 / 协调模式 / 实现范式
- 失败或需大量调试 → **失败诊断**：编码**反模式**与**失败—修复对**

### 3.5 关键数据

| 项 | 数值 |
|---|---|
| 平均 Pass@1（8 基准 6 类任务） | **70.24%** |
| vs 最强 capability-centric（Alita） | **+6.46%** |
| vs experience-centric（AFLOW） | **+11.80%** |
| vs naive-LLM | 最多 **+18.53%** |
| **只给 Web Search 起步，GAIA** | 纯经验式基线最多 **+1.28%**；Mem²Evolve **+57.84%** |
| AIME24/25 | AFLOW 只有 AIME25 +3.33%、AIME24 无提升；Mem²Evolve **+10.03% / +13.33%** |

**消融（掉点排序）**：

| 去掉什么 | 掉多少 |
|---|---|
| **Tool Creation** | **-10.28%** ← 最大 |
| Agent Memory | -4.73% |
| Tool Memory | -3.13% |
| Expert Agent Creation | -1.72% |

**经验指导资产创建的效果**：

- AIME24/25：调试迭代次数减少近 **68%**，first-pass validity 超 **82%**
- GAIA：first-pass validity 相对无经验指导提升 **56.0%**

**记忆量收益递减**：少量初始记忆就拿到大部分收益，继续加收益递减。
**跨任务无负迁移**：用 GAIA 积累的异构记忆初始化，7 个目标基准全提升，约等于 25% 单任务初始化。

---

## 四、MemEvolve：现有记忆系统**不能稳定交付收益**

### 4.1 四组件抽象（记忆系统的"基因型"）

| 组件 | 做什么 |
|---|---|
| **Encode** | 把原始经验（轨迹段、工具输出、自我批评）变成结构化表征 |
| **Store** | 并入持久记忆（向量库 / 知识图谱 / …） |
| **Retrieve** | 给出任务相关的记忆内容 |
| **Manage** | 离线异步：合并、抽象、**选择性遗忘** —— 维持长期记忆质量与效率 |

四组件的实现组合 = 一个记忆系统的「基因型」。工程实现 **EvolveLab**：所有架构继承 `BaseMemoryProvider`，强制统一接口。

### 4.2 双进化

```
内环（经验进化）：固定架构下沿轨迹更新记忆状态
  反馈向量 3 个指标：task success / token consumption / latency
外环（架构进化）：
  选择：非支配排序（Pareto rank）→ 同 rank 内按主指标排 → top-k 作父代
  生成：Diagnose-and-Design
```

**Diagnose-and-Design**（关键）：
- **诊断**：用该架构自己执行批次的轨迹，提供 **replay 接口**回放，定向找
  `retrieval failures` / `ineffective abstractions` / `storage inefficiencies`
  → 产出结构化**缺陷画像**，横跨四组件定位瓶颈
- **设计**：以缺陷画像为条件，**只改模块接口内允许的实现位点**，保证兼容、把改动限制在设计空间内

### 4.3 最重要的发现：**现有记忆系统不能稳定交付收益**

把 7 个代表性自进化记忆系统**忠实重实现**后接 Flash-Searcher：

| 系统 | 结果 |
|---|---|
| **DILU** | xBench 与 WebWalkerQA 有提升，但 **GAIA 掉** |
| **Dynamic Cheatsheet** | WebWalkerQA 靠 skill condensation 有增益，但 **GAIA 与 xBench 差** |
| **ExpeL** | **三个基准全差** —— 它原本为 ALFWorld/HotpotQA 这类简单场景设计，机制不适合长程长上下文 |

> 结论：**task-aware memory design 是必要的**，没有放之四海皆准的记忆架构。

### 4.4 MemEvolve 自己：泛化且不涨成本

| 项 | 数值 |
|---|---|
| GAIA 成本 | **$0.085** vs 无记忆 **$0.086** |
| xBench 成本 | **$0.136** vs **$0.141** |
| 泛化 | 跨任务（TaskCraft 演化的架构直接用于 WebWalkerQA/xBench）、跨模型（Kimi K2 / DeepSeek V3.2）、跨框架（OWL / CK-Pro） |

**收益不是靠多花钱换来的** —— 这一句很关键。

### 4.5 进化出来的架构有三个特征

1. **agentic involvement 增加**：记忆的编码与解码越来越多**依赖 agent 决策**，而非预定义流水线
2. **层次化组织**
3. **多级抽象**

进化轨迹举例：`AgentKB`（编码存储全冻结）→ 第一轮胜出 `Meta Memory System`（保守：4 层存轨迹 + 检索时 LLM meta-guardrail 过滤）→ 第三轮 `Riva → Cerebra`：不仅蒸馏文本洞见，**还蒸馏可复用工具**，并加入**周期性记忆库维护**。

---

## 五、对照我们的插件（这才是重点）

### 5.1 我们的技能蒸馏**没有验证环节** —— 这是最大的洞

**现状**（`src/auto_scheduler.ts`）：
```
≥3 条同簇轨迹（LCS ≥0.6）+ 步骤 ≥2 + 30 分钟冷却 → skills.add()
```
**没有任何验证** —— 攒够次数就直接入库。

**Mem²Evolve 说**：「**正确回答不保证资产健壮**」，所以资产必须过 **自合成测试** 才能入库，失败要修订再测。

这一条也解释了我们为什么至今零产出还觉得"机制没问题"：**我们连"什么算合格"都没定义**，只定义了"什么时候可以尝试固化"。

### 5.2 我们的 Skill 结构 vs Mem²Evolve 的 Agent Bank

| 我们有 | Mem²Evolve 有 | 缺什么 |
|---|---|---|
| `name` | role 的一部分 | — |
| `trigger` | suggestions 的一部分 | — |
| `steps[]` | — | — |
| `doneWhen` | — | — |
| `ruleIds` | tools 的一部分 | — |
| `alpha/beta/pulls` | — | — |
| — | **expertise**（专长与领域知识） | **缺** |
| — | **tools**（可用工具集，显式列出） | **缺** |

### 5.3 我们的准则本 vs Experience Memory

| 我们有 | Mem²Evolve 有 |
|---|---|
| 准则条目 + helpful/harmful 计数 | title + context + **applicable use cases** + knowledge |
| 不区分成功/失败来源 | **成功泛化** vs **失败诊断**（反模式 + 失败-修复对）分开处理 |

**「失败—修复对」这个结构我们没有。** 我们有 `harmful` 计数，但没存"怎么坏的、怎么修好的"。

### 5.4 我们的记忆架构是**手工设计的单一架构** —— MemEvolve 说这恰恰是问题

我们的记忆层：`memory.ts`（双时态）+ `topics` + `entities` + `wiki` + `episodes` + `skills` + `sources`。

按 MemEvolve 的四组件看：
- Encode = tokenize + 抽取
- Store = JSON / JSONL
- Retrieve = `scoreQuery` 词法打分
- Manage = `dreaming`（只出建议，不自动改）

**问题**：这四件都是**写死的**。DILU 掉 GAIA、ExpeL 全差，说明**单一手工架构不能稳定交付收益**。我们没有度量过自己的记忆层到底有没有稳定收益。

### 5.5 AOCI 的 F/R/A/S → 我们的注入段

我们注入的是**准则文字**（700 字符预算）。AOCI 的做法是**每文件一行，含 F/R/A/S**。

如果我们给「模块」也写这样的索引，注入段可以变成：
```
memory.ts[C4H2]: F:双时态存储与四种召回 | R:persist.ts, util.ts | A:recall,add,supersede
  | S:validFrom 是"何时开始为真"，recordedAt 是"何时被记录"，两者绝不可互换
```

**S 字段尤其重要** —— 它记的正是我们踩过的坑（ONBRAND 自引用、`bg-l2` 不存在的 token、`result.value` 猜错结构）。这些现在散在代码注释里，没有进入注入层。

### 5.6 MiniMax 的三层效率 → 我们的预算与验收口径

我们现在的预算：准则 700 字符 + 人格 1100 字符。这是**凭感觉定的**。

MiniMax 的框架给了三把尺子：
1. **Token**：我们有没有"二次上下文重读"？有——`renderInjectedContext()` 每次装配都算一遍。
2. **Attention**：用户要不要多窗口盯？我们的面板 11 页，算不算 attention tax？
3. **Leverage**：验证过的流程有没有打包成可复用资产？技能库是，但它零产出。

**「non-inferiority quality gate」这条最该学**：先证明不劣化，再谈省。

### 5.7 PTC 思想 → 我们能不能把多次工具调用合成一次？

MiniMax 用 QuickJS 沙箱把 N 次工具往返压成 1 次程序执行。

我们的场景：`read` 多个文件、`grep` 多个模式、`web_fetch` 多个 URL —— 现在是逐个调用，每个结果都进上下文。

**我们没法内嵌 JS 沙箱**（零依赖 + 插件身份），但可以：
- 提供**批量工具**（一次读多文件、一次搜多模式），返回紧凑摘要而非全文
- 这与 `task-7`（上下文折叠）是同一个目标的两条路

---

## 六、诚实标注

- **MiniMax Code 我只读了 README**，没读技术报告 `arXiv:2612.13801` 全文。三层效率框架和那个"3 倍 token 差"数据都来自 README 里对报告的转述，**不是我从报告原文核的**。要精确引用得读报告。
- **AOCI-CODE 我只读了 README**，没读 `spec/public/` 里的规范原文。F/R/A/S 的字段含义来自 README 的示例与解释；`[CG9L]` 那四个字母（层/域/重要性/大小）**具体编码规则我没查到**。
- 两篇论文读的是 **ar5iv 镜像 HTML**（arxiv.org/html 对这两个 ID 返回 404 或不可用）。**公式与表格无法呈现**：Mem²Evolve 的相似度公式、MemEvolve 的优势函数与 Pareto 排序细节，我按正文文字理解，**没有逐符号核对**。
- 论文的绝对数字（70.24% / +57.84% / $0.085）来自 **GPT-5-chat / GPT-5-mini 底座**，**不能映射到我们**。
- MemEvolve 那篇是**预印本**（2025-12-21），没有会议接收信息。
- 我**没有读** Mem²Evolve 的附录 A（框架细节）、附录 C（提示模板）、附录 D（案例研究），也没读 MemEvolve 的附录 A（EvolveLab 实现）。提示模板以后要做"经验蒸馏"时值得单独读。
