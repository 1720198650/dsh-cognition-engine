/**
 * src/audit.ts — 追加式审计日志
 *
 * 每次记忆变更写一行 JSONL，只追加不修改，用于回答「这条记忆是谁、什么时候、
 * 通过什么通道写进来的」。文件按大小轮转，避免无限增长。
 *
 * 写入是 fire-and-forget：审计失败绝不能影响主流程。
 */

import { appendFile, mkdir, readFile, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { resolveDataFile, resolveUserPath } from './util.ts';

export interface AuditEvent {
  /** 操作类型：remember / forget / update / delete / restore / consolidate / clear / import。 */
  op: string;
  id?: string;
  subject?: string;
  /** 内容指纹，不存原文，避免审计日志变成第二份记忆库。 */
  hash?: string;
  source?: string;
  origin?: string;
  detail?: string;
  /**
   * **变更前的值**（OPS-02）。
   *
   * 依据 **breadcrumbs**（项目）：`Log the prior value before an overwrite, **in the
   * same call**`——不记旧值，事后无法回答「这条原来是什么」。
   *
   * 依据 **The Governance Tuple**（Zenodo）：`An outcome is traceable if the complete
   * causal path from a root intent to O can be reconstructed from the audit record`。
   *
   * 0.15.0 发版时踩过：`restore()` 缺 `supersededAt`，记忆静默消失，没有任何报错。
   * 有旧值就能查「它什么时候变的、变成什么」。
   *
   * ⚠️ **只存 hash + 前 60 字，不存全文**——
   * 审计日志刻意不存原文（`避免审计日志变成第二份记忆库`）。
   * 全文在 {@link VerbatimStore} 里（MEM-19），两者互补：
   *   verbatim 存全文（取证），audit 存指针 + 摘要（追溯）
   */
  before?: { hash?: string; subject?: string; preview?: string };
  /** 变更后的值（同 before 的约束：只存 hash + 摘要） */
  after?: { hash?: string; subject?: string; preview?: string };
  /** 为什么改（取代理由 / 删除原因 / 手动修正说明） */
  reason?: string;
}

export interface AuditLogOptions {
  filePath?: string;
  /** 单文件上限，超过就轮转成 .1。默认 5MB。 */
  maxBytes?: number;
}

export class AuditLog {
  private readonly filePath: string;
  private readonly maxBytes: number;
  private chain: Promise<void> = Promise.resolve();

  constructor(options: AuditLogOptions = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-audit.jsonl') : resolveUserPath(options.filePath);
    this.maxBytes = Math.max(64 * 1024, options.maxBytes ?? 5 * 1024 * 1024);
  }

  get path(): string {
    return this.filePath;
  }

  /** 追加一条；永不抛错。 */
  append(event: AuditEvent): void {
    const line = `${JSON.stringify({ ts: Date.now(), ...event })}\n`;
    this.chain = this.chain
      .then(async () => {
        await mkdir(dirname(this.filePath), { recursive: true });
        await appendFile(this.filePath, line, 'utf8');
        await this.rotateIfNeeded();
      })
      .catch(() => undefined);
  }

  /** 读取最近 N 条（默认 20）。 */
  async tail(limit = 20): Promise<string[]> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const lines = raw.split('\n').filter((line) => line.trim().length > 0);
      return lines.slice(-Math.max(1, Math.min(limit, 200)));
    } catch {
      return [];
    }
  }

  /** 等待排队中的写入落盘（测试与卸载时用）。 */
  async flush(): Promise<void> {
    await this.chain;
  }

  private async rotateIfNeeded(): Promise<void> {
    try {
      const info = await stat(this.filePath);
      if (info.size <= this.maxBytes) return;
      await rename(this.filePath, `${this.filePath}.1`).catch(() => undefined);
    } catch {
      // 文件刚被轮转或不存在，忽略
    }
  }
}
