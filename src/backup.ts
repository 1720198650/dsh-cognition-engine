/**
 * src/backup.ts — 记忆数据的备份与恢复（M0 / OPS-01）。
 *
 * 为什么要有：2026-11-23 实测，`cognition-state.json` 里 174 条记忆、
 * 加上准则/学习队列/资料库/语感等，**总共约 2.3 MB，全部裸奔没有任何备份**。
 * 写坏一次就全没。
 *
 * 三条设计约束：
 *   1. **零外部依赖**——只用 node:fs / node:zlib / node:path。用 gzip 而不是 zip，
 *      因为 node 内置 zlib，不需要第三方库。
 *   2. **跨盘优先**——默认备份到数据目录的**上一级**（通常同盘），但如果配置了
 *      backupDir 就放那儿。同盘备份在磁盘故障时救不了命，所以文档里要写明。
 *   3. **恢复前先给现状留一份**——恢复错了还能退回来。这条比"恢复成功"更重要。
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

/** 一个备份文件的元信息。 */
export interface BackupEntry {
  /** 文件名，如 `cognition-backup-20261123-004512.json.gz` */
  name: string;
  /** 绝对路径 */
  path: string;
  /** 创建时间（毫秒） */
  at: number;
  /** 压缩后字节数 */
  bytes: number;
  /** 内含文件数 */
  files: number;
  /** 解压后的内容指纹（用于校验完整性） */
  digest: string;
}

export interface BackupPayload {
  /** 备份时的时间戳 */
  at: number;
  /** 数据目录的绝对路径（恢复时校验） */
  dataDir: string;
  /** 文件名 → 文本内容 */
  files: Record<string, string>;
  /** 每个文件的 sha256，恢复后可校验 */
  hashes: Record<string, string>;
}

/**
 * 哪些文件要备份。
 *
 * **排除**：`cognition-injection.jsonl`（注入日志；2026-11-25 实测**不可**由审计重建——cognition-audit.jsonl 里没有任何 injection 记录，而 markVerdict 回写的 verdict 是 MOD-02 归因链的直接证据。所以 /logs/prune 会在裁剪前单独拷一份带 .bak- 的副本）、
 * `cognition-ctx-probe.jsonl`（诊断用）、`cognition-ctx-last.json`（探针）、
 * `*.tmp`、`*.bak-*`、`backups/` 目录本身。
 */
const INCLUDE_SUFFIX = ['.json', '.jsonl'] as const;
const EXCLUDE_NAMES = new Set([
  'cognition-injection.jsonl',
  'cognition-ctx-probe.jsonl',
  'cognition-ctx-last.json',
]);

export function shouldBackupFile(name: string): boolean {
  if (EXCLUDE_NAMES.has(name)) return false;
  if (name.includes('.tmp')) return false;
  if (name.includes('.bak-')) return false;
  if (name.startsWith('cognition-backup-')) return false;
  return INCLUDE_SUFFIX.some((suffix) => name.endsWith(suffix));
}

