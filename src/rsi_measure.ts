/**
 * src/rsi_measure.ts — 个人 S_i 评估、留出、δ_i 估计与校准（S4/S14B）
 *
 * 同时承担 S14 所需的运行时职责（不新增模块）：
 *   - 自动多保真评估调度（L0/L1/L2；候选少/无可靠低保真层时退回全量并记录原因）
 *   - anytime-valid 在线监控（随时有效区间；变差产出 rollback_signal）
 * 所有统计都是确定性的本地计算；不调用 LLM。阈值/δ 只做方法实现，本地校准前不宣称有效。
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { resolveDataFile } from './util.ts';
import type { RsiProfile } from './rsi_profile.ts';
import type { RsiLedger } from './rsi_ledger.ts';

export const LONG_MEM_EVAL_DIMENSIONS = [
  'information_extraction',
  'multi_session_reasoning',
  'temporal_reasoning',
  'knowledge_update',
  'abstention',
] as const;

export interface EvalRecord {
  id: string;
  at: number;
  taskId: string;
  split: 'train' | 'holdout';
  arm: 'baseline' | 'candidate';
  S: number;
  C: number;
  repeats: number;
  metrics: Record<string, number>;
  status: 'sufficient' | 'insufficient';
}

export interface CalibrationRecord {
  at: number;
  sampleCount: number;
  window: { from: number; to: number } | string;
  estimate: number | null;
  method: string;
  delta: number | null;
  ciWidth: number | null;
  insufficientReason?: string;
  calibrated: boolean;
  fixtureOnly: boolean;
  notes?: string;
}

export interface GateDecision {
  decision: 'accepted' | 'rejected' | 'insufficient';
  hardPass: boolean;
  profileGate: 'sufficient' | 'insufficient';
  delta: number | null;
  reason: string;
}

export interface MonitorSample {
  artifactId: string;
  value: number;
  at: number;
  /** 显式用户拒绝/纠正等硬负信号：立即触发回滚信号 */
  negativeSignal?: boolean;
}

