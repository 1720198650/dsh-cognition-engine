# 三层知识：轨迹 / 技能 / 准则的转化规则（FEED-04）

> 问题：这三个东西各存各的，谁也不知道该怎么互相转化。
> 结果是「今天加个技能、明天加条准则」全凭手感，管道随时可能接错。

---

# 一、三层是什么，为什么不能合并

| 层 | 存什么 | 例子 | 存在哪 |
|---|---|---|---|
| **轨迹**（episodic） | 一次具体经历 | 「这次整理 11.27 的照片，按水印排序→按部位配对→写标题」 | `cognition-success-traces.json` |
| **技能**（procedural） | 多步骤流程 | 「照片文档整理」= 7 个步骤 | `cognition-skills.json` |
| **准则**（semantic） | 一条判断约束 | 「发版前必须跑六步，不可跳步」 | `cognition-playbook.json` |

## 依据：MNEMA（Zenodo）

> `episodic, semantic, procedural) for LLM agents ... MNEMA decomposes an LLM agent into
> three architectural tiers, each with a distinct role`
>
> `The two systems are **interdependent** (episodic experience grounds semantic learning,
> semantic structure organizes episodic retrieval) but **neither reduces to the other**.`

**两条关键**：

1. **相互依赖**：情节经历给语义学习提供依据；语义结构组织情节的检索
2. **`neither reduces to the other`**——**任何一层都还原不成另一层**

**所以「准则降级成技能」「技能自动变准则」都是错的**，不是「暂时不做」。
这不是工程取舍，是**层次划分本身的定义**。

---

# 二、允许的转化（一条链，单向）

```
成功轨迹（一次经历）
   │  ← 需要「多条同类成功轨迹」
   ↓
技能（多步骤流程）
   │  ← 需要「多次成功 + 用户确认」
   ↓
准则（一条判断约束）
```

## 第一步：轨迹 → 技能

**触发**：`skill.proposeFromTraces()`

**门槛**（已实现）：
- **strong 轨迹 ≥ 2 条**且 steps 相似度 ≥ 0.85
- **weak 轨迹 ≥ 3 条**且相似度 ≥ 0.92（FEED-01 的分级门槛）

**依据**：
- **Unified Context Evolution（ACL 2026）**：
  `The Workflow generator extracts a single standard step-sequence procedure from
  **multiple successful trajectories of the same task type**`
  —— 关键词是 **multiple** 和 **same task type**
- **skill-improvement-pipeline**（项目）：
  `Check: Repeated?; Question: Has this pattern occurred **2+ times**, or is it
  clearly generalizable?`

**产出是「提议」不是「写入」**：`proposeFromTraces` 只返回候选，
要人调 `cognition_skill add` 才落库。理由见下面「禁止自动的部分」。

## 第二步：技能 → 准则

**触发**：**目前没有自动路径**，是手工的。

**判据**（写在这里，以后要做自动时按这个来）：
1. 技能被用成功 **≥3 次**（`pulls ≥ 3` 且 `alpha/(alpha+beta) ≥ 0.7`）
2. 步骤能**压缩成一条判断**（不是「先做 A 再做 B」，而是「遇到 X 就用 Y」）
3. **用户明确确认过**这条规矩

**为什么门槛比第一步高**：
- 轨迹→技能是「归纳做法」，做错了最多白做一个技能
- 技能→准则是「提炼约束」，做错了**会污染每轮注入**，影响所有判断

---

# 三、禁止的转化（写死在这里，别再讨论）

| 方向 | 为什么禁止 | 依据 |
|---|---|---|
| **准则 → 技能** | 准则是「约束」，技能是「做法」。把「发版前必须跑六步」降级成技能，会丢掉它的强制语义——它就不再是「必须」，而是「可以参考的流程」 | MNEMA：`neither reduces to the other` |
| **技能 → 轨迹** | 技能是抽象流程，轨迹是具体经历。合成「假经历」会让「从经历提炼」这一步失去意义 | 同上 |
| **轨迹 → 准则（直接）** | 一次经历直接变约束，就是 LRN-17/FEED-01 反复在防的「把偶然当规矩」 | MeRL：未指定反馈 → 虚假正反馈 |

**第三条尤其重要**：`LRN-17` 的四分类里有一类是「非纠正」，
`FEED-01` 把成功信号分强弱——**这两件事都是为了防止「一次经历直接变规矩」**。

---

# 四、三者各自的注入边界

**三层都往上下文里注入，但通道不同、预算不同**：

| 层 | 注入时机 | 预算 | 开关 |
|---|---|---|---|
| **准则** | 每轮（hidden note 动态段） | `maxChars = 700` | 无（常开） |
| **技能** | 匹配到当前任务时才注入 | 参与 700 预算 | `skillsEnabled`（**默认 false**） |
| **轨迹** | **不主动注入**，只在 `cognition_skill propose` 时被读 | 不占注入预算 | — |

**为什么轨迹不主动注入**：
它是「一次经历」，对当前任务的指导价值不如准则和技能，
而且很长（task 600 字 + answer 600 字），塞进去会挤掉准则。

**为什么技能默认关**：
见 `skill.ts` 文件头——Voyager 的技能是可执行代码能验证，
我们的是自然语言步骤没有执行错误通道，可靠性只能靠用户反馈推断。
**没攒够数据前开着，容易把偶然当流程。**

---

# 五、一个已知的粗粒度问题

**技能匹配用关键词覆盖，7 步的技能和 3 步的技能对同一个任务可能都给 0.67。**

这时靠 Thompson bandit 的 warm-up 来区分，而不是靠「哪个更合适」。

**这不是 bug，是当前设计的上限**：
- 要判断「哪个技能更合适」需要理解任务语义
- 纯关键词做不到
- 做语义匹配要么调模型（违反零依赖 / 成本），要么上向量（违反零依赖）

**缓解办法**（现在有效的）：
- 每个技能的 `trigger` 要写得**区分度够高**，别都写「开发」「升级」这种通用词
- `match` 返回候选列表，让人/模型自己看

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 三层（episodic/semantic/procedural）是成熟的架构划分 | **E1** | MNEMA（Zenodo） |
| 三层 `neither reduces to the other` | **E1** | MNEMA 原文 |
| 轨迹→技能需要「多条同类成功轨迹」 | **E1** | Unified Context Evolution 的 Workflow generator |
| 门槛 2 条 | **E1（项目）** | skill-improvement-pipeline：`has this pattern occurred 2+ times` |
| 对比提炼（错+对）比只用错例好 | **E1** | ExpeL 的 Compare mode |
| 技能→准则的门槛要高于轨迹→技能 | **E3** | 我们的判断：污染注入的代价更大 |
| 三层都注入但通道/预算分开 | **E3** | 我们的设计（准则常驻、技能按需、轨迹只读） |

---

# 七、诚实边界

- **第二步（技能→准则）没有自动路径**，文档写了判据但**代码没实现**。
  现在要加准则是手工的（`cognition_playbook` 或反思蒸馏）。
- **门槛数值（3 次、0.7、0.85/0.92）大部分是 E3**：论文只说「要多次」「要相似」，
  具体数字是我们定的。
- **没有验证「按这条链转化出来的东西质量更好」**——这要攒数据。
- 轨迹和技能现在**都是 0 使用**（`pulls=0`），所以这条链**一次都没真正跑通闭环**。
