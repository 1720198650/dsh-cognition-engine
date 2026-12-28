/**
 * src/rsi_ledger.ts — 候选/编辑演进账本 + 不可变 artifact 快照（S2）
 *
 * 设计：
 *   - JSONL append-only，一行一个候选/edit；只追加，不改历史行。
 *   - 独立不可变快照目录：blobs 按 sha256 内容寻址；manifest 记录旧路径 -> hash 或
 *     existed:false。恢复原本不存在的文件时删除它（不会像旧 cpe.restoreFiles 那样写空文件）。
 *   - 单写锁（O_EXCL 锁文件，带 stale 清理）保护追加与快照写；写前 mkdir。
 *   - 不依赖外部数据库/第三方库。
 */

import { createHash } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveDataFile } from './util.ts';

export const RSI_LEDGER_VERSION = 1;
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_TRIES = 80;

export type RsiVerdict = 'shadow' | 'accepted' | 'rejected' | 'pruned' | 'revived' | 'rolled_back';

export interface RsiLedgerEntry {
  seq: number;
  at: number;
  candidateId: string;
  parentId?: string;
  component?: string;
  hypothesis?: string;
  artifactType?: string;
  targetId?: string;
  /** 候选动作（add/update/retire/archive/revive/rewrite）；供自动回滚判定反向操作 */
  action?: string;
  beforeHash?: string;
  afterHash?: string;
  diff?: string;
  evidence: string[];
  S?: number;
  C?: number;
  deltaS?: number;
  deltaC?: number;
  critic?: unknown;
  gate?: unknown;
  verdict: RsiVerdict;
  snapshotId?: string;
  reasons?: string[];
}

export interface RsiLedgerInput {
  candidateId: string;
  parentId?: string;
  component?: string;
  hypothesis?: string;
  artifactType?: string;
  targetId?: string;
  action?: string;
  beforeHash?: string;
  afterHash?: string;
  diff?: string;
  evidence?: string[];
  S?: number;
  C?: number;
  deltaS?: number;
  deltaC?: number;
  critic?: unknown;
  gate?: unknown;
  verdict: RsiVerdict;
  snapshotId?: string;
  reasons?: string[];
  at?: number;
}

export interface SnapshotFile {
  path: string;
  existed: boolean;
  sha256: string | null;
  size?: number;
}

export interface RsiSnapshotManifest {
  version: typeof RSI_LEDGER_VERSION;
  snapshotId: string;
  at: number;
  candidateId?: string;
  reason?: string;
  files: SnapshotFile[];
}

export class RsiLedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RsiLedgerError';
  }
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function validEntry(value: unknown): value is RsiLedgerEntry {
  if (value === null || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v['seq'] !== 'number' || !Number.isFinite(v['seq']) || v['seq'] < 1) return false;
  if (typeof v['at'] !== 'number' || !Number.isFinite(v['at'])) return false;
  if (typeof v['candidateId'] !== 'string' || v['candidateId'].length === 0) return false;
  if (typeof v['verdict'] !== 'string') return false;
  if (!['shadow', 'accepted', 'rejected', 'pruned', 'rolled_back'].includes(v['verdict'])) return false;
  if (!Array.isArray(v['evidence'])) return false;
  return true;
}

export class RsiLedger {
  readonly filePath: string;
  readonly snapshotDir: string;
  private readonly lockPath: string;
  private readonly now: () => number;
  private readonly lockStaleMs: number;

  constructor(options: { filePath?: string; snapshotDir?: string; now?: () => number; lockStaleMs?: number } = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-rsi-ledger.jsonl') : resolve(options.filePath);
    this.snapshotDir =
      options.snapshotDir === undefined ? join(dirname(this.filePath), 'cognition-rsi-snapshots') : resolve(options.snapshotDir);
    this.lockPath = `${this.filePath}.lock`;
    this.now = options.now ?? (() => Date.now());
    this.lockStaleMs = Math.max(1000, options.lockStaleMs ?? LOCK_STALE_MS);
  }

  private withLock<T>(fn: () => T): T {
    mkdirSync(dirname(this.lockPath), { recursive: true });
    let fd: number | undefined;
    for (let i = 0; i < LOCK_WAIT_TRIES; i += 1) {
      try {
        fd = openSync(this.lockPath, 'wx');
        break;
      } catch {
        try {
          const st = statSync(this.lockPath);
          if (this.now() - st.mtimeMs > this.lockStaleMs) {
            try {
              unlinkSync(this.lockPath);
            } catch {
              /* 另一个进程可能先清理了 */
            }
            continue;
          }
        } catch {
          /* 锁文件在竞争中被删了，继续重试 */
        }
        sleepMs(10);
      }
    }
    if (fd === undefined) throw new RsiLedgerError('账本写锁获取失败（可能有并发写入）');
    try {
      return fn();
    } finally {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
      try {
        unlinkSync(this.lockPath);
      } catch {
        /* ignore */
      }
    }
  }