export interface RollbackSignal {
  artifactId: string;
  at: number;
  reason: string;
  mean: number;
  lower: number;
  upper: number;
  samples: number;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function variance(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return values.reduce((a, b) => a + (b - m) ** 2, 0) / (values.length - 1);
}

function sd(values: readonly number[]): number {
  return Math.sqrt(Math.max(0, variance(values)));
}

/** 固定种子的伪随机（用于 bootstrap；同输入同结果）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * δ_i：不变基线重复评估的噪声下限（RRSI calibrate 方法：delta = z * sd(null ΔS)）。
 * z 默认 2.0 是 RRSI 的默认工程取值，不是我们已校准的阈值；真实阈值由 S14B 本地数据决定。
 */
export function estimateDelta(
  baselines: readonly number[],
  options: { z?: number; bootstrapReps?: number; seed?: number } = {},
): { delta: number | null; sd: number | null; z: number; method: string; n: number; reason?: string } {
  const z = options.z ?? 2.0;
  const clean = baselines.filter((n) => typeof n === 'number' && Number.isFinite(n));
  if (clean.length < 2) {
    return { delta: null, sd: null, z, method: 'insufficient', n: clean.length, reason: '基线重复评估少于 2 次' };
  }
  const diffs: number[] = [];
  for (let i = 1; i < clean.length; i += 1) diffs.push(clean[i]! - clean[i - 1]!);
  let sdUse = sd(diffs);
  let method = 'repeated-baseline-diffs';
  if (clean.length >= 4 && options.bootstrapReps && options.bootstrapReps > 0) {
    const rng = mulberry32(options.seed ?? 1337);
    const reps = Math.max(1, Math.trunc(options.bootstrapReps));
    const boot: number[] = [];
    for (let r = 0; r < reps; r += 1) {
      const pick: number[] = [];
      for (let i = 0; i < clean.length; i += 1) pick.push(clean[Math.floor(rng() * clean.length)]!);
      boot.push(sd(pick));
    }
    const bootSd = mean(boot);
    if (Number.isFinite(bootSd) && bootSd > 0 && (!Number.isFinite(sdUse) || sdUse === 0)) {
      sdUse = bootSd;
      method = `bootstrap-reps=${reps}`;
    }
  }
  if (!Number.isFinite(sdUse)) {
    return { delta: null, sd: null, z, method, n: clean.length, reason: '无法估计基线噪声' };
  }
  return { delta: z * sdUse, sd: sdUse, z, method, n: clean.length };
}

/**
 * 保守的随时有效置信区间：Hoeffding 型、几何 α 分配（α_n = α / (n(n+1)) 的简化形式）。
 * 参考 Howard et al. 的 anytime-valid 思路；不声称复刻其最优/精确常数。
 */
export function anytimeValidInterval(
  values: readonly number[],
  alpha = 0.05,
): { mean: number; lower: number; upper: number; n: number; radius: number } | null {
  const clean = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  const n = clean.length;
  if (n === 0) return null;
  const m = mean(clean);
  const a = clamp(alpha, 1e-9, 0.999);
  const radius = Math.sqrt(Math.log((2 * (n + 1) * (n + 1)) / a) / (2 * n));
  return { mean: m, lower: m - radius, upper: m + radius, n, radius };
}

/** 评估两层门：硬门独立；S_i/profile 门仅在 profile 有足够分级证据且权重/confidence 非零时启用。 */
export function evaluateCandidateGate(input: {
  hardPass: boolean;
  hardReason?: string;
  baselineScore: number;
  candidateScore: number;
  delta: number | null;
  profile: RsiProfile | { summary?: never } | null;
  profileSummary?: { gate: 'insufficient' | 'sufficient' };
  costOk?: boolean;
}): GateDecision {
  if (!input.hardPass) return { decision: 'rejected', hardPass: false, profileGate: input.profileSummary?.gate ?? 'insufficient', delta: input.delta, reason: input.hardReason ?? '硬门未通过' };
  if (input.costOk === false) return { decision: 'rejected', hardPass: true, profileGate: input.profileSummary?.gate ?? 'insufficient', delta: input.delta, reason: '成本/频率门未通过' };
  const pGate = input.profileSummary?.gate
    ?? (input.profile !== null && 'dimensions' in input.profile && input.profile.dimensions.some((d) => d.weight !== 0 && d.confidence > 0) ? 'sufficient' : 'insufficient');
  if (pGate !== 'sufficient') {
    return { decision: 'insufficient', hardPass: true, profileGate: 'insufficient', delta: input.delta, reason: 'profile 证据/权重不足（insufficient）' };
  }
  if (input.delta === null || !Number.isFinite(input.delta)) {
    return { decision: 'insufficient', hardPass: true, profileGate: 'sufficient', delta: input.delta, reason: 'δ_i 尚未校准/样本不足（insufficient）' };
  }
  const deltaS = input.candidateScore - input.baselineScore;
  if (deltaS < input.delta) {
    return { decision: 'rejected', hardPass: true, profileGate: 'sufficient', delta: input.delta, reason: `ΔS=${deltaS.toFixed(4)} 未超过噪声下限 δ=${input.delta.toFixed(4)}` };
  }
  return { decision: 'accepted', hardPass: true, profileGate: 'sufficient', delta: input.delta, reason: `ΔS=${deltaS.toFixed(4)} ≥ δ=${input.delta.toFixed(4)}` };
}

export interface LocalLongMemCase {
  id: string;
  dimension: (typeof LONG_MEM_EVAL_DIMENSIONS)[number];
  expected: string;
  answer: string;
}

/** 本地五维夹具（确定性检查；不调用官方 GPT-4o judge）。 */
export function runLongMemEvalLocal(cases: readonly LocalLongMemCase[]): {
  total: number;
  passed: number;
  byDimension: Record<string, { total: number; passed: number }>;
  failures: Array<{ id: string; dimension: string }>;
} {
  const byDimension: Record<string, { total: number; passed: number }> = {};
  const failures: Array<{ id: string; dimension: string }> = [];
  let passed = 0;
  for (const c of cases) {
    const bucket = byDimension[c.dimension] ?? { total: 0, passed: 0 };
    bucket.total += 1;
    const ok = c.answer.trim().length > 0 && (c.answer.includes(c.expected) || c.answer.toLowerCase().includes(c.expected.toLowerCase()));
    if (ok) { passed += 1; bucket.passed += 1; } else failures.push({ id: c.id, dimension: c.dimension });
    byDimension[c.dimension] = bucket;
  }
  return { total: cases.length, passed, byDimension, failures };
}

export interface FidelityStages<T> {
  l0: () => T;
  l1?: () => T;
  l2: () => T;
  /** 预先已知的候选数量；候选少/没有低保真证据时退回全量评估 */
  candidateCount?: number;
  budgetOk?: boolean;
}

export function planFidelity<T>(stages: FidelityStages<T>): { levels: Array<'L0' | 'L1' | 'L2'>; reason: string; fallbackToFull: boolean } {
  if (stages.budgetOk === false) return { levels: [], reason: '预算/冷却门未通过，本次不评估', fallbackToFull: false };
  if ((stages.candidateCount ?? 1) < 2 || stages.l1 === undefined) {
    return { levels: ['L0', 'L2'], reason: '候选少或无可靠低保真层，退回全量评估', fallbackToFull: true };
  }
  return { levels: ['L0', 'L1', 'L2'], reason: '多保真/早停调度', fallbackToFull: false };
}

export class RsiMeasure {
  readonly filePath: string;
  readonly calibrationPath: string;
  private readonly ledger?: RsiLedger;
  private readonly now: () => number;
  private readonly monitorState = new Map<string, MonitorSample[]>();

