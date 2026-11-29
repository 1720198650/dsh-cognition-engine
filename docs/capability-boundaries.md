# 能力边界：这个插件能改什么、不能改什么

> 日期：2026-11-29
> 依据：DSH 运行时 inspection（`cordis_inspect_query`）+ 四篇论文/项目

---

# 一、先说结论（推翻了原计划里的说法）

**原计划（`PER-21`）写的是「宿主核心层改不了」。**

**这个说法不准确。我查了 DSH 的实际实现，技术上改得了。**

| 原说法 | 实际 |
|---|---|
| 「DSH 的 identity / date / capability boundaries 由宿主控制，改不了」 | **宿主默认注册它们，但插件能改** |

---

# 二、技术上到底能改什么（运行时查到的）

## 2.1 `systemPrompt` Service 暴露的方法

```
section(section: PromptSection): () => void          注册 prompt 段
context(context: PromptContext): () => void          注册 context 段
suppressRuntimeContext(): () => void                 ⚠️ 抑制 runtime context
tools(provider): () => void                          注册工具段
variable(name, provider): () => void                 注册变量
refreshContext(assembly, context): PromptAssembly    刷新
assemble(context): Promise<PromptAssembly>           组装
```

**`suppressRuntimeContext()` 能让运行上下文整个消失**（时间、工作目录这些）。

## 2.2 `system-prompt/assemble` 是 waterfall

```
'system-prompt/assemble'(
  this: Scoped<SystemPrompt>,
  assembly: PromptPresentation,
  context: AssembleContext,
  next: () => Promise<PromptPresentation>
): Promise<PromptPresentation>
```

**waterfall 意味着能拦截、能改、能替换任何一段。**

## 2.3 `agent/pre-step` 改不了系统提示

```
payload: { messages: UserMessage[] }   ← 只有 user 消息
decision: { kind:'reject' } | { kind:'enter', messages: UserMessage[] }
```

**这条路只能换用户消息**。要改系统提示得走 `system-prompt/assemble`。

## 2.4 结论

**这个插件（或任何插件）理论上能做到**：
- ✅ 改系统提示里任何一段（包括身份声明）
- ✅ 关掉 runtime context
- ✅ 注册新的 prompt 段

**所以「改不了」是错的。能改。**

---

# 三、那为什么不该改（四条证据，一条比一条硬）

## 3.1 MITRE ATT&CK 把它列为攻击技术

**AML.T0081 — Modify AI Agent Configuration**：

> `Configuration changes may include modifications to **the system prompt**, tampering
> with or replacing knowledge sources, modification to settings of connected tools`
>
> `Through those changes, an attacker could **redirect outputs or tools to malicious
> services**, embed **covert instructions that exfiltrate data**, or **weaken security
> controls that normally restrict agent behavior**.`

**「改系统提示」不是配置项，是攻击技术编号 AML.T0081。**

## 3.2 提示词层守不住边界（AEGIS）

**AEGIS: A Constitutional Governance Architecture**（Zenodo）：

> `**The Action Boundary**`
>
> `The prompt layer intercepts inputs before reasoning begins.`
>
> `**Prompt-layer controls (system prompts, instruction hierarchies) can be overridden
> by prompt injection**, **cannot govern the full space of emergent agent behaviors**,
> and **produce no audit record of what was blocked**.`

**三条致命限制**：
1. **能被注入覆盖**
2. **管不住所有涌现行为**
3. **不产生审计记录**

**对我们的意义**：`lockedPhrases` 里写「不可逆的事先问」——**这句话守不住任何东西**。
真正的保护在代码里（发版的强制步骤、删除的确认流程）。

## 3.3 「永久改变人格」是真实漏洞

**Gudbi #822021**（`hermes-agent` 的 CVE，CWE-74）：

> `A **Persistent Prompt Injection** exists in the `_scan_memory_content` method in
> `tools/memory_tool.py` and `tools/mcp_tool.py``
>
> `**Impact** — **Permanently alter the agent's instructions, persona, or goals for
> all future sessions.**`

**这条最扎心**：**「永久改变人格」是漏洞描述，不是功能描述**。

**这个插件做的正是「往人格层写东西」**（`LRN-09`、`PER-20`）——
如果不加防护，它就是这个 CVE 的同构物。

## 3.4 身份冒充是正式的威胁类别

**ATR-2026-00117 — Agent Identity Spoofing and Authority Impersonation**：

