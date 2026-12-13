# 四份来源原文精读（2026-12-11 补：官方 HTML + 规范原文）

> 上一版 `four-sources-analysis.md` 的诚实标注里写过「MiniMax 与 AOCI 只读 README」「两篇论文读 ar5iv 镜像」。
> 这一版把四份都换成了**原文**。
>
> **先说一个更正**：上一版说「arxiv 官方 HTML 对这两个 ID 不可用」——**这是错的**。
> 开了 Cloudflare One Client 之后 `arxiv.org/html/2604.10923v1` 直接返回 200（2MB，含图注）。
> 之前的 404 是网络问题，不是没有 HTML 版。

---

## 一、MiniMax 技术报告（arXiv:2612.13801）—— 54 个图表，读完了

### 1.1 效率的定义（Definition 2.1）

```
E = W / C
  W = 交付价值（verifier 接受的任务，按任务权重求和）
  C = 稀缺资源消耗
```

**三条性质**（原文）：

1. **是总量之比，不是每任务比值的平均**。原文：
   > rejected runs add zero to `W` and their full cost to the denominator, so **failing cheaply never looks efficient**

   这句是整份报告的地基。省 token 但把任务做砸，不会显得高效。

2. Token 层和 Attention 层**共用同一个分子 W**；Leverage 层用**无量纲回报**（每单位能力成本省下的 token 或分钟），三层收益可以在任务流上复合。

3. 固定 W 跨 harness 比较，得 harness gain ratio 与跨模型交互项。

### 1.2 请求成本的分解式（Eq. 5）

```
请求 = system prompt + tool declarations + accumulated history + turn input
静态前缀付 N 次；history 随 N 二次增长
```

每个机制对准一项：

| 机制 | 压哪一项 |
|---|---|
| Tool Search | tool declarations |
| PTC + 动作批处理 | request count + per-step history growth |
| compaction + 紧凑感知 | accumulated history |
| compaction-window freezing | 保 cache hit |

### 1.3 质量约束（§2.4）——**Table 2 可以直接抄成我们的验收表**

原文逻辑：放弃"低于平均效率"的硬任务会人为抬高 E，所以每个优化都必须在**显式质量门**下。

| 质量（95% CI） | 目标资源 | 判定 |
|---|---|---|
| Superior | 不更高 | **有效优化** |
| Non-inferior | 更低 | **有效优化** |
| Superior | 更高 | 质量-成本权衡；**单独报告** |
| Inferior | 更低 | 成本-质量权衡；**不是有效优化**，单独报告 |
| 跨过 margin，或未预设 margin | 更低 | **不确定门（不得声称优化）** |
| 非 superior | 不更低 | 不是优化 |

margin 必须在执行前固定，用**配对任务 bootstrap 的 95% 区间下界**检验（单侧）。

### 1.4 硬数据（这一节是全文最值钱的部分）

**Tool Search（162 个 MCP 工具）**

| 指标 | All inline | Tool Search 开 |
|---|---|---|
| 每会话 input tokens | **1,016k** | **545k**（减半） |
| 估算成本 | — | **-44%** |
| pass rate | 88.5% | 93.0%（非劣，margin 内） |
| requests/会话 | 13.3 | 16.8（+3.5） |
| call errors/会话 | 0.13 | 0.26（翻倍） |

- 162 个工具的 inline 声明 = **46,168 estimated tokens/请求**；固定预算 27.5k + ≤64 工具，超了就把扩展工具整体延后 → 降到约 **2.0k**
- 工具 schema 占总 input tokens 约 **60%**，是加权成本最大单项（约 40%）
- 1.3k 的 catalog 让首次有效工具调用**提前 39%**（request 6.3 → 3.8）
- **window freeze 把工具更新后"字节相同前缀"的比例从 0% 提到 100%**（54 对会话），uncached input 降 **95.9%**
- 代价如实写：首次有效工具调用晚约一个请求、每会话多 3.5 请求、call errors 翻倍、30 个无工具会话里 2 个触发无害搜索

**PTC（programmatic tool calling）**

| 基准 | 分数 | Tokens/run | Requests/run |
|---|---|---|---|
| 内部编码（150 任务） | 49.1 → **51.1** | 8.08M → **6.24M**（-23%） | 73.4 → **52.8**（-28%） |
| GDPval（63 任务） | 81.9 → **80.2** | 14.92M → **8.36M**（-44%） | 93.9 → **59.7**（-36%） |

