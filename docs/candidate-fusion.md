# LINK-08b：三路融合召回接入（candidate.ts 从死模块转为生产）

> 2026-12-13 ｜ 任务：把死模块 `candidate.ts` 接进生产（用户选 A + 要求"按支撑做"）
> 改：`src/candidate.ts`（加 routeQuery）、`src/tools.ts`（recall 加 fuse 分支）、`src/index.ts`（注入检索）

---

## 1. 问题

`candidate.ts`（RRF 三路融合 + 检索充分性）实现了完整功能 + 测试，但**生产代码零调用**（只在 test 里用），是 97 个模块里唯一的真死模块。

## 2. 接入方案：路由优先，不是无脑三路融合

我最初想的是「fuse 一开就三路全查」——但**微软 Azure 官方文档（动态知识源路由）直接否定了**：

> 并非每个查询都需要搜索每个知识库……**搜索所有索引会浪费计算资源，并有可能从无关来源发现不太相关的内容**。基于意图的路由通过**在执行任何搜索之前对查询所寻求的内容进行分类**……分类器输出**三个二进制决策**，指示每个源是否相关。

所以最终方案是 **先路由、再融合**：

```
cognition_recall(query, fuse: true)
  ├─ 1) routeQuery(query) —— 规则判该查哪几路（零依赖、纯字符串匹配、比 Azure 的 50-200ms 还快）
  ├─ 2) 只查命中的路：记忆 / 资料 / 准则（1-2 路）
  │      单路命中 → 直接返回（不融合）
  │      多路命中 → rankGroup 组内排序 → fuseRrf RRF 融合
  └─ 3) judgeSufficiency 判「够不够」→ 附带缺什么
```

**默认 `fuse` 不传 = 完全等于现在的行为**（只查记忆），零回归。

## 3. 支撑（按用户要求查的）

| 来源 | 结论 | 用在哪 |
|---|---|---|
| **Azure AI Search 动态知识源路由**（微软官方） | 不要查所有索引；先分类意图，输出三个二进制决策，只查相关源 | 整体"先路由"架构 |
| **ORDER**（EMNLP 2026 findings 2026） | "one-size-fits-all 不适合异构 query，**heterogeneous queries require different … source-selection strategies**" | 路由必要性 |
| **Learning to Route**（WWW 2026） | **规则驱动**的 hybrid-source 路由框架 | 为什么用规则而非模型 |
| **RRF**（Cormack/Clarke/Buettcher, SIGIR 2009, pp.758-759） | 多路排名融合的经典方法（rank-only，robust across incompatible score scales） | fuseRrf 本身 |
| **Cross-Source Fusion**（Zenodo 18557554） | "Mem0/MemGPT/Zep 要么让 LLM 选源、要么返回未排序拼接" | 证明多源融合是行业痛点 |
| **HALT**（EMNLP 2026 findings 343） | 把停止框架为**证据覆盖**而非生成器置信度 | judgeSufficiency 用覆盖率当代理 |
| **agent-memory-engine-ljf** | two-stage retrieval + **gating**（宽召回→gate 过滤噪声） | 融合后 gate |

## 4. 实现细节

### 4.1 `candidate.ts` 新增 `routeQuery`

```ts
export interface QueryRoute { memory: boolean; source: boolean; rule: boolean }
export function routeQuery(query: string): QueryRoute
```
- 提到「论文/文档/资料/链接/arxiv/pdf/http/原文…」→ 查资料路
- 提到「准则/规矩/规范/流程/发版/必须/禁止/约定…」→ 查准则路
- 提到「你说过/之前/上次/偏好/喜欢…」→ 查记忆路
- **没提任何线索 → 默认记忆路**（最常用场景的行为不变）

### 4.2 `tools.ts` 的 `cognition_recall`

- 加参数 `fuse?: boolean`（默认 false）
- `fuse === true` 时：
  - `routeQuery` 决定路
  - 记忆路用 `memory.recall`（沿用现有 options）
  - 资料路用 `deps.searchSources`、准则路用 `deps.searchPlaybook`（新注入，不传则跳过该路）
  - `rankGroup` 组内排序 → 多路时 `fuseRrf` → `judgeSufficiency`
  - 返回 `{ routes, counts, candidates, sufficiency }`

### 4.3 `index.ts` 注入

- `searchSources`: `library.search(q, {k})` 映射
- `searchPlaybook`: `playbook.all()` 过滤 active + `textSimilarity` 打分排序

## 5. 验证

- `npm test` → **798 全过**，新增 5 条 `routeQuery` 单测（资料路/准则路/默认记忆路/多路/记忆路）
- `tsc` build exit 0
- `candidate.ts` 从"只在 test 用"变成**生产有调用路径**（recall 的 fuse 分支）

## 6. 局限（诚实）

1. **端到端没装上去跑**。fuse 分支的真实召回质量要等装插件后，用真实 query 调 `cognition_recall(fuse:true)` 看效果。本轮只到"代码接通 + 单测 + build"。
2. **路由是关键词规则**，不是语义分类。像"那份材料里的规定"这种既没提"论文/资料"也没提"准则"的模糊说法，会走默认记忆路——**可能漏掉资料/准则路**。这是规则的固有局限（但也正因为规则，才零成本可解释）。
3. **fuse 默认关**，不调用它时 candidate.ts 的融合能力等于没被用上。要发挥价值，需要调用方（模型/未来自动路径）主动传 `fuse:true`。可以考虑在"检索类"任务里让模型优先用 fuse——但那是行为引导，本模块不强制。
4. 准则路的 `textSimilarity` 是词法相似度，不如向量；但零依赖约束下这是唯一选择。

## 7. 支撑来源

| 来源 | 用途 |
|---|---|
| Azure AI Search 动态知识源路由 | 先路由只查相关源 |
| ORDER（EMNLP 2026 findings 2026） | 异构 query 需不同 source-selection |
| Learning to Route（WWW 2026） | 规则驱动路由 |
| RRF（SIGIR 2009） | 排名融合方法 |
| Cross-Source Fusion（Zenodo 18557554） | 多源融合是行业痛点 |
| HALT（EMNLP 2026） | 证据覆盖式停止 |
| agent-memory-engine-ljf | 两段式 + gating |
