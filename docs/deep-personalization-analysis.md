# 论文分析：Deep Personalization（arXiv:2611.13457）

> 《Deep Personalization: Continuous Context Observation for Local Proactive Agents》
>
> **结论先说：这篇最有价值的不是"主动 agent"，是它那套「隐式信号」框架——
> 它补上了我们一个真实的空缺：我们只有"用户说话"这一个信号，没有"用户不说话"的信号。**

---

# 一、论文做了什么

## 核心：deep personalization 是闭环

> a **closed-loop process** that connects **continuous context observation** with
> **continual agent adaptation**: an agent observes user activity, **selectively retains
> long-term context**, and **adapts intervention decisions from implicit feedback**.

**三件事连成环**：观察 → 选择性保留 → 从隐式反馈调整干预决策。

## 关键组件：Observer Agent

> a separate Observer Agent that monitors desktop activity, maintains **compact long-term
> user modeling context**, and **learns when assistance is desirable from implicit signals**
> such as **engagement, dismissal, explicit requests, and repeated work patterns**.

**四类隐式信号**：

| 信号 | 含义 | 对应动作 |
|---|---|---|
| **engagement**（参与） | 用户用了/继续了 | 这类帮忙有用 |
| **dismissal**（忽略/关掉） | 用户没理/关掉 | 这类别再说 |
| **explicit requests**（明确请求） | 用户直接要 | 强化 |
| **repeated work patterns**（重复动作） | 反复做同一件事 | **该自动化** |

## 数字（最关键的部分）

> On OSWorld-Persona, deep personalization improves macro F1 across three model backbones
> from **0.12-0.19 under direct prompting** to **0.35-0.48 after adaptation**,
> **a 2.4-3.0x relative gain**.
>
> In a week-long user study, Coco improves its macro-averaged F1 from **0.199 to 0.515**.

**翻译**：
- 直接 prompting：F1 **0.12-0.19**（基本不会判断该不该帮）
- 适应之后：**0.35-0.48**（**2.4-3.0 倍**）
- 一周真实用户研究：**0.199 → 0.515**

**含义：判断"何时该出手"这件事，靠规则猜只有 0.12-0.19，靠学能达到 0.35-0.48。**

## 隐私设计

> efficient on-device strategies to enable the Observer Agent to run on local AI compute
> platforms **without streaming raw activity data off-device**.

**本地跑，不上传原始活动数据。**

---

# 二、我们现在的状况（实测）

## proactive 是规则驱动，且默认不发言

```ts
// src/proactive.ts
冷场触发 → observe() 永远只返回 OBSERVE（记录）
        → judge() 二次判断，才可能返回 SPEAK
默认 recordOnly = true
靠 silenceMs + addressed + listed 决定
```

**没有任何从反馈学习的成分。**

## 对照表

| | 论文 Coco | 我们 |
|---|---|---|
| 何时出手 | **学出来的** | **规则**（冷场时长 + 白名单） |
| 隐式信号 | engagement / dismissal / repeated | **一个都没有** |
| 事后调整 | ✅ 闭环 | ❌ |
| 默认姿态 | 会说话 | **只记录**（更保守） |
| 用户建模 | 紧凑的长期建模 | ❌ |

**我们唯一比它保守的地方：默认不说话。这在对的方向上，但不是能力。**

---

# 三、该吸收什么（按价值排）

## 吸收 ①：隐式信号这一层 ★★★★ 最重要

**这条不只是给 proactive 用的——它补的是我们全局的一个空洞。**

### 现在的问题

**MOD-02 归因只记"坏"的信号**：

```
用户纠正 → appliedBad +1
```

**但"用户没纠正"呢？**

可能是：
- ✅ 用对了（准则有效）
- ⚠️ 没用但用户没发现
- ⚠️ 用了但用户懒得说

**这三种现在完全分不开。**

**论文的 engagement / dismissal 正好是这三者的区分框架。**

### 具体怎么做

**在"注入 → 下一轮"之间记三种结局**：

| 结局 | 怎么判 | 记什么 |
|---|---|---|
| **用户继续说下去**（engagement） | 下一轮没有纠正、没有换话题 | `implicitOk`（弱正信号） |
| **用户忽略/换话题**（dismissal） | 下一轮完全换方向 | `implicitIgnored`（弱负信号） |
| **用户纠正**（explicit） | 已有 | `appliedBad`（强负信号） |

