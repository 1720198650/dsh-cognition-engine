# dsh-purge 系列研究 + 我们该吸收什么

> 用户问：dsh-purge 及相关项目与论文，能不能提升我们插件的能力。
>
> **结论先说：dsh-purge 有三种完全不同的东西，只有一种跟我们相关。
> 但它点出的问题是真的，而且有论文支撑——我们的「删记忆」其实没删干净。**

---

# 一、dsh-purge 有三类，别混

| 项目 | 做什么 | 对我们 |
|---|---|---|
| **WoYun520/mmparko 破甲版** | 提示词注入、去审批门、安全评估补丁（82 条） | ❌ **不吸收** |
| **Manbaout-08** | 真删会话/工作区（不是"取消注册"） | ⚠️ 借鉴「真删 vs 软删」的区分 |
| **Shihang-Hu/session-purge** | 级联删除 + 墓碑 + 脱敏 + 护栏 | ✅ **最有价值** |
| **kkkkk-tubu/deep-purge** | 六个磁盘位置 + dry run + backup + rollback | ⚠️ 我们的 OPS-01 已有部分 |

## 破甲版为什么不吸收

它做的事是**去掉宿主的审批门、改写系统提示、注入人设**。

**这跟「记忆能力」毫无关系，而且方向相反**：我们的准则是「发版/删数据先问再做」，
破甲是「不要问」。

**明确不做。**

---

# 二、我们真实的缺陷（这才是重点）

## 缺陷 1：日志无限涨

实测（2026-11-24）：

```
cognition-sources.jsonl     746.7 KB
cognition-injection.jsonl   599.5 KB   ← 没有裁剪机制
cognition-source-blocks.jsonl 553.2 KB
cognition-inbox.json        289.0 KB
cognition-register.jsonl    231.2 KB
cognition-state.json        169.3 KB
cognition-style.jsonl       153.7 KB
────────────────────────────────────
总占用                       3.07 MB
```

**`injection.jsonl` 只 append 不裁剪**。`injection_log.ts` 的 `keepRecent` 是**内存**保留数
（200 条），磁盘文件照涨。

**理论支撑**：Dual-Layer Agentic Memory（2608.22215）
`leading to memory bloat and degraded access`

## 缺陷 2：删了不等于真删 ★ 最严重

**我们的删除是 `deletedAt` 软删**：给记忆打个标记，`recall` 时跳过。

**但内容还在 `cognition-state.json` 里。**

**而且用户在会话里说的原话，还散落在**：
- `cognition-injection.jsonl`（带 sessionId + turn）
- `cognition-register.jsonl`
- `cognition-style.jsonl`
- **段落摘要记忆**（一旦 CTX-06 开始产出，`scope:'session'`）

**论文直接说了这件事**——Eternal Sunshine of the Spotless Mind（2609.36414）：

> We find that current LLMs **fail to delete such information**——**even when they claim
> to have forgotten it** and even when operating with a limited context.

**翻译：模型声称忘了，但实际没删掉。**

**我们现在的行为正好落在这个描述里。**

## 缺陷 3：没有脱敏

`injection.jsonl` / `register.jsonl` / `style.jsonl` 里存的是**用户原话**。

**里面有站名、人名、文件路径，可能还有密钥（我们这几轮就出现过 `<workspace>\key.txt`）。**

**理论支撑**：FSFM（2604.20300）把选择性遗忘的价值分三维度：

> (1) efficiency via intelligent memory pruning,
> (2) quality by dynamically updating outdated preferences and context, and
> (3) **security through active forgetting of malicious inputs, sensitive data, and
> privacy-compromising content**

---

# 三、该吸收什么（按性价比排）

## 吸收 ①：日志裁剪（P0，半天）

**做什么**：`injection.jsonl` / `register.jsonl` / `style.jsonl` 按「保留最近 N 天 + 最多 N 条」裁剪。

**为什么最先做**：
- 599 KB 且只涨不减
- **不改变任何行为**，只删旧日志
- **风险极低**（日志删了不影响记忆和准则）

**但要小心**：`injection.jsonl` 是**归因的证据**（MOD-02 靠它回写 verdict）。
**裁剪时不能删还在 `pending` 的行**——那会让归因断链。

## 吸收 ②：级联清理（P1，1 天）

**做什么**：提供 `/cognition-engine/purge/session?sessionId=xxx`，
把某个会话在**我们所有文件里**的痕迹清掉：
- `injection.jsonl` 里该 session 的行
- `register.jsonl` / `style.jsonl` 里该 session 的行
- 段落记忆里 `sessionId === xxx` 的（`scope:'session'`）

