# 个人化 RSI「避免跑偏」论文支撑核查

- 日期：2026-12-28
- 问题：用户认为可信评分 S 应以用户为对象（每个用户 S_i 不同），插件应按各自方向做 RSI；上一轮提出的“避免跑偏”几条，逐条查论文支撑。
- 结论先说：**有证据支持这些防线；但没有论文直接验证“每个用户不同 S_i 的 RRSI”或“在记忆插件上跑 artifact-level RRSI”。** 下面是原文能支持到哪、支持不了什么。

## 1. 逐条支撑

### ① 用户反馈是噪声源，不能把一次“满意”当真实目标

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **CleanRM: Reward Modeling from Noisy Feedback with a Few Clean Feedback for RLHF**，arXiv:2610.21138（2026-10-15） | *"Feedback noise is pervasive in preference data, arising from subjective human judgments, annotation mistakes, and imperfect LLM judges. Standard reward modeling trained on such feedback yields a biased estimate of the clean risk."* 用少量干净反馈校准样本级噪声 | 人类偏好反馈有主观性、标注错误；可以用少量干净反馈纠偏 | v1 预印本；RLHF 奖励建模，不是个人记忆插件 |
| **Scaling Laws for Reward Model Overoptimization**，Gao/Schulman/Hilton，arXiv:2210.10760 | *"Because the reward model is an imperfect proxy, optimizing its value too much can hinder ground truth performance, in accordance with Goodhart's law."* | 代理评分 S_i 不能无限制优化；优化越狠不一定越接近真实目标 | 实验是合成 gold reward model 设定，不是人-插件交互 |
| **Defining and Characterizing Reward Hacking**，Skalse et al.，arXiv:2209.13085 | 形式化定义 reward hacking：优化不完美 proxy 会让 true reward 变差；对所有随机策略，两个 reward 若想“不可 hack”几乎只能是常数 | 任何可代理的 S_i 都可能与用户真实价值有偏差；不要把推断分数当“用户本人” | 理论化、强假设；不是实证 |

**落地**：显式用户话语（“不要这样做”“以后都这样”）是干净信号，行为推断（一次点了接受、连续没纠正）是噪声较大的信号；两者一起记，但显式话语权更高；不要让一次“ok”直接固化。

**诚实标注**：“一次‘就这样’不等于满意”这个具体行为学断言，本轮没有找到直接实验；它是对“反馈有噪声、代理会过优化”的工程推论。

### ② LLM 自评不能当主 S

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **Self-Preference Bias in LLM-as-a-Judge**，Wataoka et al.，arXiv:2410.21819（NeurIPS 2024 Safe Generative AI Workshop） | GPT-4 表现出显著 self-preference bias；LLM 对低 perplexity 文本给更高评价，不论是否自己生成；这种偏向比人类评估者更强 | 让模型给自己的候选/产出打分，会把“更像模型自己的东西”当高价值；不能把 LLM 自评当最终 S | 测的是 GPT-4 / 对话评价；不是我们当前模型或记忆注入评估 |

**落地**：S_i 的主信号来自用户实际行为和可复算结果；LLM critic 只做候选过滤/违规筛，不作为最终收益分。若必须用 LLM 判，尽量换独立模型/盲评，并保留用户复核。

### ③ 每个用户 S_i 不同：多用户偏好是异质的

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **A Roadmap to Pluralistic Alignment**，Sorensen et al.，ICML 2024，arXiv:2402.05070 | 区分 Overton / steearably pluralistic / distributionally pluralistic；提出 trade-off steerable benchmark 等；并指出标准对齐流程可能降低 distributional pluralism | “一个全局 S 服务所有人”不合理；个人/可调价值方向有研究议程支持 | 观点/路线图模型；不是“每用户各自 RRSI”的算法验证 |
| **LaMP: When Large Language Models Meet Personalization**，arXiv:2304.11406 | 7 个个性化任务、每个用户多条目 profile；检索个人历史可提升个性化输出 | 用户差异真实存在，个人历史能用于适配 | 个性化 NLP benchmark；不是自进化或评分函数学习 |

**落地**：S_i 分用户存；不搞跨用户总分/排行榜；优化方向以用户可读的条目/维度表示，而不是暗箱画像。

