# 唯一台账 backlog.md

> 规则（2026-11-21 立）：
> 1. **任何研究文档写完，建议必须逐条登记进本表**，否则那份研究等于没做；
> 2. 级别：**A** = 有直接实验数字支撑；**B** = 有方向支撑、无直接数字；**C** = 工程整理/止损；**✗** = 研究反对或暂缓；
> 3. 状态：待做 / 进行中 / 已完成 / 已否；
> 4. 合并来源：`change-audit-vs-research.md`、`structures-from-research.md`、`research-implementation-audit.md`、`reading-missed-items.md`、`reading-auto-learning-mechanisms.md`。

---

## 一、记忆（MEM）

| id | 事项 | 依据（有数字写数字） | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| MEM-01 | **同 subject 冲突强制 supersede**（现在只提示） | transfer #5；同主题旧版本让准确率 **100%→44.6%** | **A** | 1 天 + 误杀测试 | 待做 |
| MEM-02 | **每主题记忆上限**（防越用越差） | Always-On 综述：持续合并会跌破无记忆基线 | B | 半天 | 待做 |
| MEM-03 | **承诺层** `kind: 'commitment'`，注入优先级最高、不参与预算淘汰 | Always-On 七类状态，我们唯一缺的一类 | B | 1 天 | 待做 |
| MEM-04 | **双层记忆**（共享层 / 私有层） | Linger：wiki 每 agent 可搜 + 私有对话记忆 | B | 1 天 + 迁移脚本 | 待做 |
| MEM-05 | 记忆侧负反馈（`helpful/harmful`，被纠正过降权） | Always-On：会跌破无记忆基线 | B | 1 天 | 待做 |
| MEM-06 | 范围膨胀度量（结论/引文长度比 + 限定词检测） | Memory Trap：**93% 笔记更宽，平均宽 2.05 级** | B | 半天 | 待做 |
| MEM-07 | 自动采用打 `batchId` + `revoke(batchId)` | Always-On：435 篇里只有 **27 篇**有回滚 | B | 1 天 | 待做 |
| MEM-08 | 跨主题试用标记（非原主题注入降级为索引） | Memory Trap：宽度问题只在新情境暴露 | B | 1 天 | 待做 |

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
| RUL-09 | 深研 `AnswerRecord` 补 `confidence` | l4-deepresearch 落地清单 #6 | C | 半天 | 待做 |
| RUL-10 | 深研补 `conflicts` / `claimSupport` | l4 #7-8 | ✗ | — | **暂缓**（判据未定，4 次 0 通过） |

## 四、检索与注入（RET）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| RET-01 | **注入同 subject 上限**（每轮最多一条权威事实 + 一条历史） | transfer #6 | **A**（间接） | **2 小时** | 待做 |
| RET-02 | **召回未命中时必须查原文，才能说「没记录过」** | Linger 原文：must search the originals before it says something was never recorded | **A** | 0（行为规则） | 待做 |
| RET-03 | 检索加分 `bm25 × conf × (0.5+0.5×hitRate)` + `TransferStats` | transfer #3 | B | 半天 | 待做 |
| RET-04 | 并列冲突仲裁（相似度 [0.55,0.75) 且 require 不交集 → 都不注入，问一句） | transfer #4 | B | 半天 | 待做 |
| RET-05 | 检索分两路（概述 / 原文细节分别排序） | Linger | B | 半天 | 待做 |
| RET-06 | 关键词 + 6 个同义/翻译变体 + RRF（解决中文问英文论文） | Linger 工程实践 | B | 半天 | 待做 |
| RET-07 | 多系统路由（每次选事实/准则/语感/原文） | Routed CL：全局 ICL gain **+0.015** vs 路由 **+0.222** | ✗ | 2 天 | **暂缓**（缺「该选哪个」的判据） |
| RET-08 | 跨轮重复注入率度量 | KVCOMM reuse rate 口径 | C | 2 小时 | 待做 |
| RET-09 | 被剪块标 `parked` 可复活 | Foresight：去掉远到近反馈 **−8.42**、去掉记忆子图 **−1.09 Hit@1** | C | 2 小时 | 待做 |

## 五、结构与界面（UX）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| UX-01 | 诊断合一（dreaming + consolidate + orphans + repair → 一键） | plan-consolidation P0-3 | C | 1 天 | 待做 |
| UX-02 | 度量合一（用量/注入/召回/CPE 四卡 → 一卡） | P0-4 | C | 1 天 | 待做 |
| UX-03 | 开关库存表 `docs/toggle-inventory.md` | P0-5 | C | 2 小时 | 待做 |
| UX-04 | 学习链三合一（source_library + learning + inbox） | consolidation A 组 | C | 1 天 | 待做 |
| UX-05 | 立场并进准则本 | consolidation C 组 | C | 1 天 | 待做 |
| UX-06 | 联网三份代码合并（autolearn/deepresearch/web_fetch） | consolidation B 组 | C | 1 天 | 待做 |

## 六、工程（ENG）

| id | 事项 | 依据 | 级 | 成本 | 状态 |
|---|---|---|---|---|---|
| ENG-01 | **删 sediment + sediment_judge**（1,318 行） | audit-evidence 判弱支撑；已默认关 | C（止损） | 半天 | 待做（**需用户确认**） |
| ENG-02 | style 并进 voice | 两模块都在学「怎么说」 | C | 半天 | 待做 |
| ENG-03 | register 判定接进注入（判断类轮次不注语感） | ICL 错位研究 | B | 半天 | 待做 |
| ENG-04 | proactive 真发或删（现在 recordOnly 等于没有） | Always-On：主动能力是核心 | C | 1 天 | 待做 |
| ENG-05 | superagent 默认关（外部进程不可控） | 自建桥，无研究支撑 | C | 1 小时 | 待做 |
| ENG-06 | 拆 `index.ts`（5,359 行） | 实测占全量 32% | C | 2 天 | 待做 |
| ENG-07 | `playbook` 加检索接口（现在只被 2 个模块引用，是孤岛） | 实测孤岛 | B | 半天 | 待做 |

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