- 25k–44k 的 JSON Schema 压成 **13k–17k 的紧凑 TypeScript 签名**
- 收集 25 个产品记录：3 个程序请求（共 14）vs 69 个单步请求（共 93）
- **诚实点**：GDPval 分数掉了 1.7 分且**没有预设 margin** → 按 Table 2 **不能声称是有效优化**，只能作为成本-质量权衡单独报告

**Compaction + 检索（BEAM 1M tier，8 会话 144 问题，M3.1-Flash）**

| 配置 | 主请求成本 | 每轮上下文 | 平均分 |
|---|---|---|---|
| 默认压缩 | 1.00× | 185k | 0.47 |
| 协调器 + 按需检索（触发点降低） | **0.74×** | **130k** | **0.65** |
| 同上但**关掉检索** | 0.74× | 130k | **0.47** |

**这张表最狠的一行是最后一行：光压缩不检索，分数掉回原样。** 压缩省的钱必须配检索才不亏质量。

后台压缩成本保持平坦（$0.23–0.27/会话），因为触发点降低时每次摘要的段也更短。

**八 harness 对比（同一 M4 checkpoint，230 任务）**

| Harness | 版本 | 分数% | 每任务 candidate tokens (M) | 每任务加权成本 (M) |
|---|---|---|---|---|
| claude-code | 2.1.280 | **58.18** | **48.23** | **11.16** |
| omp | 18.2.7 | 57.64 | 23.82 | 6.14 |
| **minimax-code** | 0.8.0 | 57.59 | **20.68** | **5.01** |
| opencode | 1.18.32 | 56.96 | 25.70 | 6.04 |
| codex | 0.153.4 | 56.90 | 21.31 | 5.03 |
| **deepseek-harness** | 0.2.0-rc.2 | 56.87 | 24.01 | **6.03** |
| pi | 0.80.7 | 54.19 | 17.35 | 4.21 |
| hermes | 0.18.2 | 53.89 | 23.62 | 5.62 |

- **前六名分数只差 1.31 分**（58.18 vs 56.87），**candidate tokens 差近 3 倍**（48.23M vs 17.35M）
- minimax-code 与所有顶级同行的**配对区间都跨零**（分数差异不显著）
- pi 用更少 token（17.35M）但分数落后 3.4 分
- **DSH 自己也在表里**：56.87 分 / 24.01M / 6.03M —— 比 minimax 贵约 20% 的加权成本，低 0.72 分

### 1.5 结论里两条能当判断标准的洞见

**① 哪些投资能持久跨模型代际**

> 补丁式修复（如无损参数修复）**会随模型变强被吸收**；
> 而**约束二次上下文账单的机制会跨代际、跨家族持久**：prefix-window freezing、Tool Search、browser programs、computer-use 接口、PTC。

对我们直接的意义：**准则本/注入段属于"约束上下文账单"的结构性投资；而各种"补模型短处"的规则会随模型变强失效。**

**② Leverage 层的盈亏平衡（§5.3）**

```
C_hold 随请求量 M 线性增长 → 把 M 缩小 k 倍，能力需要的复用频率就降 k 倍
```

具体：MCP 工具从 inline 到 deferred，schema 从 ~27.5k 降到 ~1.2k → **削减约 23 倍**。同一个工具，deferred 后只需要 1/23 的调用频率就能回本。

### 1.6 §8.2 六条局限（原文）

1. W 数的是 verifier 接受的任务，不是经济价值或人类完成时间；质量门继承 verifier 的盲点
2. Attention 是**折算**而非真人计时（45 点速率网格），不是给人戴秒表
3. Leverage 是**观测性的**：只离线界定上下文持有成本、只追踪目录覆盖率，**没有 Δ_c 的成对反事实估计，也没有"完成的独立任务复用"计数**
4. 只有 Tool Search 套件（和 79 任务发布门）是**执行前固定 margin** 的；PTC、感知消融、BEAM、注意力与八 harness 都是单轮或事后区间，**不声称非劣判定**
5. 部分基准与迭代有重叠（WebArena Verified 92/210 模板重叠）；八 harness 是**单次快照**
6. 价格是某一时点的 API 目录价

§5.3 还专门解释了**为什么拒绝报告 Δ_c 的经验值**：

> 第一，Δ_c 是反事实的 —— 对装了插件的用户做 naive 前后对比，会把能力价值与任务选择、用户熟练度、并发的模型/harness 更新混在一起。有效估计需要**成对的固定 margin 评估（有/无）**。
> 第二，遥测记录的是**安装（覆盖率）和原始工具调用**，不是**完成的独立任务复用**。
> 第三，人的撰写分钟数没有按包埋点。

---

## 二、AOCI 规范原文（spec/public/，20 份契约）

### 2.1 对象行的物理形式

