# 定位纠正：认知引擎，不是记忆引擎

> 用户一句话指出我的框架错误：
> **「我们不是记忆引擎，我们是认知引擎，我们本来就是在 agent 上修修改改的」**
>
> **这条纠正推翻了我此前几轮反复用的一个理由——「我们不该动宿主」。**

---

# 一、我错在哪

**我前几轮说过这些话**：
- 「我们是记忆引擎，不是 jailbreak 工具」
- 「改别的 agent 的审批策略 = 越界」
- 「那不属于我们该管的」

**这些话把定位搞窄了。**

**插件名是 `dsh-cognition-engine`——cognition = 认知，不是 memory。**

**认知包括**：记忆、推理策略、反思、人格、行为策略、工具使用。

**而且我们早就在改 agent 了**：

| 已经在改的 | 位置 |
|---|---|
| `agent/pre-step` 改 messages（CTX-02 hidden note） | `index.ts` |
| `systemPrompt.section` 加段（准则本、人格） | `index.ts` |
| `tools.register` 加工具 | `tools.ts` |
| `ctx.on('session/event')` 监听轮次 | `index.ts` |

**所以「改 agent」不是越界，是本职。**

**真正的越界是：改别人的东西且不走正规路径**（比如手写别人 profile 的 `cordis.patch.yml`）。
**不是「改 agent」。**

---

# 二、DSH 暴露了哪些我们漏用的能力

查了 `cordis_inspect_query` 的 Service 目录和契约，列出六个：

## ① `ToolCallKind` ★ 最值钱

```ts
export type ToolCallKind = 'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'fetch' | 'other';
```

**工具调用自带「种类」标记。**

**这正好是解决「审批二元」的抓手**：
- `approval.setPolicy` 只有 `ask` / `never` 两档
- **但 `ToolCallKind` 让我们能在 guard 里按类型分级**：
  `read`/`search` 放行，`delete`/`execute` 拦

**这就是我上轮引的论文说的「Avoid a binary」的落地路径。**

## ② `tools.guard`（官方主路径）

```ts
export type ToolGuard = (execution: Readonly<ToolExecution>) => string | ToolGuardDenial | undefined;
```

**注册守卫 → 由 shared pipeline 在 pre-execute policy 和 approval 之后执行。**

**我们现在用的是 `ctx.on(...)` 自己实现（`installToolGuards`）**——
**能用，但绕过了官方 pipeline，也拿不到 `ToolExecution` 的完整信息（包括 `schema`、`toolSet`）。**

## ③ `tools.restrict`

```ts
export interface ToolRestriction {
  readonly allow?: readonly string[];
  readonly deny?: readonly string[];
}
```

**能按 agent 作用域限制全局工具集。** 我们完全没用。

## ④ `tools.register(definition, { when })`

```ts
export interface ToolRegistrationOptions {
  readonly when?: (context: ToolActivationContext) => boolean | Promise<boolean>;
}
```

**条件注册**——工具只在满足条件时可见。
**我们的工具全是无条件注册的**，包括那些只在特定场景有用的（比如 `cognition_clarify`、`cognition_summarize`）。

## ⑤ `ToolRunContext.deferContext`

```ts
export interface ToolRunContext extends ToolExecution {
  deferContext(context: UserMessage): void;
  concludeTurn(): void;
}
```

**工具执行期间能往对话里注入一条消息，也能主动结束这一轮。**

**这比我们在 `pre-step` 里注入更精细**——可以在工具真正拿到结果之后才注入。

## ⑥ `PromptSection.interpolate` / `complete`

```ts
export interface PromptSection {
  readonly name: string;
  readonly order: number;
  readonly text: string | ((context: AssembleContext) => string);
  readonly interpolate?: boolean;   // ← 我们没声明
  readonly complete?: boolean;      // ← 我们没声明
}
```

**我们的本地 `PromptSectionLike` 只声明了 `name` / `order` / `text`。**
这两个字段的语义我没有查（`cordis_inspect` 没给 description），**标「待查」**。

---

# 三、重新评估：之前说「不做」的，哪些其实该做

| 之前说 | 现在判断 |
|---|---|
| 「不该改宿主审批策略」 | **该做**——认知引擎管行为策略。用 `approval.setPolicy` 或 `tools.guard` |
| 「不该改工具限制」 | **该做**——`tools.restrict` 就是给这个用的 |
| 「不该改推理档位」 | **本来就该做**（`resolveEffort` 压 `off` 的问题） |
| **「不该人格覆写」** | **区分**：加人设=本职（我们已经在做）；**去掉对齐=不做**（有论文反证，且那是降低能力不是提升） |
| 「不该写别人的 yml」 | **仍然不该**——但这不是「不动宿主」，是「不用手写文件这条野路子」 |

---

# 四、接下来该做什么（按价值排）

| 顺序 | 事项 | 成本 | 为什么 |
|---|---|---|---|
| **1** | **`resolveEffort` 从 `off` 抬起来**（判定类给 `high`） | 0.5 天 | 唯一有 E1 反证的现存缺陷（SABER：禁用推理降约 15pp） |
| **2** | **`tools.guard` + `ToolCallKind` 做分级** | 1 天 | 解决「审批二元」；`delete`/`execute` 拦、`read`/`search` 放行 |
| **3** | **`GUARD-01`：admission 从拒绝改修复** | 1 天 | RAIL Guard：断 49.1% vs 修 86.6% |
| **4** | `tools.register(when)` 条件注册 | 0.5 天 | 减少无关工具占上下文 |
| **5** | `deferContext` | 待评估 | 要看有没有真实场景需要 |

---

# 五、一句话

**我此前用「记忆引擎」把自己框窄了，所以才会说「不该动宿主」。**

**认知引擎的边界不在「动不动 agent」，而在「走不走正规路径」。**

**而查出这六个漏用能力之后，最值钱的是 `ToolCallKind`——它正好能补上 `approval` 只有 `ask`/`never` 两档的缺口。**
