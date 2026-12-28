/**
 * src/views.ts — 页面用的只读视图
 *
 * 从插件入口里拆出来的纯展示逻辑：给定当前状态，算出给页面看的 JSON。
 * 不持有状态、不改任何东西，方便单独测。
 */

import { isCurrent } from './memory.ts';
import type { TemporalMemoryStore } from './memory.ts';
import type { LongHorizonTaskManager } from './task_manager.ts';
// 记忆仓库治理（2026-12-17）：反思上下文不进每轮都注入的跨会话摘要（strict 召回仍可命中）。
import { isReflectionContextFact } from './memory_governance.ts';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RsiLedgerEntry } from './rsi_ledger.ts';
import type { CalibrationRecord } from './rsi_measure.ts';
import type { SourceTask } from './rsi_evolve.ts';
import type { RsiEvent, RsiProfile } from './rsi_profile.ts';

export interface DetailDeps {
  memory: TemporalMemoryStore;
  taskManager: LongHorizonTaskManager;
}

/** 核心记忆摘要的字数上限（≈150 tokens）。 */
export const CORE_DIGEST_CHARS = 400;

/**
 * 跨会话「核心记忆块」（Letta memory block 的最小实现）。
 *
 * 取全局作用域下按 重要度 × 时近性 排序的前 N 条，压成一段有字数上限的纯文本。
 * 返回空串表示没有可注入的内容。
 */
export function buildCoreDigest(
  memory: TemporalMemoryStore,
  options: { limit?: number; chars?: number; now?: number } = {},
): string {
  const now = options.now ?? Date.now();
  const limit = options.limit ?? 8;
  const maxChars = options.chars ?? CORE_DIGEST_CHARS;

  // 只取全局、未被取代、未归档、且不是 test 来源的记忆——
  // 调试数据（source: 'test'）不该被注入到每个会话的系统提示里。
  const sorted = memory
    .all()
    .filter(
      (fact) =>
        fact.scope === 'global' &&
        fact.supersededAt === null &&
        !fact.archived &&
        fact.source !== 'test' &&
        // 反思上下文（「错在/错因」）是踩坑记录，不是当前真值：不进每轮注入的摘要。
        // 依据：conflict.ts 早已把「反思:」排除在冲突判定外；实测一个主题积到 32 条。
        !isReflectionContextFact(fact),
    )
    .map((fact) => {
      const ageDays = Math.max(0, now - fact.recordedAt) / 86_400_000;
      const freshness = 1 / (1 + ageDays / 30);
      // 纠正记录是「经验教训」，跨会话价值最高，加权置顶（A-MEM 式的重要性分层）
      const weight = fact.tags.includes('correction') ? 1.4 : 0.7;
      return { fact, score: fact.importance * weight + freshness * 0.3 };
    })
    .sort((a, b) => b.score - a.score);

  // 同一主题只保留得分最高的一条：否则两代规则会重复占用摘要名额，
  // 把「工作区结构」「文档规范」这些真正不同的信息挤出去。
  const seenSubjects = new Set<string>();
  const candidates = sorted.filter((entry) => {
    if (seenSubjects.has(entry.fact.subject)) return false;
    seenSubjects.add(entry.fact.subject);
    return true;
  }).slice(0, limit);

  if (candidates.length === 0) return '';

  const lines: string[] = ['【跨会话记忆】'];
  for (const { fact } of candidates) {
    const line = `- ${fact.content}`;
    if (lines.join('\n').length + line.length > maxChars) break;
    lines.push(line);
  }
  return lines.length > 1 ? lines.join('\n') : '';
}

