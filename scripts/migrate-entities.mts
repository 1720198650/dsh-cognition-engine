/**
 * scripts/migrate-entities.mts — UNIFY-01 D5：给老记忆回填 entityId
 *
 * ## ⚠️ 这是**开发时的迁移工具**，不进运行时
 *
 * 用 `npx tsx scripts/migrate-entities.mts` 跑。**不进插件包、不注册工具**——
 * 迁移是一次性操作，不该常驻。
 *
 * ## 安全设计（每一条都有依据）
 *
 * | 措施 | 依据 |
 * |---|---|
 * | **默认 dry-run**，要显式 `--apply` 才写 | OpenClaw State Backup：`dry-run 恢复计划` |
 * | **写之前自动备份** | Tessell：`Preserve rollback capability throughout the migration window` |
 * | **幂等**：已有 `entityId` 的跳过，不覆盖 | ch-migrate-cli：`warn idempotency: error`（幂等是硬要求）；Zilliz：`coalesce to preserve values already written` |
 * | **先写临时文件再 rename** | 原子替换，写一半崩了不会毁原文件 |
 * | **失败自动回滚** | Tessell：`zero data loss` |
 * | **报告可观测事实**（能挂多少 / 挂不上多少） | 迁移切换计划：`回退触发条件用可观察事实和阈值描述` |
 *
 * ## 顺序（为什么现在才能跑）
 *
 * **Zilliz**：`**Switch application writes before starting the backfill**`——
 * 先让新写入走新 schema，再回填老的。
 *
 * D3 已经让 `ingest` 自动挂实体了，**所以现在才轮到回填**。
 *
 * ## 用法
 *
 * ```bash
 * npx tsx scripts/migrate-entities.mts              # dry-run，只看不动
 * npx tsx scripts/migrate-entities.mts --apply      # 真写（会先备份）
 * ```
 */

import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

import { EntityStore } from '../src/entity.ts';
import { extractEntityMentions } from '../src/entity_extract.ts';

const APPLY = process.argv.includes('--apply');

const dataDir = process.env.DSH_COGNITION_DATA_DIR ?? join(homedir(), '.dsh', 'cognition-engine');
const stateFile = join(dataDir, 'cognition-state.json');
const entityFile = join(dataDir, 'cognition-entities.json');

console.log('=== UNIFY-01 D5 实体回填 ===');
console.log(`  模式: ${APPLY ? '⚠️  APPLY（会写数据）' : '✅ DRY-RUN（只看不动）'}`);
console.log(`  数据目录: ${dataDir}`);
console.log('');

if (!existsSync(stateFile)) {
  console.error(`❌ 找不到 ${stateFile}`);
  process.exit(1);
}

// ---- 读 state ----
const raw = readFileSync(stateFile, 'utf8');
const state = JSON.parse(raw.replace(/^\uFEFF/, '')) as {
  facts?: Array<Record<string, unknown>>;
  [k: string]: unknown;
};
const facts = Array.isArray(state.facts) ? state.facts : [];
console.log(`  记忆总数: ${facts.length}`);

// ---- 统计 ----
type Plan = { factId: string; entityId: string; name: string; kind: string; preview: string };
const plans: Plan[] = [];
const skipped: Array<{ factId: string; why: string }> = [];
const noEntity: Array<{ factId: string; preview: string }> = [];

// 已有的实体库（会往里加）
const entities = new EntityStore({ filePath: entityFile });
const beforeEntityCount = entities.stats().total;

for (const fact of facts) {
  const id = typeof fact['id'] === 'string' ? fact['id'] : '';
  if (id.length === 0) continue;
  if (fact['deletedAt'] !== undefined) {
    skipped.push({ factId: id, why: '已删除' });
    continue;
  }
  // **幂等**：已有 entityId 的不动（coalesce）
  if (typeof fact['entityId'] === 'string' && fact['entityId'].length > 0) {
    skipped.push({ factId: id, why: '已有 entityId（不覆盖）' });
    continue;
  }
  const content = typeof fact['content'] === 'string' ? fact['content'] : '';
  const mentions = extractEntityMentions(content);
  if (mentions.length === 0) {
    noEntity.push({ factId: id, preview: content.replace(/\s+/g, ' ').slice(0, 40) });
    continue;
  }
  const first = mentions[0];
  if (first === undefined) continue;
  if (APPLY) {
    const { entity } = entities.resolve({ name: first.name, kind: first.kind });
    plans.push({ factId: id, entityId: entity.id, name: entity.canonical, kind: entity.kind, preview: content.slice(0, 30) });
  } else {
    // dry-run 也算一遍（但不落盘）——用临时 store
    const tmpEntities = new EntityStore({ filePath: join(dataDir, `.dryrun-entities-${process.pid}.json`) });
    const { entity } = tmpEntities.resolve({ name: first.name, kind: first.kind });
    plans.push({ factId: id, entityId: entity.id, name: entity.canonical, kind: entity.kind, preview: content.slice(0, 30) });
  }
}

