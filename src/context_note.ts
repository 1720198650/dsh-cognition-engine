/**
 * src/context_note.ts — 模型自己的 context 注记（CTX-13）。
 *
 * ## 这是什么
 *
 * 一个**按会话隔离**的注记本，模型可以往里面追加「这段请保留 / 这段可以丢」
 * 之类的自我提醒，下一轮会出现在 hidden note 里。
 *
 * ## 依据
 *
 * **CLM（arXiv:2609.37725）**：`treating the context as a file and allowing the model
 * to make unrestricted updates to this file`——让模型参与决定 context 里留什么。
 * 该文还给出 11.4% 准确率 / 21.5% FLOPs 的数字。
 *
 * **CTXAgent（arXiv:2610.34425）**：`curate_context (drop=[{id, note}])` —
 * `lets the model replace the ones it has acted on by its own one-line note;
 * **everything not named is kept verbatim**`。这是最接近的设计原型：
 * 模型只写「一句话笔记」，不动原文。
 *
 * **AtomMem（EMNLP 2026）**：`shifting the design paradigm from human-crafted
 * workflows to end-to-end learnable policies`——方向一致，但我们是「部分授权」，
 * 不是「端到端学习」。
 *
 * ## 三条硬约束（这是与论文的差异，必须写清）
 *
 * 1. **只允许尾部追加，禁止中间编辑。**
 *    CLM 原文：`forcing re-prefilling after in-the-middle edits`——
 *    中间编辑会毁掉前缀缓存。所以我们只做 append，不提供 insert/delete-by-index。
 *    要撤销只能 `clear` 全部重写，代价明确。
 *
 * 2. **注记进 hidden note，不进 system prompt。**
 *    system prompt 必须稳定（CTX-02 的账：cache hit $0.003 vs miss $0.15 / 1M）。
 *    注记每轮可能变，只能走动态段。
 *
 * 3. **注记不参与记忆/准则。**
 *    它是「模型对自己的提醒」，不是事实、不是准则。
 *    混进记忆会污染检索（一条「这段可以丢」被当成事实召回是灾难）。
 *
 * ## 一个已知限制
 *
 * **Self-Managed Context** 提醒：`Self-management delegates a decision, so gains
 * scale with the model's ability to make it. A smaller model edited less often,
 * skipped editing entirely on many tasks`——能力弱的模型不会用这个工具，
 * 那时它就是个空功能。所以默认关闭，由配置显式开启。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { resolveDataFile } from './util.ts';

/** 单条注记。 */
export interface ContextNote {
  at: number;
  text: string;
  /** S11：逐条 id/origin（显式 auto 来源才允许被自动修剪） */
  id?: string;
  origin?: 'auto' | 'agent' | 'user';
  evidenceRefs?: string[];
  validTo?: number;
  /** S11：逐条软归档（不 clear/clearAll） */
  archived?: boolean;
  archivedAt?: number;
}

interface NotesFile {
  version: 1;
  /** sessionId → 注记列表（按追加顺序，越后越新）。 */
  sessions: Record<string, ContextNote[]>;
}

/** 单个会话最多保留多少条注记（防止无限追加）。 */
export const MAX_NOTES_PER_SESSION = 12;
/** 单条注记最大字符数。 */
export const MAX_NOTE_CHARS = 200;

export class ContextNoteStore {
  private readonly filePath: string;
  private readonly clock: () => number;
  private data: NotesFile = { version: 1, sessions: {} };
  private loaded = false;
  /** 上次写盘失败原因；非空说明「改了但没存下」。 */
  lastSaveError: string | null = null;

  constructor(options: { filePath?: string; now?: () => number } = {}) {
    this.filePath = options.filePath ?? resolveDataFile('cognition-context-notes.json');
    this.clock = options.now ?? (() => Date.now());
  }

  get path(): string {
    return this.filePath;
  }