/** 面板展开时按需拉取的明细（不走模型上下文，只给页面看）。 */
export function buildDetail({ memory, taskManager }: DetailDeps): Record<string, unknown> {
  const now = Date.now();

  const allFacts = memory.all().filter((fact) => fact.deletedAt === undefined);
  /**
   * 反向取代链：这条记忆取代了谁。
   *
   * 事实只存 supersededBy（谁取代了我），没有 supersedes（我取代了谁）。
   * 但界面上"这条替换了旧的那条"比"旧的那条说它被替换了"更有用——
   * Mem0 的变更链就是这么展示的（旧值 → 新值，同屏可见）。
   */
  const replacedByMap = new Map<string, string[]>();
  for (const fact of allFacts) {
    if (fact.supersededBy === null) continue;
    const list = replacedByMap.get(fact.supersededBy) ?? [];
    list.push(fact.id);
    replacedByMap.set(fact.supersededBy, list);
  }

  const memories = allFacts
    .slice()
    .sort((a, b) => b.recordedAt - a.recordedAt)
    .slice(0, 50)
    .map((fact) => ({
      id: fact.id,
      subject: fact.subject,
      source: fact.source,
      // 主题归属必须透传到页面，否则界面上看不到、也没法判断该挂哪
      topicIds: fact.topicIds,
      content: fact.content.length > 200 ? `${fact.content.slice(0, 200)}…` : fact.content,
      chars: fact.content.length,
      validFrom: fact.validFrom,
      validTo: fact.validTo,
      supersededBy: fact.supersededBy,
      supersedeReason: fact.supersedeReason,
      /** 这条取代了哪些旧记忆（可能多条） */
      replaces: replacedByMap.get(fact.id) ?? [],
      tags: fact.tags,
      importance: fact.importance,
      activation: Number(fact.activation.toFixed(2)),
      current: isCurrent(fact, now) && fact.mergedInto === undefined,
      mergedInto: fact.mergedInto,
      recordedAt: fact.recordedAt,
      revisedAt: fact.revisedAt,
    }));

  // 用 withAge() 统一算逾期：列表页和主动扫描必须同一个口径，
  // 否则会出现「页面说 32 小时、提醒说 29 小时」这种自相矛盾。
  const tasks = taskManager
    .withAge(now)
    .slice()
    .sort((a, b) => {
      const rank = (status: string): number => (status === 'COMPLETED' ? 2 : status === 'IN_PROGRESS' ? 0 : 1);
      return rank(a.status) - rank(b.status) || b.lastUpdatedAt - a.lastUpdatedAt;
    })
    .map((task) => ({
      id: task.id,
      description: task.description,
      status: task.status,
      createdAt: task.createdAt,
      lastUpdatedAt: task.lastUpdatedAt,
      overdueMs: task.ageMs,
      overdue: task.overdue,
      context: task.context.slice(-5),
    }));

  return {
    tasks,
    memories,
    counts: {
      tasks: tasks.filter((task) => task.status !== 'COMPLETED').length,
      memories: memories.length,
    },
    updatedAt: now,
  };
}

/**
 * 记忆的置信度分档。
 *
 * 依据：EMNLP 2026《Popular but Wrong》(2505.17537)——置信度与「答案有多流行」强相关，
 * 而流行不等于正确；不做分档，模型会把「听起来顺」当成「确定」。
 * 我们没有 logits，只能用**证据强度**做代理：
 *
 * - `verified`：用户亲口说过 / 人工修正过 —— 可以当事实用
 * - `reported`：从外部导入（文件/导入工具）—— 需要复核来源
 * - `inferred`：模型自己写的 —— 只能当线索，不能当结论
 */
export type MemoryConfidence = 'verified' | 'reported' | 'inferred';

export function memoryConfidence(fact: {
  source: string;
  origin?: string;
  revisedAt?: number;
}): MemoryConfidence {
  if (fact.revisedAt !== undefined) return 'verified';
  if (fact.origin === 'human' || fact.source === 'user') return 'verified';
  if (fact.origin === 'imported' || fact.source === 'imported' || fact.source === 'file') return 'reported';
  return 'inferred';
}

/* ------------------------------------------------------------------ */
/* S15：升级页只读概览（A 自动状态 / S_i 维度 / 账本 / B 外部维护）      */
/* ------------------------------------------------------------------ */

/**
 * 升级页概览的依赖。全部按只读方式调用：不写账本/审计/设置、不跑评估、不调模型、
 * 不读/不写 human 或 persona 内容。
 */
export interface UpgradeOverviewDeps {
  dataDir: string;
  auditPath: string;
  settings: { read(): { rsiSourceEvolveEnabled?: boolean } };
  profile: {
    summary(): {
      userId: string;
      dimensions: Array<{ id: string; weight: number; confidence: number; evidenceCount: number; uncertain: boolean }>;
      evidenceCount: number;
      explicitCount: number;
      gate: 'insufficient' | 'sufficient';
    };
    readProfile(): RsiProfile;
    readEvents(): RsiEvent[];
  };
  measure: { readCalibration(): CalibrationRecord[] };
  ledger: { readAll(): RsiLedgerEntry[] };
  queue: { list(): SourceTask[] };
}

