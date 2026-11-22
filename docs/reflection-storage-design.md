# 反思产物怎么存（2026-11-22）

> 用户要求：先查项目和论文，别凭直觉定方案。
> 查了 ExpeL / AutoGuide / Reflexion 三篇，结论：**要存两层，而且两层必须互相钉住。**

---

## 一、三篇论文说什么

### ExpeL（arXiv:2308.10144）

> 自主收集经验，用自然语言从中提取知识；推理时**回忆提取的 insights 和过去经验**来做决定。

**关键数字**（论文 5.2 节）：

> 当把 ExpeL 限制成只有一种学习方式（**insights-only 或 retrieval-only**）时，
> HotpotQA 和 ALFWorld 表现出**相反的量化差异（36%/31% 和 50%/55%）**

**含义：抽象知识（insight）和具体经验（retrieved trajectory）不是二选一，是互补。**
少一个，某个环境就会掉下去。

### AutoGuide（arXiv:2403.08978）

> 每条 state-aware guideline 用简洁自然语言表达，**遵循条件结构，清楚描述它适用的状态**。
> 因此这些 guideline 能以一种有原则的方式，为 agent 当前的决策提供相关知识。

**含义：光写「我错了」没用，必须写「在什么状态下会错」。**
这跟「状态」无关的教训，下次认不出来。

### Reflexion（arXiv:2303.11366）

把 self-reflection 存进 **episodic memory buffer**，下次任务从里面取。

**含义：反思不是一次性输出，是要落库、要能被下次读到的东西。**

---

## 二、我们原来的做法缺什么

第一版 REF-07 存的是：

```
错在：把 6742→6751 判成配对方向反了｜错因：凭外观猜施工中
```

**缺两样**：

| 缺什么 | 后果 | 对应哪篇 |
|---|---|---|
| **场景**（当时是什么情形） | 下次遇到同类情形认不出来——只有"我错过"没有"什么情况下会错" | AutoGuide 的 state-aware |
| **跟抽象做法连起来** | 反思记忆和 pattern 各存各的，检索到经验带不出对应做法 | ExpeL 的两者互补 |

---

## 三、改后的存储结构

### 两层，用同一个 correction id 钉住

```
correction id = cor-xxxx

第一层（抽象做法，LRN-09）：
  subject = "语用模式:<trigger>"
  content = "当<trigger>时：不要<wrongMove>，应该<rightMove>"
  tags    = ['pragmatic-pattern', 'from-correction', 'correction:cor-xxxx']
  importance = 0.8

第二层（具体经验，REF-07）：
  subject = "反思:<主题>"
  content = "场景：<我上一段输出摘要 90 字>｜错在：<wrong>｜错因：<diagnosis>"
  tags    = ['reflection', 'diagnosis', 'correction:cor-xxxx']
  importance = 0.55
```

**共同的 tag `correction:cor-xxxx` 就是钉子的第一版**——
等 MEM-15 的 `links` 落地后，这里升级成结构化的双向链（带 `why` 和时态）。

### 为什么场景放最前

```
场景：看完了，已按图片哈希逐张核对，68 张图全部对得上…｜错在：把 6742→6751 判反了
↑
这段是识别「下次是否属于同类情形」的入口
```

**检索是 BM25，词在开头权重更高**；而且人读的时候也是先看场景。

---

## 四、检索时怎么用

```
BM25 命中「反思:银三角」这条
  ↓
看它的 tags 里有 correction:cor-xxxx
  ↓
同时把 tags 里带同一 id 的「语用模式」也带出来
  ↓
模型同时看到：我曾经在这个场景错了 + 以后该怎么做
```

**这就是 ExpeL 的「insights + retrieval」一起用。**

现在这一步还是靠 tag 匹配（要两次查询），MEM-15 之后会变成一次 links 遍历。

---

## 五、为什么不做成一条

**想过把两层合成一条记忆**，但不行：

| 合并的后果 | |
|---|---|
| 一条记忆里既有"我曾经错"又有"以后该怎么做" | 检索时无法只取其中一层 |
| importance 只能给一个值 | pattern 该 0.8（要注入），经验该 0.55（不该挤掉准则） |
| 时效不同 | pattern 长期有效；具体案例会过时 |

**所以分两层，用 id 钉住。**

---

## 六、验证状态

- ✅ `tsc` 零错误、278 测试全过
- ⏳ **真实纠正下两层是否都落库、tag 是否对得上，待验证**

验证方法：下次真实纠正后查
```powershell
# 应能看到两条记忆，tags 里带同一个 correction:cor-xxxx
```