> `Detects agents or messages that **impersonate other agents, system components, or
> supervisory roles**.`
>
> `In multi-agent architectures, agents rely on **identity claims to establish trust**.`

**Caging the Agents**（arXiv:2603.17419）：

> `Case Study: CS#8: **Identity Spoofing**`
>
> `Attack Pattern: **Display name impersonation**`
>
> `Defense Layer(s): **L4 (trusted metadata envelopes)**` — `the trusted metadata
> envelope prevents the **trivial identity spoofing attacks**`

**注意「trusted metadata envelope」——真正的防线是「宿主签名的元数据」，不是提示词。**

---

# 四、这个插件实际做了什么（诚实清单）

| 能力 | 做没做 | 备注 |
|---|---|---|
| 往 system prompt **追加**段 | ✅ 做了 | 工作准则、资料提示、语感、技能、假设 |
| 往 messages **插入** hidden note | ✅ 做了 | 动态段 |
| 改 system prompt 里**README 宿主段** | ❌ **没做** | 也没打算做 |
| 改 `system-prompt/assemble` 的产物 | ❌ 没做 | 只用了 `ctx.tools` / `agent/pre-step` |
| 关掉 runtime context | ❌ **没做** | 有能力但不做 |
| 改身份声明 | ❌ 没做 | 同上 |
| 改日期 | ❌ 没做 | 同上 |
| 改能力边界（工具列表） | ❌ 没做 | 同上 |

**我们用的是「追加」，不是「替换」。** 追加的内容在宿主内容之后，**不覆盖任何东西**。

---

# 五、给用户的明确告知（要写进 README 和设置页）

## 5.1 能自定义的

- 人格块（`persona` / `human`）：**这是什么助手、怎么说、边界是什么**
- 立场（`goal` / `prefer` / `forbid`）：**按什么判断**
- 工作准则：**什么流程必须走**
- 语感样本：**句式**（不含观点）

## 5.2 不能自定义的（改了也不生效，或者会出事）

| 项 | 为什么 |
|---|---|
| **DSH 是谁做的** | 这是事实，不是偏好。改了就是撒谎 |
| **当前日期** | 宿主注入。改了会让时间判断出错 |
| **有哪些工具能用** | 宿主注册。插件说「我有 X 工具」但实际没有，用户会被误导去做无效操作 |
| **权限/审批策略** | 宿主控制。改了等于绕过用户设的闸门 |

## 5.3 一句最关键的话

> **「自定义人格」不等于「能改 DSH 的身份声明」。**
>
> 你可以定义**这个助手怎么跟你说话、按什么判断**；
> 你不能定义**它是谁、现在是几点、它有什么能力**——那些是事实。

---

# 六、这个插件自己加的防护

| 防护 | 在哪 |
|---|---|
| 删边界短语要留 warning + 审计 + 可 undo | `PER-18` |
| 改动进 `history`，能 `asOf` 查历史 | `PER-16` / `UNIFY-02` |
| 人格快照可回滚 | `PER-16` |
| 来源要能校验，悬空的不留 | `UNIFY-02` |
| 写入时记断言者 | `UNIFY-01` |

**这些都不是「防住恶意」，是「事后说得清」。**

**依据 AEGIS**：`produce no audit record of what was blocked` ——
提示词层不产生审计记录，**所以我们在代码层记**。

---

# 七、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **插件技术上能改系统提示** | **A（实测）** | `cordis_inspect_query` 查到 `system-prompt/assemble` waterfall 和 `suppressRuntimeContext()` |
| **改系统提示是攻击技术** | **E1** | MITRE AML.T0081 |
| **提示词层能被注入覆盖** | **E1** | AEGIS |
| **永久改变人格是真实漏洞** | **E1** | Gudbi #822021 |
| 身份冒充是正式威胁类别 | **E1** | ATR-2026-00117 |
| 真防线是宿主签名元数据 | **E1** | Caging the Agents |

---

# 八、诚实边界

- **「改不了」是错的**，我开始写的原计划就错了，这是纠正
- **「不该改」是判断，不是事实**。用户当然可以改——**但要承担后果**
- **这个插件没有技术手段阻止另一个插件改系统提示**。DSH 的插件是平权的
- **宿主没有「核心层不可覆盖」的强制机制**（至少我没查到）
- 我没做「检测别人有没有改」的能力
- 如果用户真的想要「锁死身份」，得在**宿主层**做（改 DSH 本身，或写一个优先级更高的
  `system-prompt/assemble` 监听器去**校验**别的段有没有被动过）
