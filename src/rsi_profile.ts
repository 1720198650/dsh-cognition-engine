/**
 * src/rsi_profile.ts — 每用户 profile 与自动信号（S3）
 *
 * 事件只存归一化信号/可靠性/哈希/引用，不存用户原文或 reaction 片段。
 * 所有可靠性级别（含 implicit/passive/unknown）都自动采集并累积到权重/置信度；
 * 分级只改变权重，不设永久关闭的级别。衰减率/窗口常数留给 S4/S14 校准，
 * 这里只记时间戳、validTo/uncertain 等就绪字段。
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { resolveDataFile } from './util.ts';

export type ReliabilityTier =
  | 'explicit_directive'
  | 'explicit_confirm'
  | 'explicit_reject'
  | 'implicit_dissatisfaction'
  | 'implicit_accept'
  | 'passive'
  | 'unknown';

export const RELIABILITY_TIERS: readonly ReliabilityTier[] = [
  'explicit_directive',
  'explicit_confirm',
  'explicit_reject',
  'implicit_dissatisfaction',
  'implicit_accept',
  'passive',
  'unknown',
];

/** 分级权重。全部级别都 > 0，确保任何级别都能自动累积（不是永久 off）。 */
export const TIER_WEIGHT: Record<ReliabilityTier, number> = {
  explicit_directive: 1.0,
  explicit_confirm: 0.8,
  explicit_reject: 0.9,
  implicit_dissatisfaction: 0.45,
  implicit_accept: 0.25,
  passive: 0.1,
  unknown: 0.05,
};

export interface RsiEvent {
  seq: number;
  at: number;
  userId: string;
  taskId: string;
  kind: 'explicit' | 'behavior' | 'outcome';
  signalKind: string;
  signal: number;
  reliabilityTier: ReliabilityTier;
  reliability: number;
  weight: number;
  confidence: number;
  source: string;
  dimension?: string;
  sessionId?: string;
  topicId?: string;
  evidenceHash?: string;
  evidenceRef?: string;
}

export interface RsiEventInput {
  taskId?: string;
  kind: 'explicit' | 'behavior' | 'outcome';
  signalKind: string;
  signal: number;
  reliabilityTier: ReliabilityTier;
  weight?: number;
  confidence?: number;
  source: string;
  dimension?: string;
  sessionId?: string;
  topicId?: string;
  evidenceHash?: string;
  evidenceRef?: string;
  at?: number;
}

export interface DimensionEvidence {
  ref: string;
  clean: boolean;
  at: number;
  tier: ReliabilityTier;
  signal: number;
}

export interface ProfileDimension {
  id: string;
  label: string;
  weight: number;
  confidence: number;
  evidence: DimensionEvidence[];
  validTo: number | null;
  uncertain: boolean;
}

export interface RsiProfile {
  version: 1;
  userId: string;
  updatedAt: number;
  dimensions: ProfileDimension[];
  hardConstraints: string[];
  budget: { maxTokensPerWeek: number; maxCandidatesPerDay: number };
  policy: { minEvidence: number; delta: number | null; shadowOnly: boolean };
}

const DEFAULT_DIMENSIONS: Array<{ id: string; label: string }> = [
  { id: 'autonomy', label: '少打扰/自动' },
  { id: 'directness', label: '结论先行/直接' },
  { id: 'evidence', label: '可验证/有依据' },
  { id: 'low_friction', label: '少操作/低摩擦' },
];

const HARD_CONSTRAINTS = ['不编数据', '不丢用户数据', '不可逆动作先问', 'human 不自动改'];

