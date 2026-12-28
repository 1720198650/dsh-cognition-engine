/**
 * src/rsi_persona.ts — PersonaStore 内部自动入口（S10）
 *
 * 约束（2026-12-28 确认 1–6）：
 *   - 只做身份/偏好/慢边界，不写事实/流程/技能；只更新 persona 块的小 diff。
 *   - human 块（含 facts/lockedPhrases）不读不写、字节不变（以规范化 JSON 哈希校验）。
 *   - 锁定短语/边界删改/重写硬拒（不受 strictBoundaries=false 影响）；LLM 自评不作 gate。
 *   - 内部自动入口不复用 confirm、不建 pending；history.by 写 'auto'。
 *   - 原子写 + 单写锁 + snapshot/ledger 持久化校验（失败 fail-closed）+ revision/parentHash
 *     乐观并发校验（用户手改不覆盖）。
 *   - 写前基线（S4 代理/行为回放/lint/drift/human hash）；显式纠正立即覆盖；观察窗/阈值 S14B 校准。
 *   - 自动回滚 persona-only（不能复用恢复双块的 restoreSnapshot）。
 */
import type { RsiLedger } from './rsi_ledger.ts';
import type { RsiMeasure } from './rsi_measure.ts';
import type { RsiProfileStore } from './rsi_profile.ts';
export interface RsiPersonaOptions {
    filePath?: string;
    ledger?: RsiLedger;
    profile?: RsiProfileStore;
    measure?: RsiMeasure;
    now?: () => number;
    /** 观察窗（毫秒）：自动写入前需要证据窗口足够（未校准默认 7 天，S14B 校准） */
    observationWindowMs?: number;
    minEvidence?: number;
    maxDiffChars?: number;
}
export interface RsiPersonaUpdateInput {
    candidateId: string;
    /** 从当前 revision 出发（乐观并发）；不匹配则拒绝，不覆盖用户手改 */
    expectedRevision?: number;
    expectedParentHash?: string;
    /** 候选 persona 文本（小 diff）；必须是完整替换后的 persona.value */
    newValue: string;
    /** 可选：外部/确定性证据摘要（哈希/引用，不含原文） */
    evidenceRefs: string[];
    reason: string;
    /** 显式纠正（立即覆盖：跳过观察窗，但仍走硬门/回滚/并发校验） */
    explicitCorrection?: boolean;
    /** 成对留出评估的 ΔS（S4） */
    deltaS?: number | null;
    /** 基线代理分数（S4） */
    baselineScore?: number;
    candidateScore?: number;
}
export interface RsiPersonaResult {
    accepted: boolean;
    decision: 'accepted' | 'rejected' | 'insufficient';
    reasons: string[];
    revision?: number;
    snapshotId?: string;
    rollback?: 'performed' | 'not-needed' | 'failed';
}
export declare class RsiPersona {
    readonly filePath: string;
    private readonly ledger;
    private readonly profile;
    private readonly measure;
    private readonly now;
    private readonly observationWindowMs;
    private readonly minEvidence;
    private readonly maxDiffChars;
    constructor(options?: RsiPersonaOptions);
    private readDoc;
    /** 自动入口：只 persona 小 diff；hard checks + 统计门 + 原子写 + ledger/snapshot。 */
    autoUpdate(input: RsiPersonaUpdateInput): Promise<RsiPersonaResult>;
    /**
     * S10 自动触发入口（无模型确定性 rollup）：只从显式纠正文本中提取稳定的说话风格/偏好信号，
     * 追加一条极小的 persona 行作为候选；不含稳定偏好信号时返回“无候选+原因”，不写 persona。
     * 候选仍必须通过 autoUpdate 的全部硬门/统计门/并发门；LLM 自评不作 gate。
     */
    attemptFromFeedback(input: {
        kind: 'correction' | 'confirmation' | 'neutral' | 'implicitOk';
        directive?: string;
        sessionId?: string;
        evidenceRef: string;
        deltaS?: number | null;
    }): Promise<RsiPersonaResult>;
    /**
     * 自动回滚 persona-only：只恢复快照里 persona 块；若当前 human 与快照 human 不一致则拒绝（不覆盖用户手改）。
     */
    rollbackPersona(snapshotId: string, expectedAfterHash?: string): {
        ok: boolean;
        reason: string;
    };
}