export const UPGRADE_ROLLBACK_ARTIFACT_TYPES: readonly string[] = ['playbook', 'skill', 'path_rule', 'stance_rule', 'persona'];
const UPGRADE_TIER_KEYS = ['explicit_directive', 'explicit_confirm', 'explicit_reject', 'implicit_dissatisfaction', 'implicit_accept', 'passive', 'unknown'] as const;
const UPGRADE_QUEUE_STATUSES = ['pending', 'claimed', 'completed', 'failed', 'rejected', 'expired'] as const;

/** 脱敏：把绝对路径替换成 <path>，再按上限截断（页面不显示 home/绝对路径）。 */
function redactUpgradeText(value: unknown, max: number): string {
  let text = String(value ?? '')
    .replace(/[A-Za-z]:[\\/][^\s"'<>|]+/g, '<path>')
    .replace(/\/(?:Users|home)\/[^\s"'<>|]+/g, '<path>');
  if (text.length > max) text = text.slice(0, max) + '…';
  return text;
}

function shortUpgradeRef(value: unknown, max = 30): string {
  const s = String(value ?? '');
  return s.length > max ? s.slice(0, max) + '…' : s;
}

function upgradePackageRoot(): string {
  // src/views.ts 与 lib/views.js 都在包根下一层：'..' 即包根（运行器脚本/_work 所在处）
  return resolve(dirname(fileURLToPath(import.meta.url)), '..');
}

function upgradeWorkRoots(): string[] {
  const roots: string[] = [resolve(upgradePackageRoot(), '_work', 'source-evolve')];
  const envWork = process.env.DSH_SOURCE_EVOLVE_WORK;
  if (typeof envWork === 'string' && envWork.trim().length > 0) roots.push(resolve(envWork));
  return roots;
}

/** 把候选包路径限制在允许的 source-evolve 工作根内；越界/非法返回 undefined。 */
function locateUpgradeCandidate(target: unknown, base?: string): { path: string; ref: string } | undefined {
  if (typeof target !== 'string' || target.trim().length === 0) return undefined;
  const resolved = resolve(base ?? upgradePackageRoot(), target);
  for (const root of upgradeWorkRoots()) {
    const rel = relative(root, resolved);
    if (rel.length > 0 && !rel.startsWith('..') && !/^[A-Za-z]:/.test(rel)) {
      return { path: resolved, ref: 'source-evolve/' + rel.replace(/\\/g, '/') };
    }
  }
  return undefined;
}

function readUpgradeAudit(path: string): Array<Record<string, unknown>> {
  if (!existsSync(path)) return [];
  try {
    const out: Array<Record<string, unknown>> = [];
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) out.push(parsed as Record<string, unknown>);
      } catch {
        /* 坏行跳过 */
      }
    }
    return out;
  } catch {
    return [];
  }
}

interface UpgradeCandidateSummary {
  taskId: string;
  candidateState: string;
  changedFiles: string[];
  baseCommit: string;
  testsBaseline: boolean;
  testsAfter: boolean;
  failureReason: string;
}

function booleanPassed(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  return value !== null && typeof value === 'object' && (value as Record<string, unknown>)['passed'] === true;
}

function manifestToUpgradeCandidate(taskIdFallback: string, manifest: Record<string, unknown>): UpgradeCandidateSummary {
  const changedFiles = Array.isArray(manifest['changedFiles'])
    ? (manifest['changedFiles'] as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 30)
    : [];
  return {
    taskId: typeof manifest['taskId'] === 'string' ? manifest['taskId'].slice(0, 80) : taskIdFallback.slice(0, 80),
    candidateState: typeof manifest['candidateState'] === 'string' ? manifest['candidateState'].slice(0, 40) : 'unknown',
    changedFiles,
    baseCommit: shortUpgradeRef(manifest['baseCommit'] ?? '', 40),
    testsBaseline: booleanPassed(manifest['testsBaseline']),
    testsAfter: booleanPassed(manifest['testsAfter']),
    failureReason: typeof manifest['failureReason'] === 'string' ? redactUpgradeText(manifest['failureReason'], 200) : '',
  };
}

/**
 * S15 升级页只读汇总。任何数据源坏了只跳过并写 warning，不让整个接口 500。
 * 返回对象中没有 human/persona 文本、没有 diff、没有原始工具参数/密钥/绝对 home 路径。
 */
export function buildUpgradeOverview(deps: UpgradeOverviewDeps, options: { limit?: number } = {}): Record<string, unknown> {
  const limit = Math.max(1, Math.min(50, Math.trunc(options.limit ?? 50)));
  const warnings: string[] = [];

  // ── 1) 画像（只聚合值 + 哈希/引用短串）──
  let profile: Record<string, unknown>;
  try {
    const summary = deps.profile.summary();
    const profileDoc = deps.profile.readProfile();
    const labels = new Map<string, string>();
    const refs: string[] = [];
    for (const dim of profileDoc.dimensions) {
      if (typeof dim.label === 'string' && dim.label.length > 0) labels.set(dim.id, dim.label);
      for (const ev of dim.evidence) {
        if (ev !== null && typeof ev === 'object' && typeof ev.ref === 'string' && ev.ref.length > 0) {
          refs.push(shortUpgradeRef(ev.ref, 30));
        }
      }
    }
    const tierCounts: Record<string, number> = {};
    for (const key of UPGRADE_TIER_KEYS) tierCounts[key] = 0;
    let events: RsiEvent[] = [];
    try {
      events = deps.profile.readEvents();
    } catch {
      warnings.push('画像事件读取失败');
    }
    for (const ev of events) {
      const key = String(ev.reliabilityTier ?? 'unknown');
      tierCounts[key] = (tierCounts[key] ?? 0) + 1;
    }
    profile = {
      userId: shortUpgradeRef(summary.userId, 40),
      gate: summary.gate,
      evidenceCount: summary.evidenceCount,
      explicitCount: summary.explicitCount,
      dimensions: summary.dimensions.map((d) => ({ ...d, label: labels.get(d.id) ?? d.id })),
      tierCounts,
      evidenceRefs: [...new Set(refs)].slice(-20),
    };
  } catch {
    warnings.push('画像读取失败');
    profile = { userId: '', gate: 'insufficient', evidenceCount: 0, explicitCount: 0, dimensions: [], tierCounts: {}, evidenceRefs: [] };
  }

  // ── 2) 本地校准（最新一条；没有就 null = 未校准）──
  let calibration: Record<string, unknown> | null = null;
  try {
    const list = deps.measure.readCalibration();
    const last = list.length > 0 ? list[list.length - 1] : undefined;
    if (last !== undefined) {
      calibration = {
        calibrated: last.calibrated === true,
        fixtureOnly: last.fixtureOnly === true,
        sampleCount: typeof last.sampleCount === 'number' ? last.sampleCount : 0,
        estimate: typeof last.estimate === 'number' ? last.estimate : null,
        delta: typeof last.delta === 'number' ? last.delta : null,
        ciWidth: typeof last.ciWidth === 'number' ? last.ciWidth : null,
        ...(typeof last.insufficientReason === 'string' && last.insufficientReason.length > 0
          ? { insufficientReason: redactUpgradeText(last.insufficientReason, 200) }
          : {}),
        method: redactUpgradeText(last.method, 120),
        at: typeof last.at === 'number' ? last.at : 0,
      };
    }
  } catch {
    warnings.push('校准记录读取失败');
  }

  // ── 3) 审计里的自动决策与回滚记录（最近各 ≤limit）──
  const decisions: Array<Record<string, unknown>> = [];
  const rollbacks: Array<Record<string, unknown>> = [];
  let auditLines: Array<Record<string, unknown>> = [];
  try {
    auditLines = readUpgradeAudit(deps.auditPath);
  } catch {
    warnings.push('审计日志读取失败');
  }
  for (let i = auditLines.length - 1; i >= 0; i -= 1) {
    const e = auditLines[i];
    if (e === undefined) continue;
    const op = String(e['op'] ?? '');
    if (op === 'auto_gate.decision' && decisions.length < limit) {
      const detail = String(e['detail'] ?? '');
      const m = /^(active|inactive)\s+mode=(\S+)\s*([\s\S]*)$/.exec(detail);
      const active = m !== null ? m[1] === 'active' : detail.startsWith('active');
      const mode = m !== null && m[2] !== undefined ? m[2] : 'auto';
      const reason = m !== null && m[3] !== undefined ? m[3] : detail;
      decisions.push({
        at: typeof e['ts'] === 'number' ? e['ts'] : 0,
        feature: String(e['subject'] ?? e['id'] ?? '').slice(0, 60),
        active,
        mode: mode.slice(0, 20),
        detail: redactUpgradeText(reason, 200),
      });
    } else if ((op === 'rsi.rollback_signal' || op === 'rsi.rollback') && rollbacks.length < limit) {
      rollbacks.push({
        at: typeof e['ts'] === 'number' ? e['ts'] : 0,
        op,
        artifactId: String(e['id'] ?? '').slice(0, 80),
        subject: String(e['subject'] ?? '').slice(0, 60),
        origin: String(e['origin'] ?? '').slice(0, 20),
        detail: redactUpgradeText(e['detail'], 240),
      });
    }
    if (decisions.length >= limit && rollbacks.length >= limit) break;
  }

  // ── 4) 账本（最近 ≤limit，不返回 diff）──
  let ledgerOut: Array<Record<string, unknown>> = [];
  try {
    const all = deps.ledger.readAll();
    const lastAccepted = new Map<string, number>();
    const lastRolled = new Map<string, number>();
    for (let i = 0; i < all.length; i += 1) {
      const e = all[i];
      if (e === undefined) continue;
      if (e.verdict === 'accepted' && typeof e.targetId === 'string' && UPGRADE_ROLLBACK_ARTIFACT_TYPES.includes(String(e.artifactType))) {
        lastAccepted.set(e.targetId, i);
      }
      if (e.verdict === 'rolled_back' && typeof e.targetId === 'string') lastRolled.set(e.targetId, i);
    }
    ledgerOut = all.slice(-limit).map((e) => {
      const idx = all.indexOf(e);
      const rolledAt = typeof e.targetId === 'string' ? lastRolled.get(e.targetId) : undefined;
      const eligible =
        e.verdict === 'accepted' &&
        typeof e.targetId === 'string' &&
        e.targetId.length > 0 &&
        UPGRADE_ROLLBACK_ARTIFACT_TYPES.includes(String(e.artifactType)) &&
        lastAccepted.get(e.targetId) === idx &&
        (rolledAt === undefined || rolledAt < idx);
      return {
        at: typeof e.at === 'number' ? e.at : 0,
        candidateId: shortUpgradeRef(e.candidateId, 80),
        component: shortUpgradeRef(e.component ?? '', 60),
        artifactType: e.artifactType === undefined ? undefined : String(e.artifactType).slice(0, 40),
        targetId: e.targetId === undefined ? undefined : String(e.targetId).slice(0, 120),
        action: e.action === undefined ? undefined : String(e.action).slice(0, 40),
        verdict: String(e.verdict),
        reasons: Array.isArray(e.reasons) ? e.reasons.slice(0, 5).map((r) => redactUpgradeText(r, 160)) : [],
        ...(typeof e.deltaS === 'number' ? { deltaS: e.deltaS } : {}),
        ...(typeof e.S === 'number' ? { S: e.S } : {}),
        ...(typeof e.C === 'number' ? { C: e.C } : {}),
        evidence: Array.isArray(e.evidence) ? e.evidence.slice(0, 8).map((x) => shortUpgradeRef(x, 30)) : [],
        ...(typeof e.snapshotId === 'string' ? { snapshotId: e.snapshotId.slice(0, 80) } : {}),
        rollbackEligible: eligible,
      };
    });
  } catch {
    warnings.push('账本读取失败');
    ledgerOut = [];
  }

  // ── 5) B 外部自动维护：开关 / 最新候选 / 队列摘要 ──
  let enabled = false;
  try {
    enabled = deps.settings.read().rsiSourceEvolveEnabled === true;
  } catch {
    warnings.push('设置读取失败');
  }
  let latest: Record<string, unknown> | null = null;
  const candidates: UpgradeCandidateSummary[] = [];
  const candidateSeen = new Set<string>();
  try {
    const sinkPath = resolve(deps.dataDir, 'cognition-source-evolve-latest.json');
    if (existsSync(sinkPath)) {
      try {
        const parsed = JSON.parse(readFileSync(sinkPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const sink = parsed as Record<string, unknown>;
          const taskId = typeof sink['taskId'] === 'string' ? sink['taskId'].slice(0, 80) : '';
          const manifestLoc = locateUpgradeCandidate(sink['manifestPath']);
          const reportLoc = locateUpgradeCandidate(sink['reportPath']);
          const patchLoc = locateUpgradeCandidate(sink['patchPath']);
          let manifestSummary: UpgradeCandidateSummary | undefined;
          if (manifestLoc !== undefined && existsSync(manifestLoc.path)) {
            try {
              const man = JSON.parse(readFileSync(manifestLoc.path, 'utf8').replace(/^\uFEFF/, '')) as unknown;
              if (man !== null && typeof man === 'object' && !Array.isArray(man)) {
                manifestSummary = manifestToUpgradeCandidate(taskId, man as Record<string, unknown>);
              }
            } catch {
              warnings.push('候选包 manifest 解析失败');
            }
          }
          latest = {
            taskId,
            at: typeof sink['at'] === 'number' ? sink['at'] : 0,
            candidateState: typeof sink['candidateState'] === 'string' ? sink['candidateState'].slice(0, 40) : 'unknown',
            changedFiles: Array.isArray(sink['changedFiles']) ? (sink['changedFiles'] as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 30) : [],
            baseCommit: shortUpgradeRef(sink['baseCommit'] ?? '', 40),
            patchHash: shortUpgradeRef(sink['patchHash'] ?? '', 64),
            ...(manifestLoc === undefined ? {} : { manifestRef: manifestLoc.ref }),
            ...(reportLoc === undefined ? {} : { reportRef: reportLoc.ref }),
            ...(patchLoc === undefined ? {} : { patchRef: patchLoc.ref }),
            ...(manifestSummary === undefined ? {} : {
              testsBaseline: manifestSummary.testsBaseline,
              testsAfter: manifestSummary.testsAfter,
              ...(manifestSummary.failureReason.length > 0 ? { failureReason: manifestSummary.failureReason } : {}),
            }),
          };
          if (manifestSummary !== undefined && taskId.length > 0) {
            candidates.push(manifestSummary);
            candidateSeen.add(taskId);
          }
        } else {
          warnings.push('候选 sink 格式无效');
        }
      } catch {
        warnings.push('候选 sink 解析失败');
      }
    }
  } catch {
    warnings.push('候选 sink 读取失败');
  }

  const counts: Record<string, number> = {};
  for (const status of UPGRADE_QUEUE_STATUSES) counts[status] = 0;
  let queueTotal = 0;
  let queueRecent: Array<Record<string, unknown>> = [];
  let tasks: SourceTask[] = [];
  try {
    tasks = deps.queue.list();
    queueTotal = tasks.length;
    for (const task of tasks) {
      const status = String(task.status ?? '');
      if (status in counts) counts[status] = (counts[status] ?? 0) + 1;
    }
    const sorted = [...tasks].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    queueRecent = sorted.slice(0, 20).map((t) => {
      const resultRef = typeof t.resultRef === 'string' && t.resultRef.length > 0 ? locateUpgradeCandidate(t.resultRef)?.ref ?? redactUpgradeText(t.resultRef, 120) : undefined;
      return {
        id: String(t.id ?? '').slice(0, 80),
        status: String(t.status ?? ''),
        dedupKey: String(t.dedupKey ?? '').slice(0, 80),
        component: String(t.target?.component ?? '').slice(0, 60),
        failureSignature: String(t.failureSignature ?? '').slice(0, 80),
        priority: typeof t.priority === 'number' ? t.priority : 0,
        priorityReason: redactUpgradeText(t.priorityReason, 120),
        attempts: typeof t.attempts === 'number' ? t.attempts : 0,
        expiresAt: typeof t.expiresAt === 'number' ? t.expiresAt : 0,
        origin: String(t.origin ?? '').slice(0, 20),
        createdAt: typeof t.createdAt === 'number' ? t.createdAt : 0,
        updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : 0,
        ...(typeof t.lastError === 'string' && t.lastError.length > 0 ? { lastError: redactUpgradeText(t.lastError, 200) } : {}),
        ...(resultRef === undefined ? {} : { resultRef }),
      };
    });
    // 候选包：从最近任务 resultRef 读 manifest（限制在允许根内）
    for (const task of sorted) {
      if (candidates.length >= 10) break;
      if (typeof task.resultRef !== 'string' || !task.resultRef.endsWith('manifest.json')) continue;
      const loc = locateUpgradeCandidate(task.resultRef);
      if (loc === undefined || !existsSync(loc.path)) continue;
      try {
        const man = JSON.parse(readFileSync(loc.path, 'utf8').replace(/^\uFEFF/, '')) as unknown;
        if (man === null || typeof man !== 'object' || Array.isArray(man)) continue;
        const summary = manifestToUpgradeCandidate(String(task.id ?? ''), man as Record<string, unknown>);
        if (!candidateSeen.has(summary.taskId)) {
          candidates.push(summary);
          candidateSeen.add(summary.taskId);
        }
      } catch {
        warnings.push('候选包 manifest 解析失败');
      }
    }
  } catch {
    warnings.push('源码任务队列读取失败');
  }

  return {
    profile,
    calibration,
    decisions,
    ledger: ledgerOut,
    rollbacks,
    sourceEvolve: {
      enabled,
      latest,
      queue: { counts, total: queueTotal, recent: queueRecent },
      candidates,
    },
    warnings,
  };
}
