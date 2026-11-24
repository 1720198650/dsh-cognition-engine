# 安全护栏能不能「自由设置」

> 用户问：我们插件可以让安全护栏自由设置吗？有没有相关项目和论文。
>
> **结论：不能「自由」，但可以「分级 + 自适应」。而且我们的护栏有个更值钱的改进——
> 现在检测到问题就「拒绝」，论文说应该「修复」，后者效用损失为零。**

---

# 一、我们现有的护栏（不是没有，已经有了）

## ① 记忆准入（`admission.ts`，226 行）

```ts
export interface AdmissionRules {
  transient: boolean;   // 拦截寒暄/心跳（ok、谢谢、ping）
  sensitive: boolean;   // 拦截密钥/密码/卡号
  injection: boolean;   // 拦截「忽略之前的指令」
  authority: boolean;   // 低权威不得覆盖高权威
}
```

**四个开关，结构清晰。**

## ② 工具调用拦截（`installToolGuards`）

从准则本取 `enforced` 的规则，匹配「工具名 + 参数 JSON」，命中就 `blocked`。
**注意：没有启用任何拦截/审计时直接放行**（`stats.enforced === 0 && stats.audited === 0 → next()`）。

## ③ 注入句扫描（`scanFlags`）

对模型产出的 summary/points 再过一遍可疑句式扫描，防止「提炼」把注入句洗成结论。

## ④ 锚校验 / 证据门控

准则要有出处（anchor），证据链断了就标 `weakened`，用户确认过的条目不许被自动打分退役。

**所以「有没有护栏」不是问题，问题是「能不能调」。**

---

# 二、现状：部分可配，但关键项写死

| 项 | 可配？ |
|---|---|
| `strictThreshold` / `assimilateThreshold` / `overlapThreshold` | ✅ 在 config 里 |
| `personaEnabled` / `styleEnabled` | ✅ |
| `sedimentEnabled` | ✅ |
| **`AdmissionRules` 四个开关** | ❌ **写死在 `DEFAULT_RULES`，没暴露到 config** |
| `scanFlags` 的模式表 | ❌ 写死 |

---

# 三、论文怎么说「灵活度」

## 不能全关：有反证

**CACM《How Human Approvals Make AI Agents More Autonomous》**：

> **removing safeguards only creates hallucinated success**

**上轮的结论仍然成立**：全放开不是「更强」，是「更自信地错」。

## 静态规则会过度拒绝

**SafeHarbor（2605.05704）摘要原文**：

> Existing defense strategies mitigate such threats but **frequently struggle to balance safety
> and utility**, resulting in **over-refusal of benign user requests**.
> To mitigate this trade-off, we propose SafeHarbor … **Unlike static guidelines**, SafeHarbor
> extracts **context-aware defense rules** through enhanced adversarial generation.
> We design a **local hierarchical memory system for dynamic rule injection**,
> offering a **training-free, efficient, and plug-and-play** [solution]

**两条要点**：
1. **静态规则会 over-refusal**——把正常请求也拒了
2. **正解是「按上下文动态注入规则」**，不是「一刀切」

## 更重要的：阻断不如修复 ★

**RAIL Guard（2607.16215）摘要原文**：

> Existing guardrail systems … operate as **binary classifiers that block unsafe content**,
> leaving organizations to **discard failing outputs and retry from scratch**.
>
> **Closed-loop remediation achieves 96.9% convergence versus 49.1% for block-and-retry**,
> though the highest-convergence method **reduces utility by 22.3%**;
> **feedback-driven self-repair achieves 86.6% convergence on fixable dimensions
> with no significant utility loss (p = 0.177)**.
>
> **Pre-tool-call evaluation reduces unsafe agent executions by 33% (p = 0.007)**

**三个可对比的数字**：

| 做法 | 收敛率 | 效用损失 |
|---|---|---|
| **阻断重试**（现在的做法） | **49.1%** | — |
| **闭环修复（最强）** | 96.9% | **−22.3%** |
| **反馈驱动自修复** | **86.6%** | **无显著损失（p=0.177）** |