**关键**：`implicitOk` **不能等同于 appliedGood**——那会把计数洗白（我们之前就防过这个：「刻意只收明确肯定」）。

**所以三档**：
```
appliedGood   ← 用户明确说好（强正）
implicitOk    ← 用户继续用（弱正，权重低）
appliedBad    ← 用户纠正（强负）
```

**这条的价值**：现在准则的证据只有"被打过"，没有"用过没出事"。

**成本：1 天**（在归因里加隐式判定 + 权重）

## 吸收 ②：重复工作模式 ★★★

> **repeated work patterns** → 该自动化

**我们能看到的重复模式**（示例）：
- 每周同一时间做照片文档
- 每次发版都跑同一串命令
- 反复粘贴同一段话

**现在完全没有检测。**

**但这条要小心**：检测"重复"容易过拟合（每周一次不等于该自动）。

**先做"记录"**：发现 3 次以上相同模式的序列 → 记一条候选，**不自动执行**。

**成本：1.5 天**

## 吸收 ③：紧凑的长期用户建模 ★★

> maintains **compact** long-term user modeling context

**关键词是 compact。** 不是全量记录，是**提炼成几条稳定的判断**。

**我们有的**：174 条记忆 + 立场 + 语感 —— **但没有"关于这个用户"的专门一块**。

**该不该做**：**可以，但优先级低**。因为我们的记忆里已经混着用户偏好（比如「只要成果文件」），只是没专门组织。

**成本：见 MEM-12 的 scene 字段，可能顺带解决**

---

# 四、明确不吸收的

| 不吸收 | 为什么 |
|---|---|
| **完整的 Observer Agent** | 那是桌面助手（监控全屏活动）。我们是 DSH 插件，只看得到会话 |
| **on-device 推理优化** | 我们在 API 侧，没有"端上模型"这回事 |
| **OSWorld-Persona 基准** | 合成数据，我们有自己的真实场景 |
| **主动说话的完整闭环** | **我们的 proactive 默认关，用户从没用过**——先别扩，先修更痛的 |

**最后一条重要**：论文再好，**不该插队**。

我们 v5 里 M1 治理还没做完（MOD-02 刚做、LRN-14/13 没做），M2 压缩接上没动。

**往一个"用户从没启用过的模块"里加东西，是自嗨。**

---

# 五、加入计划

| id | 事项 | 依据 | 等级 | 成本 | 排哪 |
|---|---|---|---|---|---|
| **MOD-04** | **隐式反馈三档**：注入后在下一轮判 engagement / dismissal / explicit，分别记 `implicitOk`（弱正）/ `implicitIgnored`（弱负）/ `appliedBad`（强负）。**implicitOk 权重必须低于 appliedGood，防洗白** | **arXiv:2611.13457（E1）**：隐式信号四类（engagement/dismissal/explicit/repeated）；从隐式反馈学习使 F1 **0.12-0.19 → 0.35-0.48（2.4-3.0x）** | **E1** | 1 天 | **M1**（跟 MOD-02 同一块代码） |
| **LRN-18** | **重复模式检测**：发现 3 次以上相同操作序列 → 记一条候选（**只记录不自动执行**） | 同上：`repeated work patterns` 是最强的主动信号 | **E1** | 1.5 天 | M5 |

**MOD-04 排 M1 的理由**：它跟 MOD-02 是同一处代码（注入→回写），分开做要改两遍。

---

# 六、一条我特意没纳入的

**论文的"主动干预"整个方向，我不纳入。**

理由：
1. **proactive 默认关，用户从没用过**——没有真实数据可学
2. **我们是工作插件**，不是"随时注意你在干嘛"的桌面助手
3. **你的立场是"少操作 > 多按钮"**——主动打扰和这条冲突

**但"隐式信号"这个框架值得拿，因为它服务于归因，不服务于打扰。**

---

# 七、一句话

**这篇论文最大价值：它证明「判断何时该出手」靠规则只有 0.12-0.19，靠学能到 0.35-0.48（2.4-3.0x）。**

**我们吸收的不是"主动助手"，是它那套隐式信号——**

**因为我们现在只有"用户纠正"这一个信号，"用户没纠正"完全没被记录。**

**而那可能是"用对了"，也可能是"没发现"——分不开。**