export function hashEvidence(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 由数据目录 + 当前用户生成稳定本地 userId（单 dataDir 一个用户）。 */
export function localUserId(dataDirPath: string): string {
  const user = process.env.USERNAME ?? process.env.USER ?? 'local';
  return `u-${createHash('sha256').update(`${dataDirPath}\0${user}`, 'utf8').digest('hex').slice(0, 16)}`;
}

function isTier(value: unknown): value is ReliabilityTier {
  return typeof value === 'string' && (RELIABILITY_TIERS as readonly string[]).includes(value);
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export class RsiProfileStore {
  readonly userId: string;
  readonly eventsPath: string;
  readonly profilePath: string;
  private readonly now: () => number;
  private readonly maxEvidence: number;

  constructor(options: { userId?: string; eventsPath?: string; profilePath?: string; now?: () => number; maxEvidence?: number } = {}) {
    this.eventsPath = options.eventsPath === undefined ? resolveDataFile('cognition-rsi-events.jsonl') : options.eventsPath;
    this.profilePath = options.profilePath === undefined ? resolveDataFile('cognition-rsi-profile.json') : options.profilePath;
    this.userId = options.userId ?? localUserId(dirname(this.profilePath));
    this.now = options.now ?? (() => Date.now());
    this.maxEvidence = Math.max(1, options.maxEvidence ?? 200);
  }

  readEvents(): RsiEvent[] {
    if (!existsSync(this.eventsPath)) return [];
    const out: RsiEvent[] = [];
    try {
      for (const line of readFileSync(this.eventsPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        try {
          const parsed = JSON.parse(trimmed) as Partial<RsiEvent>;
          if (typeof parsed.seq === 'number' && typeof parsed.at === 'number' && typeof parsed.signalKind === 'string' && isTier(parsed.reliabilityTier)) {
            out.push(parsed as RsiEvent);
          }
        } catch {
          /* 坏行跳过 */
        }
      }
    } catch {
      return [];
    }
    return out;
  }

  readProfile(): RsiProfile {
    try {
      if (existsSync(this.profilePath)) {
        const raw = JSON.parse(readFileSync(this.profilePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<RsiProfile>;
        if (raw !== null && typeof raw === 'object' && Array.isArray(raw.dimensions)) {
          return {
            version: 1,
            userId: typeof raw.userId === 'string' ? raw.userId : this.userId,
            updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
            dimensions: raw.dimensions.map((d) => ({
              id: String(d.id),
              label: String(d.label),
              weight: typeof d.weight === 'number' ? d.weight : 0,
              confidence: typeof d.confidence === 'number' ? d.confidence : 0,
              evidence: Array.isArray(d.evidence) ? d.evidence.slice(-this.maxEvidence) : [],
              validTo: typeof d.validTo === 'number' ? d.validTo : null,
              uncertain: d.uncertain === true,
            })),
            hardConstraints: Array.isArray(raw.hardConstraints) ? raw.hardConstraints.map(String) : [...HARD_CONSTRAINTS],
            budget: {
              maxTokensPerWeek: raw.budget?.maxTokensPerWeek ?? 0,
              maxCandidatesPerDay: raw.budget?.maxCandidatesPerDay ?? 0,
            },
            policy: {
              minEvidence: raw.policy?.minEvidence ?? 3,
              delta: typeof raw.policy?.delta === 'number' ? raw.policy.delta : null,
              shadowOnly: raw.policy?.shadowOnly === true,
            },
          };
        }
      }
    } catch {
      /* 损坏时重建 */
    }
    const now = this.now();
    const dimensions = DEFAULT_DIMENSIONS.map((d) => ({
      id: d.id,
      label: d.label,
      weight: 0,
      confidence: 0,
      evidence: [],
      validTo: null,
      uncertain: false,
    }));
    return {
      version: 1,
      userId: this.userId,
      updatedAt: now,
      dimensions,
      hardConstraints: [...HARD_CONSTRAINTS],
      budget: { maxTokensPerWeek: 0, maxCandidatesPerDay: 0 },
      policy: { minEvidence: 3, delta: null, shadowOnly: false },
    };
  }

  private persistProfile(profile: RsiProfile): void {
    mkdirSync(dirname(this.profilePath), { recursive: true });
    const tmp = `${this.profilePath}.tmp-${process.pid}-${this.now()}`;
    writeFileSync(tmp, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
    renameSync(tmp, this.profilePath);
  }

  /**
   * 自动采集一条归一化事件并更新 profile。
   * 不接收原始消息文本：evidenceRef/evidenceHash 由调用方给哈希或引用。
   */
  observe(input: RsiEventInput): RsiEvent {
    if (!isTier(input.reliabilityTier)) throw new Error('reliabilityTier 非法');
    if (typeof input.signal !== 'number' || !Number.isFinite(input.signal)) throw new Error('signal 必须为有限数字');
    if (typeof input.signalKind !== 'string' || input.signalKind.trim().length === 0) throw new Error('signalKind 必填');
    const prev = this.readEvents();
    const at = typeof input.at === 'number' && Number.isFinite(input.at) ? input.at : this.now();
    const reliability = TIER_WEIGHT[input.reliabilityTier];
    const weight = clamp01(typeof input.weight === 'number' && Number.isFinite(input.weight) ? input.weight : reliability);
    const event: RsiEvent = {
      seq: prev.length === 0 ? 1 : prev[prev.length - 1]!.seq + 1,
      at,
      userId: this.userId,
      taskId: typeof input.taskId === 'string' && input.taskId.length > 0 ? input.taskId : 'unknown',
      kind: input.kind,
      signalKind: input.signalKind.trim(),
      signal: input.signal,
      reliabilityTier: input.reliabilityTier,
      reliability,
      weight,
      confidence: clamp01(typeof input.confidence === 'number' && Number.isFinite(input.confidence) ? input.confidence : reliability),
      source: input.source,
      ...(input.dimension === undefined ? {} : { dimension: input.dimension }),
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      ...(input.topicId === undefined ? {} : { topicId: input.topicId }),
      ...(input.evidenceHash === undefined ? {} : { evidenceHash: input.evidenceHash }),
      ...(input.evidenceRef === undefined ? {} : { evidenceRef: input.evidenceRef }),
    };
    mkdirSync(dirname(this.eventsPath), { recursive: true });
    appendFileSync(this.eventsPath, `${JSON.stringify(event)}\n`, 'utf8');

    const profile = this.readProfile();
    const dimId = input.dimension && profile.dimensions.some((d) => d.id === input.dimension)
      ? input.dimension
      : input.dimension && input.dimension.trim().length > 0
        ? input.dimension
        : 'autonomy';
    let dim = profile.dimensions.find((d) => d.id === dimId);
    if (dim === undefined) {
      dim = { id: dimId, label: dimId, weight: 0, confidence: 0, evidence: [], validTo: null, uncertain: false };
      profile.dimensions.push(dim);
    }
    const oldWeight = dim.weight;
    const contribution = event.signal * weight;
    // 自动加权累积：所有可靠性级别都参与（无永久 off 级别）；权重按证据量收敛。
    dim.weight = oldWeight + contribution * (1 - Math.min(0.9, oldWeight === 0 ? 0 : Math.abs(oldWeight) * 0.25));
    dim.confidence = clamp01(dim.confidence + event.confidence * 0.25 * (1 - dim.confidence));
    dim.uncertain = input.reliabilityTier === 'implicit_accept' || input.reliabilityTier === 'passive' || input.reliabilityTier === 'unknown';
    dim.evidence = [
      ...dim.evidence,
      {
        ref: input.evidenceRef ?? input.evidenceHash ?? `event:${event.seq}`,
        clean: reliability >= TIER_WEIGHT.implicit_dissatisfaction,
        at,
        tier: input.reliabilityTier,
        signal: event.signal,
      },
    ].slice(-this.maxEvidence);
    profile.updatedAt = at;
    this.persistProfile(profile);
    return event;
  }

  /** 只读汇总：用于 S4/S5 gate 判断 profile 是否有足够分级证据。 */
  summary(): {
    userId: string;
    dimensions: Array<{ id: string; weight: number; confidence: number; evidenceCount: number; uncertain: boolean }>;
    evidenceCount: number;
    explicitCount: number;
    gate: 'insufficient' | 'sufficient';
  } {
    const p = this.readProfile();
    const allEvidence = p.dimensions.reduce((n, d) => n + d.evidence.length, 0);
    const explicitCount = p.dimensions.reduce(
      (n, d) => n + d.evidence.filter((e) => e.tier.startsWith('explicit_')).length,
      0,
    );
    const hasWeight = p.dimensions.some((d) => d.weight !== 0 && d.confidence > 0);
    const enoughEvidence = allEvidence >= p.policy.minEvidence;
    return {
      userId: p.userId,
      dimensions: p.dimensions.map((d) => ({
        id: d.id,
        weight: d.weight,
        confidence: d.confidence,
        evidenceCount: d.evidence.length,
        uncertain: d.uncertain,
      })),
      evidenceCount: allEvidence,
      explicitCount,
      gate: hasWeight && enoughEvidence ? 'sufficient' : 'insufficient',
    };
  }
}