/** 从文件名里挑出要备份的，并按名字排序（保证同一份数据每次备份顺序一致）。 */
export function listBackupableFiles(dataDir: string): string[] {
  if (!existsSync(dataDir)) return [];
  try {
    return readdirSync(dataDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && shouldBackupFile(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/** `2026-11-23 00:45:12` → `20261123-004512`（文件名友好，可排序）。 */
export function stampForName(at: number): string {
  const d = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

/** 从文件名反解时间戳；解不出返回 null。 */
export function atFromName(name: string): number | null {
  const m = /cognition-backup-(\d{8})-(\d{6})\.json\.gz$/.exec(name);
  if (m === null) return null;
  const [y, mo, d] = [m[1]!.slice(0, 4), m[1]!.slice(4, 6), m[1]!.slice(6, 8)];
  const [h, mi, s] = [m[2]!.slice(0, 2), m[2]!.slice(2, 4), m[2]!.slice(4, 6)];
  const ms = new Date(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s),
  ).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export interface CreateBackupResult {
  entry: BackupEntry;
  /** 判断这一份是否跨盘（备份目录与数据目录不在同一个根盘） */
  crossVolume: boolean;
}

/**
 * 创建一份备份。
 *
 * 返回 `crossVolume`——因为**同盘备份在磁盘故障时救不了命**，
 * 界面上要如实告诉用户这一点，不能让人以为"有备份就安全了"。
 */
export function createBackup(options: {
  dataDir: string;
  backupDir: string;
  now?: number;
}): CreateBackupResult {
  const now = options.now ?? Date.now();
  const files = listBackupableFiles(options.dataDir);
  if (files.length === 0) {
    throw new Error(`数据目录里没有可备份的文件：${options.dataDir}`);
  }
  const content: Record<string, string> = {};
  const hashes: Record<string, string> = {};
  for (const name of files) {
    try {
      const text = readFileSync(`${options.dataDir}/${name}`, 'utf8');
      content[name] = text;
      hashes[name] = sha256(text);
    } catch {
      /* 单个文件读不出来就跳过，不让整份备份失败 */
    }
  }
  const payload: BackupPayload = { at: now, dataDir: options.dataDir, files: content, hashes };
  const raw = JSON.stringify(payload);
  const compressed = gzipSync(Buffer.from(raw, 'utf8'), { level: 9 });

  mkdirSync(options.backupDir, { recursive: true });
  const name = `cognition-backup-${stampForName(now)}.json.gz`;
  const path = `${options.backupDir}/${name}`;
  writeFileSync(path, compressed);

  // 跨盘判断：Windows 取盘符，其它取根路径
  const rootOf = (p: string): string => {
    const m = /^([A-Za-z]:)/.exec(p);
    if (m !== null) return m[1]!.toUpperCase();
    return p.startsWith('/') ? '/' : p;
  };

  return {
    entry: {
      name,
      path,
      at: now,
      bytes: compressed.byteLength,
      files: Object.keys(content).length,
      digest: sha256(raw),
    },
    crossVolume: rootOf(options.dataDir) !== rootOf(options.backupDir),
  };
}

/** 列出目录里所有备份，最新的在前。 */
export function listBackups(backupDir: string): BackupEntry[] {
  if (!existsSync(backupDir)) return [];
  const out: BackupEntry[] = [];
  try {
    for (const entry of readdirSync(backupDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json.gz')) continue;
      const at = atFromName(entry.name);
      if (at === null) continue;
      const path = `${backupDir}/${entry.name}`;
      let bytes = 0;
      let files = 0;
      let digest = '';
      try {
        const buf = readFileSync(path);
        bytes = buf.byteLength;
        const payload = JSON.parse(gunzipSync(buf).toString('utf8').replace(/^\uFEFF/, '')) as BackupPayload;
        files = Object.keys(payload.files ?? {}).length;
        digest = sha256(JSON.stringify(payload));
      } catch {
        /* 坏文件也列出来，让人看得见 */
      }
      out.push({ name: entry.name, path, at, bytes, files, digest });
    }
  } catch {
    return [];
  }
  return out.sort((a, b) => b.at - a.at);
}

/** 只保留最近 keep 份，返回被删掉的文件名。keep <= 0 表示不删。 */
export function pruneBackups(backupDir: string, keep: number): string[] {
  if (keep <= 0) return [];
  const all = listBackups(backupDir);
  const removed: string[] = [];
  for (const entry of all.slice(keep)) {
    try {
      unlinkSync(entry.path);
      removed.push(entry.name);
    } catch {
      /* 删不掉就留着 */
    }
  }
  return removed;
}

export interface RestoreResult {
  /** 恢复了哪些文件 */
  restored: string[];
  /** 因为内容不一致被跳过的文件（校验失败） */
  skipped: Array<{ name: string; reason: string }>;
  /** 恢复前给现状留的那份备份的路径——**这是回退的唯一凭据** */
  safetyBackup: string;
  /** 备份里的时间戳 */
  backupAt: number;
}

/**
 * 从备份恢复。
 *
 * **关键步骤**：先把当前数据目录整体备份一份（`safetyBackup`），再覆盖。
 * 因为「恢复错了」比「没恢复」更难收拾——没有安全备份的话，误恢复一次就真没了。
 */
export function restoreBackup(options: {
  archivePath: string;
  dataDir: string;
  /** 安全备份放哪；不传就放 dataDir 的父目录 */
  safetyDir?: string;
  now?: number;
}): RestoreResult {
  const now = options.now ?? Date.now();
  const buf = readFileSync(options.archivePath);
  const payload = JSON.parse(gunzipSync(buf).toString('utf8').replace(/^\uFEFF/, '')) as BackupPayload;
  const files = payload.files ?? {};
  if (Object.keys(files).length === 0) {
    throw new Error('备份里没有文件，拒绝恢复');
  }

  // ① 先给现状留一份
  const safetyDir = options.safetyDir ?? `${options.dataDir}/../cognition-backups`;
  let safetyBackup = '';
  try {
    const safety = createBackup({ dataDir: options.dataDir, backupDir: safetyDir, now });
    safetyBackup = safety.entry.path;
  } catch {
    // 现状没东西可备份（比如空目录）——允许继续，但要如实返回空路径
    safetyBackup = '';
  }

  // ② 再覆盖
  const restored: string[] = [];
  const skipped: Array<{ name: string; reason: string }> = [];
  for (const [name, text] of Object.entries(files)) {
    if (typeof text !== 'string') {
      skipped.push({ name, reason: '内容不是文本' });
      continue;
    }
    const expect = payload.hashes?.[name];
    if (expect !== undefined && sha256(text) !== expect) {
      skipped.push({ name, reason: '与备份内的校验值不一致' });
      continue;
    }
    try {
      writeFileSync(`${options.dataDir}/${name}`, text, 'utf8');
      restored.push(name);
    } catch (error) {
      skipped.push({ name, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return { restored, skipped, safetyBackup, backupAt: payload.at ?? 0 };
}

