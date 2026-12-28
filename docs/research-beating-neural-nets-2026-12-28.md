# 《Beating Neural Nets with Code》文章与项目阅读记录

- 阅读日期：2026-12-28
- 文章：[Beating Neural Nets with Code](https://trinkle23897.github.io/beating-neural-nets/#zh-llms)（中文版；同页有英文版），作者 Jiayi Weng（n+e），日期 2026.12.24，标注 34 min read。
- 项目：[Trinkle23897/beating-neural-nets](https://github.com/Trinkle23897/beating-neural-nets)
- 本地原文/数据：`<workspace>\_work\ref\beating-neural-nets\`（`page.html`、`zh.txt`、`imgs\`、`repo-src\`、`rounds.json`、`inline_script_6.js`）
- 结论一句话：**作者用 coding agent（6.2/6.3 Astra）反复改写“policy 代码”而不是训练神经网络，在 Atari/MuJoCo、ImageNet、19×19 围棋、CIFAR-100 上拿到若干可复现的强结果；但头图标题容易让人以为“代码全面打败神经网络”，实际是 ImageNet 超过 AlexNet、未超过 ResNet-18，四个额外视觉任务还输给 CNN，Atari 对 Agent57 也明显落后。**

## 0. 实际读了什么、验证了什么

- 读了中文全文（清理文本 1,024 行、23,874 字符），含目录、正文、`Beyond Model, Neural Network and LLM`（`#zh-llms`）、Robotics、RSI、免责声明、致谢、引用、全部附录 A.1–A.7。
- 读了页面里的 **10 张中文表**：Atari、MuJoCo、ImageNet、四个视觉任务、19×19 围棋终测、CIFAR-100、A.1 Prompt/Skill、MuJoCo 单项命令、围棋测试棋谱、Leela Zero 标定。
- **图表真正打开看过**：6 张内嵌图（`imgs\img1..6`）、CIFAR-100 SVG 渲染图（`imgs\img5_render.png`）、两个交互式 Go 图的渲染（`imgs\preview_default.png`、`preview_wins_gnu.png`、`preview_wins_kata.png`、`preview_elo_pachi.png`），并把 `rounds.json`（301 轮原始序列）与图上数字交叉核对。
- 下载了公开仓库 ZIP（22.85 MB，解压后 554 个文件 / 26.64 MB；Git LFS 大文件在 ZIP 里是指针），读了 README、`verify.py`、`go/replay.py`、`imagenet/6.3/model/model.py`、`freeze.md`、`cifar100/no-imports/README.md`、提示词与关键结果 CSV。
- **实际跑过**（Python 3.12.14，仓库 `beating-neural-nets-main` 根目录）：
  - `python verify.py` → **退出码 0**（Atari 57 局均值、MuJoCo 2,816 局、ImageNet/ImageNetV2 逐图、四个 CV 任务、CIFAR 旧 KRR 逐图、Go 逐轮与终测、Leela 标定全过）。
  - `python go/replay.py` → **退出码 0**（独立检查 6,144 盘测试棋合法性与终局得分并重算）。
  - 另用标准库脚本对 `cifar100/no-imports/results/predictions.csv.gz` 逐图复算：`rules` 7,207/10,000 = **72.07%**，`photos` 7,966/10,000 = **79.66%**，与文章一致。
- **没做**：没拉取 Git LFS 大权重，没实际运行 ImageNet/Go/CIFAR 模型推理，没复现神经网基线或重新跑 HL 生成过程，没下载原数据集/ROM/对手程序；这些结论来自仓库记录与脚本复算。页面另有 1 个 Breakout 演示视频（两种语言各出现一次，同一个 `figures/breakout.mp4`），只看了 poster，未看视频。

## 1. 文章核心主张

- Heuristic Learning（HL）：用任何形式的智能提供的反馈，直接修改 policy 的**代码**；对照梯度下降训练 NN 时改的是权重。
- NN 可能是“人类智力稀缺”的 workaround：标注数据便宜，写识别规则难；若智能充足，HL 的直接代码迭代可能更强。
- 作者把实验扩展到控制（Atari/MuJoCo）、视觉（ImageNet、四个 CV 任务、CIFAR-100）、围棋；结论不是“NN 无用”，而是 **“code 也是 model”；若能把规则写进 code，就可能得到可解释、可回归测试、连续学习更容易的 Heuristic AGI**。
- `#zh-llms` 的核心观点：
  - 权重和硬编码规则没有本质边界：把权重/棋形分数 hardcode 进代码，model 不会因此“消失”；CNN 的网络结构本身就是 inductive bias。
  - 用“掌握所有 rule 的程序”重读现有技术：pretraining = 从数据抽 rule 塞进 NN；architecture search = 找更能容纳/提取 rule 的表示；scaling law 除了算力还在 scale “学会的 rule 个数”（作者猜是台阶，loss 上看起来连续）；RL = 试错发现 rule 写进 policy；distillation = 大模型把 rule 教给小模型，结构表达不了的部分训不掉。
  - prompt、skills、模型权重可统一看成 rule 的载体：同一 rule 可写进 prompt/skill/RL 到 weight。由此“RL as a Service”是伪命题：成熟 AGI 应从定制 context 提取 rule，不该必须 finetune 才学会。
  - NN 可压缩（SqueezeNet 用 AlexNet 1/50 参数近似；Wenhao Chai 从零训几十 M 参数 SWE-bench 模型）说明当前结构表示 rule 有冗余；若用 HL 以 test + 重构最小化表示 rule，可能得到很小、接近人脑功耗的智能。
  - RSI：下一代会是 NN 吗？作者认为 NN 做 RSI 迭代太慢（发现问题→收数据→实验→scale up，甚至重跑 pretraining）；Heuristic AGI 可直接读代码、改错处、跑 regression test，几秒迭代且可用测试防灾难性遗忘。反向路径也存在：沿 Transformer 不停 architecture search，最后结构本身包含足够 rule，随机初始化就能 work，也相当于手搓 Heuristic AGI。**“用神经网络造 AGI 是今天的最优解，是因为我们手上还没有 AGI。”**

## 2. 各实验数字（正文 + 表 + 复算）

### 2.1 Atari / MuJoCo

- 覆盖 EnvPool 1.4.0 的 104 款 Atari + 11 个 MuJoCo 任务；实验代码由 6.2/6.3 Astra 生成（作者说明）。
- Atari 57 款可比游戏：HL 均分（31 种开局均值）打半年前 LBG 批量最高分 **53 胜 2 平 2 负**；对 Agent57 均分 **19 胜 1 平 37 负**。Montezuma's Revenge：LBG 时最高 400，这次灰度、每 4 帧决策、关闭 sticky、108,000 帧上限、31 开局均分 **389,348**；用原始 RGB、每帧决策 **413,929**。
- 正文表格（前 7 款为 DQN 论文选的，最后 Montezuma 是作者加的）：

| 游戏 | LBG 批量最高 | Agent57 均分 | HL 均分（6.3） |
|---|---:|---:|---:|
| Beam Rider | 4,834 | 300,509.80 | 122,030 |
| Breakout | 435 | 790.40 | 864 |
| Enduro | 138 | 2,367.71 | 2,372 |
| Pong | 21 | 20.67 | 21 |
| Q*bert | 29,525 | 580,328.14 | 146,528 |
| Seaquest | 760 | 999,997.63 | 632,103 |
| Space Invaders | 2,270 | 48,680.86 | 70,345 |
| Montezuma's Revenge | 400 | 9,352.01 | 389,348 |

- `verify.py` 复算：57 个 `heuristic_noop_mean` 与 LBG 比较为 higher 53 / equal 2 / lower 2；与 Agent57 为 higher 19 / equal 1 / lower 37；Montezuma raw 均值 413,929。**对上。**
- MuJoCo v5，11 任务 × 256 起点（NN 与 HL 同起点）：

| 任务 | NN 均分（方法） | HL 均分（6.3） | 谁高 |
|---|---:|---:|---|
| Ant | 5,828.89（SAC） | 6,572.79 | HL |
| HalfCheetah | 17,633.86（TQC） | 14,720.18 | NN |
| Hopper | 4,107.71（SAC） | 3,793.77 | NN |
| Humanoid | 10,370.10（TQC） | 9,716.81 | NN |
| HumanoidStandup | 391,701.56（SAC） | 393,579.08 | HL |
| InvertedDoublePendulum | 9,355.98（SAC） | 9,359.875 | HL |
| InvertedPendulum | 1,000（SAC） | 1,000 | 平 |
| Pusher | -24.847（SAC） | -24.747 | HL |
| Reacher | -3.297（SAC） | -3.290 | HL |
| Swimmer | 316.08（SAC） | 378.99 | HL |
| Walker2d | 6,955.86（SAC） | 7,406.50 | HL |

- 合计 **7 胜 1 平 3 负**；`verify.py` 从 `mujoco-episodes.csv` 2,816 局重算一致。HalfCheetah 五起点旧策略复测：LBG 带在线规划 11,837 分（旧文），去掉规划后 4,785.30，EnvPool 1.4.0 新版 **14,921.29**（表中 14,720 是 256 局均值）。
- 关键口径：HL 策略只用公开观测 `action = policy(obs, step)`，不调 NN，运行时不耗 token；但开发时“参考过已有步态，也用过轨迹拟合、进化搜索和策略梯度调参”（附录 A.4），部分 Atari 策略开发时参考过游戏攻略或模拟器内部信息。**不是每个策略都从零无参考手写。**

### 2.2 ImageNet-1K（主结果）

| 模型 | Top-1 | Top-5 | 权重文件（MiB） | H200 单图 P95（ms） |
|---|---:|---:|---:|---:|
| AlexNet（TorchVision） | 56.5% | 79.1% | 233.09 | 17.38 |
| HL 6.2 Astra | 59.3% | 79.5% | 62.28 | 21.54 |
| HL 6.3 Astra | **66.0%** | **83.9%** | 62.18 | 20.77 |
| ResNet-18（TorchVision） | 69.8% | 89.1% | 44.66 | 20.98 |

- 6.3 训练流程：从零第一版；第一轮 4 个新会话 W/X/Y/Z 各改一版，Z 胜；第二轮 4 个会话 S/T/R/U 从 Z 接着改，U 胜；再用全量训练集重训一遍，官方验证集 **32,997/50,000 = 65.994% Top-1、41,948/50,000 = 83.896% Top-5**。`verify.py` 复算一致。
- 最终训练用 1,281,167 张；开发阶段 1,245,167 fit + 16,000 dev 选型，最后追加 20,000 张。两轮选型指标是 16,000 张 dev 的 Top-1（平手看 Top-5，再平按字母序）。
- **正文说“237 行 Python”**；仓库 `imagenet/6.3/model/model.py` 确实是 237 行（不含训练代码），但实际方法比正文的“Fisher Vector + ridge”更复杂：`freeze.md` 写的是 992 个对角高斯分量的局部统计（9 档尺度 480→36，格距 3），输出 992×241=239,072 维 int8 量化特征；用类别指示的充分统计 + 分块 Cholesky 求解（岭型判别，beta=0）；对原始前 25 类，用每类相关的 512 个其他坐标做条件对数密度比复评（保留 32 个二次方向，四位量化），再加 0.25 倍后从 1000 类取 Top-5。推理用 NumPy/Pillow/PyTorch 张量运算（CUDA），**不是字面“纯 Python 无库”**，也没有神经网络/梯度下降训练。
- 62.18 MiB 的权重（LFS 指针大小 65,197,749 字节）来自训练集学到的统计/分类器参数；比 AlexNet 小得多，但比 ResNet-18 的 44.66 MiB 大。
- 6.3 的 p95 20.77ms 是在 H200、预热后、从 CPU 已解码 RGB 到 CPU 拿到 Top-5（含预处理和同步）测量；机器/版本会影响延迟（附录 A.5）。
- ImageNetV2（正文未列，`verify.py` 复算）：6.2 44.200% Top-1、6.3 52.120% Top-1（10,000 张）。

### 2.3 四个额外视觉任务（正文“Does It Work Beyond ImageNet?”）

| 任务 | 指标 | Fisher + ridge（HL） | CNN（从零） |
|---|---|---:|---:|
| Fashion-MNIST（服饰分类） | 准确率 ↑ | 93.61% | 94.77% |
| Omniglot（单样本识字，20 选 1） | 准确率 ↑ | 90.00% | 93.25% |
| CamVid（街景分割，未见视频 Seq05VD） | mIoU ↑ | 45.1 | 55.2（cnn_grid 47.1） |
| NYU Depth V2（单目深度估计） | 逐图 RMSE 均值（米）↓ | 0.83 | 0.71（cnn_grid 0.72） |

**四项全输给 CNN**；作者明确说这套 Fisher+ridge 在这四个任务上没超过 CNN，并留下可被打脸的预测：下一代模型仍从零开始、仍不用 NN/梯度下降，ImageNet 超过 ResNet-18（69.8%），并能在其他 CV 任务上超过 CNN。注意 CamVid/NYU 都还有更强的 CNN grid 对照；正文表用的是普通 CNN 列。

### 2.4 19×19 围棋

- 6.3 Astra 裸下（每手把棋盘发给模型）：对 Pachi 500 32 盘、GNU Go 10 32 盘各赢 6 盘（18.75%），对 KataGo S65M 0/32；合计 12/96，图里估 **923 Elo**。
- HL 棋手：6.3 与 6.2 各跑 300 轮；每轮对 Pachi 500 / GNU Go 10 / KataGo S65M（1 visit）各 32 盘（16 组种子、交换黑白）。模型只看到三个总胜率，看不到棋谱；棋手只用自弈棋谱训练（每轮也自弈），自弈后改代码、自行决定晋级。6.3 共下了 36,000 盘自弈，选的是第 300 轮版本（最早第 227 轮出现）；6.2 选中第 127 轮。
- 终版独立测试（每对手 512 盘，胜局/局数；未完成/判定不一致计分母不计胜）：

| 棋手 | Pachi 500 | GNU Go 10 | KataGo S65M（1 visit） |
|---|---:|---:|---:|
| 6.2 · 首版 | 0%（0/512） | 0%（0/512） | 0%（0/512） |
| 6.2 · 终版 | 15.6%（80/512） | 15.8%（81/512） | 0.6%（3/512） |
| 6.3 · 首版 | 0.2%（1/512） | 0.6%（3/512） | 0.2%（1/512） |
| 6.3 · 终版 | **75.0%（384/512）** | **54.5%（279/512）** | **12.5%（64/512）** |

- `verify.py` 与 `go/replay.py` 都复算一致；`replay.py` 还报未解决局数：6.2 GNU cold 18、endpoint 21；6.3 GNU cold 61、endpoint 7；6.3 endpoint 其余 0（Pachi/KataGo）。对 GNU 的胜率含这些未解决局在分母。
- Elo 折算：以 Leela Zero 0.17 两档（#43=1,418、#57=1,837）和 Go AI Ratings 为参照，估出 Pachi 500≈1,216、GNU Go 10≈1,163、KataGo S65M≈1,612。用三家胜率联合拟合表现分，图上 **6.3 policy 1,291、6.2 policy 890、6.3 direct 923**；按单对手：6.3 policy 对 Pachi 1,407 / GNU 1,194 / KataGo 1,274，6.2 policy 923 / 872 / 720，6.3 direct 961 / 908 / —。换对手集 Elo 会变。
- 用两档 Leela Zero 的 128 盘标定（终版棋手 vs LZ#43/LZ#57）：6.3 policy 21/64、10/64 → **1,364**；6.2 policy 2/64、3/64 → **972**。这是独立于三家胜率的一个标定，别和 1,291/890 混成同一个数。
- 代码：`go/main.cc` 133 行 + `board.h` 241 行 + `api.h` 28 行 + `fit.cc` 52 行 + 生成的 `go/6.3/selected/solution.h` 1,872 行，共 **2,326 行 C++**（正文说“连 MCTS 算在内约 2,000 行”）；`solution.h` 含搜索/playout 选项、棋形表（`Pattern pat[65536]`，`shapeRate` 等）、PUCT 参数等。策略状态 `policy.bin` 为 36,548,684 字节 = **34.9 MiB**（LFS 指针，未拉取）。棋形统计 + 决策树 + 快速模拟 + 自弈更新；外部反馈只有三个对手胜率。
- 限制：KataGo 是 S65M、**1 visit**（极弱档）；Elo 91% 区间正文未给；6.3 direct 只有 96 盘（其非整数 Elo 923、单对手 961/908）。作者说“换个对手可能变”，不能据此说超过强 KataGo 或人类职业水平。

### 2.5 CIFAR-100（`#zh-llms` 里紧接着的实证）

- 受 Dmitry 启发，另写了一个 **不 import 任何库、不用 kernel ridge regression** 的分类器：1,624,148 B（程序+学到的规则，不含 OS/运行时）在官方测试集 **7,207/10,000 = 72.07%**，高于 ResNet-20 的 69.06%、低于 ResNet-164 的 75.67%；把训练图片一起存下来的 79,925,292 B 版 **79.66%**，比 Wide ResNet-28-10（AutoAugment+SAM 87.2%）低不少。
- 正文表（HL/神经网络混排；NN 只算 FP32 权重，HL 含推理需要的所有文件）：

| 分类器 | Val Top-1 | Test Top-1 | 大小 |
|---|---:|---:|---:|
| HL · 758 B | 12.30% | 11.90% | 758 B |
| HL · 1,696 B | 21.88% | 21.85% | 1,696 B |
| HL · 4,079 B | 31.36% | 31.99% | 4,079 B |
| HL · 16,380 B | 42.24% | 43.47% | 16,380 B |
| HL · 21,192 B | 48.12% | 50.09% | 21,192 B |
| HL · 69,240 B | 54.44% | 56.96% | 69,240 B |
| ResNet-20 | — | 69.06% | — |
| HL · 1,624,148 B | 72.02% | **72.07%** | 1.62 MB |
| ResNet-164（pre-act） | — | 75.67% | — |
| HL · 79,925,292 B（存训练照片） | 79.32% | 79.66% | 79.93 MB |
| Wide ResNet-28-10（Dropout） | — | 81.15% | — |
| Wide ResNet-28-10（AutoAugment+SAM） | — | 87.2% | — |
| PyramidNet+ShakeDrop（AutoAugment+SAM） | — | 89.7% | — |

- 仓库 `cifar100/no-imports` 的真实内容与 CIFAR 图一致：`rules`（1,624,148 B，native，1,616,308 B 模型 + 7,840 B 可执行文件；学 1,849,600 个 5-bit 选择）测试 72.07%；`photos`（79,925,292 B，测试峰值 RSS 41.2 GiB）79.66%。我复算逐图预测一致。
- 口径：验证时每类留最后 50 张（5,000 张）调参，测试时用全部 5 万张重新拟合，再打官方 1 万张测试；**之前的 KRR 实验也用过同一测试集**，所以测试集不是全新留出。字节比较也不是同口径：HL 含 code/state/reference 照片，NN 只估 FP32 权重。

## 3. 图表逐张读到的内容

页面中文区共 6 张 `img`、2 个 `figure`（两个 Go 图，含内联 SVG 交互图 + 静态 PNG fallback）、10 张表。图表文件都在 `<workspace>\_work\ref\beating-neural-nets\imgs\`。

1. **封面插图（img1.jpg，1817×866）**：拟人化方形「code」笑脸出拳打向被击飞的「AlexNet」（一叠标着 AlexNet 的面板），同时伸脚踢向右边的街机「Deep RL」。不是数据图，标题「笑眯眯的 code 拳打 AlexNet，脚踢 Deep RL」。
2. **ImageNet policy 示意图（img2.webp，1774×887）**：从左到右：同一只猫缩放 9 个尺寸（`9 scales`）→ 三个局部块汇成直方条（`Fisher vector`）→ 经 `ridge` 得到 `1,000 scores`（猫/狗/兔等分数条）→ 顶部放大镜标注 `recheck top 25 / 512 scores each` 的回环 → `Top 5` 排名单。图注与正文一致：前 25 名各参考 512 个相关类别的分数复查，调分后再从 1,000 类里选前 5。实际 6.3 实现见 `freeze.md`（更细，但仍属这条路线）。
3. **Go 胜率图**（静态 img3.png 2200×1302；交互图 `preview_default/wins_gnu/wins_kata.png`）：
   - 标题 `19×19 Go against Pachi 500`；x=Iteration 0–300，y=Win rate 0–100%；蓝=6.3 Astra 写的程序，橙=6.2 Astra 写的程序，紫红虚线=6.3 Astra 直接下（18.75%，6/32）；浅色线是每轮 32 盘单轮胜率，粗线是最近 10 轮均值。
   - 蓝线从 0% 左右起步，约 30 轮达 35–40%，100 轮后站上 60%+，之后在 60–77% 间波动（第 230 轮附近最高约 77%），终点约 71%；橙线长期在 0–10%，100 轮后才缓慢爬到 10–15% 左右，260 轮附近最高约 20%，终点约 12–13%。
   - 图右侧 `Held-out test`：蓝 **75.0% (384/512)**，橙 **15.6% (80/512)**。点对手切换：GNU Go 10 时蓝 6.3 为 **54.5% (279/512)**、橙 6.2 为 **15.8% (81/512)**（direct 同为 18.75%）；KataGo S65M 时蓝 **12.5% (64/512)**、橙 **0.6% (3/512)**、direct **0% (0/32)**。
   - `rounds.json` 的 `wins`：每对手 301 个原始胜局数；Pachi 最后一轮 6.3 24/32、6.2 7/32，GNU 17/32、4/32，KataGo 1/32、1/32；均与图一致。
4. **Go Elo 图**（静态 img4.png 2200×1397；交互图 `preview_default/elo_pachi.png`）：
   - 标题 `19×19 Go against Pachi, GNU Go and KataGo`；x=Iteration 0–300，y=Estimated Elo 0–2000；曲线按最近 10 轮估分；蓝=6.3 Astra policy、橙=6.2 Astra policy、紫红虚线=6.3 Astra direct。
   - 参考线从高到低：Leela #57 **1,837**；KataGo S65M **1,612**；Leela #43 **1,418**；Pachi 500 **1,216**；GNU Go 10 **1,163**；6.3 direct **923**。
   - 底部图例（终版独立测试）：**6.3 policy 1,291**、**6.2 policy 890**、**6.3 direct 923**。蓝线从约 700 起步，30 轮约 1,050，100 轮约 1,200，之后在 1,250–1,300 间小幅波动；橙线从 100 多起步，180–200 轮爬到 850 左右，终点约 890。
   - 点对手切换：Pachi 单对手时 6.3 1,407 / 6.2 923 / direct 961；GNU Go 单对手 1,194 / 872 / 908；KataGo 单对手 1,274 / 720 / —（direct 0/32 无有限值）。`rounds.json` 中 direct 合计 12/96 Elo 923，与图一致。
5. **CIFAR-100 条形图 + 内嵌表（img5.svg → img5_render.png，1800×1100）**：
   - 标题 `72.07% on CIFAR-100 in 1.62 MB`；副标题 `CIFAR-100 / 100 CLASSES / 10,000 TEST IMAGES`；绿色（`Heuristics without imports or kernel ridge regression`）vs 红棕色（`Published neural networks`）。
   - 按测试准确率排序的 13 行：PyramidNet+ShakeDrop AutoAugment+SAM 89.7%（≈105 MB 权重）；Wide ResNet-28-10 AutoAugment+SAM 87.2%（≈145 MB）；Wide ResNet-28-10 Dropout 81.15%（≈146 MB）；**Stored training photos（Native）79.66%**，Val 79.32%，79,925,292 B；ResNet-164 Pre-activation 75.67%（≈6.91 MB）；**Learned rules（Native）72.07%**，Val 72.02%，1,624,148 B（高亮行）；ResNet-20（Tian et al. 2020）69.06%（≈1.11 MB）；1,024 rule pairs 56.96%（Val 54.44%，69,240 B）；256 rule pairs 50.09%（Val 48.12%，21,192 B）；Co-occurring patterns 43.47%（Val 42.24%，16,380 B）；167 patch rules 31.99%（Val 31.36%，4,079 B）；42 patch rules 21.85%（Val 21.88%，1,696 B）；17 rules 11.90%（Val 12.30%，758 B）。
   - 脚注：heuristic 文件含代码、学到的状态和参考照片；OS 和运行时不算；NN 大小只估 FP32 权重；validation 用 5,000 张调参切分；只有存照片的模型在 validation 时大小不同（71,921,900 B）；`—` 表示该 validation split 上没有公开分数；来源链接在 SVG 内。图上没有画错误棒/置信区间；单次测试准确率差 0.3 个百分点之类的比较不能当显著性。
6. **结尾插图（img6.webp，1817×866）**：左边「coding agent」小人拿水壶浇一棵由「code」方块长出的树（叶子里有勾和分支符号）；树上的 code 方块又长出手，拿「?」水壶浇右边一棵更小的 code 树。图注：`coding agent 浇出一棵长代码的树。树上长出来的 code，能不能也拿起水壶，浇出下一棵树？`——对应 RSI/自举讨论。
7. **表格（10 张）**：T1 Atari、T2 MuJoCo、T3 ImageNet、T4 四视觉任务、T5 围棋终测、T6 CIFAR-100、T7 A.1 Prompt/Skill 对照、T8 MuJoCo 逐任务复现命令、T9 围棋测试棋谱数、T10 Leela Zero 终版标定（6.3 21/64、10/64 → 1,364；6.2 2/64、3/64 → 972）。正文读取全部；数值与 `verify.py`/`replay.py`/CSV 交叉核对。
8. **视频**：一个 160×210 的 Breakout 演示 `figures/breakout.mp4`（同一文件在两种语言区各出现一次；poster 是彩色打砖块画面）。未逐帧看；不参与任何数字结论。

## 4. 项目仓库结构与复现

- 规模：公开仓库，ZIP 22.85 MB（解压 554 文件、26.64 MB，含 Git LFS 指针而不含大权重二进制）。
- 顶层：`beating-neural-nets.md/.en.md`（文章源）、`REPRODUCE.md/.zh.md`（附录/复现）、`index.html`（同站页面）、`build.py`、`verify.py`、`env/`、`figures/`、`prompts/`、`results/`，以及 `imagenet/`、`four-cv-tasks/`、`go/`、`cifar100/`。
- `verify.py`（242 行，仅标准库）：从逐局/逐图记录重算：Atari 57 款 31 开局均值、MuJoCo 2,816 局均值与胜平负、HalfCheetah 五起点、torchvision 的 P95 延迟、ImageNet 6.2/6.3 50,000 张验证集 Top-1/Top-5/P95 与 V2、四个 CV 任务、CIFAR 旧 KRR 逐图与源码长度/哈希、围棋 301 轮/终测/源文件哈希、Leela 标定。**实测退出码 0。**
- `go/replay.py`（64 行，仅标准库）：独立检查 6,144 盘测试棋的合法走子、重算终局得分，并核对未解决局计数；**实测退出码 0**。
- `imagenet/`：6.2（128 文件）与 6.3（109 文件）各有 `training/` 训练源码与缓存/冻结说明、`model/` 推理代码和 LFS 权重指针（6.3 `model/data.pt` 指向 65,197,749 B）；`6.3/evaluation/` 有 `classes.csv`、`valid.csv.gz`、`v2.csv.gz` 逐图预测与延迟（在仓库 ZIP 中可读）。`evaluate.py` 是统一推理 CLI；`refit.sh` 用全量数据重训（需 GPU/数百 GB 缓存）；`training/freeze.md` 是冻结方案。**6.3 推理权重没有下载，因此没有实跑模型推理。**
- `prompts/`：14 个文件。ImageNet 6.3 有 `original/`、`revised/` 的 `explore-policy/SKILL.md`，`round-1/task.md`、`round-2/task.md` 等；6.3 第一版给了 LBG 全文，后两轮只给节选。6.2 只给题目、任务说明和开发数据。任务书里有硬约束：固定开销 ≤64 MiB、单 GPU H200 单图 p95 ≤50 ms、单图独立、不允许额外模型服务、最终必须用 fit+dev+extra 共 1,281,167 张重训并保持推理代码逐字节一致、写 `freeze.md`/`report.md`/哈希。
- `go/`：通用对局/裁判/匹配/Elo/回放脚本 + 6.2/6.3 的 `lineage.csv`（301 行，round 0–300）、`development.csv.gz`、`cold.csv.gz`、`endpoint.csv.gz`、`selected/solution.h`、LFS 指针 `policy.bin`。`go/6.3/selected/solution.h` 76,068 B（1,872 行），包含生成的棋形表/策略参数；`main.cc` 支持 `--visits`、`--seed`、`--selfplay`、`--policy` 等；`fit.cc` 拟合。6.3 的终测权重是第 300 轮的版本（第 227 轮首次出现），6.2 是第 127 轮。
- `four-cv-tasks/`：数据集适配、特征/分类器、CNN 对照、`summary.py`、`verify.py`、`results/all.json`；`results/all.json` 里包含每组 n 与各方法数值。没有 CNN 检查点（作者说明）。
- `cifar100/`：旧 KRR/MLP 实验（`compact/`、`options/`、`resnet-baseline/` 等）+ **`no-imports/`（67 文件）**：纯 Python/Wasm/原生版本、`run` 命令、`weights/`、`results/`（逐图预测、发布图表、`scores.tsv`、`payloads.tsv`、`cohort.sha256.gz`）。`README.md` 明确“所有版本都是监督学习，不用 ridge、反传、预训练或外部特征提取器”（`no-imports`）；1.62 MB 规则模型是 **native**（Linux x86-64 + AVX-512/AMX），不是纯 Python 小脚本；Python/Wasm 小模型分别 758 B / 1,696 B 等。
- 复现命令（README/附录）：先 `git lfs install && git clone ... && cd ... && git lfs pull`（或跳过大文件只核对分数）；`python3 verify.py`、`python3 go/replay.py`、`python3 figures/plot.py`；重训/重放需要 GPU/环境，附录 A.5–A.7 给具体命令。**本次只在无 LFS 权重的 ZIP 上做了记录级核验。**

## 5. 关键限定与反证（别把标题当结论）

1. **“Beating neural nets”是选择性胜利**：ImageNet 只赢 AlexNet（56.5%）；低于 ResNet-18（69.8%）。四个额外 CV 任务 HL 全输给普通 CNN。Atari 对 Agent57 是 19 胜 1 平 37 负（只赢对 LBG 旧结果的 53–2–2）。MuJoCo 也只对 Minari 的某几个 checkpoint（SAC/TQC）7–1–3，不是对最强 RL。
2. **不是“不用学习/不用数据”**：ImageNet 分类器用 128 万张标注图，62 MB 学到的统计参数，拟合包含 EM/Cholesky 求解；CIFAR-100 规则模型也是 supervised learner（用训练标签，1.85M 个 5-bit 离散参数）。无 NN/无梯度下降 ≠ 无参数、无监督、无数据。
3. **“代码由 Astra 生成/自弈训练”是作者与仓库记录，不是独立复现**：我复算的是记录一致性（数字与哈希），不是模型生成过程。6.2/6.3 Astra 的型号、版本、max 档无法在本地验证；附录明确“每次生成的程序可能不同”。
4. **HL 策略的“无 NN”只指运行时**：Atari/MuJoCo 策略在 EnvPool 1.4.0 中打包，开发时参考过已有步态、轨迹拟合、进化搜索、策略梯度调参，部分参考攻略/模拟器内部；部分起点用于挑策略。ImageNet 推理用 PyTorch 张量运算；Go 程序用大量人工/生成的棋形表、MCTS/playout，C++ 代码约 2,326 行（含生成的 `solution.h` 1,872 行），不是“2000 行从零纯手写”。
5. **Go 的胜利有明确档位限制**：KataGo 是 S65M + 1 visit；6.3 对它是 12.5%，对 Pachi 75%、对 GNU 54.5%。Elo 是固定对手集上的表现分（换对手会变）；独立 1,536 盘测试的 75/54.5/12.5 有统计不确定性（正文未给区间）；direct 只有 96 盘。Leela 标定 1,364 和三家表现分 1,291 是两种口径。
6. **Atari/MuJoCo 对设置极敏感**：Montezuma 灰度 389,348、RGB 413,929；把上限改 400,000 帧并开 25% sticky 后灰度只有 15,973。Seaquest 灰度差 1 像素取整导致 Linux 615,070 / macOS 569,800；Centipede 因 OpenBLAS 内核 91,188→94,979。三组来源（LBG 批量最高、Agent57 附录、HL 31 开局均值）开局/预处理有差异，正文也承认。
7. **CIFAR-100 测试集不干净**：作者明说 validation 用来调参、之前的 KRR 实验也用过同一测试集；这轮模型与预测先冻结后打分，但测试集已被反复使用。小模型（1.62 MB 72.07%）的对比中 NN 只估 FP32 权重，HL 含一切推理文件；与 ResNet-20 的准确率差 3.01 个百分点，图上无误差棒/置信区间；与 ResNet-164 差 3.6 个百分点，还是低。
8. **动机/理论部分（`#zh-llms`、RSI、Robotics）是观点与类比**，不是实验结论；其中“Heuristic AGI”“并行宇宙”“脑功耗”等是作者设想。可当作研究方向，不能当已证事实引用。
9. **仓库 README 明说分数是 archived observations**：区分“重算记录”“跑固定 policy”“重新拟合”三种复现层级；我只做了第一层（另跑了 replay 的独立终局检查）。没有拉 LFS 权重，没重跑任何神经网络基线。

## 6. 对之前升级想法的启发（仅我的看法，未验证）

- **可借鉴的是“反馈直接改可读产物”的 HL 循环**：外部反馈（测试/对局胜率/用户纠正）→ 改代码/准则/prompt → 跑回放/对照 → 外部信号决定是否晋级。和 GRW-14 的 ACE/GEPA artifact-level 演化、GRW-15 的分层 critic 方向一致；本文例子说明**外部反馈必须可信、可复算**（如 `verify.py` 从逐局记录重算），模型自述不算数。
- **另一面**：本文的成功依赖强外部评测（ImageNet 标签、固定对手胜率、测试集）和强 coding agent；没有这些就没有“自动晋级”。我们的准则/人格改动没有即时的“胜率”式反馈，所以只能拿用户后续行为、任务成功、重复纠正等弱信号，不能把本篇文章的数字直接类推成插件收益。

## 7. 主要链接

- 文章：https://trinkle23897.github.io/beating-neural-nets/ （中文 `#zh`，`#zh-llms` 为 Beyond Model, Neural Network and LLM）
- 项目：https://github.com/Trinkle23897/beating-neural-nets
- 前作 Learning Beyond Gradients：https://trinkle23897.github.io/learning-beyond-gradients/#zh
- EnvPool 1.4.0：https://github.com/sail-sg/envpool/releases/tag/v1.4.0
- ImageNet 2012 比赛记录：https://www.image-net.org/challenges/LSVRC/2012/
- Leela Zero：https://github.com/leela-zero/leela-zero/releases/tag/v0.17
- 本地：`_work\ref\beating-neural-nets\zh.txt`（正文）、`imgs\`（6 张图与交互渲染）、`rounds.json`（Go 曲线数据）、`repo-src\beating-neural-nets-main\`（仓库解压）
