/**
 * src/stance_guard.ts — 立场 → 工具护栏（S8）
 *
 * 匹配语义（§3.6）：
 *   - tools：工具名精确匹配（不区分大小写会让 `Read`/`read` 混为一谈？按精确字面，大小写敏感；
 *     为兼容宿主命名，统一按原样比较）
 *   - args：有界小写字面子串（无 regex）；只看字符串叶子，总长度上限 4000
 *   - 无 match 的旧规则：按旧 `deny` 词在「工具名 + 参数 JSON」小写包含匹配（行为兼容）
 *   - 缺 enforcement 的旧规则 → audit（只记录不阻断）
 *   - 冲突按 deny > ask > audit
 *   - 不设 remind
 *   - 审计只存 rule id / 工具名 / 原因 / 字段哈希，不存原始敏感参数
 */
import type { StanceItem } from './stance.ts';
import type { RsiArtifactCandidate } from './rsi_gate.ts';
export type StanceEnforcement = 'audit' | 'ask' | 'deny';
export interface StanceExecInput {
    name?: unknown;
    arguments?: unknown;
    agent?: {
        id?: unknown;
    };
    signal?: unknown;
}
export interface StanceGuardOutcome {
    /** allow = 继续 next()；audit = 记录后继续；ask = 交宿主审批（缺审批宿主 deny）；deny = 拒绝 */
    action: 'allow' | 'audit' | 'ask' | 'deny';
    ruleIds: string[];
    reason?: string;
    /** 脱敏后的审计事件（不含原始参数） */
    audit: Array<{
        ruleId: string;
        toolName: string;
        enforcement: StanceEnforcement;
        reason: string;
        argsHash?: string;
        risk?: string;
    }>;
    /** 被跳过的规则/调用原因 */
    skipped: Array<{
        ruleId?: string;
        reason: string;
    }>;
    /** 命中的旧规则（无显式 enforcement）是否有 destructive/unknown 的 ask 候选资格 */
    autoAskCandidates: string[];
}
/**
 * 对一次工具调用评估所有 active forbid 规则（纯函数，便于夹具测试）。
 */
export declare function evaluateStanceGuard(items: readonly StanceItem[], exec: StanceExecInput, options?: {
    now?: number;
}): StanceGuardOutcome;
/** S8：从旧 forbid 规则构造自动 ask 候选（只对 destructive/unknown 且精确命中的工具调用生成）。 */
export declare function buildStanceAskCandidate(item: StanceItem, options: {
    candidateId: string;
    evidenceRefs: string[];
    toolName: string;
    argsHash: string;
}): RsiArtifactCandidate | null;
export interface StanceObservation {
    at: number;
    toolName: string;
    risk: string;
    argsHash: string;
    ruleIds: string[];
    action: string;
}
/**
 * S8/S14B：工具命中观察日志（只存工具名/风险/参数哈希/规则 id/决策，不存原始参数）。
 * 用于 stance ask 候选的本地留出回放评估：legacy audit（基线） vs ask（候选）在真实命中上的覆盖率代理。
 */
export declare class StanceObservationStore {
    readonly filePath: string;
    constructor(options?: {
        filePath?: string;
    });
    append(observation: StanceObservation): void;
    readAll(): StanceObservation[];
    /** 本地留出回放：同来源规则的 destructive/unknown 命中观察；legacy audit 基线 0 vs ask 候选 1。 */
    replayCandidate(sourceRuleId: string, evidenceRefs: readonly string[]): {
        baseline: number[];
        candidate: number[];
    } | null;
}
