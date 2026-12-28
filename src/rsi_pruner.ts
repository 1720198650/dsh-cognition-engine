/**
 * src/rsi_pruner.ts — 自动产物软归档（S11）
 *
 * 范围：只处理显式 auto 来源的 post-accept 自动产物：
 *   playbook（autoOrigin）、skill（origin==='auto'）、context_note（origin==='auto'）、path_rule（origin==='auto'）。
 *   human/agent/unknown/legacy 永不自动归档；persona 归 S10。
 *   playbook auto→agent 后保留独立 autoOrigin 标记。
 * 动作：软归档/恢复（不硬删）；ledger（pruned/revived）+ 快照 + 单写锁 + 冷却；证据不足不归档。
 * 阈值/窗口为未校准默认，S14B 校准；不产生惰性模块（自动周期由调用方触发：启动/每日/turn 计数）。
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { RsiLedger } from './rsi_ledger.ts';
import type { RsiProfileStore } from './rsi_profile.ts';

export interface PlaybookMetric {
  id: string;
  auto: boolean;
  active: boolean;
  helpful: number;
  harmful: number;
  updatedAt: number;
}

export interface SkillMetric {
  id: string;
  auto: boolean;
  archived: boolean;
  alpha: number;
  beta: number;
  pulls: number;
  updatedAt: number;
}

export interface NoteMetric {
  sessionId: string;
  id: string;
  auto: boolean;
  archived: boolean;
  createdAt: number;
  validTo?: number;
}

export interface PathRuleMetric {
  id: string;
  auto: boolean;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  validTo?: number;
  evidenceCount: number;
}

export interface PrunerAdapters {
  listPlaybook(): PlaybookMetric[];
  retirePlaybook(id: string): boolean;
  revivePlaybook(id: string): boolean;
  listSkills(): SkillMetric[];
  archiveSkill(id: string): boolean;
  reviveSkill(id: string): boolean;
  listNotes(): NoteMetric[];
  archiveNote(sessionId: string, id: string): boolean;
  reviveNote(sessionId: string, id: string): boolean;
  listPathRules(): PathRuleMetric[];
  archivePathRule(id: string): boolean;
  revivePathRule(id: string): boolean;
  /** 写前快照文件列表（store 文件路径） */
  snapshotPaths(): string[];
}

export interface PrunerOptions {
  ledger?: RsiLedger;
  profile?: RsiProfileStore;
  adapters: PrunerAdapters;
  now?: () => number;
  cooldownMs?: number;
  minSamples?: number;
  minAgeMs?: number;
  stateDir?: string;
}

export interface PruneDecision {
  kind: 'playbook' | 'skill' | 'context_note' | 'path_rule';
  id: string;
  action: 'archived' | 'revived' | 'kept' | 'insufficient';
  reason: string;
}

export interface PruneRunResult {
  ran: boolean;
  reason: string;
  decisions: PruneDecision[];
  snapshotId?: string;
  pruned: number;
  revived: number;
}

