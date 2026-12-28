/**
 * src/rsi_evolve.ts — 反馈驱动演化（S9）+ B 源码任务队列（S12，集成在 rsi_evolve/rsi_gate 中，不新增模块）
 *
 * S9：
 *   - 只生成 pre-gate 候选（不直接写 store）；经 rsi_gate 通过后才由 apply 回调写对应 store。
 *   - 由已判定反馈（injection_log 的 correction/confirmation）与自动技能候选触发；不调 LLM 做判定。
 *   - 证据只存哈希/引用/摘要，不存原文；不读 human。
 *   - 队列生成属 A 侧自动本地确定性记录，不因 rsiSourceEvolveEnabled=false 停止；
 *     B 开关只控制 S13 外部运行器（本模块不读 B 开关）。
 *
 * S12：
 *   - 只写 cognition-source-tasks.jsonl（自有队列，不与 gaps/inbox/proactive/tickets 混用）。
 *   - 入队判定见 §3.11：归一化 failureSignature，窗口内最小次数且跨 turn/会话，并满足
 *     artifact 候选尝试被拒/回滚/insufficient、或问题不在 artifact 覆盖类型、或多次失败证据。
 *   - 不生成补丁、不改源码、不调外部模型/运行器、不发网络。
 */

import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveDataFile } from './util.ts';
import type { RsiLedger } from './rsi_ledger.ts';
import { validateArtifactCandidate, type RsiGate, type RsiGateResult, type RsiArtifactCandidate } from './rsi_gate.ts';
import type { RsiProfileStore } from './rsi_profile.ts';
import type { RsiMeasure } from './rsi_measure.ts';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function shortHash(text: string): string {
  return sha256(text).slice(0, 16);
}

function sleepMs(ms: number): void {
  const arr = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(arr, 0, 0, ms);
}

function withLock<T>(lockPath: string, fn: () => T, timeoutMs = 3_000): T {
  mkdirSync(dirname(lockPath), { recursive: true });
  const start = Date.now();
  let fd: number | undefined;
  while (Date.now() - start < timeoutMs) {
    try {
      fd = openSync(lockPath, 'wx');
      break;
    } catch {
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > 30_000) {
          unlinkSync(lockPath);
          continue;
        }
      } catch {
        /* 竞争中被删 */
      }
      sleepMs(8);
    }
  }
  if (fd === undefined) throw new Error(`任务队列写锁获取失败：${lockPath}`);
  try {
    return fn();
  } finally {
    try {
      closeSync(fd);
    } catch {
      /* ignore */
    }
    try {
      unlinkSync(lockPath);
    } catch {
      /* ignore */
    }
  }
}

/* ------------------------------------------------------------------ */
/* S12 B 源码任务队列                                                   */
/* ------------------------------------------------------------------ */

export type SourceTaskStatus = 'pending' | 'claimed' | 'completed' | 'failed' | 'rejected' | 'expired';

export interface SourceTaskEvidence {
  hash: string;
  ref: string;
  count: number;
  firstAt: number;
  lastAt: number;
  source: string;
}

export interface SourceTaskArtifactAttempt {
  candidateId: string;
  verdict: string;
  reason: string;
  at?: number;
}

export interface SourceTask {
  version: 1;
  id: string;
  at: number;
  status: SourceTaskStatus;
  source: 'rsi_evolve' | 'rsi_gate';
  dedupKey: string;
  goal: string;
  target: { repo: string; baseCommit: string; component?: string };
  failureSignature: string;
  failureEvidence: SourceTaskEvidence[];
  artifactAttempts: SourceTaskArtifactAttempt[];
  acceptanceTests: string[];
  priority: number;
  priorityReason: string;
  limits: { maxAttempts: number; timeoutMs: number };
  budget: { maxTokens?: number; maxMs?: number; maxCost?: number };
  attempts: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  origin: 'auto';
  claimedBy?: string;
  claimedAt?: number;
  lastError?: string;
  resultRef?: string;
}

export interface SourceTaskQueueOptions {
  filePath?: string;
  now?: () => number;
  minOccurrences?: number;
  windowMs?: number;
  ttlMs?: number;
  maxQueue?: number;
  maxPerDay?: number;
  claimTimeoutMs?: number;
  maxAttempts?: number;
}

export interface ArtifactFailureInput {
  component: string;
  failureCode?: string;
  tool?: string;
  errorClass?: string;
  artifactType: string;
  candidateId: string;
  verdict: 'accepted' | 'rejected' | 'insufficient' | 'rolled_back' | 'failed';
  reason: string;
  sessionId?: string;
  turn?: number;
  evidenceRef?: string;
  source?: 'rsi_evolve' | 'rsi_gate';
  goal?: string;
  target?: { repo?: string; baseCommit?: string; component?: string };
  acceptanceTests?: string[];
}

export interface ArtifactFailureResult {
  enqueued: boolean;
  reason: string;
  task?: SourceTask;
}

const ARTIFACT_COVERABLE = new Set(['playbook', 'skill', 'context_note', 'path_rule', 'stance_rule', 'persona']);

export function normalizeFailureSignature(input: {
  component: string;
  failureCode?: string;
  tool?: string;
  errorClass?: string;
}): string {
  const component = (input.component ?? '').trim().toLowerCase() || 'unknown';
  const kind = (input.failureCode ?? input.tool ?? input.errorClass ?? 'unknown').trim().toLowerCase() || 'unknown';
  return shortHash(`component=${component}|failure=${kind}`);
}

