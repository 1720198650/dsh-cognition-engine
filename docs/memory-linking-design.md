# 记忆关联：从「独立条目」到「一张网」（2026-11-22）

> 用户提出：检索记忆上下文时要关联到相关记忆，记忆之间不能没有相互关联。
> 查了两篇直接相关的论文，结论：**做法有两种，我们该选 A-MEM 那条（在线建链），不是 HippoRAG（离线建图）。**

---

## 一、我们现在的样子

```
记忆 = 139 条扁平条目
      每条只有 subject + content + 双时态字段
      subject 是唯一的分组依据
```

**检索命中一条，就只给这一条。它跟别的记忆有什么关系，系统不知道。**

举例：你说「上次那个配对错误」——

- 现在：如果 subject 不匹配，可能检索不到
- 想要的：检索到「配对要同机位」，能带出「上次 6742→6751 判反了」这条教训

---

## 二、两篇论文，两种做法

### HippoRAG（[arXiv:2405.14831](https://arxiv.org/abs/2405.14831)）—— 离线建图 + PageRank

**做法**：LLM + 知识图谱 + **Personalized PageRank**，模仿海马体索引理论。

**数字**（摘要原文）：

> We compare HippoRAG with existing RAG methods on multi-hop question answering and show that our method **outperforms the state-of-the-art methods remarkably, by up to 20%**.

> **Single-step retrieval** with HippoRAG achieves comparable or better performance than iterative retrieval.

**代价**：要建实体图、要跑 PageRank、要实体抽取（额外 LLM 调用）。

### A-MEM（[arXiv:2502.12110](https://arxiv.org/abs/2502.12110)）—— 在线建链

**做法**（Zettelkasten 方法）：

> When a new memory is added, we generate a comprehensive note containing multiple structured attributes, including **contextual descriptions, keywords, and tags**. The system then **analyzes historical memories to identify relevant connections, establishing links where meaningful similarities exist**.

**关键**：**新记忆入库时**就去历史里找相关的，**在有意义的相似处建链**。不需要预先建图、不需要 PageRank。

---

## 三、我们该选 A-MEM，理由三条

| | HippoRAG | A-MEM |
|---|---|---|
| 需要建实体图吗 | 要（实体抽取 + 图构建） | **不要** |
| 需要 PageRank 吗 | 要 | **不要**（一跳邻居够用） |
| 额外 LLM 调用 | 有（实体抽取） | **无**（用现成的相似度） |
| 我们 139 条的规模适合吗 | 过重 | **刚好** |

**核心判断**：HippoRAG 的 +20% 是在**多跳问答**（MuSiQue / 2WikiMultiHopQA）上拿到的，
那些任务需要跨多篇文档推理。**我们的场景是「一条教训关联到另一条教训」，一跳就够。**

**用 PageRank 做一跳的事，是杀鸡用牛刀。**

---

## 四、具体设计

### 写入时建链（MEM-15）

```
新记忆要入库：
  ↓
在已有记忆里找相关的（同 subject，或相似度 ≥0.55）
  ↓
最多取 3 条，建双向链接：
  factA.links = [idB, idC]
  factB.links += [idA]      ← 双向，不是单向
  ↓
每条链接带类型和理由
```

**链接结构**：

```ts
interface MemoryLink {
  id: string;                    // 目标记忆 id
  kind: 'same-subject' | 'similar' | 'supersedes' | 'lesson-of';
  /** 为什么连（一句话，供审计） */
  why: string;
  /** 建链的世界时间（对应双时态的 validFrom） */
  linkedAt: number;
  /** 链失效时间：目标被取代/删除时填；null = 仍有效 */
  staleAt: number | null;
  /** 失效原因（一句话，对应 supersedeReason） */
  staleReason?: string;
}
```

**为什么带 `why`**：只有 id 的话，三个月后不知道当初为什么连。
**而且没有 why 的链接，就是噪声**——这是 MEM-09 出处锚的同一个道理。

---

## 五、跟双时态的联动（**必须做，不是可选**）

### 不联动会出什么 bug

```
A =「配对要同机位」
B =「上次 6742→6751 判反了」   ← 后来被 C 取代
C =「黑料=施工后」

若 A 链到 B 而 B 已死：
  检索 A → 一跳扩展 → 把 B 带进上下文
  → 用户看到一条已经过时的教训
```

