/**
 * src/rsi_measure.ts — 个人 S_i 评估、留出、δ_i 估计与校准（S4/S14B）
 *
 * 同时承担 S14 所需的运行时职责（不新增模块）：
 *   - 自动多保真评估调度（L0/L1/L2；候选少/无可靠低保真层时退回全量并记录原因）
 *   - anytime-valid 在线监控（随时有效区间；变差产出 rollback_signal）
 * 所有统计都是确定性的本地计算；不调用 LLM。阈值/δ 只做方法实现，本地校准前不宣称有效。
 */
import type { RsiProfile } from './rsi_profile.ts';
import type { RsiLedger } from './rsi_ledger.ts';
export declare const LONG_MEM_EVAL_DIMENSIONS: readonly ["information_extraction", "multi_session_reasoning", "temporal_reasoning", "knowledge_update", "abstention"];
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
    window: {
        from: number;
        to: number;
    } | string;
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
/**
 * δ_i：不变基线重复评估的噪声下限（RRSI calibrate 方法：delta = z * sd(null ΔS)）。
 * z 默认 2.0 是 RRSI 的默认工程取值，不是我们已校准的阈值；真实阈值由 S14B 本地数据决定。
 */
export declare function estimateDelta(baselines: readonly number[], options?: {
    z?: number;
    bootstrapReps?: number;
    seed?: number;
}): {
    delta: number | null;
    sd: number | null;
    z: number;
    method: string;
    n: number;
    reason?: string;
};
/**
 * 保守的随时有效置信区间：Hoeffding 型、几何 α 分配（α_n = α / (n(n+1)) 的简化形式）。
 * 参考 Howard et al. 的 anytime-valid 思路；不声称复刻其最优/精确常数。
 */
export declare function anytimeValidInterval(values: readonly number[], alpha?: number): {
    mean: number;
    lower: number;
    upper: number;
    n: number;
    radius: number;
} | null;
/** 评估两层门：硬门独立；S_i/profile 门仅在 profile 有足够分级证据且权重/confidence 非零时启用。 */
export declare function evaluateCandidateGate(input: {
    hardPass: boolean;
    hardReason?: string;
    baselineScore: number;
    candidateScore: number;
    delta: number | null;
    profile: RsiProfile | {
        summary?: never;
    } | null;
    profileSummary?: {
        gate: 'insufficient' | 'sufficient';
    };
    costOk?: boolean;
}): GateDecision;
export interface LocalLongMemCase {
    id: string;
    dimension: (typeof LONG_MEM_EVAL_DIMENSIONS)[number];
    expected: string;
    answer: string;
}
/** 本地五维夹具（确定性检查；不调用官方 GPT-4o judge）。 */
export declare function runLongMemEvalLocal(cases: readonly LocalLongMemCase[]): {
    total: number;
    passed: number;
    byDimension: Record<string, {
        total: number;
        passed: number;
    }>;
    failures: Array<{
        id: string;
        dimension: string;
    }>;
};
export interface FidelityStages<T> {
    l0: () => T;
    l1?: () => T;
    l2: () => T;
    /** 预先已知的候选数量；候选少/没有低保真证据时退回全量评估 */
    candidateCount?: number;
    budgetOk?: boolean;
}
export declare function planFidelity<T>(stages: FidelityStages<T>): {
    levels: Array<'L0' | 'L1' | 'L2'>;
    reason: string;
    fallbackToFull: boolean;
};
export declare class RsiMeasure {
    readonly filePath: string;
    readonly calibrationPath: string;
    private readonly ledger?;
    private readonly now;
    private readonly monitorState;
    constructor(options?: {
        filePath?: string;
        calibrationPath?: string;
        ledger?: RsiLedger;
        now?: () => number;
    });
    recordEval(input: Omit<EvalRecord, 'id' | 'at'> & {
        id?: string;
        at?: number;
    }): EvalRecord;
    readEvals(): EvalRecord[];
    /** 多保真自动评估：逐层执行，L0 失败即早停；无 L1 或候选少时退回全量 L0+L2。 */
    runEvaluation(input: {
        candidateId: string;
        stages: FidelityStages<{
            pass: boolean;
            score?: number;
            reason?: string;
        }>;
    }): {
        levels: string[];
        passed: boolean;
        reason: string;
        evaluationId?: string;
    };
    /** anytime-valid 在线监控：每次结果/定时自动更新，变差/显式负面/区间低于基线发出 rollback 信号。 */
    observeMonitor(sample: MonitorSample, baselineMean: number, alpha?: number): RollbackSignal | null;
    resetMonitor(artifactId?: string): void;
    recordCalibration(input: CalibrationRecord): CalibrationRecord;
    writeCalibration(input: CalibrationRecord): CalibrationRecord;
    /** 读取校准记录（坏行跳过）。 */
    readCalibration(): CalibrationRecord[];
    /** 当前 δ_i floor：仅采用已 calibrated 且带 delta 的最近记录；否则 null（未校准）。 */
    currentDeltaFloor(): number | null;
    /** 从评估记录汇总候选/基线（仅使用 holdout；不足返回 insufficient）。 */
    summarizeHoldout(candidateId?: string): {
        baseline: number[];
        candidate: number[];
        status: 'sufficient' | 'insufficient';
    };
    /**
     * S14B：用本用户本地真实 holdout 评估记录自动校准；无数据/样本不足 → insufficient 记录（calibrated=false）。
     * 只使用 eval 记录（聚合分数，不含原文/密钥）；不读 human。阈值/δ 未校准前不阻断模块自动运行。
     * 不声称插件收益；本地对照/auto-vs-on-off 由 S14B 验收脚本另行提供，此方法只做确定性统计汇总。
     */
    calibrateFromLocalData(options?: {
        minSamples?: number;
        now?: number;
    }): CalibrationRecord;
}
export declare function makeCalibrationRecord(input: Partial<CalibrationRecord> & {
    calibrated: boolean;
}): CalibrationRecord;
export declare function metricHash(value: string): string;