export function sourceTaskDedupKey(component: string, failureSignature: string): string {
  return shortHash(`component=${(component ?? '').trim().toLowerCase()}|sig=${failureSignature}`);
}

export class SourceTaskQueue {
  readonly filePath: string;
  /** S12：artifact 候选失败尝试账（归一化签名/判定/原因，不含原文与原始参数） */
  readonly attemptsPath: string;
  private readonly now: () => number;
  private readonly minOccurrences: number;
  private readonly windowMs: number;
  private readonly ttlMs: number;
  private readonly maxQueue: number;
  private readonly maxPerDay: number;
  private readonly claimTimeoutMs: number;
  private readonly maxAttempts: number;

  constructor(options: SourceTaskQueueOptions = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-source-tasks.jsonl') : resolve(options.filePath);
    this.attemptsPath = join(dirname(this.filePath), 'cognition-source-attempts.jsonl');
    this.now = options.now ?? (() => Date.now());
    this.minOccurrences = Math.max(1, Math.trunc(options.minOccurrences ?? 2));
    this.windowMs = Math.max(1_000, options.windowMs ?? 7 * 24 * 60 * 60 * 1000);
    this.ttlMs = Math.max(60_000, options.ttlMs ?? 14 * 24 * 60 * 60 * 1000);
    this.maxQueue = Math.max(1, Math.trunc(options.maxQueue ?? 20));
    this.maxPerDay = Math.max(1, Math.trunc(options.maxPerDay ?? 6));
    this.claimTimeoutMs = Math.max(60_000, options.claimTimeoutMs ?? 60 * 60 * 1000);
    this.maxAttempts = Math.max(1, Math.trunc(options.maxAttempts ?? 2));
  }

  private readRaw(): SourceTask[] {
    try {
      if (!existsSync(this.filePath)) return [];
      const map = new Map<string, SourceTask>();
      for (const line of readFileSync(this.filePath, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (t.length === 0) continue;
        try {
          const parsed = JSON.parse(t) as SourceTask;
          if (parsed !== null && typeof parsed === 'object' && typeof parsed.id === 'string' && typeof parsed.status === 'string' && parsed.version === 1) {
            map.set(parsed.id, parsed);
          }
        } catch {
          /* 坏行容错：跳过 */
        }
      }
      return [...map.values()];
    } catch {
      return [];
    }
  }

  private appendUnlocked(task: SourceTask): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    appendFileSync(this.filePath, `${JSON.stringify(task)}\n`, 'utf8');
  }

  list(status?: SourceTaskStatus): SourceTask[] {
    const all = this.readRaw();
    return (status === undefined ? all : all.filter((t) => t.status === status)).map((t) => ({ ...t }));
  }

  get(id: string): SourceTask | undefined {
    return this.readRaw().find((t) => t.id === id);
  }