const DEFAULT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const DEFAULT_MIN_SAMPLES = 5;
const DEFAULT_MIN_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export class RsiPruner {
  private readonly ledger: RsiLedger | undefined;
  private readonly profile: RsiProfileStore | undefined;
  private readonly adapters: PrunerAdapters;
  private readonly now: () => number;
  private readonly cooldownMs: number;
  private readonly minSamples: number;
  private readonly minAgeMs: number;
  private readonly statePath: string;
  private readonly lockPath: string;

  constructor(options: PrunerOptions) {
    this.ledger = options.ledger;
    this.profile = options.profile;
    this.adapters = options.adapters;
    this.now = options.now ?? (() => Date.now());
    this.cooldownMs = Math.max(1_000, options.cooldownMs ?? DEFAULT_COOLDOWN_MS);
    this.minSamples = Math.max(1, Math.trunc(options.minSamples ?? DEFAULT_MIN_SAMPLES));
    this.minAgeMs = Math.max(1_000, options.minAgeMs ?? DEFAULT_MIN_AGE_MS);
    const dir = options.stateDir ?? (options.ledger !== undefined ? dirname(options.ledger.filePath) : process.cwd());
    this.statePath = join(dir, 'cognition-rsi-pruner-state.json');
    this.lockPath = join(dir, 'cognition-rsi-pruner.lock');
  }

  private readState(): { lastRunAt: number } {
    try {
      if (!existsSync(this.statePath)) return { lastRunAt: 0 };
      const parsed = JSON.parse(readFileSync(this.statePath, 'utf8')) as { lastRunAt?: unknown };
      return { lastRunAt: typeof parsed.lastRunAt === 'number' && Number.isFinite(parsed.lastRunAt) ? parsed.lastRunAt : 0 };
    } catch {
      return { lastRunAt: 0 };
    }
  }

  private writeState(): void {
    try {
      mkdirSync(dirname(this.statePath), { recursive: true });
      const tmp = `${this.statePath}.tmp-${process.pid}`;
      writeFileSync(tmp, JSON.stringify({ lastRunAt: this.now() }), 'utf8');
      renameSync(tmp, this.statePath);
    } catch {
      /* 状态写失败只影响冷却 */
    }
  }

  private withLock<T>(fn: () => T): T | null {
    mkdirSync(dirname(this.lockPath), { recursive: true });
    let fd: number | undefined;
    try {
      fd = openSync(this.lockPath, 'wx');
    } catch {
      try {
        if (this.now() - statSync(this.lockPath).mtimeMs > 30_000) {
          unlinkSync(this.lockPath);
          fd = openSync(this.lockPath, 'wx');
        } else {
          return null;
        }
      } catch {
        return null;
      }
    }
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

  /**
   * 周期运行（幂等/冷却）：只对显式 auto 来源按确定性指标做软归档；先恢复被误归档且指标恢复的。
   */
  run(options: { force?: boolean } = {}): PruneRunResult {
    const now = this.now();
    const decisions: PruneDecision[] = [];
    const lockedResult = this.withLock((): PruneRunResult => {
      const state = this.readState();
      if (options.force !== true && now - state.lastRunAt < this.cooldownMs) {
        return { ran: false, reason: `冷却中（距上次 ${Math.round((now - state.lastRunAt) / 60_000)} 分钟 < ${Math.round(this.cooldownMs / 60_000)}）`, decisions, pruned: 0, revived: 0 };
      }
      const profileGate = this.profile?.summary().gate;
      if (profileGate !== undefined && profileGate !== 'sufficient') {
        // 证据不足不归档（仍算一次运行以记录冷却，不产生惰性：继续自动采集）
        this.writeState();
        return { ran: true, reason: '证据不足（insufficient）：本次不归档，继续自动采集', decisions, pruned: 0, revived: 0 };
      }

      const toArchive: Array<{ kind: PruneDecision['kind']; id: string; sessionId?: string; reason: string; metricKey: string }> = [];
      const toRevive: Array<{ kind: PruneDecision['kind']; id: string; sessionId?: string; reason: string }> = [];

      // playbook：显式 autoOrigin 的 active 条目；零正收益且 harmful 足够 → 软归档（retire）
      for (const p of this.adapters.listPlaybook()) {
        if (!p.auto) {
          decisions.push({ kind: 'playbook', id: p.id, action: 'kept', reason: '非显式 auto 来源，永不自动归档' });
          continue;
        }
        if (p.active) {
          const samples = p.helpful + p.harmful;
          if (samples < this.minSamples) decisions.push({ kind: 'playbook', id: p.id, action: 'insufficient', reason: `证据不足 ${samples}/${this.minSamples}` });
          else if (p.helpful === 0 && p.harmful >= this.minSamples && now - p.updatedAt >= this.minAgeMs) {
            toArchive.push({ kind: 'playbook', id: p.id, reason: `Pareto 支配/零正收益：helpful=0 harmful=${p.harmful}（≥${this.minSamples}）`, metricKey: 'playbook' });
          } else {
            decisions.push({ kind: 'playbook', id: p.id, action: 'kept', reason: `指标未达归档条件（helpful=${p.helpful} harmful=${p.harmful}）` });
          }
        } else {
          // 自动恢复被 pruner 归档、但现在指标恢复的？缺少历史；保守不主动复活
          decisions.push({ kind: 'playbook', id: p.id, action: 'kept', reason: '非 active 状态不由 pruner 复活' });
        }
      }

      // skills：显式 auto 来源；pulls >= minSamples 且后验均值 < 0.35（且 alpha <= 1.5）→ 软归档
      for (const s of this.adapters.listSkills()) {
        if (!s.auto) {
          decisions.push({ kind: 'skill', id: s.id, action: 'kept', reason: '非显式 auto 来源，永不自动归档' });
          continue;
        }
        const mean = s.alpha / (s.alpha + s.beta);
        if (s.archived) {
          if (s.pulls >= this.minSamples && mean >= 0.5) {
            toRevive.push({ kind: 'skill', id: s.id, reason: `后验均值恢复 ${mean.toFixed(2)} ≥ 0.5，自动恢复` });
          } else {
            decisions.push({ kind: 'skill', id: s.id, action: 'kept', reason: '已归档，指标未恢复' });
          }
          continue;
        }
        if (s.pulls < this.minSamples) {
          decisions.push({ kind: 'skill', id: s.id, action: 'insufficient', reason: `使用样本不足 ${s.pulls}/${this.minSamples}` });
          continue;
        }
        if (mean < 0.35 && s.alpha <= 1.5 && now - s.updatedAt >= this.minAgeMs) {
          toArchive.push({ kind: 'skill', id: s.id, reason: `零正收益/低后验：pulls=${s.pulls} mean=${mean.toFixed(2)}`, metricKey: 'skill' });
        } else {
          decisions.push({ kind: 'skill', id: s.id, action: 'kept', reason: `指标未达归档条件（mean=${mean.toFixed(2)} pulls=${s.pulls}）` });
        }
      }

      // context_note：显式 auto 来源且已过 validTo → 逐条软归档（不 clear/clearAll、不挤用户注记）
      for (const n of this.adapters.listNotes()) {
        if (!n.auto) {
          decisions.push({ kind: 'context_note', id: n.id, action: 'kept', reason: '非显式 auto 注记，不自动归档' });
          continue;
        }
        if (n.archived) continue;
        if (n.validTo !== undefined && n.validTo <= now) {
          toArchive.push({ kind: 'context_note', id: n.id, sessionId: n.sessionId, reason: 'auto 注记已过 validTo', metricKey: 'context_note' });
        }
      }

      // path_rule：显式 auto 且（validTo 过期或证据为空且超过最小年龄）→ 软归档（禁用）
      for (const r of this.adapters.listPathRules()) {
        if (!r.auto) {
          decisions.push({ kind: 'path_rule', id: r.id, action: 'kept', reason: '非显式 auto 路径规则，不自动归档' });
          continue;
        }
        if (!r.enabled) continue;
        if ((r.validTo !== undefined && r.validTo <= now) || (r.evidenceCount === 0 && now - r.createdAt >= this.minAgeMs)) {
          toArchive.push({ kind: 'path_rule', id: r.id, reason: r.validTo !== undefined && r.validTo <= now ? '路径规则过期' : '路径规则无证据', metricKey: 'path_rule' });
        }
      }

      if (toArchive.length === 0 && toRevive.length === 0) {
        this.writeState();
        const insuff = decisions.filter((d) => d.action === 'insufficient').length;
        return {
          ran: true,
          reason: insuff > 0 ? `证据不足（insufficient）：${insuff} 项样本不足，未归档` : '无满足归档/恢复条件的自动产物',
          decisions,
          pruned: 0,
          revived: 0,
        };
      }

      // 写前快照（失败 fail-closed：不归档）
      let snapshotId: string | undefined;
      if (this.ledger !== undefined && toArchive.length > 0) {
        snapshotId = `prune-${now}`;
        try {
          this.ledger.snapshotFiles(snapshotId, this.adapters.snapshotPaths(), { reason: 'rsi_pruner 归档前基线' });
          const check = this.ledger.verifySnapshot(snapshotId);
          if (!check.ok) {
            this.writeState();
            return { ran: true, reason: `快照校验失败（fail-closed）：${check.problems.join('；')}`, decisions, pruned: 0, revived: 0 };
          }
        } catch (error) {
          this.writeState();
          return { ran: true, reason: `快照失败（fail-closed）：${error instanceof Error ? error.message : String(error)}`, decisions, pruned: 0, revived: 0 };
        }
      }

      let pruned = 0;
      let revived = 0;
      for (const item of toArchive) {
        let ok = false;
        if (item.kind === 'playbook') ok = this.adapters.retirePlaybook(item.id);
        else if (item.kind === 'skill') ok = this.adapters.archiveSkill(item.id);
        else if (item.kind === 'context_note') ok = this.adapters.archiveNote(item.sessionId ?? '', item.id);
        else if (item.kind === 'path_rule') ok = this.adapters.archivePathRule(item.id);
        decisions.push({ kind: item.kind, id: item.id, action: ok ? 'archived' : 'kept', reason: ok ? item.reason : '归档失败（保持原状）' });
        if (ok) {
          pruned += 1;
          try {
            this.ledger?.append({
              candidateId: `prune-${item.kind}-${item.id}`,
              component: 'rsi_pruner',
              artifactType: item.kind,
              targetId: item.id,
              evidence: [`pruner:${now}`],
              ...(snapshotId === undefined ? {} : { snapshotId }),
              verdict: 'pruned',
              reasons: [item.reason],
              at: now,
            });
          } catch {
            /* 账本写失败不回滚归档（已软归档可恢复） */
          }
        }
      }
      for (const item of toRevive) {
        let ok = false;
        if (item.kind === 'skill') ok = this.adapters.reviveSkill(item.id);
        else if (item.kind === 'context_note') ok = this.adapters.reviveNote(item.sessionId ?? '', item.id);
        else if (item.kind === 'path_rule') ok = this.adapters.revivePathRule(item.id);
        else if (item.kind === 'playbook') ok = this.adapters.revivePlaybook(item.id);
        decisions.push({ kind: item.kind, id: item.id, action: ok ? 'revived' : 'kept', reason: ok ? item.reason : '恢复失败' });
        if (ok) {
          revived += 1;
          try {
            this.ledger?.append({
              candidateId: `revive-${item.kind}-${item.id}`,
              component: 'rsi_pruner',
              artifactType: item.kind,
              targetId: item.id,
              evidence: [`pruner:${now}`],
              verdict: 'revived',
              reasons: [item.reason],
              at: now,
            });
          } catch {
            /* ignore */
          }
        }
      }
      this.writeState();
      return {
        ran: true,
        reason: `软归档 ${pruned} 项、恢复 ${revived} 项（仅显式 auto 来源；阈值未校准默认）`,
        decisions,
        ...(snapshotId === undefined ? {} : { snapshotId }),
        pruned,
        revived,
      };
    });

    if (lockedResult === null) {
      return { ran: false, reason: '单写锁被占用（并发/上次崩溃），本次跳过', decisions: [], pruned: 0, revived: 0 };
    }
    return lockedResult;
  }
}