  readAll(): RsiLedgerEntry[] {
    if (!existsSync(this.filePath)) return [];
    const out: RsiLedgerEntry[] = [];
    let raw: string;
    try {
      raw = readFileSync(this.filePath, 'utf8');
    } catch {
      return [];
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (validEntry(parsed)) out.push(parsed);
      } catch {
        /* 坏行跳过，不阻断读取 */
      }
    }
    return out;
  }

  latest(limit = 20): RsiLedgerEntry[] {
    const all = this.readAll();
    const n = Math.max(1, Math.trunc(limit));
    return all.slice(-n);
  }

  append(input: RsiLedgerInput): RsiLedgerEntry {
    if (typeof input.candidateId !== 'string' || input.candidateId.trim().length === 0) {
      throw new RsiLedgerError('candidateId 必填');
    }
    if (input.verdict !== 'shadow' && input.verdict !== 'accepted' && input.verdict !== 'rejected' && input.verdict !== 'pruned' && input.verdict !== 'rolled_back') {
      throw new RsiLedgerError('verdict 非法');
    }
    return this.withLock(() => {
      const existing = this.readAll();
      const seq = (existing.length === 0 ? 0 : existing[existing.length - 1]!.seq) + 1;
      const entry: RsiLedgerEntry = {
        seq,
        at: typeof input.at === 'number' && Number.isFinite(input.at) ? input.at : this.now(),
        candidateId: input.candidateId.trim(),
        ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
        ...(input.component === undefined ? {} : { component: input.component }),
        ...(input.hypothesis === undefined ? {} : { hypothesis: input.hypothesis }),
        ...(input.artifactType === undefined ? {} : { artifactType: input.artifactType }),
        ...(input.targetId === undefined ? {} : { targetId: input.targetId }),
        ...(input.action === undefined ? {} : { action: input.action }),
        ...(input.beforeHash === undefined ? {} : { beforeHash: input.beforeHash }),
        ...(input.afterHash === undefined ? {} : { afterHash: input.afterHash }),
        ...(input.diff === undefined ? {} : { diff: input.diff }),
        evidence: Array.isArray(input.evidence) ? [...input.evidence] : [],
        ...(input.S === undefined ? {} : { S: input.S }),
        ...(input.C === undefined ? {} : { C: input.C }),
        ...(input.deltaS === undefined ? {} : { deltaS: input.deltaS }),
        ...(input.deltaC === undefined ? {} : { deltaC: input.deltaC }),
        ...(input.critic === undefined ? {} : { critic: input.critic }),
        ...(input.gate === undefined ? {} : { gate: input.gate }),
        verdict: input.verdict,
        ...(input.snapshotId === undefined ? {} : { snapshotId: input.snapshotId }),
        ...(input.reasons === undefined ? {} : { reasons: [...input.reasons] }),
      };
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8');
      return entry;
    });
  }

  /** 记录“候选被拒也留证据”的快捷方式。 */
  reject(candidateId: string, reasons: string[], extra: Partial<RsiLedgerInput> = {}): RsiLedgerEntry {
    return this.append({ candidateId, verdict: 'rejected', reasons, evidence: extra.evidence ?? [], ...extra });
  }

  private snapshotPath(snapshotId: string): string {
    return join(this.snapshotDir, snapshotId);
  }

  private blobPath(hash: string): string {
    return join(this.snapshotDir, 'blobs', hash);
  }

  verifySnapshot(snapshotId: string): { ok: boolean; problems: string[]; manifest?: RsiSnapshotManifest } {
    const manifestFile = join(this.snapshotPath(snapshotId), 'manifest.json');
    if (!existsSync(manifestFile)) return { ok: false, problems: [`快照 manifest 不存在：${snapshotId}`] };
    let manifest: RsiSnapshotManifest;
    try {
      manifest = JSON.parse(readFileSync(manifestFile, 'utf8').replace(/^\uFEFF/, '')) as RsiSnapshotManifest;
    } catch {
      return { ok: false, problems: [`快照 manifest 无法解析：${snapshotId}`] };
    }
    if (manifest.version !== RSI_LEDGER_VERSION || manifest.snapshotId !== snapshotId || !Array.isArray(manifest.files)) {
      return { ok: false, problems: [`快照 manifest 结构非法：${snapshotId}`] };
    }
    const problems: string[] = [];
    for (const file of manifest.files) {
      if (file.existed === false) {
        if (file.sha256 !== null) problems.push(`不存在的文件却被登记了 hash：${file.path}`);
        continue;
      }
      if (typeof file.sha256 !== 'string' || file.sha256.length === 0) {
        problems.push(`缺少 sha256：${file.path}`);
        continue;
      }
      const blob = this.blobPath(file.sha256);
      if (!existsSync(blob)) {
        problems.push(`blob 缺失：${file.sha256}（${file.path}）`);
        continue;
      }
      try {
        const actual = sha256(readFileSync(blob, 'utf8'));
        if (actual !== file.sha256) problems.push(`blob 校验失败：${file.path}`);
      } catch {
        problems.push(`blob 读取失败：${file.path}`);
      }
    }
    return { ok: problems.length === 0, problems, manifest };
  }

  snapshotFiles(snapshotId: string, files: readonly string[], options: { candidateId?: string; reason?: string } = {}): RsiSnapshotManifest {
    if (snapshotId.trim().length === 0) throw new RsiLedgerError('snapshotId 必填');
    if (!/^[A-Za-z0-9._-]+$/.test(snapshotId)) throw new RsiLedgerError('snapshotId 只允许字母数字与 ._-');
    return this.withLock(() => {
      const existingFile = join(this.snapshotPath(snapshotId), 'manifest.json');
      if (existsSync(existingFile)) {
        const check = this.verifySnapshot(snapshotId);
        if (!check.ok || check.manifest === undefined) throw new RsiLedgerError(`快照 ${snapshotId} 已存在但校验失败`);
        return check.manifest;
      }
      mkdirSync(join(this.snapshotDir, 'blobs'), { recursive: true });
      const seen = new Set<string>();
      const manifestFiles: SnapshotFile[] = [];
      for (const rawPath of files) {
        const filePath = resolve(rawPath);
        if (seen.has(filePath)) continue;
        seen.add(filePath);
        if (!existsSync(filePath)) {
          manifestFiles.push({ path: filePath, existed: false, sha256: null });
          continue;
        }
        const content = readFileSync(filePath, 'utf8');
        const hash = sha256(content);
        const blob = this.blobPath(hash);
        if (!existsSync(blob)) {
          const tmp = `${blob}.tmp-${process.pid}-${this.now()}`;
          writeFileSync(tmp, content, 'utf8');
          renameSync(tmp, blob);
        }
        manifestFiles.push({ path: filePath, existed: true, sha256: hash, size: Buffer.byteLength(content, 'utf8') });
      }
      const manifest: RsiSnapshotManifest = {
        version: RSI_LEDGER_VERSION,
        snapshotId,
        at: this.now(),
        ...(options.candidateId === undefined ? {} : { candidateId: options.candidateId }),
        ...(options.reason === undefined ? {} : { reason: options.reason }),
        files: manifestFiles,
      };
      const dir = this.snapshotPath(snapshotId);
      mkdirSync(dir, { recursive: true });
      const tmpManifest = join(dir, `manifest.json.tmp-${process.pid}-${this.now()}`);
      writeFileSync(tmpManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      renameSync(tmpManifest, join(dir, 'manifest.json'));
      return manifest;
    });
  }

  /** 恢复快照：存在过的文件写回原内容（临时文件 + rename），原本不存在的文件删除。 */
  restoreSnapshot(snapshotId: string): { restored: string[]; deleted: string[] } {
    const check = this.verifySnapshot(snapshotId);
    if (!check.ok || check.manifest === undefined) {
      throw new RsiLedgerError(`快照校验失败：${check.problems.join('；')}`);
    }
    return this.withLock(() => {
      const restored: string[] = [];
      const deleted: string[] = [];
      for (const file of check.manifest!.files) {
        if (file.existed === false) {
          if (existsSync(file.path)) {
            rmSync(file.path, { force: true });
            deleted.push(file.path);
          }
          continue;
        }
        const content = readFileSync(this.blobPath(file.sha256!), 'utf8');
        if (sha256(content) !== file.sha256) throw new RsiLedgerError(`恢复前校验失败：${file.path}`);
        mkdirSync(dirname(file.path), { recursive: true });
        const tmp = `${file.path}.restore-${process.pid}-${this.now()}`;
        writeFileSync(tmp, content, 'utf8');
        renameSync(tmp, file.path);
        restored.push(file.path);
      }
      return { restored, deleted };
    });
  }
}
