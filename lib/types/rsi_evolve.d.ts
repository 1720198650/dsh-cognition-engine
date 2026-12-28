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
import type { RsiLedger } from './rsi_ledger.ts';
import { type RsiGate, type RsiGateResult, type RsiArtifactCandidate } from './rsi_gate.ts';
import type { RsiProfileStore } from './rsi_profile.ts';
import type { RsiMeasure } from './rsi_measure.ts';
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
    target: {
        repo: string;
        baseCommit: string;
        component?: string;
    };
    failureSignature: string;
    failureEvidence: SourceTaskEvidence[];
    artifactAttempts: SourceTaskArtifactAttempt[];
    acceptanceTests: string[];
    priority: number;
    priorityReason: string;
    limits: {
        maxAttempts: number;
        timeoutMs: number;
    };
    budget: {
        maxTokens?: number;
        maxMs?: number;
        maxCost?: number;
    };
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
    target?: {
        repo?: string;
        baseCommit?: string;
        component?: string;
    };
    acceptanceTests?: string[];
}
export interface ArtifactFailureResult {
    enqueued: boolean;
    reason: string;
    task?: SourceTask;
}
export declare function normalizeFailureSignature(input: {
    component: string;
    failureCode?: string;
    tool?: string;
    errorClass?: string;
}): string;
export declare function sourceTaskDedupKey(component: string, failureSignature: string): string;
export declare class SourceTaskQueue {
    readonly filePath: string;
    /** S12：artifact 候选失败尝试账（归一化签名/判定/原因，不含原文与原始参数） */
    readonly attemptsPath: string;
    private readonly now;
    private readonly minOccurrences;
    private readonly windowMs;
    private readonly ttlMs;
    private readonly maxQueue;
    private readonly maxPerDay;
    private readonly claimTimeoutMs;
    private readonly maxAttempts;
    constructor(options?: SourceTaskQueueOptions);
    private readRaw;
    private appendUnlocked;
    list(status?: SourceTaskStatus): SourceTask[];
    get(id: string): SourceTask | undefined;
    private readAttempts;
    private computePriority;
    /** 入队（内部）：去重 pending/claimed 同 dedupKey；过期清理；上限/每日预算。 */
    private enqueueInternal;
    /**
     * 上报一次 artifact 候选失败/拒绝/回滚/insufficient，并按 §3.11 判定是否入队。
     * 阈值/窗口为未校准默认（S14B 校准），不因 B 开关状态而停止。
     */
    reportArtifactFailure(input: ArtifactFailureInput): ArtifactFailureResult;
    /** 单写锁 claim 下一个 pending（按 priority 降序、createdAt 升序；回收超时 claimed）。 */
    claimNext(runnerId: string): {
        task?: SourceTask;
        reason: string;
    };
    /** 由 runner 或内部回写状态（统一锁；只允许合法状态迁移）。 */
    updateStatus(id: string, status: SourceTaskStatus, patch?: Partial<Pick<SourceTask, 'lastError' | 'resultRef' | 'priority' | 'priorityReason' | 'failureEvidence' | 'artifactAttempts'>>): SourceTask | null;
}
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
export declare function rollbackAcceptedArtifact(artifactId: string, reason: string, adapters: RollbackAdapters): {
    rolledBack: boolean;
    artifactType?: string;
    candidateId?: string;
};
export type ApplyCandidate = (candidate: RsiArtifactCandidate, snapshotId: string) => Promise<ApplyResult> | ApplyResult;
export interface RsiEvolveOptions {
    ledger: RsiLedger;
    gate: RsiGate;
    profile: RsiProfileStore;
    measure: RsiMeasure;
    apply?: ApplyCandidate;
    queue?: SourceTaskQueue;
    /** S4/S14B：真实本地留出回放评估器（只返回聚合分数，不返回原文）；无数据返回 null → insufficient */
    localReplay?: (candidate: RsiArtifactCandidate) => {
        baseline: number[];
        candidate: number[];
    } | null;
    /** 快照文件路径提供者（写前基线快照；失败则 fail-closed 不写 store） */
    snapshotPaths?: (candidate: RsiArtifactCandidate) => string[];
    now?: () => number;
    minFailures?: number;
    windowMs?: number;
    target?: {
        repo: string;
        baseCommit: string;
    };
}
export interface RsiEvolveFeedback {
    kind: 'correction' | 'confirmation' | 'neutral' | 'implicitOk';
    ruleIds: string[];
    sessionId: string;
    turn?: number;
    evidenceRef?: string;
}
export declare class RsiEvolve {
    private readonly ledger;
    private readonly gate;
    private readonly profile;
    private readonly measure;
    private readonly apply;
    private readonly queue;
    private readonly localReplay;
    private readonly snapshotPaths;
    private readonly now;
    private readonly minFailures;
    private readonly windowMs;
    private readonly statePath;
    private readonly target;
    private state;
    constructor(options: RsiEvolveOptions);
    private loadState;
    private saveState;
    /**
     * 消费已判定反馈（由 markVerdict 后的下一轮/事件触发；不把本轮 turn/end 当已判定反馈）。
     * 仅 correction 累积失败证据；达到阈值后生成 retire 候选走 rsi_gate（证据不足时 insufficient，继续采集）。
     */
    handleFeedback(input: RsiEvolveFeedback): {
        candidate?: RsiArtifactCandidate;
        accepted: boolean;
        reason: string;
    };
    /** 提交候选给门控；通过则快照→apply→（失败则写 rolled_back）。 */
    submitCandidateAsync(candidate: RsiArtifactCandidate, input?: {
        deltaS?: number | null;
    }): Promise<RsiGateResult>;
    /** AutoScheduler 自动技能候选入口（不再直接 skills.add）：先验证结构，再交门控。 */
    proposeSkill(input: {
        id?: string;
        name: string;
        trigger: string;
        steps: string[];
        doneWhen: string;
        ruleIds?: string[];
        evidenceRefs: string[];
        hypothesis?: string;
        cost?: number;
    }): Promise<RsiGateResult>;
    /** 只生成 pre-gate 候选，不写 store（供测试/调用方手工触发下一道门）。 */
    proposeCandidate(candidate: RsiArtifactCandidate, input?: {
        deltaS?: number | null;
    }): Promise<RsiGateResult>;
}
