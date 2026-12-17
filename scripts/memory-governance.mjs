#!/usr/bin/env node
/**
 * scripts/memory-governance.mjs — 记忆仓库治理（离线、可逆、默认只读）。
 *
 * 用法：
 *   node scripts/memory-governance.mjs                        # 只读审计 + 干跑（默认读 ~/.dsh/cognition-engine/cognition-state.json）
 *   node scripts/memory-governance.mjs --file <state.json>    # 指定别的 state 文件（测试/其它 profile）
 *   node scripts/memory-governance.mjs --keep 6               # 每个「反思:<主题>」最多留几条活跃（默认 8，见 lib/memory_governance.js）
 *   node scripts/memory-governance.mjs --archive-imported     # 顺带归档 source=imported 的资料类事实（需用户确认；默认不做）
 *   node scripts/memory-governance.mjs --apply                # 真正写文件：先备份为 <file>.bak-memory-governance-<时间戳>，再写回
 *   node scripts/memory-governance.mjs --json                 # 机器可读输出
 *
 * 动作只有一种：把事实的 archived 置 true。
 *   - 不删除、不 supersede、不改正文；
 *   - 归档 = 退出 strict 召回与跨会话摘要；历史可查；插件里 setArchived(id,false) 或把备份拷回去即可恢复。
 *
 * ⚠ 运行中的 DSH 进程内存里还拿着旧副本，下一次 flush 会覆盖磁盘。所以要 --apply 时：
 *   1) 先正常退出 DSH（桌面应用）再跑；2) 跑完再启动，内存会从文件读入归档后的状态。
 *   不要在有 DSH 进程正在跑的时候 --apply。
 *
 * 依赖：先 `npm run build`（import 的是 ../lib/memory_governance.js）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const libUrl = new URL('../lib/memory_governance.js', import.meta.url);
let governance;
try {
  governance = await import(libUrl.href);
} catch (error) {
  console.error(`读不到 ${libUrl.href}：先跑 npm run build。原始错误：${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
const { planReflectionArchive, summarizeGovernance, isLiveFact, REFLECTION_KEEP_PER_SUBJECT } = governance;

const argv = process.argv.slice(2);
const has = (name) => argv.includes(name);
const valueOf = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const file = path.resolve(valueOf('--file') ?? path.join(os.homedir(), '.dsh', 'cognition-engine', 'cognition-state.json'));
const keepRaw = valueOf('--keep');
const keep = keepRaw === undefined ? undefined : Number(keepRaw);
if (keep !== undefined && (!Number.isFinite(keep) || keep < 1 || Math.floor(keep) !== keep)) {
  console.error('--keep 必须是 >=1 的整数');
  process.exit(2);
}
const apply = has('--apply');
const archiveImported = has('--archive-imported');
const asJson = has('--json');

if (!fs.existsSync(file)) {
  console.error(`文件不存在：${file}`);
  process.exit(2);
}
let state;
try {
  state = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`不是合法 JSON：${file}（${error instanceof Error ? error.message : String(error)}）`);
  process.exit(2);
}
const facts = Array.isArray(state.facts) ? state.facts : [];
if (!Array.isArray(state.facts)) {
  console.error(`${file} 里没有 facts 数组，不是认知引擎的 state 文件？`);
  process.exit(2);
}

const summary = summarizeGovernance(facts);
const reflectionPlan = planReflectionArchive(facts, keep);
const effectiveKeep = keep ?? REFLECTION_KEEP_PER_SUBJECT;

/** 按 subject 聚合归档计划，便于人读。 */
function groupPlan(items) {
  const by = {};
  for (const it of items) {
    (by[it.subject] ??= []).push(it);
  }
  const out = {};
  for (const key of Object.keys(by).sort((a, b) => by[b].length - by[a].length || a.localeCompare(b))) {
    out[key] = {
      count: by[key].length,
      newestArchived: Math.max(...by[key].map((x) => x.recordedAt)),
      oldestArchived: Math.min(...by[key].map((x) => x.recordedAt)),
      items: by[key].map((x) => ({ id: x.id, recordedAt: new Date(x.recordedAt).toISOString(), preview: x.preview })),
    };
  }
  return out;
}

const importedPlan = archiveImported
  ? facts
      .filter((f) => f.source === 'imported' && isLiveFact(f))
      .map((f) => ({
        id: f.id,
        subject: f.subject,
        recordedAt: f.recordedAt,
        preview: String(f.content ?? '').replace(/\s+/g, ' ').slice(0, 60),
      }))
  : [];