  constructor(options: { filePath?: string; calibrationPath?: string; ledger?: RsiLedger; now?: () => number } = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-rsi-evals.jsonl') : options.filePath;
    this.calibrationPath = options.calibrationPath === undefined ? resolveDataFile('cognition-rsi-calibration.jsonl') : options.calibrationPath;
    this.ledger = options.ledger;
    this.now = options.now ?? (() => Date.now());
  }

  recordEval(input: Omit<EvalRecord, 'id' | 'at'> & { id?: string; at?: number }): EvalRecord {
    const rec: EvalRecord = {
      id: input.id ?? `eval-${this.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: input.at ?? this.now(),
      taskId: input.taskId,
      split: input.split,
      arm: input.arm,
      S: input.S,
      C: input.C,
      repeats: input.repeats,
      metrics: input.metrics,
      status: input.status,
    };
    mkdirSync(dirname(this.filePath), { recursive: true });
    appendFileSync(this.filePath, `${JSON.stringify(rec)}\n`, 'utf8');
    return rec;
  }

  readEvals(): EvalRecord[] {
    if (!existsSync(this.filePath)) return [];
    const out: EvalRecord[] = [];
    for (const line of readFileSync(this.filePath, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (t.length === 0) continue;
      try {
        const parsed = JSON.parse(t) as EvalRecord;
        if (parsed !== null && typeof parsed === 'object' && typeof parsed.S === 'number' && typeof parsed.taskId === 'string') out.push(parsed);
      } catch {
        /* skip bad line */
      }
    }
    return out;
  }

  /** 多保真自动评估：逐层执行，L0 失败即早停；无 L1 或候选少时退回全量 L0+L2。 */
  runEvaluation(input: {
    candidateId: string;
    stages: FidelityStages<{ pass: boolean; score?: number; reason?: string }>;
  }): { levels: string[]; passed: boolean; reason: string; evaluationId?: string } {
    const plan = planFidelity(input.stages);
    if (plan.levels.length === 0) return { levels: [], passed: false, reason: plan.reason };
    const executed: string[] = [];
    for (const level of plan.levels) {
      if (level === 'L0') {
        const out = input.stages.l0();
        executed.push('L0');
        if (!out.pass) return { levels: executed, passed: false, reason: out.reason ?? 'L0 确定性校验/回放未通过' };
      } else if (level === 'L1' && input.stages.l1 !== undefined) {
        const out = input.stages.l1();
        executed.push('L1');
        if (!out.pass) return { levels: executed, passed: false, reason: out.reason ?? 'L1 小回归/smoke 未通过' };
      } else if (level === 'L2') {
        const out = input.stages.l2();
        executed.push('L2');
        if (!out.pass) return { levels: executed, passed: false, reason: out.reason ?? 'L2 完整 holdout 未通过' };
        return { levels: executed, passed: true, reason: plan.reason };
      }
    }
    return { levels: executed, passed: true, reason: plan.reason };
  }

  /** anytime-valid 在线监控：每次结果/定时自动更新，变差/显式负面/区间低于基线发出 rollback 信号。 */
  observeMonitor(sample: MonitorSample, baselineMean: number, alpha = 0.05): RollbackSignal | null {
    const list = [...(this.monitorState.get(sample.artifactId) ?? []), sample].slice(-200);
    this.monitorState.set(sample.artifactId, list);
    const values = list.map((s) => s.value);
    const interval = anytimeValidInterval(values, alpha);
    if (interval === null) return null;
    const negative = sample.negativeSignal === true;
    const worse = interval.upper < baselineMean || (list.length >= 5 && interval.lower < baselineMean && interval.upper < baselineMean);
    if (!negative && !worse) return null;
    const signal: RollbackSignal = {
      artifactId: sample.artifactId,
      at: sample.at,
      reason: negative ? '显式负反馈/纠正，立即触发回滚信号' : `anytime-valid 区间变差：上界 ${interval.upper.toFixed(4)} < 基线 ${baselineMean.toFixed(4)}`,
      mean: interval.mean,
      lower: interval.lower,
      upper: interval.upper,
      samples: interval.n,
    };
    if (this.ledger !== undefined) {
      try {
        this.ledger.append({
          candidateId: `rollback-signal:${sample.artifactId}:${sample.at}`,
          verdict: 'shadow',
          component: 'rsi_measure.monitor',
          evidence: [`artifact:${sample.artifactId}`, `n:${interval.n}`],
          reasons: [signal.reason],
        });
      } catch {
        /* 账本失败不阻断监控 */
      }
    }
    return signal;
  }

  resetMonitor(artifactId?: string): void {
    if (artifactId === undefined) this.monitorState.clear();
    else this.monitorState.delete(artifactId);
  }

  recordCalibration(input: CalibrationRecord): CalibrationRecord {
    mkdirSync(dirname(this.calibrationPath), { recursive: true });
    appendFileSync(this.calibrationPath, `${JSON.stringify(input)}\n`, 'utf8');
    return input;
  }

  writeCalibration(input: CalibrationRecord): CalibrationRecord {
    return this.recordCalibration(input);
  }

  /** 读取校准记录（坏行跳过）。 */
  readCalibration(): CalibrationRecord[] {
    if (!existsSync(this.calibrationPath)) return [];
    const out: CalibrationRecord[] = [];
    try {
      for (const line of readFileSync(this.calibrationPath, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (t.length === 0) continue;
        try {
          const rec = JSON.parse(t) as CalibrationRecord;
          if (rec !== null && typeof rec === 'object' && typeof rec.calibrated === 'boolean') out.push(rec);
        } catch {
          /* 坏行跳过 */
        }
      }
    } catch {
      /* 读失败按无校准处理 */
    }
    return out;
  }

  /** 当前 δ_i floor：仅采用已 calibrated 且带 delta 的最近记录；否则 null（未校准）。 */
  currentDeltaFloor(): number | null {
    const list = this.readCalibration();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const rec = list[i]!;
      if (rec.calibrated === true && typeof rec.delta === 'number' && Number.isFinite(rec.delta) && rec.delta >= 0) return rec.delta;
    }
    return null;
  }

  /** 从评估记录汇总候选/基线（仅使用 holdout；不足返回 insufficient）。 */
  summarizeHoldout(candidateId?: string): { baseline: number[]; candidate: number[]; status: 'sufficient' | 'insufficient' } {
    const evals = this.readEvals().filter((e) => e.split === 'holdout' && (candidateId === undefined || e.id.startsWith(candidateId)));
    const baseline = evals.filter((e) => e.arm === 'baseline').map((e) => e.S);
    const candidate = evals.filter((e) => e.arm === 'candidate').map((e) => e.S);
    return { baseline, candidate, status: baseline.length >= 2 && candidate.length >= 2 ? 'sufficient' : 'insufficient' };
  }

  /**
   * S14B：用本用户本地真实 holdout 评估记录自动校准；无数据/样本不足 → insufficient 记录（calibrated=false）。
   * 只使用 eval 记录（聚合分数，不含原文/密钥）；不读 human。阈值/δ 未校准前不阻断模块自动运行。
   * 不声称插件收益；本地对照/auto-vs-on-off 由 S14B 验收脚本另行提供，此方法只做确定性统计汇总。
   */
  calibrateFromLocalData(options: { minSamples?: number; now?: number } = {}): CalibrationRecord {
    const now = options.now ?? this.now();
    const minSamples = Math.max(4, Math.trunc(options.minSamples ?? 10));
    const evals = this.readEvals();
    const holdout = evals.filter((e) => e.split === 'holdout');
    const baseline = holdout.filter((e) => e.arm === 'baseline').map((e) => e.S).filter((n) => Number.isFinite(n));
    const candidate = holdout.filter((e) => e.arm === 'candidate').map((e) => e.S).filter((n) => Number.isFinite(n));
    const paired = Math.min(baseline.length, candidate.length);
    const window = holdout.length > 0 ? { from: Math.min(...holdout.map((e) => e.at)), to: Math.max(...holdout.map((e) => e.at)) } : 'none';
    const base = { at: now, sampleCount: paired, window, fixtureOnly: false };
    if (baseline.length < minSamples || candidate.length < minSamples) {
      return this.recordCalibration(
        makeCalibrationRecord({
          ...base,
          estimate: null,
          method: 'paired-holdout-delta + anytime-valid CS (Hoeffding-type conservative)',
          delta: null,
          ciWidth: null,
          insufficientReason: `本地真实 holdout 样本不足（baseline ${baseline.length}, candidate ${candidate.length}, 需 ≥${minSamples}）；阈值保持未校准默认`,
          calibrated: false,
          notes: 'S14B 自动校准：无真实数据/样本不足 → insufficient，不宣称收益，不阻断模块自动运行',
        }),
      );
    }
    const diffs: number[] = [];
    for (let i = 0; i < paired; i += 1) diffs.push(candidate[i]! - baseline[i]!);
    const est = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    const variance = diffs.reduce((a, b) => a + (b - est) ** 2, 0) / Math.max(1, diffs.length - 1);
    const sd = Math.sqrt(variance);
    // z=2.0 是 RRSI 默认工程取值，不是本插件已校准阈值；真实阈值由 S14B 报告并需人工复核
    const delta = 2.0 * sd;
    const cs = anytimeValidInterval(diffs, 0.05);
    const calibrated = Number.isFinite(est) && Number.isFinite(delta) && est >= delta && (cs === null || cs.lower > 0);
    return this.recordCalibration(
      makeCalibrationRecord({
        ...base,
        estimate: est,
        method: 'paired-holdout-delta + anytime-valid CS (Hoeffding-type conservative)',
        delta,
        ciWidth: cs === null ? null : cs.upper - cs.lower,
        calibrated,
        ...(calibrated ? {} : { insufficientReason: '估计未超过噪声下限或 anytime-valid 区间仍含 0（未校准）' }),
        notes: 'S14B 本地真实数据自动校准；z=2.0 为 RRSI 默认不是本地已校准阈值；只作本地统计，不宣称插件收益',
      }),
    );
  }
}

export function makeCalibrationRecord(input: Partial<CalibrationRecord> & { calibrated: boolean }): CalibrationRecord {
  const now = Date.now();
  return {
    at: input.at ?? now,
    sampleCount: input.sampleCount ?? 0,
    window: input.window ?? 'unknown',
    estimate: input.estimate ?? null,
    method: input.method ?? 'none',
    delta: input.delta ?? null,
    ciWidth: input.ciWidth ?? null,
    ...(input.insufficientReason === undefined ? {} : { insufficientReason: input.insufficientReason }),
    calibrated: input.calibrated,
    fixtureOnly: input.fixtureOnly ?? false,
    ...(input.notes === undefined ? {} : { notes: input.notes }),
  };
}

export function metricHash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
