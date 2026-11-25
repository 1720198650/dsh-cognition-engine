/**
 * src/purge.ts — 按会话清掉我们自己的派生数据（CLN-06）。
 *
 * ## 边界：只删「会话维度」的派生数据
 *
 * 我们只有三个文件带 `sessionId`：
 * `cognition-injection.jsonl` / `cognition-register.jsonl` / `cognition-style.jsonl`。
 *
 * **绝不碰**：记忆（facts，按主题不按会话）、准则（playbook）、资料（sources）、
 * **审计（audit）**。前三个是跨会话资产；审计是「发生过什么」的账，按 VERUM
 * （Governance Tuple）的 invariant：`No deletes, no mutations, ever`——
 * 删审计等于篡改历史。删除这件事本身会 append 一条审计，所以「删过」仍有据可查。
 *
 * ## 依据
 *
 * - **kandev《Task 05: Retire deleted sessions and purge delivery orphans》**：
 *   `Purge every attributable delivery category` / `in bounded restartable work` /
 *   `block textual ID recreation until its purge finishes`。
 * - **Ethyca《Right to be forgotten》**：`Data discovery is incomplete … the first
 *   task is identifying every system that holds the individual's data`——
 *   所以先把「哪些文件有 sessionId」摸清，而不是见文件就扫。
 * - **crewship gdpr**：`reason is REQUIRED`（空理由 400）；`Of the tables the
 *   cascade enumerates below, no row belonging to this workspace still names the
 *   subject once the cascade completes`；`does not touch another workspace's rows`。
 * - **right-to-erasure 参考实现**：三步 `cascading deletes` → `verify deletion
 *   complete`（删完要重读验证没有残留）。
 * - **hermes-agent**：`A row under an active turn lease … is never a candidate`。
 * - **arXiv:2609.36414**（Eternal Sunshine）：`current LLMs fail to delete such
 *   information — even when they claim to have forgotten it`。
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** 我们的 sessionId 允许的字符集：`session-xxx` / `smw3mz9sp` 这类。 */
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * 校验 sessionId。
 *
 * 为什么必须校验：这个值会直接参与文件过滤，虽然我们不拼路径（不用它做文件名），
 * 但一个畸形值（空、超长、含换行）会让「过滤」变成「匹配所有」或「匹配不到」。
 * session-purge 的护栏第一条就是「session id 必须匹配格式」。
 */
export function validateSessionId(id: unknown): { ok: boolean; reason?: string } {
  if (typeof id !== 'string') return { ok: false, reason: 'sessionId 必须是字符串' };
  const trimmed = id.trim();
  if (trimmed.length === 0) return { ok: false, reason: 'sessionId 不能为空' };
  if (!SESSION_ID_PATTERN.test(trimmed)) {
    return { ok: false, reason: 'sessionId 含非法字符（只允许字母、数字、下划线、连字符，≤200）' };
  }
  return { ok: true };
}

export interface PurgeFileResult {
  file: string;
  /** 文件原本的行数。 */
  before: number;
  /** 写回后的行数。 */
  after: number;
  /** 删掉的行数（before - after）。 */
  removed: number;
  /** 出错时的原因；有值说明这个文件没改成功。 */
  error?: string;
}

/**
 * 从一个 jsonl 文件里删掉某会话的所有行。
 *
 * - **原子写**：临时文件 + rename，中途失败不会把原文件截断成半截。
 * - **坏行保留**：解析不了的行**照样保留**——删不掉的坏数据不该被顺手清掉，
 *   那会变成「以为是删会话，其实清了一批别的东西」。
 * - **dryRun**：只算不写。
 */
export function purgeJsonlBySession(
  filePath: string,
  sessionId: string,
  options: { dryRun?: boolean } = {},
): PurgeFileResult {
  const base: PurgeFileResult = { file: filePath, before: 0, after: 0, removed: 0 };
  if (!existsSync(filePath)) return base;

  let text: string;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch (error) {
    return { ...base, error: `读失败：${String((error as Error)?.message ?? error)}` };
  }

  const lines = text.split(/\r?\n/);
  const kept: string[] = [];
  let before = 0;
  let removed = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    before += 1;
    let isTarget = false;
    try {
      const row = JSON.parse(trimmed) as { sessionId?: unknown };
      isTarget = typeof row.sessionId === 'string' && row.sessionId === sessionId;
    } catch {
      // 解析不了 → 不是我们要删的，保留
      isTarget = false;
    }
    if (isTarget) removed += 1;
    else kept.push(line);
  }

  const after = kept.length;
  if (options.dryRun === true) {
    return { file: filePath, before, after, removed };
  }
  if (removed === 0) {
    // 没有匹配的行就不重写——避免无意义地动文件（也就不会改 mtime）
    return { file: filePath, before, after: before, removed: 0 };
  }

  const tmp = `${filePath}.tmp-${Date.now()}`;
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(tmp, kept.length > 0 ? `${kept.join('\n')}\n` : '', 'utf8');
    renameSync(tmp, filePath);
  } catch (error) {
    try {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    } catch {
      /* 清理临时文件失败就留着 */
    }
    return { ...base, before, error: `写失败：${String((error as Error)?.message ?? error)}` };
  }
  return { file: filePath, before, after, removed };
}

/**
 * 删完之后重读验证：确认这个会话在这些文件里一行都不剩。
 *
 * 依据 right-to-erasure 参考实现的第 3 步 `verify deletion complete`——
 * 删了不等于删干净，要数一遍。
 */
export function verifySessionGone(filePath: string, sessionId: string): { clean: boolean; residual: number } {
  if (!existsSync(filePath)) return { clean: true, residual: 0 };
  let residual = 0;
  try {
    for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        const row = JSON.parse(trimmed) as { sessionId?: unknown };
        if (typeof row.sessionId === 'string' && row.sessionId === sessionId) residual += 1;
      } catch {
        /* 坏行不算残留：它本来就不是可解析的该会话记录 */
      }
    }
  } catch {
    return { clean: false, residual: -1 };
  }
  return { clean: residual === 0, residual };
}

/** 给一个文件做单文件备份（带 `.bak-`，会被 backup.ts 的 shouldBackupFile 排除）。 */
export function backupFileBeside(filePath: string): string | null {
  try {
    if (!existsSync(filePath)) return null;
    const dst = `${filePath}.bak-${Date.now()}`;
    copyFileSync(filePath, dst);
    return dst;
  } catch {
    return null;
  }
}
