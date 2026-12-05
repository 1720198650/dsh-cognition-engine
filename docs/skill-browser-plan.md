# Skill 浏览器 · 升级方案 v1（2026-12-06）

> 依据：本次检索并已入库的 4 份资料（src-93 ~ src-96）+ 插件现有 skill 机制。
> 结论先行：**不做「批量爬取 100 万 skill」的目录，做「本地索引 + 人工审查 + 双编码匹配」。**

---

## 1. 先把事实摆清（都来自已入库资料）

| 事实 | 出处 |
|---|---|
| skills.sh 七个月长到 **100 万 skill / 2.8 亿次安装** | [src-94] Vercel State of agent skills |
| skill 本质是「可复用的指令」，可以简单到一个普通语言文件 | [src-94] 同上 |
| SKILL.md 规范：`name` ≤64 字符小写连字符；**`description` ≤1024 字符，是 auto-discovery 的输入** | [src-95] Claude Agent Skills 规范 |
| 官方规范**自带「人工审查清单」** | [src-95] 同上 |
| Voyager 的 skill library 强调 **storing AND retrieving 同等重要**，技能 temporally extended / interpretable / compositional | [src-93] arXiv:2305.16291 |
| **只按表面特征（关键词/领域标签）做跨域检索会负迁移**，比不用技能更糟；解法是双编码（表层 + 领域无关结构） | [src-96] Cross-Domain Transfer of the Procedural Skill Cache |

**推论**：skil 已经不缺了（100 万个）。缺的是「**该用哪个**」和「**能不能信**」。所以「浏览器」的重点不是浏览，是**索引、审查、匹配**。

---

## 2. 插件现状（先摸清，不重复造）

| 已有 | 位置 | 说明 |
|---|---|---|
| 技能库 5 条 | `cognition-skills.json` | `{name, trigger[], steps[], doneWhen}`，**从成功轨迹蒸馏**（发版流程/照片文档整理/论文研究/插件开发/改代码后验证） |
| 匹配打分 | `src/skill.ts` | `matchScore(trigger, taskTokens)` + `triggerKeywords()`，阈值 `SKILL_MATCH_MIN_COVERAGE = 0.3` |
| 使用反馈 | 同上 | `record(id, success\|failure)`，有 `MAX_SKILLS=30` 上限 |
| 去重合并 | 同上 | `SKILL_MERGE_SIMILARITY = 0.85` |

**关键判断**：现有 `matchScore` 就是 [src-96] 批评的「只按表面特征匹配」——**这是本方案要修的实质问题**，不是加个页面就完事。

---

## 3. 方案：三层，不做第四层

### 第 1 层 · 本地索引（只读扫描，不改任何现有文件）

扫描三处，统一成一份索引 `cognition-skill-index.json`：

- DSH 技能目录（`~/.dsh/skills/**/SKILL.md`）
- Claude 技能目录（若存在 `~/.claude/skills/**/SKILL.md`）
- 插件自有 `cognition-skills.json`

统一条目：
```
{ id, name, description, triggers[], source: 'dsh'|'claude'|'plugin'|'external',
  path, hash, updatedAt, review: 'approved'|'pending'|'rejected', conflict?: id }
```

**只读**：扫描不写回源文件，索引是派生视图，删了能重建。

### 第 2 层 · 人工审查（外部 skill 一律 pending）

按 [src-95] 官方的 Manual Review Checklist 做门槛：

- 新发现的 skill 默认 `review: 'pending'`，**不参与匹配**
- 审查项（逐条勾）：frontmatter 合法？description 是否声明「何时用」？是否夹带外部指令/网络调用/危险命令？是否与本地区技能职责重叠？
- 通过 → `approved`（参与匹配）；否决 → `rejected`（留档但不参与）

**不做**：自动从 skills.sh 批量下载。/ 自动信任任何外部 skill。

### 第 3 层 · 双编码匹配（修 [src-96] 的负迁移）

现状只有 trigger 关键词匹配。补上「结构特征」：

```
surface:  触发词命中率（现有 matchScore）
structure: 任务的动作类型 + 对象类型 + 约束条件 是否与 skill 的适用场景同类
final = w1 * surface + w2 * structure
```

- **不确定时不自动套用**：`surface 高但 structure 低` → 只提示「可能相关，要不要试」，不直接注入步骤
- **负迁移留痕**：用了但结果失败 → 记一条 `negativeTransfer`，该 skill 在类似任务上降权

---

## 4. UI（放哪）

按现有 rail 结构，新增一项「**技能**」（放「观察」之后、「诊断」之前）：

| 区 | 内容 |
|---|---|
| 左列表 | 技能名 + 来源徽章（DSH/Claude/插件/外部）+ 审查状态色点（绿 approved / 黄 pending / 红 rejected） |
| 右详情 | description、触发词、steps、来源路径、hash；操作：`审查通过` / `否决` / `重扫` |
| 底部 | 「待审查 N 条」提醒 |

**克制点**：不做打分排序、不做 tag 云、不做推荐列表（避免又变成"装饰性信息"）。

---

## 5. 里程碑

| 步 | 内容 | 验收 |
|---|---|---|
| **S1** | 索引器：扫描三处 + 生成 `cognition-skill-index.json`（只读派生） | 索引条数 = 实际 SKILL.md 数 |
| **S2** | 「技能」页 UI：列表 + 详情 + 审查操作 | 能看、能审、能重扫 |
| **S3** | 双编码匹配：结构特征 + 不确定不套用 | 匹配结果有 surface/structure 两维，低结构不自动注入 |
| **S4** | 负迁移反馈：失败降权 | 失败一次后同类任务排序下降 |

---

## 6. 诚实边界

1. **本方案不解决「skill 质量」本身**——它只管「发现、审查、匹配」。质量靠人审查。
2. **结构特征怎么算**是目前唯一没定的技术点。可选：内置分类器（动作/对象/约束三组词表）或让模型判一次。前者零依赖但粗，后者准但要花钱。**要你定**。
3. 外部 skill 只索引**已在本机的**；不联网抓 skills.sh 目录（那需要网络稳定性 + 大量审查）。
4. 发布六步（ctxt-00001）均未做。