// ---- 报告 ----
const withEntityBefore = facts.filter((f) => typeof f['entityId'] === 'string' && f['entityId'].length > 0).length;
const afterEntityCount = entities.stats().total;

console.log('');
console.log('=== 结果 ===');
console.log(`  能挂上实体:   ${plans.length} 条`);
console.log(`  挂不上:       ${noEntity.length} 条`);
console.log(`  跳过:         ${skipped.length} 条（${[...new Set(skipped.map((s) => s.why))].join(' / ')}）`);
console.log(`  覆盖率（前）: ${withEntityBefore}/${facts.length} = ${((withEntityBefore / Math.max(1, facts.length)) * 100).toFixed(1)}%`);
console.log(
  `  覆盖率（后）: ${withEntityBefore + plans.length}/${facts.length} = ${(((withEntityBefore + plans.length) / Math.max(1, facts.length)) * 100).toFixed(1)}%`,
);
console.log(`  实体库:       ${beforeEntityCount} → ${afterEntityCount}`);

if (plans.length > 0) {
  console.log('');
  console.log('=== 能挂上的前 8 条 ===');
  for (const p of plans.slice(0, 8)) {
    console.log(`  ${p.factId}  →  「${p.name}」[${p.kind}]`);
    console.log(`     ${p.preview}`);
  }
  const byEntity = new Map<string, number>();
  for (const p of plans) byEntity.set(p.name, (byEntity.get(p.name) ?? 0) + 1);
  console.log('');
  console.log('=== 抽出最多的实体（前 8）===');
  for (const [name, n] of [...byEntity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    console.log(`  ${String(n).padStart(3)} 条  ${name}`);
  }
}

if (noEntity.length > 0) {
  console.log('');
  console.log('=== 挂不上的前 5 条（看是不是该抽却抽不到）===');
  for (const x of noEntity.slice(0, 5)) {
    console.log(`  ${x.factId}  ${x.preview}`);
  }
}

// ---- 真写 ----
if (!APPLY) {
  console.log('');
  console.log('✅ DRY-RUN 结束，没有改动任何数据。');
  console.log('   要真写请加 --apply（会先备份）。');
  // 清掉 dry-run 留下的临时实体库
  const dryFile = join(dataDir, `.dryrun-entities-${process.pid}.json`);
  if (existsSync(dryFile)) {
    try {
      // 用 rmSync 而不是 unlink，避免 Windows 占用
      const { rmSync } = await import('node:fs');
      rmSync(dryFile, { force: true });
    } catch {
      /* 清不掉也无所谓，是 .dryrun- 前缀的临时文件 */
    }
  }
  process.exit(0);
}

// ---- APPLY：备份 → 写 → 校验 ----
if (plans.length === 0) {
  console.log('');
  console.log('没有要写的（可能是已经迁移过了——幂等）。');
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupFile = `${stateFile}.pre-migrate-${stamp}.bak`;
copyFileSync(stateFile, backupFile);
console.log('');
console.log(`✅ 已备份: ${backupFile}`);

// 应用改动（coalesce：只在没有 entityId 时写）
const planById = new Map(plans.map((p) => [p.factId, p]));
let applied = 0;
for (const fact of facts) {
  const id = typeof fact['id'] === 'string' ? fact['id'] : '';
  const plan = planById.get(id);
  if (plan === undefined) continue;
  if (typeof fact['entityId'] === 'string' && fact['entityId'].length > 0) continue; // 二次幂等
  fact['entityId'] = plan.entityId;
  applied += 1;
}

// 原子写：先写临时文件，再 rename
const tmpFile = `${stateFile}.migrating-${stamp}`;
try {
  writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmpFile, stateFile);
  console.log(`✅ 已写入 ${applied} 条（原子替换）`);
} catch (error) {
  // 回滚
  console.error(`❌ 写入失败: ${String(error)}`);
  console.error(`   正在从备份恢复…`);
  try {
    copyFileSync(backupFile, stateFile);
    console.error(`   ✅ 已恢复`);
  } catch (restoreError) {
    console.error(`   ❌ 恢复也失败了！备份在 ${backupFile}，请手工恢复`);
    console.error(`      ${String(restoreError)}`);
  }
  process.exit(1);
}

// ---- 校验 ----
const after = JSON.parse(readFileSync(stateFile, 'utf8')) as { facts?: Array<Record<string, unknown>> };
const afterWithEntity = (after.facts ?? []).filter(
  (f) => typeof f['entityId'] === 'string' && f['entityId'].length > 0,
).length;
console.log('');
console.log('=== 校验 ===');
console.log(`  写后覆盖率: ${afterWithEntity}/${(after.facts ?? []).length}`);
if (afterWithEntity !== withEntityBefore + applied) {
  console.error(`  ❌ 数字对不上（期望 ${withEntityBefore + applied}）——备份在 ${backupFile}`);
  process.exit(1);
}
console.log('  ✅ 数字对得上');
console.log('');
console.log('完成。');
