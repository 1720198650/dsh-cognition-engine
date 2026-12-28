/**
 * src/path_rules.ts — 路径触发规则（S7）
 *
 * 约束：
 *   - 只从已验证的结构化路径字段（path / file_path）采集；shell/patch/未知字段不解析，
 *     返回 path-unsupported 并留原因。
 *   - 相对路径只按宿主提供的可信工作区根（cwd）解析；无基准 → path-unresolved。
 *   - 按自动派生的项目 scope（工作区路径哈希）隔离；只存归一化相对路径/哈希，
 *     不存绝对 home、原始命令、用户原文。
 *   - 仅从带路径证据的重复信号生成候选；候选必须经 rsi_gate 才生效。
 *   - 首触不预注入（采集发生在工具调用时），下一轮渲染才生效。
 *   - 冲突规则 fail-closed 不注入。
 */
export interface PathRule {
    id: string;
    origin: 'auto' | 'agent' | 'user';
    scope: string;
    pattern: string;
    text: string;
    playbookIds?: string[];
    evidenceRefs: string[];
    enabled: boolean;
    createdAt: number;
    updatedAt: number;
    validTo?: number;
    enforce?: 'audit' | 'ask' | 'deny';
}
export interface PathObservation {
    seq: number;
    at: number;
    scope: string;
    relPath: string;
    hash: string;
    toolName: string;
    kind: 'positive' | 'negative' | 'correction';
    sessionId: string;
    turn: number;
    evidenceRef?: string;
}
export interface PathObservationInput {
    toolName: string;
    /** 已验证的结构化路径值（仅 path / file_path；调用方负责只传这个） */
    pathValue?: unknown;
    /** 宿主提供的可信工作区根；缺失 → path-unresolved */
    cwd?: unknown;
    sessionId?: string;
    turn?: number;
    kind?: 'positive' | 'negative' | 'correction';
    evidenceRef?: string;
}
export type PathObserveResult = {
    status: 'observed';
    scope: string;
    relPath: string;
    hash: string;
} | {
    status: 'path-unsupported' | 'path-unresolved' | 'path-invalid';
    reason: string;
};
export interface PathRuleCandidate {
    id: string;
    scope: string;
    pattern: string;
    text: string;
    evidenceRefs: string[];
    count: number;
    window: {
        from: number;
        to: number;
    };
}
/** 归一化相对路径：统一分隔符、拒绝绝对路径/盘符/../空段。 */
export declare function normalizeRelativePath(input: string): string | null;
/** 自动派生项目 scope（工作区根哈希；不存根路径本身）。 */
export declare function deriveScope(cwd: string): string;
/** 简化 glob：** 跨段、* 段内、? 单字符；其余按字面量。 */
export declare function globToRegExp(pattern: string): RegExp | null;
export declare function pathMatches(pattern: string, relPath: string): boolean;
export interface PathRuleStoreOptions {
    filePath?: string;
    observationsPath?: string;
    now?: () => number;
    windowMs?: number;
    minCount?: number;
}
export declare class PathRuleStore {
    readonly filePath: string;
    readonly observationsPath: string;
    private readonly now;
    private readonly windowMs;
    private readonly minCount;
    constructor(options?: PathRuleStoreOptions);
    private readRules;
    private writeRules;
    list(includeDisabled?: boolean): PathRule[];
    /** 采集一次结构化路径。返回 status + 归一化相对路径/哈希；不落绝对路径。 */
    observe(input: PathObservationInput): PathObserveResult;
    readObservations(): PathObservation[];
    private appendObservation;
    /**
     * 从重复的路径证据确定性生成候选（需同一 scope+relPath 在窗口内达到最小次数，
     * 且至少有 correction/negative 或同轮/同会话多次正向命中；不存原文）。
     */
    generateCandidates(options?: {
        now?: number;
    }): PathRuleCandidate[];
    /** 自动候选过门后写入（origin 必须为 auto）；返回已存在时幂等。 */
    addAutoRule(input: {
        candidateId?: string;
        scope: string;
        pattern: string;
        text: string;
        evidenceRefs: string[];
        origin?: 'auto' | 'agent' | 'user';
        validTo?: number;
    }): PathRule | null;
    /** 软归档（禁用，不删除；用户规则也只禁用不删）。 */
    archive(id: string): boolean;
    revive(id: string): boolean;
    /** 过期规则自动清理（validTo 过了或超过保留期）。 */
    pruneExpired(now?: number): number;
    /** 匹配当前会话观察到的路径；冲突（同 scope+pattern 多条不同文本）fail-closed 不注入。 */
    match(input: {
        scope: string;
        relPaths: readonly string[];
        now?: number;
    }): {
        entries: Array<{
            ruleId: string;
            pattern: string;
            text: string;
            matchedPath: string;
        }>;
        conflicts: Array<{
            pattern: string;
            ruleIds: string[];
        }>;
    };
    /** 渲染命中规则的动态段文本（无命中返回空串）。 */
    render(input: {
        scope: string;
        relPaths: readonly string[];
        maxChars?: number;
        now?: number;
    }): {
        text: string;
        ruleIds: string[];
        conflicts: Array<{
            pattern: string;
            ruleIds: string[];
        }>;
    };
    /**
     * S4/S14B 本地留出回放（代理指标，不是任务成功真值）：
     * 在近期同 scope 的纠正/负向路径观察（时间留出=最近 30%）上，比较现有启用规则与加入候选规则后的覆盖率。
     * 只返回 0/1 聚合分数，不返回原文；证据不足返回 null（→ insufficient）。
     */
    replayCandidate(input: {
        scope: string;
        pattern: string;
        evidenceRefs: readonly string[];
    }): {
        baseline: number[];
        candidate: number[];
    } | null;
}
