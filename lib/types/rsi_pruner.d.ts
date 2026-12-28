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
export declare class RsiPruner {
    private readonly ledger;
    private readonly profile;
    private readonly adapters;
    private readonly now;
    private readonly cooldownMs;
    private readonly minSamples;
    private readonly minAgeMs;
    private readonly statePath;
    private readonly lockPath;
    constructor(options: PrunerOptions);
    private readState;
    private writeState;
    private withLock;
    /**
     * 周期运行（幂等/冷却）：只对显式 auto 来源按确定性指标做软归档；先恢复被误归档且指标恢复的。
     */
    run(options?: {
        force?: boolean;
    }): PruneRunResult;
}