```
object_name[tag]: F:... | R:... | A:... | S:...
```

标签是紧凑的 `A+B+C+[D]+E`，每个轴值来自**当前 scoped Meta 字典**。

- 官方 starter Meta：A/B 是固定通用词汇，**C 是数字 1–9**，无 D 字典，E 是 L/M/S/T 尺度
- **B 里的 G 表示"真正跨域"，不是"未知分类"**
- A 和 B 都保留 **Z = 证据被理解了但不属于任何命名类别**；**证据缺失或不足不是 Z**
- 例：`EG7T` 在官方 starter Meta 下是合法 Code 标签

> 我上一版说 `[CG9L]` 是"层/域/重要性/大小"——那是**从 README 猜的**。规范原文只说了轴的结构和 C 是 1–9 数字，**具体字典项含义由项目自己的 Meta 决定**，我无法从公开规范推出 `CG9L` 每个字母的确切语义。

### 2.2 程序与模型的边界（§1，最硬的一条禁令）

程序**可以**：收集确定性证据、识别目标、算指纹与身份、检测漂移、校验格式与长度、验证正式命名空间内的引用、跑现有治理。

程序**不得**：选择标签，或生成 / 预填 / 摘要 / 压缩 / 截断 / 删除 / 重排 / 改写 / 补全 F/R/A/S。

> **「机械生成草稿再由模型润色」也被禁止。** 发现问题要求模型**重读完整证据并重新生成完整条目**。

这条对我们直接适用：如果要做"模块索引自动生成"，**不能**用 AST/正则批量产出再让模型改，必须模型读完文件自己写。

### 2.3 四个字段的语义

| 字段 | 是 | 不是 |
|---|---|---|
| **F** | 一个核心功能/目的命题 | 清单、文件名的翻译、模板句 |
| **R** | 必须一起考虑才能理解或安全修改的**强关系**集合 | 完整依赖图；工具性依赖（日志/通用工具/框架内置）不列 |
| **A** | 稳定的对外访问或外部依赖的契约 | 所有方法/字段/调用者清单；内部私有符号不列 |
| **S** | 高熵的**系统约束**认知 | 时间、历史、版本、普通解释、F/R/A 的重复 |

R 的新 Volumes 条目用 `code:<repo-relative-path>` 或 `database://<source>/<namespace>/<table>` 精确身份，或 `-`。**唯一裸文件名不是写入别名，永不静默补全。**

### 2.4 S 的铁律（双问）

写每条 S 之前问：

1. **这条陈述真的无法从前面四层（文件名 + 标签 + F + R + A）推出来吗？** 只有"否"才可写。
2. **删掉它，会不会让模型错误地修改代码、数据或生命周期？** 只有"会"才可写。

等价短问：**「没有这条，模型会不会做错？」**

### 2.5 S 该装什么（高熵清单）

- 违反会出事故的**文件级操作约束**（备份要求、不可修改项、执行顺序）
- 本文件中**违反统计默认实践的例外**
- **隐式跨文件/跨语言契约**（两个常量必须保持一致；A 的行为依赖 B 的配置）
- **付过代价的教训，用当前机制陈述，不带时间叙事**
- 本文件明确**不支持 / 不允许 / 必须保留**的必要边界
- 其他当前事实，无法从文件名/标签/F/R/A 推出但修改前必须知道

**高重要性对象（C6 以上）在写 `S:-` 之前必须看过三处**：接口背后的实现与包装它的切面/过滤器/拦截器；它执行或喂的 SQL/模板/脚本及覆盖它的配置；其持久化路径上的缓存/事务/软删除/唯一性规则。

> **C7 以上写 `S:-` 等于声明"作者看过了，没有修改者会搞错的东西"；没看就写 `S:-` 和编造 S 一样错。**

### 2.6 S 长度配额（按 C 重要性）

| 档 | 上限 |
|---|---|
| C9–C8 | **600 字符** |
| C7–C4 | **200 字符** |
| C3–C1 | **50 字符** |

**两道机器门，故意不同分辨率**：

- **curation-discipline 门**：计码点、汇总 S 变体，**warning 级**，双向遵守声明
- **Volumes v1 对象门**：**error 级**，超配额 Volume 直接不可加载（连 Verify/Check/Guide/Maintain/Overview 一起停）

**error 门只在声明比默认更宽松时才遵守** —— 这个不对称是故意的：

> 如果 error 门遵守收紧，操作者缩小自己的 Header 会让**已持久化的 Volume 立刻不可加载**，只能手改 Meta 恢复。加了地板之后，任何声明只会放宽门，今天能加载的东西升级后不会失败。

