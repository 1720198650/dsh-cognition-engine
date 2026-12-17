# 记忆仓库治理 · 2026-12-17 只读审计与干跑

> 依据：真实 `~/.dsh/cognition-engine/cognition-state.json`（本机，只读），工具 `npm run memory:governance`（= `node scripts/memory-governance.mjs`，import 的是 `lib/memory_governance.js`，先 `npm run build`）。
> 结论先说：**真数据没动**（facts 300、archived 0、mtime 仍是 22:29）；在 `_work/gov-test` 的真实副本上验证过 `--apply` 路径。

## 1. 实况（2026-12-17 23:2x 干跑输出）

| 项 | 数 |
|---|---|
| 事实总数 | 300 |
| 活跃（未软删/未取代/未归档/未归并） | 248 |
| 活跃按来源 | user 25 · agent 124 · imported 98 · segment 1 |
| 软删 / 被取代 | 27 / 27 |
| 活跃「反思上下文」（`反思:*` 或 tag `reflection`） | 52 |
| ↳ 反思主题分布 | 发布流程 32 · 通用 15 · 插件架构 3 · 文档整理 2 |
| 活跃 `source=imported` 资料类事实 | 98 |
| 另有 `origin=reflection` 的「语用模式:*」 | 47（人格层教训，importance 0.8，**不**算反思上下文、照常参与摘要） |

之前（上一轮）口算的「273 条活跃」只按 `validTo/supersededBy` 过滤，没扣 `deletedAt` 等；以这次 `summarizeGovernance` 的 **248** 为准。

## 2. 这次改了什么

1. **每轮跨会话摘要（`views.ts buildCoreDigest`）不再排进反思上下文**：`反思:*` / tag `reflection` 的「错在/错因」是踩坑记录，不是当前真值（`conflict.ts` 早已把它们排除在冲突判定外）。仍能被 `cognition_recall` 的 strict 召回命中。
   - **只看 origin 会误伤**：47 条「语用模式:*」也带 `origin:'reflection'`，但那是人格层教训，必须照常注入，所以判据故意不看 origin。
2. **写入侧封顶（`routes.ts` REF-07 入库后 → `archiveExcessReflectionFacts(api.memory)`）**：每个 `反思:<主题>` 只留最新 **8** 条活跃，超出的最旧条目 `archived=true`（退出 strict 召回/摘要；数据保留；`setArchived(false)` 恢复）。普通记忆、语用模式、已归档/删除/被取代的一概不碰。上限 8 是 E3 工程默认，没做过「8 优于 6/10」的实验。
3. **审计/离线归档脚本** `scripts/memory-governance.mjs`：
   - 默认干跑只读；`--json` 全量；`--keep N`；`--archive-imported`（额外归档 98 条 `source=imported`，**默认不动，需用户确认**）；`--apply` 先备份 `<file>.bak-memory-governance-<时间戳>` 再写入；幂等。
   - ⚠ **DSH 运行中不要 `--apply`**：进程内存里是旧副本，下次 flush 会覆盖磁盘。须先正常退出 DSH，跑完再启动。不想退 DSH 的话只能走插件内工具（如 `cognition_forget` 软删），那属于另一条路、也需你点头。

## 3. 干跑计划（真数据，未执行）

按上限 8，计划归档 **31** 条：
- `反思:发布流程` 32 → 留最新 8，归档 24；
- `反思:通用` 15 → 留最新 8，归档 7；
- `反思:插件架构` 3、`反思:文档整理` 2 → 不动（没超限）。

副本 `_work/gov-test/cognition-state.json` 上 `--apply --json` 实测：`changed=31`，活跃 248→217，归档 0→31；备份 300 条、`archived` 全 0；第二次 apply `changed=0`、不再建备份。

## 4. 尚未做 / 待确认

- **真数据归档 31 条**：等你确认后执行（退出 DSH → `node scripts/memory-governance.mjs --apply` → 重启；或让我用 `cognition_forget` 逐条软删，但软删不进历史，比 archived 更「看不见」）。
- **98 条 `imported`**：只审计不动。要不要迁资料库/归档，另等确认（SIG-03 老账，涉及数据迁移）。
- **误归主题的根因**：反思主题取自 `topics.match(text,1)`（用户纠正文本撞上「发布 / 插件 / 文档」这类宽泛别名就会被归过去，sample 里哥德巴赫题进了「反思:发布流程」）。这次只封顶，没改主题推断——改了会影响今后所有反思的归档分组，先别在没验证前动。
- **效果未实测**：还没有对照（清理前后每轮摘要字数 / 召回 top-5 里无关反思占比）。每轮摘要本来就只取一个主题一条（32 条只影响 recall，不直接影响 core digest 的条数），所以预期收益主要在 recall 噪声；这是推断，不是已测得的结论。
