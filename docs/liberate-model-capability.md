# 「解放模型全部能力」——查到两处真实限制

> 用户要求：工作需要解放模型全部能力。
>
> **结论：确实有真实限制，但不在审批门（那个我上一轮已经证伪）。
> 真正在压着模型能力的是两处：推理档位压到 `off`、token 预算压得很低。**
>
> **而实测表明 token 预算不是瓶颈（0 次截断），瓶颈是推理档位。**

---

# 一、两处真实限制（有代码为证）

## 限制 1：推理档位被压到 `off` ★ 主要问题

**代码（`src/index.ts:968`）**：

```ts
const resolveEffort = async (llm, provider, model) => {
  if (reflectionEffort !== undefined && reflectionEffort !== '') return reflectionEffort;
  const efforts = await probeEfforts(llm, provider, model);
  if (efforts === null || efforts.length === 0) return undefined;
  return efforts.find((id) => /minimal|none|off|low|fast|light/i.test(id)) ?? efforts[0];
};
```

**模型支持的档位（从 `cordis.patch.yml` 读到）**：

```
reasoningEfforts:
  "off": none
  low: low
  high: high
  max: max
```

**正则 `/minimal|none|off|low|fast|light/` 对 `["off","low","high","max"]` 命中 `off`。**

**也就是说：我们插件的所有模型调用都在「不推理」档位跑。**

**注释自己写的原因**：
> 推理档位压到最低：这些任务是格式化的结构化输出，不需要长链推理，
> 而推理 token 和正文抢同一个 maxTokens 预算。

## 限制 2：token 预算压得很低

| 用途 | maxTokens | 行号 |
|---|---|---|
| **judge（判定语义是否相同）** | **700** | 3944 |
| **correction（纠正反思）** | **800** | 1986 / 4209 |
| deepresearch（灰区判定） | 600 | 1286 |
| deepresearch（回答） | 1000 | 1265 |
| source（资料提炼） | 2000 | 1073 |
| distill | 4000 | 1490 |
| 默认 | 4000 | 977 |

**而配置里 `maxTokens: 128000`（单次输出上限），`contextWindow: 1000000`。**

---

# 二、实测：token 预算其实够用

```
用量记录: 80 条
被截断（hitMaxTokens）: 0 次 / 80 次
```

**80 次调用一次都没被 token 预算截断。**

**所以「token 预算低」不是当前的痛——`maxTokens` 700/800 只是看着吓人，实际够。**

**真正的痛是 `off`。**

---

# 三、论文怎么说「关掉推理」

## 反证 1：直接禁用推理，性能严重下降

**《SABER: Switchable and Balanced Training for Efficient LLM Reasoning》**（AAAI）原文：

> **directly disabling the reasoning component** in a long-thought model **without any targeted
> adaptation often leads to a severe drop in performance**

**翻译：在长思考模型上直接关掉推理组件，通常导致严重性能下降。**

## 反证 2：量化数字——开放任务降 15 个百分点

**《Thinking Inertia: LLMs Keep Thinking When Told Not To》**（NeurIPS 2026 poster）原文：

> with a **disabled-thinking condition** … **reduces mean accuracy by about 15 percentage points**
> on Open-ended tasks

**翻译：禁用思考的配置，在开放任务上平均准确率降约 15 个百分点。**

## 但要小心：拉满不一定有收益

**《Do LLMs Overthink Basic Math Reasoning?》**原文：

> **GPT-5/o-series models show zero accuracy gain from low → medium → high reasoning effort**

**翻译：某些模型从 low 到 high 零收益。**

## 最对口的一篇（但具体数字没拿到）

**《What Effort Level Should I Choose? On the Economics of Reasoning Effort in LLM Agents》**

- **8 个模型 × 4 个 benchmark**（AIME 2026 / GPQA Diamond / Terminal-Bench 2.1 / SWE-Bench Pro）
- 模型列表里 **有 `DeepSeek V4 Flash`**——正是我们用的
- 还测了 **self-routing**（让模型自己选档位）

**⚠️ 诚实说**：我拿不到它 README 的具体分档数字（GitHub 正文抓不到，两个镜像都超时）。
**所以不能给你「DeepSeek V4 Flash 从 off 提到 high 能涨多少」这个数。**

---

# 四、所以「解放全部能力」该怎么做

## 不该做的：直接拉满 `max`

**理由**：《Do LLMs Overthink》说 low→high 可能零收益；而且推理 token 和正文抢预算，
拉满反而可能让正文被截断。

## 该做的：把 `off` 抬到 `low`，判定类任务给 `high`

| 任务 | 现在 | 改成 | 理由 |
|---|---|---|---|
| **judge（判定语义是否相同）** | `off` + 700 | **`high` + 2000** | 判定类最吃推理；700 预算下 high 会挤掉正文，所以同步提预算 |
| **correction（纠正反思）** | `off` + 800 | **`high` + 2000** | 要产出 wrong/diagnosis/rule/pattern 四个字段，且要判断反驳是否成立 |
| source（资料提炼） | `off` + 2000 | `low` + 2000 | 提炼是抽取类，low 够 |
| deepresearch | `off` | `low` | 同上 |
| distill | `off` + 4000 | `low` + 4000 | 同上 |

## 收益估算（成本端）

**实际调用数（80 条记录里）**：
- judge 4 次
- correction 18 次
- 其余是 source/deepresearch/distill

**改成 high 的只有 judge + correction = 22 次**。
**每次多花约 1000 推理 token，合计约 2.2 万 token。**

**按 DeepSeek 定价，这是可忽略的量级。**

---

# 五、还要查一处：工具输出上限

**DSH 宿主层可能对「工具输出」有截断。**

**这个不是我们插件的参数，要看宿主配置。** 但它是 `danger-full-access`，
按系统提示的说法「Approval prompts are disabled」，工具侧应该也是全开。

**这一条我没实测，先标「待查」。**

---

# 六、分级

| 命题 | 等级 | 依据 |
|---|---|---|
| **直接禁用推理组件会导致严重性能下降** | **E1** | SABER（AAAI）原文 |
| **禁用思考在开放任务降约 15 个百分点** | **E1** | Thinking Inertia（NeurIPS 2026）原文 |
| **但 low→high 对某些模型零收益** | **E1** | Do LLMs Overthink 原文 |
| **我们插件所有调用都在 `off`** | **实测** | 代码：`/minimal\|none\|off\|low/` 命中 off |
| **token 预算不是当前瓶颈** | **实测** | 80 次调用 0 次截断 |
| 「judge/correction 给 high」 | **E3** | 按任务性质判断，没有针对我们场景的量化 |
| 「工具输出上限是否有限制」 | **待查** | 没实测 |

---

# 七、一句话

**真正在压模型能力的是 `resolveEffort` 那个「选最低档」的逻辑——
它把所有调用都按 `off` 跑，而模型支持 `max`。**

**有论文反证这个做法**（SABER / Thinking Inertia：禁用思考掉约 15pp）。

**但也不该直接拉满**——Overthink 那篇说 low→high 可能零收益。

**正解是按任务给档位：判定类（judge/correction）给 `high` 并同步提预算，抽取类给 `low`。**