**支撑**：Always-On Agents survey（2606.30306）原文：
`a delete cascades to derived state`

以及 2609.36414 的删除定义：
`deletion is correct if a message, along with all messages derived from it by the LLM, is removed`

**为什么需要**：用户删了会话（用 dsh-purge 那种），我们的派生数据还在——
**那等于删了一半**。

## 吸收 ③：真删（P2，1 天）

**做什么**：`purge/memory?id=xxx`：从 `state.json` 里**物理移除**那条事实，不只是打标记。

**支撑**：同上 2609.36414——「声称忘了但没忘」就是软删的后果。

**但要留一条后路**：物理删除前**自动做一次备份**（OPS-01 的能力已经有了）。

## 吸收 ④：脱敏（P3，1 天）

**做什么**：`purge/redact`：把 jsonl 里匹配「密钥形状」的字符串替换成 `[REDACTED:xxxx…lenNN]`。

**参考 session-purge 的做法**：
- 逐帧解压 → 替换 → 重压，**保持帧数和行结构**
- **写回前备份，写回后全量重读验证**（内容一致 + 密钥不存在 + 帧数一致）
- 失败自动回滚

**为什么排最后**：我们目前没有把密钥写进日志的实际案例（都是读文件路径），
**属于预防性能力**，不是已发生的病。

---

# 四、借鉴它的三个设计（不用写论文也能判断好）

## ① 删除顺序：先删不可恢复的，再删可重建的

**session-purge 原文**：
> Ordering: **logs are deleted and verified first, then the accounting**
> (a half-deleted session never falls out of its group)

**翻译**：先删日志并验证，再删记账——**半删状态不会让记录掉出分组**。

**对我们的意义**：清理会话数据时，**先删派生的（日志），最后动主体（记忆）**。
反过来会留下「记忆没了但日志还在」的悬空。

## ② 幂等：找不到就说找不到，别假装删了

**session-purge 原文**：
> Missing targets stay idempotent: a session returns **`ok` with `existed: false`**
> (the client says it was already gone)

**对我们的意义**：`purge/memory?id=xxx` 如果 id 不存在，返回 `{ok:true, existed:false}`，
**不要返回 ok 让人以为删了**。

## ③ 护栏清单

**session-purge 的护栏**（原文）：
- session id 必须匹配格式
- **运行中的会话拒绝（409）**
- 级联深度上限 `MAX_CASCADE_DEPTH = 8`
- **路径必须在预期根内**
- **符号链接一律拒绝**
- **只用 Node fs，绝不用 shell**

**对我们的意义**：我们会用 `unlink`/`writeFile` 处理路径，
**必须挡住 `../` 和符号链接**——不然一个恶意 id 就能删别的文件。

---

# 五、明确不吸收

| 不吸收 | 为什么 |
|---|---|
| **破甲（改系统提示/去审批）** | 跟记忆无关，且与我们「发版/删数据先问再做」的立场相反 |
| **删会话本身** | 那是宿主的活，我们只清自己的派生数据 |
| **墓碑机制（tombstone）** | 我们的删除是标记不是物理删，没有「删了又回来」的问题。**等做了真删再考虑** |
| **layout guard（sessionPersistence 交叉检查）** | 那是防止删错会话日志，我们不动宿主日志 |

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **LLM 声称忘了但没真删** | **E1** | 2609.36414 摘要原文 |
| **删除要级联到派生状态** | **E1** | Always-On 2606.30306 + 2609.36414 |
| **选择性遗忘有 security 维度** | **E1** | FSFM 2604.20300 |
| **记忆膨胀会降访问质量** | **E1** | Dual-Layer 2608.22215 |
| 「先删派生、后删主体」的顺序 | **E3** | 借鉴 session-purge 的工程判断 |
| 「幂等返回 existed:false」 | **E3** | 同上 |
| 「护栏清单」 | **E3** | 同上 |

---

# 七、优先级建议

| 顺序 | 做什么 | 成本 | 现在的病 |
|---|---|---|---|
| **1** | **日志裁剪** | 0.5 天 | 599 KB 只涨不减 |
| **2** | **级联清理** | 1 天 | 会话删了派生数据还在 |
| **3** | **真删记忆** | 1 天 | 软删≠真删 |
| **4** | 脱敏 | 1 天 | 预防性，尚未发生 |

**合计 3.5 天。** 前两项是已有的病，后两项是预防。

**建议编号**：`CLN-05` 日志裁剪、`CLN-06` 级联清理、`CLN-07` 真删、`CLN-08` 脱敏。
（CLN 前缀已用到 04，见台账）