### ④ 偏好会变、会不确定：要有时间窗/衰减，不能锁死早期推断

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **Adaptive Personalization Under Preference Epistemic Uncertainty**，Dey et al.，arXiv:2610.40930（2026-10-29） | *"Human preferences change over time: an established preference may remain valid over time, become uncertain as context shifts, or be explicitly revised."* 模型常 *"default to exploit-first behavior, over-relying on existing preferences regardless of preference epistemic uncertainty"*；250 personas / 5 languages / 25K turns | 偏好会保留、会不确定、会被显式修改；系统应区分这几种状态，不能总按旧偏好行事 | v1 预印本；对话个性化 benchmark；训练干预才改善 35% 泛化差距，非我们插件 |
| **On Upper-Confidence Bound Policies for Switching Bandit Problems**，Garivier & Moulines，ALT 2011 | 奖励分布会在未知时刻突变时，分析 discounted UCB 和 sliding-window UCB（D-UCB / SW-UCB） | 非平稳环境下用折扣/滑动窗口让近期数据权重更高，是成熟做法 | 经典 bandit 理论；不是 LLM 用户偏好实证 |

**落地**：S_i 带时间窗/衰减和“不确定”状态；用户显式改口径优先于旧推断；长时间没证据就降权/回到 shadow，不把早期一次偏好焊死。

### ⑤ 用未来/留出的个人任务检验，不拿生成候选的同一批任务自证

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **RRSI**，arXiv:2609.24972 | 在有限 evolve 集上自适应选择会过拟合；设置 ID held-out + 5 个 OOD；Table 1 基线在 evolve 上涨、OOD 缩水或变负，RRSI 各 held-out 都提升 | 同一批反馈既生成候选又验收会高估自己；必须留出未见任务 | 论文验证的是 harness 代码 + 8 benchmark；不是个人 S_i 或记忆插件 |

**落地**：个人评估分“提议用任务”和“未来/留出任务”；同题不重复当验证；基线重复跑得 δ_i。GRW、技能/规则候选都不能用自己生成的那批轨迹验收。

### ⑥ 自反馈回环会退化（类比证据，不是直接证据）

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **Self-Consuming Generative Models Go MAD**，Alemohammad et al.，arXiv:2307.01850 | 自消费循环若每一代没有足够 fresh real data，质量（precision）或多样性（recall）会逐步下降（MAD） | 只拿自己生成的数据/评价继续训练会漂移退化；必须持续接真实外部数据 | **图像生成模型**，不是 LLM 记忆，也不是我们的注入数据；只能作类比 |
| **Self-Preference Bias in LLM-as-a-Judge**（同②） | LLM 偏好自己熟悉/低困惑度文本 | 模型自评自我强化会偏 | 同上② |

**落地**：自动生成的技能/准则/反思不能自产自收；验收必须混入真实用户任务与显式反馈；保留人工来源条目的锚点；自评只做筛。

### ⑦ 初期先 shadow / 用日志离线评估，别直接上线

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **Doubly Robust Policy Evaluation and Learning**，Dudík/Langford/Li，ICML 2011，arXiv:1103.4601 | 评估新策略可从历史（context, action, reward）数据学；难点是过去数据不代表新策略的动作比例；用 doubly robust 同时利用奖励模型与历史策略模型，任一较好时估计准确 | 上线前可用历史日志评估新策略；纯离线估计有分布偏差、需要方法/假设 | 2011 contextual bandit；不是 LLM 备注/规则，也不保证叠加；

**落地**：shadow 模式 = 候选只生成/只记录（旧策略日志），不生效；用历史真实结果离线重放/配对比较；有足够覆盖和证据才小流量自动生效，持续监控、可回滚。**没有找到专门研究“LLM 记忆插件 shadow 部署”的论文**。

### ⑧ 每个方向要能看见、能改、能停；用户说不对时按用户口径推翻推断

| 来源 | 原文/摘要 | 能支持什么 | 边界 |
|---|---|---|---|
| **Guidelines for Human-AI Interaction**，Amershi et al.，CHI 2019，DOI 10.1145/3290605.3300233 | 18 条设计准则，经 49 名设计从业者、20 个 AI 产品验证。G8 *"Support efficient dismissal: Make it easy to dismiss or ignore undesired AI system services"*；G9 *"Support efficient correction: Make it easy to edit, refine, or recover when the AI system is wrong"*；G16 *"Convey the consequences of user actions: Immediately update or convey how user actions will impact future behaviors of the AI system"* | 系统出错要容易纠正/恢复；不想要的服务要容易关掉；用户改动对后续行为的影响要透明 | 人机交互设计准则，不是自进化算法与实证效果 |
| **Adaptive Personalization...**（同④） | 偏好可被 *explicitly revised*，系统不能只靠被动记忆检索 | 用户显式纠正/改口径应能覆盖旧推断 | 同上，预印本 |
| **CleanRM**（同①） | 用少量 clean feedback 校准样本级噪声 | 用户明确表态可视为高质量干净标签，权重应高于推断行为 | 类比（RLHF 奖励建模） |