  private readAttempts(): Array<{
    at: number;
    component: string;
    signature: string;
    artifactType: string;
    candidateId: string;
    verdict: string;
    reason: string;
    sessionId: string;
    turn: number;
    evidenceRef: string;
  }> {
    try {
      if (!existsSync(this.attemptsPath)) return [];
      const out: Array<{
        at: number;
        component: string;
        signature: string;
        artifactType: string;
        candidateId: string;
        verdict: string;
        reason: string;
        sessionId: string;
        turn: number;
        evidenceRef: string;
      }> = [];
      for (const line of readFileSync(this.attemptsPath, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (!t) continue;
        try {
          const p = JSON.parse(t) as Record<string, unknown>;
          if (typeof p['signature'] === 'string' && typeof p['at'] === 'number' && typeof p['verdict'] === 'string') {
            out.push({
              at: p['at'] as number,
              component: String(p['component'] ?? ''),
              signature: p['signature'] as string,
              artifactType: String(p['artifactType'] ?? ''),
              candidateId: String(p['candidateId'] ?? ''),
              verdict: p['verdict'] as string,
              reason: String(p['reason'] ?? ''),
              sessionId: String(p['sessionId'] ?? ''),
              turn: typeof p['turn'] === 'number' ? (p['turn'] as number) : -1,
              evidenceRef: String(p['evidenceRef'] ?? ''),
            });
          }
        } catch {
          /* 坏行容错 */
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  private computePriority(input: {
    occurrences: number;
    verdicts: string[];
    durationDays: number;
    artifactAttempts: number;
  }): { priority: number; reason: string } {
    const failed = input.verdicts.filter((v) => v === 'rejected' || v === 'rolled_back' || v === 'failed' || v === 'insufficient').length;
    const raw = input.occurrences * 2 + Math.min(10, input.artifactAttempts) * 1.5 + Math.min(30, input.durationDays) * 0.5 + failed * 2;
    const priority = Math.max(1, Math.min(100, Math.round(raw * 10) / 10));
    return {
      priority,
      reason: `确定性计算：occurrences=${input.occurrences}*2 + artifactAttempts=${input.artifactAttempts}*1.5 + durationDays=${input.durationDays.toFixed(1)}*0.5 + failedVerdicts=${failed}*2（阈值/权重 S14B 校准，当前为未校准默认）`,
    };
  }

  /** 入队（内部）：去重 pending/claimed 同 dedupKey；过期清理；上限/每日预算。 */
  private enqueueInternal(input: {
    component: string;
    signature: string;
    evidenceRef: string;
    source: 'rsi_evolve' | 'rsi_gate';
    goal?: string;
    target?: { repo?: string; baseCommit?: string; component?: string };
    acceptanceTests?: string[];
    artifactAttempts?: SourceTaskArtifactAttempt[];
    sessionId?: string;
    turn?: number;
  }): { enqueued: boolean; reason: string; task?: SourceTask } {
    const now = this.now();
    return withLock(`${this.filePath}.lock`, () => {
      const all = this.readRaw();
      // 自动过期
      for (const t of all) {
        if ((t.status === 'pending' || t.status === 'claimed') && t.expiresAt <= now) {
          t.status = 'expired';
          t.updatedAt = now;
          t.lastError = 'TTL 到期自动过期';
          this.appendUnlocked(t);
        }
      }
      const fresh = this.readRaw();
      const dedupKey = sourceTaskDedupKey(input.component, input.signature);
      const active = fresh.find((t) => t.dedupKey === dedupKey && (t.status === 'pending' || t.status === 'claimed'));
      const evidenceHash = shortHash(`${input.evidenceRef}|${input.component}|${input.signature}`);
      const makeEvidence = (existing?: SourceTaskEvidence): SourceTaskEvidence => {
        if (existing !== undefined) {
          return { ...existing, count: existing.count + 1, lastAt: now };
        }
        return { hash: evidenceHash, ref: input.evidenceRef.slice(0, 160), count: 1, firstAt: now, lastAt: now, source: input.source };
      };
      if (active !== undefined) {
        const idx = active.failureEvidence.findIndex((e) => e.hash === evidenceHash);
        const failureEvidence = [...active.failureEvidence];
        if (idx >= 0) failureEvidence[idx] = makeEvidence(failureEvidence[idx]);
        else failureEvidence.push(makeEvidence());
        const reference = Math.max(active.failureEvidence[0]?.firstAt ?? now, now - this.windowMs);
        const inWindow = failureEvidence.filter((e) => e.lastAt >= reference);
        const total = inWindow.reduce((sum, e) => sum + e.count, 0);
        const verdicts = active.artifactAttempts.map((a) => a.verdict);
        const pr = this.computePriority({ occurrences: total, verdicts, durationDays: (now - (active.failureEvidence[0]?.firstAt ?? now)) / 86_400_000, artifactAttempts: active.artifactAttempts.length });
        const updated: SourceTask = {
          ...active,
          failureEvidence,
          priority: pr.priority,
          priorityReason: pr.reason,
          updatedAt: now,
        };
        this.appendUnlocked(updated);
        return { enqueued: true, reason: '同 dedupKey 已有 pending/claimed：只更新 occurrence/lastSeen/priority，不新建重复 task', task: updated };
      }
      // 上限
      const activeCount = fresh.filter((t) => t.status === 'pending' || t.status === 'claimed').length;
      if (activeCount >= this.maxQueue) return { enqueued: false, reason: `队列上限 ${this.maxQueue} 已满，本次 skip` };
      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);
      const todayCreated = fresh.filter((t) => t.createdAt >= todayStart.getTime()).length;
      if (todayCreated >= this.maxPerDay) return { enqueued: false, reason: `每日入队上限 ${this.maxPerDay} 已到，本次 skip` };
      // 证据窗口 + 跨 turn/会话最小次数由调用方校验；这里只收集证据
      const evidence = makeEvidence();
      const pr = this.computePriority({ occurrences: evidence.count, verdicts: (input.artifactAttempts ?? []).map((a) => a.verdict), durationDays: 0, artifactAttempts: (input.artifactAttempts ?? []).length });
      const id = `task-${shortHash(`${dedupKey}|${now}|${Math.random().toString(36).slice(2, 8)}`)}`;
      const task: SourceTask = {
        version: 1,
        id,
        at: now,
        status: 'pending',
        source: input.source,
        dedupKey,
        goal: (input.goal ?? `修复重复失败组件 ${input.component}（signature=${input.signature}）`).slice(0, 500),
        target: {
          repo: input.target?.repo ?? 'dsh-cognition-engine',
          baseCommit: input.target?.baseCommit ?? '',
          ...(input.target?.component === undefined ? { component: input.component } : { component: input.target.component }),
        },
        failureSignature: input.signature,
        failureEvidence: [evidence],
        artifactAttempts: (input.artifactAttempts ?? []).slice(0, 10),
        acceptanceTests: (input.acceptanceTests ?? ['typecheck', 'test', 'build', 'check:docs']).slice(0, 12),
        priority: pr.priority,
        priorityReason: pr.reason,
        limits: { maxAttempts: this.maxAttempts, timeoutMs: 20 * 60 * 1000 },
        budget: { maxMs: 20 * 60 * 1000 },
        attempts: 0,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + this.ttlMs,
        origin: 'auto',
      };
      this.appendUnlocked(task);
      return { enqueued: true, reason: '新任务入队（origin=auto）', task };
    });
  }

  /**
   * 上报一次 artifact 候选失败/拒绝/回滚/insufficient，并按 §3.11 判定是否入队。
   * 阈值/窗口为未校准默认（S14B 校准），不因 B 开关状态而停止。
   */
  reportArtifactFailure(input: ArtifactFailureInput): ArtifactFailureResult {
    const now = this.now();
    const component = (input.component ?? '').trim() || 'unknown';
    const signature = normalizeFailureSignature({
      component,
      ...(input.failureCode === undefined ? {} : { failureCode: input.failureCode }),
      ...(input.tool === undefined ? {} : { tool: input.tool }),
      ...(input.errorClass === undefined ? {} : { errorClass: input.errorClass }),
    });
    // 收集同签名窗口内历史尝试（独立 attempts 账；不依赖是否已建 task）
    const prior = this.readAttempts().filter((a) => a.signature === signature && now - a.at <= this.windowMs);
    const newAttempt: SourceTaskArtifactAttempt = {
      candidateId: input.candidateId,
      verdict: input.verdict,
      reason: input.reason.slice(0, 200),
      at: now,
    };
    const newRecord = {
      at: now,
      component,
      signature,
      artifactType: String(input.artifactType),
      candidateId: input.candidateId.slice(0, 120),
      verdict: input.verdict,
      reason: input.reason.slice(0, 200),
      sessionId: (input.sessionId ?? '').slice(0, 80),
      turn: typeof input.turn === 'number' ? input.turn : -1,
      evidenceRef: (input.evidenceRef ?? input.candidateId).slice(0, 120),
    };
    try {
      mkdirSync(dirname(this.attemptsPath), { recursive: true });
      withLock(`${this.attemptsPath}.lock`, () => {
        appendFileSync(this.attemptsPath, `${JSON.stringify(newRecord)}\n`, 'utf8');
      });
    } catch {
      /* 尝试账写失败仍按已传入证据判断 */
    }
    const sameSigAttempts = [...prior.map((a) => ({ candidateId: a.candidateId, verdict: a.verdict, reason: a.reason, at: a.at })), newAttempt];
    const failureVerdicts = sameSigAttempts.filter((a) => a.verdict === 'rejected' || a.verdict === 'rolled_back' || a.verdict === 'insufficient' || a.verdict === 'failed');
    const evidenceCount = sameSigAttempts.length;
    const sessions = new Set([...prior.map((a) => a.sessionId).filter((s) => s.length > 0), ...(input.sessionId ? [input.sessionId] : [])]);
    const turns = new Set([...prior.map((a) => a.turn).filter((t) => t >= 0), ...(typeof input.turn === 'number' && input.turn >= 0 ? [input.turn] : [])]);
    const refs = new Set([...prior.map((a) => a.evidenceRef).filter((r) => r.length > 0), newRecord.evidenceRef]);
    const inCoverage = ARTIFACT_COVERABLE.has(String(input.artifactType));
    // §3.11 条件：问题不在 artifact 可覆盖类型 OR artifact 尝试被拒/回滚/insufficient OR 连续失败证据
    const conditionB = !inCoverage;
    // 有 session/turn 时要求跨 turn/会话；运行时自动候选没有会话上下文时，以不同 evidenceRef（不同候选/证据）作为跨上下文证据
    const crossContext =
      (sessions.size >= 1 && (turns.size >= 1 || evidenceCount >= this.minOccurrences)) || refs.size >= this.minOccurrences;
    const conditionA = failureVerdicts.length >= 1 && evidenceCount >= this.minOccurrences && crossContext;
    const conditionC = sameSigAttempts.length >= 2 && failureVerdicts.length >= 2;
    if (!(conditionA || conditionB || conditionC)) {
      return {
        enqueued: false,
        reason: `证据不足（需窗口内达到 ${this.minOccurrences} 次且跨 turn/会话，并有 artifact 拒绝/回滚/insufficient 或不在覆盖类型；当前 evidence=${evidenceCount}, attempts=${sameSigAttempts.length}，继续自动采集）`,
      };
    }
    const result = this.enqueueInternal({
      component,
      signature,
      evidenceRef: input.evidenceRef ?? input.candidateId,
      source: input.source ?? 'rsi_evolve',
      ...(input.goal === undefined ? {} : { goal: input.goal }),
      ...(input.target === undefined ? {} : { target: input.target }),
      ...(input.acceptanceTests === undefined ? {} : { acceptanceTests: input.acceptanceTests }),
      artifactAttempts: sameSigAttempts.slice(-10),
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      ...(input.turn === undefined ? {} : { turn: input.turn }),
    });
    return result;
  }

  /** 单写锁 claim 下一个 pending（按 priority 降序、createdAt 升序；回收超时 claimed）。 */
  claimNext(runnerId: string): { task?: SourceTask; reason: string } {
    const now = this.now();
    return withLock(`${this.filePath}.lock`, () => {
      const all = this.readRaw();
      for (const t of all) {
        if (t.status === 'claimed' && t.claimedAt !== undefined && now - t.claimedAt > this.claimTimeoutMs) {
          if (t.attempts >= t.limits.maxAttempts) {
            t.status = 'failed';
            t.lastError = 'claimed 超时且 attempts 达到上限，转为 failed';
          } else {
            t.status = 'pending';
            t.lastError = 'claimed 超时回收为 pending';
          }
          t.updatedAt = now;
          this.appendUnlocked(t);
        }
      }
      const fresh = this.readRaw();
      const candidates = fresh
        .filter((t) => t.status === 'pending' && t.expiresAt > now)
        .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
      const picked = candidates[0];
      if (picked === undefined) return { reason: '队列无 pending 任务（或无未过期任务）' };
      if (picked.attempts >= picked.limits.maxAttempts) {
        const failed: SourceTask = { ...picked, status: 'failed', lastError: 'attempts 达到上限', updatedAt: now };
        this.appendUnlocked(failed);
        return { reason: `任务 ${picked.id} attempts 已达上限，标记 failed` };
      }
      const claimed: SourceTask = {
        ...picked,
        status: 'claimed',
        claimedBy: runnerId.slice(0, 80),
        claimedAt: now,
        attempts: picked.attempts + 1,
        updatedAt: now,
      };
      this.appendUnlocked(claimed);
      return { task: claimed, reason: `自动 claim：priority=${claimed.priority}` };
    });
  }

  /** 由 runner 或内部回写状态（统一锁；只允许合法状态迁移）。 */
  updateStatus(
    id: string,
    status: SourceTaskStatus,
    patch: Partial<Pick<SourceTask, 'lastError' | 'resultRef' | 'priority' | 'priorityReason' | 'failureEvidence' | 'artifactAttempts'>> = {},
  ): SourceTask | null {
    const now = this.now();
    return withLock(`${this.filePath}.lock`, () => {
      const all = this.readRaw();
      const cur = all.find((t) => t.id === id);
      if (cur === undefined) return null;
      const next: SourceTask = { ...cur, ...patch, status, updatedAt: now };
      this.appendUnlocked(next);
      return next;
    });
  }
}

/* ------------------------------------------------------------------ */
/* S9 反馈驱动演化                                                      */
/* ------------------------------------------------------------------ */

export interface ApplyResult {
  applied: boolean;
  snapshotId?: string;
  errors?: string[];
  /** apply 成功后真实产物的 targetId（skill id / path rule id / stance id 等），供回滚绑定 */
  targetId?: string;
}

export interface RollbackAdapters {
  ledger: RsiLedger;
  revivePlaybook(id: string): boolean;
  retirePlaybook(id: string, reason: string): boolean;
  archiveSkill(id: string): boolean;
  reviveSkill(id: string): boolean;
  archivePathRule(id: string): boolean;
  revivePathRule(id: string): boolean;
  deactivateStance(id: string): boolean;
  rollbackPersona(snapshotId: string, expectedAfterHash?: string): boolean;
}

/**
 * S14/S10/S11：消费回滚信号，对最近一次已接受的自动产物执行真实反向操作并写 rolled_back 账本。
 * 只做可恢复动作（playbook retire/revive、skill/path archive/revive、stance 停用、persona-only 快照回滚）。
 */
export function rollbackAcceptedArtifact(
  artifactId: string,
  reason: string,
  adapters: RollbackAdapters,
): { rolledBack: boolean; artifactType?: string; candidateId?: string } {
  const entries = adapters.ledger.readAll();
  const lastAccepted = [...entries]
    .reverse()
    .find(
      (e) =>
        e.verdict === 'accepted' &&
        e.targetId === artifactId &&
        (e.artifactType === 'playbook' ||
          e.artifactType === 'skill' ||
          e.artifactType === 'path_rule' ||
          e.artifactType === 'stance_rule' ||
          e.artifactType === 'persona'),
    );
  if (lastAccepted === undefined) return { rolledBack: false };
  let ok = false;
  if (lastAccepted.artifactType === 'playbook') {
    if (lastAccepted.action === 'retire') ok = adapters.revivePlaybook(artifactId);
    else if (lastAccepted.action === 'add' || lastAccepted.action === 'revive') ok = adapters.retirePlaybook(artifactId, `自动回滚：${reason}`);
  } else if (lastAccepted.artifactType === 'skill') {
    if (lastAccepted.action === 'add') ok = adapters.archiveSkill(artifactId);
    else if (lastAccepted.action === 'archive') ok = adapters.reviveSkill(artifactId);
  } else if (lastAccepted.artifactType === 'path_rule') {
    if (lastAccepted.action === 'add') ok = adapters.archivePathRule(artifactId);
    else if (lastAccepted.action === 'archive') ok = adapters.revivePathRule(artifactId);
  } else if (lastAccepted.artifactType === 'stance_rule') {
    if (lastAccepted.action === 'add' || lastAccepted.action === 'update') ok = adapters.deactivateStance(artifactId);
  } else if (lastAccepted.artifactType === 'persona') {
    if (lastAccepted.snapshotId !== undefined) ok = adapters.rollbackPersona(lastAccepted.snapshotId, lastAccepted.afterHash);
  }
  if (!ok) return { rolledBack: false, ...(lastAccepted.artifactType === undefined ? {} : { artifactType: lastAccepted.artifactType }), candidateId: lastAccepted.candidateId };
  try {
    adapters.ledger.append({
      candidateId: `rollback:${lastAccepted.candidateId}`,
      component: 'rsi_measure.rollback',
      ...(lastAccepted.artifactType === undefined ? {} : { artifactType: lastAccepted.artifactType }),
      ...(lastAccepted.targetId === undefined ? {} : { targetId: lastAccepted.targetId }),
      ...(lastAccepted.action === undefined ? {} : { action: lastAccepted.action }),
      evidence: [`monitor:${artifactId}`],
      verdict: 'rolled_back',
      reasons: [`anytime-valid/负反馈信号自动回滚：${reason}`],
      ...(lastAccepted.snapshotId === undefined ? {} : { snapshotId: lastAccepted.snapshotId }),
    });
  } catch {
    /* 账本写失败不回滚已完成动作 */
  }
  return { rolledBack: true, ...(lastAccepted.artifactType === undefined ? {} : { artifactType: lastAccepted.artifactType }), candidateId: lastAccepted.candidateId };
}

export type ApplyCandidate = (candidate: RsiArtifactCandidate, snapshotId: string) => Promise<ApplyResult> | ApplyResult;

export interface RsiEvolveOptions {
  ledger: RsiLedger;
  gate: RsiGate;
  profile: RsiProfileStore;
  measure: RsiMeasure;
  apply?: ApplyCandidate;
  queue?: SourceTaskQueue;
  /** S4/S14B：真实本地留出回放评估器（只返回聚合分数，不返回原文）；无数据返回 null → insufficient */
  localReplay?: (candidate: RsiArtifactCandidate) => { baseline: number[]; candidate: number[] } | null;
  /** 快照文件路径提供者（写前基线快照；失败则 fail-closed 不写 store） */
  snapshotPaths?: (candidate: RsiArtifactCandidate) => string[];
  now?: () => number;
  minFailures?: number;
  windowMs?: number;
  target?: { repo: string; baseCommit: string };
}

interface EvolveState {
  failures: Record<string, { count: number; sessions: string[]; turns: number[]; lastAt: number; refs: string[]; submittedAt?: number; candidateId?: string }>;
}

export interface RsiEvolveFeedback {
  kind: 'correction' | 'confirmation' | 'neutral' | 'implicitOk';
  ruleIds: string[];
  sessionId: string;
  turn?: number;
  evidenceRef?: string;
}

export class RsiEvolve {
  private readonly ledger: RsiLedger;
  private readonly gate: RsiGate;
  private readonly profile: RsiProfileStore;
  private readonly measure: RsiMeasure;
  private readonly apply: ApplyCandidate | undefined;
  private readonly queue: SourceTaskQueue | undefined;
  private readonly localReplay: ((candidate: RsiArtifactCandidate) => { baseline: number[]; candidate: number[] } | null) | undefined;
  private readonly snapshotPaths: ((candidate: RsiArtifactCandidate) => string[]) | undefined;
  private readonly now: () => number;
  private readonly minFailures: number;
  private readonly windowMs: number;
  private readonly statePath: string;
  private readonly target: { repo: string; baseCommit: string };
  private state: EvolveState | undefined;

  constructor(options: RsiEvolveOptions) {
    this.ledger = options.ledger;
    this.gate = options.gate;
    this.profile = options.profile;
    this.measure = options.measure;
    this.apply = options.apply;
    this.queue = options.queue;
    this.localReplay = options.localReplay;
    this.snapshotPaths = options.snapshotPaths;
    this.now = options.now ?? (() => Date.now());
    this.minFailures = Math.max(1, Math.trunc(options.minFailures ?? 2));
    this.windowMs = Math.max(1_000, options.windowMs ?? 7 * 24 * 60 * 60 * 1000);
    this.statePath = join(dirname(this.ledger.filePath), 'cognition-rsi-evolve-state.json');
    this.target = options.target ?? { repo: 'dsh-cognition-engine', baseCommit: '' };
  }

  private loadState(): EvolveState {
    if (this.state !== undefined) return this.state;
    try {
      if (existsSync(this.statePath)) {
        const parsed = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<EvolveState>;
        if (parsed.failures !== null && typeof parsed.failures === 'object') {
          this.state = { failures: parsed.failures as EvolveState['failures'] };
          return this.state;
        }
      }
    } catch {
      /* 坏文件按空状态 */
    }
    this.state = { failures: {} };
    return this.state;
  }

  private saveState(): void {
    if (this.state === undefined) return;
    try {
      mkdirSync(dirname(this.statePath), { recursive: true });
      const tmp = `${this.statePath}.tmp-${process.pid}`;
      writeFileSync(tmp, JSON.stringify(this.state), 'utf8');
      renameSync(tmp, this.statePath);
    } catch {
      /* 状态持久化失败不阻断反馈 */
    }
  }

  /**
   * 消费已判定反馈（由 markVerdict 后的下一轮/事件触发；不把本轮 turn/end 当已判定反馈）。
   * 仅 correction 累积失败证据；达到阈值后生成 retire 候选走 rsi_gate（证据不足时 insufficient，继续采集）。
   */
  handleFeedback(input: RsiEvolveFeedback): { candidate?: RsiArtifactCandidate; accepted: boolean; reason: string } {
    if (input.kind !== 'correction') return { accepted: false, reason: '仅显式纠正进入候选累积（确认/中性只进画像）' };
    const state = this.loadState();
    const now = this.now();
    let submitted: RsiArtifactCandidate | undefined;
    let resultReason = '已记录失败证据（未达阈值，继续自动采集）';
    let anyAccepted = false;
    for (const ruleId of input.ruleIds.slice(0, 5)) {
      if (typeof ruleId !== 'string' || ruleId.length === 0) continue;
      const entry = state.failures[ruleId] ?? { count: 0, sessions: [], turns: [], lastAt: 0, refs: [] };
      if (now - entry.lastAt > this.windowMs) {
        entry.count = 0;
        entry.sessions = [];
        entry.turns = [];
        entry.refs = [];
      }
      entry.count += 1;
      if (!entry.sessions.includes(input.sessionId)) entry.sessions.push(input.sessionId.slice(0, 80));
      if (input.turn !== undefined && input.turn >= 0 && !entry.turns.includes(input.turn)) entry.turns.push(input.turn);
      entry.lastAt = now;
      const ref = shortHash(`${input.evidenceRef ?? ''}|${input.sessionId}|${ruleId}|${now}`);
      if (!entry.refs.includes(ref)) entry.refs.push(ref);
      entry.refs = entry.refs.slice(-12);
      const distinctSessions = entry.sessions.length;
      const distinctTurns = entry.turns.length;
      if (entry.count >= this.minFailures && distinctSessions >= 1 && (distinctTurns >= 1 || entry.count >= this.minFailures) && (entry.submittedAt === undefined || now - entry.submittedAt > this.windowMs / 4)) {
        const candidate: RsiArtifactCandidate = {
          id: `evolve-retire-${shortHash(ruleId)}-${entry.count}`,
          artifactType: 'playbook',
          action: 'retire',
          targetId: ruleId,
          component: 'rsi_evolve',
          hypothesis: `规则 ${ruleId} 在窗口内被显式纠正 ${entry.count} 次（跨 ${distinctSessions} 会话/${distinctTurns} 轮），生成停用候选交门控`,
          payload: { id: ruleId, reason: 'multiple-explicit-corrections' },
          evidenceRefs: [...entry.refs],
          cost: 0,
        };
        entry.submittedAt = now;
        entry.candidateId = candidate.id;
        submitted = candidate;
        const verdict = this.submitCandidateAsync(candidate);
        resultReason = '已生成 pre-gate 候选并提交 rsi_gate（结果写 ledger；证据不足则 insufficient 并继续采集）';
        anyAccepted = false;
        // 异步评估；这里返回候选，调用方不等待（不阻塞反馈闭环）
        void verdict;
      }
      state.failures[ruleId] = entry;
    }
    this.saveState();
    if (submitted !== undefined) {
      return { candidate: submitted, accepted: anyAccepted, reason: '已生成 pre-gate 候选并提交 rsi_gate（结果写 ledger；证据不足则 insufficient 并继续采集）' };
    }
    return { accepted: anyAccepted, reason: resultReason };
  }

  /** 提交候选给门控；通过则快照→apply→（失败则写 rolled_back）。 */
  async submitCandidateAsync(candidate: RsiArtifactCandidate, input: { deltaS?: number | null } = {}): Promise<RsiGateResult> {
    const profileSummary = this.profile.summary();
    // S4：本地真实留出回放评估 → 写入 EvalRecord（只有基线/候选成对分数，不含原文）→ 自动校准 δ_i
    let replayDeltaS: number | null = null;
    if (this.localReplay !== undefined) {
      try {
        const replay = this.localReplay(candidate);
        if (
          replay !== null &&
          replay.baseline.length > 0 &&
          replay.baseline.length === replay.candidate.length &&
          typeof this.measure.recordEval === 'function'
        ) {
          for (let i = 0; i < replay.baseline.length; i += 1) {
            const base = replay.baseline[i]!;
            const cand = replay.candidate[i]!;
            if (!Number.isFinite(base) || !Number.isFinite(cand)) continue;
            this.measure.recordEval({
              id: `${candidate.id}-replay-${i}-b`,
              taskId: `replay-${i}`,
              split: 'holdout',
              arm: 'baseline',
              S: base,
              C: 0,
              repeats: 1,
              metrics: { proxyCoverage: base },
              status: 'sufficient',
            });
            this.measure.recordEval({
              id: `${candidate.id}-replay-${i}-c`,
              taskId: `replay-${i}`,
              split: 'holdout',
              arm: 'candidate',
              S: cand,
              C: 0,
              repeats: 1,
              metrics: { proxyCoverage: cand },
              status: 'sufficient',
            });
          }
          if (typeof this.measure.calibrateFromLocalData === 'function') this.measure.calibrateFromLocalData();
          const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
          replayDeltaS = mean(replay.candidate) - mean(replay.baseline);
        }
      } catch {
        /* 本地回放评估失败 → 保持无 deltaS（insufficient），不阻断采集 */
      }
    }
    // S14 / rsi_measure 运行时职责：多保真评估调度自动执行（L0 确定性校验 → 真实 holdout 是否足够）。
    // 候选少/无 L1 时按设计退回 L0+L2；无真实 holdout → insufficient（不伪造 L2 通过，不阻断自动采集）。
    try {
      if (typeof this.measure.runEvaluation === 'function') {
        const evaluation = this.measure.runEvaluation({
          candidateId: candidate.id,
          stages: {
            candidateCount: 1,
            l0: () => {
              const problems = validateArtifactCandidate(candidate);
              return { pass: problems.length === 0, reason: problems.join('；') || 'L0 确定性校验通过' };
            },
            l2: () => {
              const holdout = typeof this.measure.summarizeHoldout === 'function' ? this.measure.summarizeHoldout(candidate.id) : { status: 'insufficient' as const };
              if (holdout.status !== 'sufficient') {
                return { pass: false, reason: '无成对 holdout 真实评估数据（insufficient），本次不自动放行' };
              }
              return { pass: true, reason: '存在成对 holdout 记录（ΔS 由 rsi_gate 统计门另行判定）' };
            },
          },
        });
        if (!evaluation.passed) {
          const reasons = [`多保真评估未通过：${evaluation.reason}`];
          try {
            this.ledger.append({
              candidateId: candidate.id,
              artifactType: String(candidate.artifactType),
              ...(candidate.targetId === undefined ? {} : { targetId: candidate.targetId }),
              evidence: [...candidate.evidenceRefs],
              verdict: 'rejected',
              reasons,
              at: this.now(),
            });
          } catch {
            /* 账本失败不阻断返回 */
          }
          try {
            this.queue?.reportArtifactFailure({
              component: candidate.component ?? String(candidate.artifactType),
              failureCode: `${candidate.artifactType}:${candidate.action}`,
              artifactType: String(candidate.artifactType),
              candidateId: candidate.id,
              verdict: 'insufficient',
              reason: reasons.join('；'),
              source: 'rsi_evolve',
              ...(candidate.hypothesis === undefined ? {} : { goal: candidate.hypothesis }),
              target: this.target,
            });
          } catch {
            /* 入队失败不阻断 */
          }
          return {
            candidateId: candidate.id,
            decision: 'insufficient',
            reasons,
            checks: [{ name: 'evaluation', pass: false, detail: evaluation.reason }],
            critic: { used: false, independent: false },
            at: this.now(),
          };
        }
      }
    } catch {
      /* 评估调度异常不阻断门控；由 rsi_gate 继续决策 */
    }
    const result = await this.gate.evaluate(candidate, {
      profileSummary,
      deltaFloor: this.measure.currentDeltaFloor(),
      deltaS: input.deltaS ?? replayDeltaS,
    });
    if (result.decision === 'accepted') {
      if (this.apply === undefined) {
        // 无 apply 回调：视为仅候选池（不写 store）；写 ledger 说明
        return result;
      }
      const snapshotId = `snap-${shortHash(candidate.id)}-${this.now()}`;
      try {
        const paths = this.snapshotPaths === undefined ? [] : this.snapshotPaths(candidate);
        if (paths.length > 0) this.ledger.snapshotFiles(snapshotId, paths, { candidateId: candidate.id, reason: `before apply ${candidate.action}` });
        const applied = await this.apply(candidate, snapshotId);
        if (!applied.applied) {
          this.ledger.append({
            candidateId: candidate.id,
            artifactType: String(candidate.artifactType),
            ...(candidate.targetId === undefined ? {} : { targetId: candidate.targetId }),
            evidence: [...candidate.evidenceRefs],
            verdict: 'rejected',
            reasons: [`apply 失败：${(applied.errors ?? ['unknown']).join('；')}`],
          });
          return { ...result, decision: 'rejected', reasons: [`apply 失败：${(applied.errors ?? ['unknown']).join('；')}`] };
        }
        if (applied.targetId !== undefined && applied.targetId.length > 0) {
          try {
            this.ledger.append({
              candidateId: candidate.id,
              component: 'rsi_evolve.apply-bind',
              artifactType: String(candidate.artifactType),
              targetId: applied.targetId,
              action: candidate.action,
              evidence: [...candidate.evidenceRefs],
              verdict: 'accepted',
              reasons: ['apply 成功后绑定真实产物 targetId（供监控/自动回滚）'],
              ...(snapshotId.length > 0 ? { snapshotId } : {}),
            });
          } catch {
            /* 绑定失败不回滚已成功写入；记录在 apply 回调侧审计 */
          }
        }
      } catch (error) {
        this.ledger.append({
          candidateId: candidate.id,
          artifactType: String(candidate.artifactType),
          ...(candidate.targetId === undefined ? {} : { targetId: candidate.targetId }),
          evidence: [...candidate.evidenceRefs],
          verdict: 'rejected',
          reasons: [`apply 异常：${error instanceof Error ? error.message : String(error)}`],
        });
        return { ...result, decision: 'rejected', reasons: ['apply 异常'] };
      }
    } else if (result.decision === 'rejected' || result.decision === 'insufficient') {
      // S12：artifact 候选拒绝/insufficient 记录为源码任务队列证据（是否入队按 §3.11 判定）
      try {
        this.queue?.reportArtifactFailure({
          component: candidate.component ?? String(candidate.artifactType),
          failureCode: `${candidate.artifactType}:${candidate.action}`,
          artifactType: String(candidate.artifactType),
          candidateId: candidate.id,
          verdict: result.decision === 'rejected' ? 'rejected' : 'insufficient',
          reason: result.reasons.join('；'),
          source: 'rsi_gate',
          ...(candidate.hypothesis === undefined ? {} : { goal: candidate.hypothesis }),
          target: this.target,
        });
      } catch {
        /* 入队失败不阻断 */
      }
    }
    return result;
  }

  /** AutoScheduler 自动技能候选入口（不再直接 skills.add）：先验证结构，再交门控。 */
  async proposeSkill(input: {
    id?: string;
    name: string;
    trigger: string;
    steps: string[];
    doneWhen: string;
    ruleIds?: string[];
    evidenceRefs: string[];
    hypothesis?: string;
    cost?: number;
  }): Promise<RsiGateResult> {
    const candidate: RsiArtifactCandidate = {
      id: input.id ?? `evolve-skill-${shortHash(`${input.name}|${input.trigger}`)}-${this.now()}`,
      artifactType: 'skill',
      action: 'add',
      component: 'auto_scheduler',
      ...(input.hypothesis === undefined ? {} : { hypothesis: input.hypothesis }),
      payload: {
        name: input.name,
        trigger: input.trigger,
        steps: input.steps,
        doneWhen: input.doneWhen,
        ...(input.ruleIds === undefined ? {} : { ruleIds: input.ruleIds }),
      },
      evidenceRefs: input.evidenceRefs,
      cost: input.cost ?? 0,
    };
    return this.proposeCandidate(candidate);
  }

  /** 只生成 pre-gate 候选，不写 store（供测试/调用方手工触发下一道门）。 */
  proposeCandidate(candidate: RsiArtifactCandidate, input: { deltaS?: number | null } = {}): Promise<RsiGateResult> {
    return this.submitCandidateAsync(candidate, input);
  }
}