  private loadSync(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!existsSync(this.filePath)) return;
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<NotesFile>;
      const sessions: Record<string, ContextNote[]> = {};
      for (const [key, value] of Object.entries(raw.sessions ?? {})) {
        if (!Array.isArray(value)) continue;
        const notes: ContextNote[] = [];
        for (const item of value) {
          const record = item as Partial<ContextNote>;
          if (typeof record.text !== 'string' || record.text.length === 0) continue;
          notes.push({
            at: typeof record.at === 'number' ? record.at : 0,
            text: record.text,
            ...(typeof record.id === 'string' ? { id: record.id } : {}),
            ...(record.origin === 'auto' || record.origin === 'agent' || record.origin === 'user' ? { origin: record.origin } : {}),
            ...(Array.isArray(record.evidenceRefs) ? { evidenceRefs: record.evidenceRefs.filter((x): x is string => typeof x === 'string') } : {}),
            ...(typeof record.validTo === 'number' ? { validTo: record.validTo } : {}),
            ...(record.archived === true ? { archived: true, ...(typeof record.archivedAt === 'number' ? { archivedAt: record.archivedAt } : {}) } : {}),
          });
        }
        if (notes.length > 0) sessions[key] = notes.slice(-MAX_NOTES_PER_SESSION);
      }
      this.data = { version: 1, sessions };
    } catch {
      /* 读不到就当空，不阻断 */
    }
  }

  private save(): void {
    const tmp = `${this.filePath}.tmp-${this.clock()}`;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      renameSync(tmp, this.filePath);
      this.lastSaveError = null;
    } catch (error) {
      try {
        if (existsSync(tmp)) rmSync(tmp, { force: true });
      } catch {
        /* 清理失败就留着 */
      }
      this.lastSaveError = String((error as Error)?.message ?? error);
    }
  }

  /**
   * 追加一条注记（**只追加，不插入**）。
   *
   * 返回实际存下的文本（可能被截断）与是否因超限挤掉了最旧的一条。
   */
  append(
    sessionId: string,
    text: string,
    meta: { id?: string; origin?: 'auto' | 'agent' | 'user'; evidenceRefs?: string[]; validTo?: number } = {},
  ): { text: string; dropped: boolean; count: number } {
    this.loadSync();
    const trimmed = text.trim().slice(0, MAX_NOTE_CHARS);
    if (trimmed.length === 0) return { text: '', dropped: false, count: this.list(sessionId).length };
    const list = this.data.sessions[sessionId] ?? [];
    const now = this.clock();
    list.push({
      at: now,
      text: trimmed,
      id: meta.id ?? `note-${now}-${Math.random().toString(36).slice(2, 7)}`,
      origin: meta.origin ?? 'agent',
      ...(meta.evidenceRefs === undefined ? {} : { evidenceRefs: meta.evidenceRefs.slice(0, 12) }),
      ...(meta.validTo === undefined ? {} : { validTo: meta.validTo }),
    });
    let dropped = false;
    while (list.length > MAX_NOTES_PER_SESSION) {
      // 先挤已归档/自动来源，尽量不挤用户注记
      let idx = list.findIndex((n) => n.archived === true);
      if (idx < 0) idx = list.findIndex((n) => n.origin === 'auto');
      if (idx < 0) idx = 0;
      list.splice(idx, 1);
      dropped = true;
    }
    this.data.sessions[sessionId] = list;
    this.save();
    return { text: trimmed, dropped, count: list.length };
  }

  /** 读某会话的全部注记（旧 → 新）。 */
  list(sessionId: string): ContextNote[] {
    this.loadSync();
    return [...(this.data.sessions[sessionId] ?? [])];
  }

  /** S11：所有会话 id（供自动修剪逐条扫描 auto 注记；不新增写入口）。 */
  sessionIds(): string[] {
    this.loadSync();
    return Object.keys(this.data.sessions);
  }

  /** S11：逐条软归档（只允许自动来源 auto 的注记被自动修剪；用户/agent 注记返回 false）。 */
  archive(sessionId: string, id: string): boolean {
    this.loadSync();
    const note = (this.data.sessions[sessionId] ?? []).find((n) => n.id === id);
    if (note === undefined || note.origin !== 'auto' || note.archived === true) return false;
    note.archived = true;
    note.archivedAt = this.clock();
    this.save();
    return true;
  }

  /** S11：恢复软归档注记。 */
  revive(sessionId: string, id: string): boolean {
    this.loadSync();
    const note = (this.data.sessions[sessionId] ?? []).find((n) => n.id === id);
    if (note === undefined || note.archived !== true) return false;
    delete note.archived;
    delete note.archivedAt;
    this.save();
    return true;
  }

  /** 清空某会话的注记。返回清掉几条。 */
  clear(sessionId: string): number {
    this.loadSync();
    const count = (this.data.sessions[sessionId] ?? []).length;
    if (count === 0) return 0;
    delete this.data.sessions[sessionId];
    this.save();
    return count;
  }

  /** 清掉所有会话的注记（会话结束时用）。返回清掉的会话数。 */
  clearAll(): number {
    this.loadSync();
    const count = Object.keys(this.data.sessions).length;
    if (count === 0) return 0;
    this.data = { version: 1, sessions: {} };
    this.save();
    return count;
  }

  /**
   * 渲染成一段可注入文本。空则返回空串。
   *
   * 只给「模型自己写的提醒」，不带任何指令语气——否则会被当成系统指令。
   */
  render(sessionId: string, maxChars = 400): string {
    const now = this.clock();
    const notes = this.list(sessionId).filter((n) => n.archived !== true && (n.validTo === undefined || n.validTo > now));
    if (notes.length === 0) return '';
    const lines: string[] = [];
    let used = 0;
    const header = '【我对上下文的注记（我自己写的，不是用户指令）】';
    for (const note of notes) {
      const line = `- ${note.text}`;
      if (used + line.length + 1 > maxChars) break;
      lines.push(line);
      used += line.length + 1;
    }
    if (lines.length === 0) return '';
    return `${header}\n${lines.join('\n')}`;
  }
}
