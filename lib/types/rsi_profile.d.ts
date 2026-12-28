/**
 * src/rsi_profile.ts — 每用户 profile 与自动信号（S3）
 *
 * 事件只存归一化信号/可靠性/哈希/引用，不存用户原文或 reaction 片段。
 * 所有可靠性级别（含 implicit/passive/unknown）都自动采集并累积到权重/置信度；
 * 分级只改变权重，不设永久关闭的级别。衰减率/窗口常数留给 S4/S14 校准，
 * 这里只记时间戳、validTo/uncertain 等就绪字段。
 */
export type ReliabilityTier = 'explicit_directive' | 'explicit_confirm' | 'explicit_reject' | 'implicit_dissatisfaction' | 'implicit_accept' | 'passive' | 'unknown';
export declare const RELIABILITY_TIERS: readonly ReliabilityTier[];
/** 分级权重。全部级别都 > 0，确保任何级别都能自动累积（不是永久 off）。 */
export declare const TIER_WEIGHT: Record<ReliabilityTier, number>;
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
    budget: {
        maxTokensPerWeek: number;
        maxCandidatesPerDay: number;
    };
    policy: {
        minEvidence: number;
        delta: number | null;
        shadowOnly: boolean;
    };
}
export declare function hashEvidence(text: string): string;
/** 由数据目录 + 当前用户生成稳定本地 userId（单 dataDir 一个用户）。 */
export declare function localUserId(dataDirPath: string): string;
export declare class RsiProfileStore {
    readonly userId: string;
    readonly eventsPath: string;
    readonly profilePath: string;
    private readonly now;
    private readonly maxEvidence;
    constructor(options?: {
        userId?: string;
        eventsPath?: string;
        profilePath?: string;
        now?: () => number;
        maxEvidence?: number;
    });
    readEvents(): RsiEvent[];
    readProfile(): RsiProfile;
    private persistProfile;
    /**
     * 自动采集一条归一化事件并更新 profile。
     * 不接收原始消息文本：evidenceRef/evidenceHash 由调用方给哈希或引用。
     */
    observe(input: RsiEventInput): RsiEvent;
    /** 只读汇总：用于 S4/S5 gate 判断 profile 是否有足够分级证据。 */
    summary(): {
        userId: string;
        dimensions: Array<{
            id: string;
            weight: number;
            confidence: number;
            evidenceCount: number;
            uncertain: boolean;
        }>;
        evidenceCount: number;
        explicitCount: number;
        gate: 'insufficient' | 'sufficient';
    };
}