const report = {
  file,
  mode: apply ? 'apply' : 'dry-run',
  factsTotal: facts.length,
  summary,
  reflection: {
    keepPerSubject: effectiveKeep,
    planned: reflectionPlan.length,
    bySubject: groupPlan(reflectionPlan),
  },
  imported: {
    requested: archiveImported,
    planned: importedPlan.length,
    sample: importedPlan.slice(0, 10).map((x) => ({ id: x.id, subject: x.subject })),
  },
  note: apply ? undefined : '干跑：没有改任何文件。加 --apply 才会写入（先备份）。',
  warning: '如 DSH 正在运行，不要 --apply：内存里的旧副本会在下次 flush 覆盖磁盘。',
};

if (asJson) {
  // apply 模式下只输出一份（带 changed/backup/after），避免 JSON 流里出现两个对象。
  if (!apply) console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`记忆仓库治理 · ${report.mode === 'apply' ? '写入' : '干跑（只读）'}`);
  console.log(`文件：${file}`);
  console.log(`事实总数 ${summary.total}　活跃 ${summary.live}　已归档 ${summary.archived}　软删 ${summary.deleted}　被取代 ${summary.superseded}`);
  console.log(`活跃按来源：${Object.entries(summary.liveBySource).map(([k, v]) => `${k}=${v}`).join('  ') || '—'}`);
  console.log(`活跃反思上下文：${summary.reflectionLive} 条；导入资料（live imported）：${summary.liveImported} 条`);
  console.log(`反思主题分布：${Object.entries(summary.reflectionBySubject).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join('  ') || '—'}`);
  console.log('');
  console.log(`【反思上限】每个「反思:<主题>」留最新 ${effectiveKeep} 条活跃；计划归档 ${reflectionPlan.length} 条`);
  for (const [subject, group] of Object.entries(groupPlan(reflectionPlan))) {
    console.log(`  ${subject}：归档 ${group.count} 条（${group.items.map((x) => x.id).join(', ')}）`);
    for (const it of group.items.slice(0, 3)) console.log(`    - ${it.id}  ${it.recordedAt}  ${it.preview}`);
    if (group.count > 3) console.log(`    … 另 ${group.count - 3} 条（--json 看全量）`);
  }
  if (archiveImported) {
    console.log(`【导入资料】source=imported 且活跃：计划归档 ${importedPlan.length} 条（${importedPlan.slice(0, 8).map((x) => x.id).join(', ')}${importedPlan.length > 8 ? ' …' : ''}）`);
  } else {
    console.log(`【导入资料】${summary.liveImported} 条活跃；本次不动（要动加 --archive-imported，需用户确认）`);
  }
}

if (!apply) {
  if (!asJson) console.log('\n干跑结束，没有改任何文件。确认后加 --apply 写入（会先备份）。');
  process.exit(0);
}

// ---- apply：先备份，再只改 archived 字段，原子写回 ----
const targetIds = new Set([...reflectionPlan.map((x) => x.id), ...importedPlan.map((x) => x.id)]);
if (targetIds.size === 0) {
  if (asJson) console.log(JSON.stringify({ ...report, mode: 'apply', changed: 0, note: '没有需要归档的条目，文件未改动。' }, null, 2));
  else console.log('\n没有需要归档的条目，文件未改动。');
  process.exit(0);
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = `${file}.bak-memory-governance-${stamp}`;
fs.copyFileSync(file, backup);
let changed = 0;
for (const fact of state.facts) {
  if (targetIds.has(fact.id) && fact.archived !== true) {
    fact.archived = true;
    changed += 1;
  }
}
if (changed === 0) {
  if (asJson) console.log(JSON.stringify({ ...report, mode: 'apply', changed: 0, note: '目标条目已经是 archived，无需改动。' }, null, 2));
  else console.log('\n目标条目已经是 archived，无需改动。');
  process.exit(0);
}
const tmp = `${file}.tmp-${process.pid}`;
fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
fs.renameSync(tmp, file);
const after = summarizeGovernance(state.facts);
if (asJson) {
  console.log(JSON.stringify({ ...report, mode: 'apply', changed, backup, after }, null, 2));
} else {
  console.log(`\n已写入：归档 ${changed} 条（archived=true，不删数据）`);
  console.log(`备份：${backup}`);
  console.log(`写后：活跃 ${after.live}（原 ${summary.live}），已归档 ${after.archived}（原 ${summary.archived}）`);
  console.log('恢复：把备份文件拷回原路径（需先退出 DSH）。');
}