**落地**：面板/状态里显示当前 S_i 的维度与权重、方向和最近证据；每条可编辑/停用/回退；用户纠正立即覆盖旧推断并写台账；不允许把“模型猜你喜欢”当不可改事实。

## 2. 汇总：哪些有支撑，哪些没有

| 上一轮的主张 | 支撑强度 | 依据 |
|---|---|---|
| 反馈是噪声，一次满意不等于真满意 | 中（直接支持噪声；具体行为断言未找到直接实验） | CleanRM、Gao 2210.10760、Skalse 2209.13085 |
| 显式用户话语权 > 推断 | 中（多源间接一致） | CleanRM 的 clean feedback、Adaptive Personalization 的 explicit revision、HAX G8/G9/G16 |
| 每个用户 S_i 不同、目标多元 | 中（研究议程+benchmark） | Pluralistic Alignment、LaMP |
| 偏好会变/有不确定性，要时间窗/衰减 | 中（2026 预印本直接支持“变/不确定/显式修改”；经典 bandit 支持滑窗/折扣工具） | Adaptive Personalization、Garivier & Moulines 2011 |
| 留出/未来任务检验，不用同批自证 | 强（在 harness/benchmark 上直接验证；移植到个人 S_i 未验证） | RRSI 2609.24972 |
| 自评/自产自收会漂移 | 中（LLM self-preference 直接；自消费退化是图像类比） | Self-Preference Bias、MAD |
| 先 shadow/离线评估再上线 | 中（off-policy evaluation 有理论；LLM 插件场景未找到直接论文） | Doubly Robust Policy Evaluation |
| 可见、可改、可停、后果可见 | 强（人机交互准则+验证） | Amershi et al. CHI 2019（G8/G9/G16） |
| **“每人不同 S_i 的 RRSI”整体方案本身有效** | **没有直接证据**：待做本地实验；不要把以上单项证据拼成“已被验证” | — |

## 3. 对插件设计的最小结论

1. 先做 **S_i 的干净核**：用户显式说法/改稿/回退/明确纠正权重高；点击、沉默、连续未纠正只是噪声较大的行为信号。
2. 行为信号要带 **时间窗/衰减/不确定状态**；用户改口立即覆盖；旧推断可被推翻。
3. 评估必须 **留出未来任务 + 基线重复 δ_i**；LLM 自评只做 critic 过滤，不做最终验收。
4. 上自动之前先 **shadow 记录**，离线比较；没有足够证据就不生效；方向、理由、后果可见可改可停。
5. 以上都是工程推论/跨领域证据；先做本地小规模对照，不把论文数字挪来当我们的收益。

## 4. 参考链接（2026-12-28 核对摘要）

- CleanRM: https://arxiv.org/abs/2610.21138
- Scaling Laws for Reward Model Overoptimization: https://arxiv.org/abs/2210.10760
- Defining and Characterizing Reward Hacking: https://arxiv.org/abs/2209.13085
- Self-Preference Bias in LLM-as-a-Judge: https://arxiv.org/abs/2410.21819
- A Roadmap to Pluralistic Alignment: https://arxiv.org/abs/2402.05070
- LaMP: https://arxiv.org/abs/2304.11406
- Adaptive Personalization Under Preference Epistemic Uncertainty: https://arxiv.org/abs/2610.40930
- On Upper-Confidence Bound Policies for Switching Bandit Problems: https://doi.org/10.1007/978-3-642-24412-4_16（ALT 2011）
- Self-Consuming Generative Models Go MAD: https://arxiv.org/abs/2307.01850
- Doubly Robust Policy Evaluation and Learning: https://arxiv.org/abs/1103.4601
- Guidelines for Human-AI Interaction: https://doi.org/10.1145/3290605.3300233；https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/
- RRSI: https://arxiv.org/abs/2609.24972
