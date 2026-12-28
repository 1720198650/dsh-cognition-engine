#!/usr/bin/env node
/**
 * scripts/source-evolve/uninstall-scheduler.mjs — 清理每用户计划任务（S13）
 * 只删除本扩展注册的任务名；不删除队列/账本/候选包等数据。
 */

import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TASK_NAME = process.env.DSH_SOURCE_EVOLVE_TASK_NAME || 'DSH-Cognition-SourceEvolve';
const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = resolve(HERE, 'run.mjs');

function uninstallWindows() {
  const del = spawnSync('schtasks', ['/Delete', '/TN', TASK_NAME, '/F'], { encoding: 'utf8', windowsHide: true });
  if (del.status !== 0 && !/not.*found|找不到/i.test(`${del.stderr ?? ''}${del.stdout ?? ''}`)) {
    process.stderr.write(`删除计划任务失败（exit=${del.status}）：${(del.stderr || del.stdout || '').trim()}\n`);
    return 1;
  }
  const query = spawnSync('schtasks', ['/Query', '/TN', TASK_NAME], { encoding: 'utf8', windowsHide: true });
  if (query.status === 0) {
    process.stderr.write('计划任务仍存在，清理未完成\n');
    return 1;
  }
  process.stdout.write(`已清理每用户计划任务：${TASK_NAME}\n`);
  return 0;
}

function uninstallPosix() {
  const probe = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (probe.status !== 0) {
    process.stdout.write('没有可清理的 crontab\n');
    return 0;
  }
  const kept = (probe.stdout || '').split(/\r?\n/).filter((l) => l.trim().length > 0 && !l.includes(RUNNER));
  const write = spawnSync('crontab', ['-'], { input: kept.join('\n') + (kept.length > 0 ? '\n' : ''), encoding: 'utf8' });
  if (write.status !== 0) {
    process.stderr.write(`清理 crontab 失败：${(write.stderr || '').trim()}\n`);
    return 1;
  }
  process.stdout.write('已清理用户 crontab 中的 source-evolve 任务\n');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = process.platform === 'win32' ? uninstallWindows() : uninstallPosix();
}