### 2.7 硬风格约束（永不许写，哪怕在配额内）

- **时间信息**（版本号、日期、修复痕迹、演化叙事）—— validator 对机器拥有的叙事词汇告警
- 删掉也不会让模型出错的解释性内容
- **变更历史**：属于版本控制；写进索引的历史**会腐烂成错误信息**
- **写当前累积状态**——文件现在是什么，不是发生了什么；**永不补丁式增量**
- 单行；长内容用分号连接
- **不写你不确定的。错的 S 比缺的 S 更有害，因为模型信任它并跳过验证。**

### 2.8 校准示例（原文）

```
main.go[CRT9OT]: F:Process entry | R:internal/cli/root.go | A:- | S:In MCP mode stdout carries only the JSON-RPC protocol stream; logs must go to stderr

atomic.go[FAT9AT]: F:Atomic write | R:- | A:AtomicWrite | S:The temp file must live in the same directory as the target; the original file must survive a failure
```

**改写示例（好坏对照）**：

| Bad | Good |
|---|---|
| `S:This change fixed a parsing bug; it now uses a new regex` | `S:The three regexes match the platform implementation character for character; changing either side requires three-way sync and a differential test first` |
| `S:This is the configuration loading module` | `S:A missing file uses built-in defaults without error; corrupt JSON errors with a manual-repair hint; .aoci stays on the exclusion list to prevent self-ingestion` |
| `S:This file will support multi-tenancy later` | `S:-` |
| `S:This file has no remote upload capability` | 系统级能力边界→放 Header；无关评论→不写；若"必须禁止远程发送且违反会泄密"→`S:All data is written only to the local repository; adding a remote send path is forbidden` |

### 2.9 路径处理（`aoci-index-format-v1.txt`）

- 目录 section header 里的绝对路径是**结构坐标**（创建时的历史文本），**不是运行时根、不是源码访问路径、不是对象身份**
- 0.2.0 起新写入用中性根 `/<repository>`，所以**新索引不含作者目录**；`<` `>` 在 Windows 保留，所以它总靠重定位解析
- 克隆/移动仓库**不需要重写索引**；读时把历史 section root 逻辑重定位到当前运行时根
- **映射不安全就 fail closed，不猜**
- 一个真实的历史坑：`#` 开头的文件名与注释歧义 —— 0.2.0-rc1 之前把每个 `#` 行当注释却照样写入，导致**每轮维护追加一份副本**；现在读者取 section 内最后一个 `#` 命名条目，写入时清掉早期副本

---

## 三、两篇论文的图表版补读

官方 HTML 拿到了（2604.10923 首次抓取超时，第二次成功；2512.18746 350KB 正常）。这一节只写**上一版没有的、来自图表的信息**。

### 3.1 Mem²Evolve（2604.10923）的图表

- **Figure 2**：双记忆 + 两阶段任务循环的整体架构图（Asset Memory / Experience Memory 并列，前向推理 ↔ 后向进化形成环）
- **Figure 6**：Agent Bank 条目示例（role / expertise / suggestions / tools 四段的实际写法）
- **Figure 8**：Tool Experience 示例（从工具创建与调试过程蒸馏出的实现指南长什么样）
- **Table 3**：消融全表（Tool Creation -10.28% / Agent Memory -4.73% / Tool Memory -3.13% / Expert Agent Creation -1.72%）
- **Figure 3 / 4**：单任务与跨任务自进化的曲线（少量初始记忆就拿到大部分收益，之后递减；跨任务无负迁移）

### 3.2 MemEvolve（2512.18746）的图表

- **Figure 3**：双进化示意（内环经验 vs 外环架构，候选集合 A_t 随迭代演化）
- **Figure 6**：**进化轨迹树** —— AgentKB → 第一轮胜出 Meta Memory System → 第三轮 Riva → Cerebra
- **Figure 8**：从最简单的 few-shot 例子记忆基线演化出的 `Lightweight` 系统
- **Figure 7**：Lightweight 在实际执行中产出的记忆内容 —— **按任务阶段自适应改变粒度**：早期规划给高层指南（任务分解策略），执行中给细粒度工具建议 + 突出前几轮关键信息的工作记忆，甚至会**预测目标信息可能出现在图片里**，指导 agent 在 trip.com 上找到证据
- **Table 3**：七个记忆系统在三个基准上的对比（含成本/延迟/步数）—— DILU 掉 GAIA、Dynamic Cheatsheet 在 GAIA/xBench 差、ExpeL 三基准全差

---

## 四、这四份合起来给我们的判断

### 4.1 我们的注入段，已经有正确的骨架但缺纪律

