/**
 * src/rsi_gate.ts — 分层 critic 与逐候选门控（S5）
 *
 * 顺序：
 *   1. 逐 artifact 确定性校验（缺校验器 → fail-closed）
 *   2. 可选独立 LLM critic（仅当 criticProvider/criticModel 与主模型真正不同且预算内；
 *      调用失败/超时/无法解析 → fail-closed；主动弃权或不可核对证据 → 不否决、只记风险）
 *   3. 逐候选统计门：profile 证据是否足够（不够 → insufficient 本次不生效并写原因）+
 *      δ_i floor（ΔS ≥ δ）+ 成本/频率/隐私门
 *   4. 写 rsi_ledger（accepted/rejected；insufficient 记 rejected 附原因？不——单独记 insufficient 理由）
 *
 * anytime-valid 在线监控/回滚、Hyperband 多保真评估调度归 rsi_measure（S14 校准验收）；
 * Pareto 归 S11/候选池；这里都不做逐候选门。
 */
import { RsiLedger, type RsiLedgerEntry } from './rsi_ledger.ts';
export type RsiArtifactType = 'playbook' | 'skill' | 'context_note' | 'path_rule' | 'stance_rule' | 'persona';
export type RsiCandidateAction = 'add' | 'update' | 'retire' | 'archive' | 'revive' | 'rewrite';
export interface RsiArtifactCandidate {
    /** 候选幂等 id（同时用作账本键） */
    id: string;
    artifactType: RsiArtifactType | string;
    action: RsiCandidateAction;
    /** 运行时 store 里的目标 id（update/retire/archive/revive/rewrite 必填） */
    targetId?: string;
    component?: string;
    hypothesis?: string;
    parentId?: string;
    before?: string;
    after?: string;
    diff?: string;
    payload: Record<string, unknown>;
    evidenceRefs: string[];
    cost?: number;
    frequency?: number;
}
export interface RsiCriticVerdict {
    decision: 'approve' | 'reject' | 'abstain';
    reason: string;
    /** 拒绝时必须给的可核对证据（须能在 before/after/diff 中找到） */
    evidence?: string[];
}
export interface RsiCritic {
    provider: string;
    model: string;
    review(candidate: RsiArtifactCandidate): Promise<RsiCriticVerdict>;
}
export interface RsiGateInput {
    profileSummary?: {
        gate: 'sufficient' | 'insufficient';
        evidenceCount?: number;
    };
    /** 成对留出评估的 ΔS */
    deltaS?: number | null;
    /** 本地校准得到的 δ_i floor；未校准时 null */
    deltaFloor?: number | null;
    budget?: {
        spent?: number;
        limit?: number;
    };
    /** 最近 1 小时已接受候选数（调用方维护） */
    recentAccepted?: number;
    /** 是否允许调用 critic（预算门） */
    criticBudgetOk?: boolean;
}
export interface RsiGateCheck {
    name: string;
    pass: boolean;
    detail: string;
}
export interface RsiGateResult {
    candidateId: string;
    decision: 'accepted' | 'rejected' | 'insufficient';
    reasons: string[];
    checks: RsiGateCheck[];
    critic: {
        used: boolean;
        independent: boolean;
        verdict?: string;
        reason?: string;
        risk?: string;
    };
    ledgerEntry?: RsiLedgerEntry;
    at: number;
}
/** 确定性的逐 artifact 校验（导出供测试/候选生成前预检）。 */
export declare function validateArtifactCandidate(candidate: RsiArtifactCandidate): string[];
export interface RsiGateOptions {
    ledger?: RsiLedger;
    now?: () => number;
    critic?: RsiCritic;
    mainModel?: {
        provider?: string;
        model?: string;
    };
    maxCost?: number;
    maxPerHour?: number;
}
export declare class RsiGate {
    private readonly ledger;
    private readonly now;
    private readonly critic;
    private readonly mainModel;
    private readonly maxCost;
    private readonly maxPerHour;
    constructor(options?: RsiGateOptions);
    private criticIndependent;
    evaluate(candidate: RsiArtifactCandidate, input?: RsiGateInput): Promise<RsiGateResult>;
}