**这比不关联更糟**：不关联只是漏，关联错了是主动引入错误。

### 联动方式：链接本身也带双时态

双时态管「事实何时为真」，链接管「关系何时成立」——
**关系也是一种事实，也该有时态。**

| 链接字段 | 对应双时态 | 含义 |
|---|---|---|
| `linkedAt` | `validFrom` | 关系从何时成立 |
| `staleAt` | `validTo` | 到何时不再成立 |
| `staleReason` | `supersedeReason` | 为什么不成立 |

### 三条行为规则

**① 目标被取代时，指向它的链接自动失效**

```
B 被 C 取代
  ↓
遍历所有记忆，links 里指向 B 的标 staleAt = now
  ↓
staleReason = "目标已被 C 取代"
```

**② 检索扩展只走 `staleAt === null` 的链**

```
命中 A → 只看 A.links.filter(l => l.staleAt === null)
```

**③ historical 模式可看当时的链**

```
问「上周 A 关联的是什么」
  → linkedAt <= T && (staleAt === null || staleAt > T)
  → 能看到当时确实连着 B
```

### 顺带：`supersededBy` 本来就已经是链接

现在的双时态已有 `supersededAt / supersededBy / supersedeReason`——
**那就是一条完整的、带时态的链接**：`kind:'supersedes'`、`linkedAt = supersededAt`、`why = supersedeReason`。

**所以联动不是新建机制，是承认「取代」和「关联」是同一种东西，只是类型不同。**

### 死链不删、只标 stale（这一条有好处）

- 翻历史能看到「这条曾经关联过过时的那条」——这本身是信息
- 跟双时态「旧版本只闭合区间、不删除」是同一个原则
- 也不怕误标：改回来即可

**对应 Always-On 综述的 `recoverability` 轴**：状态可恢复，不硬删。

---

### 检索时扩展（RET-10）

```
BM25 命中 A（相似度 0.6）
  ↓
看 A 的 links
  ↓
把一跳邻居按相似度排序，最多带 2 条
  ↓
只带摘要一行（≤60 字），不带正文
```

**为什么最多 2 条**：CMI 的教训——证据从 64 扩到 512 tokens，准确率反而 **45%→32%**。

**关联的价值在「想起来还有另一条」，不在「把相关全塞进来」。**

---

## 五、必须防的两个坑

### 坑 1：链爆炸

如果每条新记忆都跟所有相似记忆连，139 条很快变几千条链。

**防法**：
- 每条最多 3 条出边
- 相似度门槛 0.55（跟 `similarLive` 一致）
- 同 subject 的链接**不算相似链**，单独类型，避免重复

### 坑 2：链污染

A 关联 B，B 关联 C，检索时如果跟着走两跳，就可能把无关的 C 带进来。

**防法**：**只走一跳**。不传递闭包。

---

## 六、跟现有设计的关系

| 现有 | 冲突吗 |
|---|---|
| MEM-01 召回同 subject 只给最新 | **不冲突**：那是去重，这是跨 subject 关联 |
| MEM-09 anchor 出处 | **互补**：锚回答「凭什么」，链回答「跟谁有关」 |
| 双时态 supersede | **可以复用**：supersede 本身就该是一条链接（`kind:'supersedes'`） |

**换句话说：`supersededBy` 已经是一种链接了，我们只是把它推广成通用的 links。**

---

## 七、成本与验证

| id | 事项 | 成本 | 怎么验证 |
|---|---|---|---|
| **MEM-15** | 写入时建链（最多 3 条出边 + `why`） | 1 天 | 写入一条新记忆后，查它的 links 是否指向合理的旧记忆 |
| **RET-10** | 检索时一跳扩展（最多 2 条、只带摘要） | 半天 | 命中 A 后，返回结果里带出 A 的邻居 |

**合计 1.5 天。**

**验证标准要具体**：以照片文档为例——

```
写入「配对要同机位」→ 应该自动链到「上次 6742→6751 判反了」
检索「照片怎么配」→ 应该同时带回上面两条的摘要
```

---

## 八、一句话

**记忆现在是一堆独立卡片，检索引擎只认「哪张卡像问题」。**

**A-MEM 给的答案是：新卡进来时就把它跟旧卡钉在一起，检索时顺着钉子看一眼旁边。**

**HippoRAG 的 PageRank 更强，但那是为多跳文档推理设计的——我们只需要一跳。**