我们在做「稳定段 / 动态段分离」（`renderInjectedContext()` 返回 `text` + `dynamicText`），**方向与 MiniMax 的「会话可变字段永不 precede 不可变前缀块」一致**。

但缺三样：

| MiniMax / AOCI 有的 | 我们有的 | 差距 |
|---|---|---|
| 前缀字节相同率作为可测指标（0% → 100%） | 只知道"分开比较好" | **没量过** |
| 按重要性分档的字段配额（C9-C8 600 / C7-C4 200 / C3-C1 50） | 准则 700 字符**平摊** | 无分档 |
| 「错的 S 比缺的 S 更有害」 | 准则条目没有这条纪律 | 会写不确定的准则 |

### 4.2 我们的准则本，本质上是 S 字段的集合，但没有 S 的纪律

我们的准则条目形如 `[ctxt-00001] helpful=2 harmful=0 :: 发版前依次执行六步`。

对照 AOCI 的 S 双问：
- 「这条能不能从别处推出来？」—— 我们从不问
- 「删掉它模型会不会做错？」—— 我们从不问

而且 AOCI 明确禁止的三样，我们都在犯：
- **时间叙事**（"0.16.62 因为 npm 状态 bug 跳号"这类，写进准则就会腐烂）
- **补丁式增量**（准则越堆越多，没有"当前累积状态"的重写）
- **写不确定的**（`helpful=0 harmful=0` 的条目里，有些是我当时的猜测）

### 4.3 我们的技能库，缺「完成的独立任务复用」这个计数

MiniMax §5.3 明确说他们**拒绝**报告 leverage 的经验值，因为遥测只记「安装」和「原始工具调用」，不记「完成的独立任务复用」。

我们更糟：`Skill.pulls` 计的是**被选中次数**，不是**完成任务的次数**。`alpha/beta` 也是。所以"这个技能值不值"我们其实算不出来。

### 4.4 我们的技能蒸馏验证闸门，AOCI 给了反面参照

AOCI 禁止"机械生成草稿 + 模型润色"。而 Mem²Evolve 要求资产**过自合成测试**。

合起来对我们的约束是：
- 验证**不能**是"程序自动检查格式"就算过（那是机械的）
- 验证必须是**能暴露"这条技能实际执行会不会错"的检查**

### 4.5 一个可以直接落地的表

把 MiniMax Table 2 抄成我们自己的验收表（这是我们从来没有的东西）：

| 质量变化（95% CI） | 资源变化 | 我们能声称什么 |
|---|---|---|
| 更好 | 不更高 | **有效优化** |
| 不劣（在预设 margin 内） | 更低 | **有效优化** |
| 更好 | 更高 | 权衡，单独报告 |
| 更差 | 更低 | **不是优化**，只是省钱 |
| 跨过 margin / 没预设 margin | 更低 | **不能声称优化** |

---

## 五、诚实标注（这一版比上一版更严）

- **MiniMax 技术报告读了官方 HTML 全文**（54 个 figure + 28 张表），关键章节：§2 全部、§3.1–3.6、§4.2–4.3、§5.3、§6.5、§8.2–8.3。**没有读**：§4.1 全部细节、§5.1/5.2/5.4、§7 Related Work、附录 A–F 全部。
- **AOCI 读了 3 份规范原文**：`spec/public/README.md`、`aoci-index-format-v1.txt`、`aoci-object-fras-v2.txt`、`s-field-discipline.en.txt`。**没有读**剩下 16 份（含 CLI/MCP 运行时、配置、Volumes、Managed Scope、Database 系列、Host 集成）。
- **标签 `[CG9L]` 的确切含义我推不出来**。规范只说了轴的结构和 C 是 1–9，具体字典项由项目 Meta 决定。上一版"层/域/重要性/大小"是从 README 猜的，**这一版撤回那个说法**。
- **两篇论文这次拿到了官方 HTML（含图注）**，但**图里的具体数值我只能读到图注文字，图本身的曲线/柱状数值读不出来**。MemEvolve 的 Figure 6 进化轨迹树、Figure 7 记忆内容示例，我读的是图注描述，不是图内文字。
- **2604.10923 的官方 HTML 首次抓取超时，第二次成功**；抓到的 2MB 文件我没做完整性校验（比如比对 abs 页声明的页数）。
- 所有绝对数字（70.24% / +57.84% / 545k / $0.085）都来自**原论文的原表**，但**底座是 GPT-5-chat / M4 / M3.1-Flash**，不能映射到我们的插件。
- MiniMax 报告的 Table 15 是**单次快照**，且每个 harness 用各自的原生默认配置——作者自己也标注了这个局限。
