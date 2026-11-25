# 「去除安全护栏性能下降」——这句话要拆成两件事（2026-11-25）

> 用户问：「之前那个论文说的去除安全护栏性能下降，那个安全护栏和我们宿主安全护栏一样吗」
>
> **先回答：这句话把两篇不同的论文拼成了一句。**
> - 「性能下降」来自 **SABER**，但 SABER 说的是**禁用推理组件**，不是禁用安全护栏；
> - 「安全护栏」来自 **CACM**，但 CACM 说的是**去掉审批检查点会制造「幻觉式成功」**，不是「性能下降」。
>
> 而且**论文里的 guardrail 和 DSH 宿主的护栏，只有一层重叠**。

---

# 一、我说的两句话，原文与出处

## ① SABER（AAAI）——「禁用推理 → 性能下降」

原文（`docs/liberate-model-capability.md:83`）：

> **directly disabling the reasoning component** in a long-thought model without any
> targeted adaptation often leads to a severe drop in performance

**关键限定**：`reasoning component`（推理组件），**不是 guardrail**。
这是 `BUDGET-03`（把推理档位从 `off` 抬起来）的依据，**跟安全护栏无关**。

## ② CACM《How Human Approvals Make AI Agents More Autonomous》——「去审批 → 假成功」

原文（`docs/freedom-evidence.md:45`）：

> **Approval checkpoints create practical, complete results in fewer turns.**
> **removing safeguards only creates hallucinated success** whereas approval checkpoints
> create practical [results]

**关键限定**：这里的 `safeguards` 指**approval checkpoints（人工审批检查点）**，
结论是「幻觉式成功」——**是可信度问题，不是性能下降**。

**所以「去除安全护栏性能下降」这句话，两个半句来自两篇，各自都成立，拼在一起不成立。**

---

# 二、论文里的 guardrail 分两类，跟 DSH 宿主的护栏比对

## 论文侧：至少三类不同东西

| 论文 | 它说的「护栏」具体是什么 | 原文关键词 |
|---|---|---|
| **CACM** | **人工审批检查点**：动作执行前问人 | `Approval checkpoints`、`removing safeguards` |
| **RAIL Guard**（2607.16215） | **内容安全分类器**：拦有害内容 | `binary classifiers that block unsafe content` |
| **SafeHarbor**（2605.05704） | **agent 的工具执行安全**：防止被诱导做有害动作 | `manipulate agents into performing harmful actions in real-world environments` |

## DSH 宿主侧：三类

| DSH 机制 | 管什么 |
|---|---|
| **文件沙箱** | `danger-full-access` / `workspace-write` / `read-only`——文件能不能写 |
| **approval 门** | `ApprovalPolicy = 'ask' \| 'never'`——动作前问不问人 |
| **tools.restrict / toolGate** | 哪些工具看得见、哪些能执行 |

## 逐层对比 ★

| 论文的护栏 | DSH 有对应吗 | 是不是一回事 |
|---|---|---|
| **CACM：审批检查点** | ✅ `approval: ask/never` | **是同一层**：都是「动作前问人」 |
| **RAIL Guard：内容分类器** | ❌ **没有对应** | **不是**：DSH 不检查对话内容，只检查操作权限 |
| **SafeHarbor：agent 动作安全** | ⚠️ 部分 | 文件沙箱 + 工具限制覆盖「能做什么」，但不做「意图是否有害」的判断 |

**结论：只有「审批门」这一层是同一回事。内容过滤那一层 DSH 根本没有；文件沙箱那一层论文里没有直接对应。**

---

# 三、我之前引用的两个问题，必须认

## 问题 1：把 SABER 的「性能下降」和 CACM 的「护栏」串成了因果

**我在 `freedom-evidence.md` 和对话里都说「论文说去掉护栏性能下降」——这个因果是拼的。**
SABER 讲推理组件，CACM 讲审批检查点，两者之间没有「去护栏→掉性能」的因果链。

## 问题 2：RAIL Guard 的 49.1% / 86.6% 是「内容层」，不是「宿主护栏」

`docs/guardrail-configurability.md` 里我用 RAIL Guard 论证「admission 从拒绝改成修复」：

> `Closed-loop remediation achieves 96.9% convergence versus 49.1% for block-and-retry`

**这个论证本身成立**——但它成立是因为「admission 的检测→处理」和「RAIL Guard 的检测→修复」
在**功能上同构**，不是因为「它们都是安全护栏」。
**拿它去论证「不要动 DSH 的文件沙箱」就是跨层套用。**

**这跟我此前把 Anthropic 的 −49% 硬套到 MEM-12 是同一类错误：机制看着像，层的定义不一样。**

---

# 四、那对 DSH 宿主的护栏，到底该怎么说

**分三层说，各层有各自的依据：**

| DSH 的层 | 该不该动 | 依据 | 等级 |
|---|---|---|---|
| **文件沙箱** | **不该关**（`danger-full-access` 已经是最高） | 关它没意义——现在就是全开；**收紧**才需要理由 | — |
| **approval 门** | **可以分级**，但别只留 `ask`/`never` | CACM：`removing safeguards only creates hallucinated success`（**这一层确实是同一件事**）；Docker Agent：`read-only tools auto-approve, everything else asks` | **E1** |
| **工具可见性** | 可以按场景限 | Unique AI：`overlapped` 工具掉 27 分；NeurIPS《Route, Don't Overload》：大工具空间是**成本问题不是准确率问题** | **E1 / E2** |

**所以正确的说法是**：

> **DSH 的 approval 门跟 CACM 说的 safeguards 是同一层，那条「去审批→假成功」可以直接用。**
> **RAIL Guard 和 SafeHarbor 是内容/意图层，不能直接套到 DSH 的沙箱和工具限制上——只能做功能类比。**

---

# 五、一个反过来的发现

**RAIL Guard 那组数字其实更该用在我们自己的 `GUARD-01` 上，而不是宿主护栏上。**

| 数字 | 原来我用来说 | 其实更该用来说 |
|---|---|---|
| 阻断重试 49.1% vs 修复 86.6% | 「不要动宿主护栏」 | **「admission 检到密钥别整条拒，脱敏后留下」**——这才是同层（我们的检测→处理） |

**`GUARD-01` 已经按这个做了，那部分是对的。错的是把它顺便拿去论证宿主护栏。**

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **没有论文说「去掉安全护栏会性能下降」** | **A（审计结论）** | 逐条回查 SABER / CACM / RAIL Guard / SafeHarbor 原文 |
| SABER 的「severe drop」指**推理组件**，不指护栏 | **E1** | `reasoning component` 原文 |
| CACM 的 `safeguards` 指**审批检查点**，后果是「假成功」 | **E1** | `Approval checkpoints` 原文 |
| **CACM 的护栏 ≈ DSH 的 approval 门（同层）** | **E1** | 都是「动作前问人」 |
| **RAIL Guard 的内容分类器在 DSH 无对应** | **A** | DSH 无内容过滤机制 |
| 「去护栏→掉性能」这个因果是**拼接错误** | **A** | 我这轮自查发现的 |