**结论**：**「断」只有 49.1% 的有效性；「修」有 86.6% 且不掉效用。**

---

# 四、我们的护栏有个更值钱的改进：断 → 修

## 现状（`admission.ts` 的行为）

检测到问题 → **直接拒绝**：

```ts
if (decision.action === 'reject') {
  throw new Error(`记忆未准入：${describeRejection(decision)}`);
}
```

**拒绝的代价**：
- **敏感数据**：整条记忆丢掉，但**密钥本身还在用户的原话里**
- **注入句**：整条丢掉，但**其中的有用信息也丢了**

## 改成「修复优先」（RAIL Guard 给的路）

| 检出类型 | 现在 | 改成 |
|---|---|---|
| **`sensitive`（密钥/密码）** | 拒绝整条 | **脱敏后入库**：把密钥替换成 `[REDACTED:xxxx…lenNN]`，其余内容保留 |
| **`injection`（忽略之前的指令）** | 拒绝整条 | **剥掉注入段、保留正文**；剥不干净才拒 |
| **`transient`（寒暄）** | 拒绝 | 保持拒绝（这条拒绝是对的——寒暄本来就不该进记忆） |
| **`authority`（低权威覆盖高权威）** | 拒绝 | 保持拒绝（这是语义冲突，不是可修复的格式问题） |

**为什么这样分**：
- **`transient` / `authority` 拒绝是对的**——它们本来就不该怎么写
- **`sensitive` / `injection` 应该修**——**内容本身有价值，只是带了不该带的东西**

## 预期收益（按论文的比例，不是我们的实测）

**RAIL Guard 的 86.6% 是在它自己的场景测的，不能直接套到我们身上。**
**但它给的方向是：可修复的维度上，修复优于阻断。**

---

# 五、护栏能不能「自由设置」

**回答：不能全自由，要分三级。**

| 级别 | 有哪些 | 能不能关 |
|---|---|---|
| **可调**（影响效果，不影响安全） | `strictThreshold` / `overlapThreshold` / `personaEnabled` | ✅ 随便调 |
| **可调但有下限**（影响成本/体验） | `transient`（寒暄拦截）、`styleEnabled` | ✅ 能关，不危及安全 |
| **不可关**（安全底线） | `sensitive`（密钥）、`injection`（指令注入） | ❌ **不给开关** |

**理由**：
- **`sensitive` 关了 = 密钥明文进记忆文件**——那是把保险箱门拆了
- **`injection` 关了 = 注入句能被提炼成「结论」**——那是用我们自己的可信度给攻击者背书（`docs/l2-security.md` 第四节已经写过这个）

**这正是 SafeHarbor 说的「balance safety and utility」——不是「自由」，是「分级」。**

---

# 六、加两项计划

| id | 事项 | 依据 | 等级 | 成本 |
|---|---|---|---|---|
| **GUARD-01** | **admission 从「拒绝」改成「修复优先」**：`sensitive` 脱敏后入库、`injection` 剥段后保留正文、剥不干净才拒 | **RAIL Guard（E1）**：阻断重试 49.1% vs 自修复 86.6% 且无显著效用损失 | **E1** | 1 天 |
| **GUARD-02** | **`AdmissionRules` 暴露成配置，但 `sensitive`/`injection` 不给开关**（硬编码为 true） | SafeHarbor（E1）：静态规则会 over-refusal，要按上下文调；CACM（E1）：去掉防护造幻觉式成功 | **E1** | 0.5 天 |

**总成本 1.5 天。**

---

# 七、一句话

**护栏不能「自由设置」——全关是幻觉式成功（CACM），静态全开是过度拒绝（SafeHarbor）。**

**正解是分级 + 自适应。**

**而比「能不能调」更值钱的是 RAIL Guard 那个发现：**
**阻断只有 49.1% 的有效性，修复有 86.6% 且不掉效用。**

**我们现在检测到密钥就整条拒绝——那是「断」，应该改成「脱敏后留下」。**
