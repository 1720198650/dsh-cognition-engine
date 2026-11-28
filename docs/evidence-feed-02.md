# FEED-02 的支撑：技能库冷启动

> 问题：技能库是空的，`pick` 永远没候选，`propose` 要 2 条相似轨迹才有东西——
> 但轨迹也是空的。**两条空管道互相等对方先有数据。**

---

# 一、这篇最值钱的是「最小可用产物」

## Knowledge Graph Cold Start（Zenodo）

> `The graph becomes irreversible once widely referenced, but **crossing the initial
> adoption threshold is arguably the single hardest practical problem in the entire
> architecture**.`
>
> `The bootstrap strategy ... defines the **minimum viable artifact**.`

**「初始采纳门槛是整个架构里最难的实际问题」**，解法是「定义最小可用产物」。

**对我们的意义**：不要想「怎么让技能库自动长起来」，
先**手工塞一个最小集合**，让管道有东西流动。

## Harness 知识沉淀实践（网易）

> 对于历史项目（已有大量代码但没有知识库），我们提供了 `/flow-import` 命令，
> 通过 3 个 Agent 的管道实现冷启动
>
> **所有产出条目初始 maturity 为 draft，后续工作流的执行会逐步验证和提升它们。**

**这条直接对应我们的实现**：

- 新技能 `alpha=1, beta=1` → 成功率 0.5 → **就是 draft**
- 每次成功 `alpha+1`，失败 `beta+1` → **靠执行提升**
- `pulls < 3` 时 `render()` 会标注「还没用够次数，步骤仅供参考」

**我们本来就是这么设计的**，只是没数据验证过。冷启动让这个设计第一次跑起来。

---

# 二、Voyager 的「难度梯度」

> `A curiosity-driven proposer picks the next task based on the agent's current
> skill set and environment state. Exploration is bottom-up.`
>
> `The proposer uses the environment state + skill inventory to **pick a task just
> above current capability** — the exploration sweet spot.`

**Voyager 没有冷启动问题**——它的技能库靠「自动课程」从环境探索里长出来。

**但它的原则可以借**：技能要有**难度梯度**，不能全是 7 步的复杂流程。
「刚超出当前能力一点」才是探索甜点。

所以冷启动的 5 条覆盖 **3 步 / 6 步 / 7 步** 三档。

---

# 三、一个不能照搬的先例（必须说清）

## lythoskill 的 Seed Bootstrap Pattern

> `Give an agent only lythoskill-deck, and it can **discover, add, link, and use
> every other skill it needs**. The governance skill is **the seed** ...`

**听起来正是我们想要的「元技能」**——给一条种子技能，它能自己长出整个技能库。

**但我们做不到**，原因：

| | lythoskill | 我们 |
|---|---|---|
| 种子技能形态 | **可执行的 governance skill** | 自然语言步骤 |
| 能否发现新技能 | 能（`SKILL.md` 教它怎么找） | **不能**（技能不能执行、不能浏览目录） |
| 自动扩展 | 能 | **不能**，只能靠 `proposeFromTraces` 从轨迹归纳 |

**所以「元技能」这条路是断的。** 冷启动必须手工。

**这条要写清楚，否则以后有人会问「为什么不做种子自举」。**

---

# 四、加了什么（5 条）

| 技能 | 步数 | 覆盖的真实工作 |
|---|---|---|
| **改代码后验证** | **3**（最简，梯度下端） | tsc → test → 看输出 |
| **发版流程** | 6 | 从准则 `ctxt-00001` 展开成六步 |
| **插件功能开发** | 6 | 查支撑 → 改 → 测 → deploy → 重启验证 → commit |
| **相片文档整理** | 7 | 从 `AGENTS.md` 的完整流程 |
| **论文研究并入计划** | 7 | 抓全文 → 提取 → 对照 → 排期 → 落证据 |

**全部 `pulls=0, successRate=0.5`**（Beta(1,1) 先验 = draft）。

## 为什么是这 5 条

**不是「随便找 5 个流程填满」**，而是**覆盖我们真实在做的四类工作**：

- 写文档（相片）
- 改代码（插件开发 + 验证）
- 发版（发版流程）
- 研究（论文并入）

**没有编造的流程**——每一条的步骤都能在 `AGENTS.md`、准则本或证据文档里找到出处。

---

# 五、验证

## 匹配自测（5 个真实任务 + 1 个无关）

| 输入 | 结果 |
|---|---|
| 「这次要发版了，帮我走一遍流程」 | 发版流程 (0.33) ✅ |
| 「把这批照片整理成文明生产相片素材文档」 | 相片文档整理 (1.00) ✅ |
| 「这篇论文研究一下，并入升级计划」 | 论文研究并入计划 (1.00) ✅ |
| 「给我这个插件加个新功能」 | 插件功能开发 (0.67) ✅ |
| 「刚改完代码，帮我验证一下」 | 改代码后验证 (0.67) ✅ |
| **「今天天气不错」** | **无匹配** ✅ |

**5/5 中，0 误匹配。**

## `pick` 走 Thompson 的行为

```
任务「给我这个插件加个新功能」→ 插件功能开发
理由：「还只被用过 0 次（低于 warm-up 门槛 3）——先补齐探索，不按均值赌」
```

**这正是 FEED-02 想要的状态**：5 条都是 0 次，bandit 会先轮流探索它们，
而不是按 0.5 的均值随机挑。

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| 初始采纳门槛是最难的问题，要先做最小可用产物 | **E1** | Knowledge Graph Cold Start（Zenodo） |
| 冷启动条目初始 draft，靠执行提升 | **E1（项目实践）** | Harness 知识沉淀：`initial maturity = draft` |
| 技能要有难度梯度 | **E1** | Voyager：`pick a task just above current capability` |
| 我们做不到「种子技能自举」 | **A（能力边界）** | 技能是自然语言，不能执行、不能发现其他技能 |
| 加这 5 条、每条的步骤 | **E3** | 从 AGENTS.md / 准则本 / 证据文档里取的，不是编的 |

---

# 七、诚实边界

- **5 条技能全是 draft（pulls=0）**，没被用过一次，所以「它们对不对」完全未知
- **没验证「用了技能之后做得更好」**——这要等真用几次，recordOutcome 攒出数据
- 匹配用关键词覆盖，**7 步的技能和 3 步的技能对同一个任务可能都给 0.67**，
  此时靠 bandit 的 warm-up 来区分，而不是靠「哪个更合适」——**这是个已知的粗粒度问题**
- `skillsEnabled` **默认 false**，所以这 5 条现在**不会被自动注入**。
  要生效得在配置里打开，或者靠 `cognition_skill match` 主动查
