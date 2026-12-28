#!/usr/bin/env node
/**
 * scripts/source-evolve/install-scheduler.mjs — 注册/校验每用户计划任务（S13）
 *
 * 不在这里开启 B 开关（rsiSourceEvolveEnabled 默认 false，由设置页/S15 写入）。
 * 计划任务只负责定时执行 `node scripts/source-evolve/run.mjs --tick`；
 * tick 第一步读开关，false 立即退出（不读队列/不调模型/不建候选目录）。
 *
 * Windows：schtasks /Create /SC MINUTE /MO 5 /TN "DSH-Cognition-SourceEvolve" /TR ...
 * 注册后立即 /Query 校验；失败明确报错并非零退出（不能假装 B 已启用）。
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TASK_NAME = process.env.DSH_SOURCE_EVOLVE_TASK_NAME || 'DSH-Cognition-SourceEvolve';
const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = resolve(HERE, 'run.mjs');
const NODE = process.execPath;
const INTERVAL_MINUTES = Math.max(1, Number.parseInt(process.env.DSH_SOURCE_EVOLVE_INTERVAL_MIN || '5', 10) || 5);

function wintasks(args) {
  return spawnSync('schtasks', args, { encoding: 'utf8', windowsHide: true });
}

function installWindows() {
  if (!existsSync(RUNNER)) {
    process.stderr.write(`run.mjs 不存在：${RUNNER}\n`);
    return 1;
  }
  const tr = `"${NODE}" "${RUNNER}" --tick`;
  const create = wintasks(['/Create', '/TN', TASK_NAME, '/SC', 'MINUTE', '/MO', String(INTERVAL_MINUTES), '/TR', tr, '/F']);
  if (create.status !== 0) {
    process.stderr.write(`注册计划任务失败（exit=${create.status}）：${(create.stderr || create.stdout || '').trim()}\n`);
    return 1;
  }
  const query = wintasks(['/Query', '/TN', TASK_NAME, '/FO', 'LIST']);
  if (query.status !== 0 || !(query.stdout || '').includes(TASK_NAME)) {
    process.stderr.write(`计划任务注册后校验失败（exit=${query.status}）：${(query.stderr || query.stdout || '').trim()}\n`);
    return 1;
  }
  process.stdout.write(`已注册并校验每用户计划任务：${TASK_NAME}（每 ${INTERVAL_MINUTES} 分钟执行 --tick）\n`);
  process.stdout.write(`注意：B 开关默认 false；请在设置/升级页开启 rsiSourceEvolveEnabled=true 后才会自动消费队列。\n`);
  return 0;
}

function installPosix() {
  // 用户级 crontab；没有 crontab 时明确失败，不假装已启用
  const probe = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (probe.status !== 0 && !/no crontab/i.test(probe.stderr || '')) {
    process.stderr.write(`crontab 不可用：${(probe.stderr || '').trim()}\n`);
    return 1;
  }
  const existing = probe.status === 0 ? (probe.stdout || '').split(/\r?\n/).filter((l) => !l.includes(RUNNER) && l.trim().length > 0) : [];
  const line = `*/${INTERVAL_MINUTES} * * * * "${NODE}" "${RUNNER}" --tick >/dev/null 2>&1`;
  const write = spawnSync('crontab', ['-'], { input: [...existing, line].join('\n') + '\n', encoding: 'utf8' });
  if (write.status !== 0) {
    process.stderr.write(`写入 crontab 失败：${(write.stderr || '').trim()}\n`);
    return 1;
  }
  const verify = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (verify.status !== 0 || !(verify.stdout || '').includes(RUNNER)) {
    process.stderr.write('crontab 注册后校验失败\n');
    return 1;
  }
  process.stdout.write(`已注册并校验用户 crontab（每 ${INTERVAL_MINUTES} 分钟执行 --tick）\n`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = process.platform === 'win32' ? installWindows() : installPosix();
  process.exitCode = code;
}
