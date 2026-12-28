/**
 * src/rsi_ledger.ts — 候选/编辑演进账本 + 不可变 artifact 快照（S2）
 *
 * 设计：
 *   - JSONL append-only，一行一个候选/edit；只追加，不改历史行。
 *   - 独立不可变快照目录：blobs 按 sha256 内容寻址；manifest 记录旧路径 -> hash 或
 *     existed:false。恢复原本不存在的文件时删除它（不会像旧 cpe.restoreFiles 那样写空文件）。
 *   - 单写锁（O_EXCL 锁文件，带 stale 清理）保护追加与快照写；写前 mkdir。
 *   - 不依赖外部数据库/第三方库。
 */
export declare const RSI_LEDGER_VERSION = 1;
export type RsiVerdict = 'shadow' | 'accepted' | 'rejected' | 'pruned' | 'revived' | 'rolled_back';
export interface RsiLedgerEntry {
    seq: number;
    at: number;
    candidateId: string;
    parentId?: string;
    component?: string;
    hypothesis?: string;
    artifactType?: string;
    targetId?: string;
    /** 候选动作（add/update/retire/archive/revive/rewrite）；供自动回滚判定反向操作 */
    action?: string;
    beforeHash?: string;
    afterHash?: string;
    diff?: string;
    evidence: string[];
    S?: number;
    C?: number;
    deltaS?: number;
    deltaC?: number;
    critic?: unknown;
    gate?: unknown;
    verdict: RsiVerdict;
    snapshotId?: string;
    reasons?: string[];
}
export interface RsiLedgerInput {
    candidateId: string;
    parentId?: string;
    component?: string;
    hypothesis?: string;
    artifactType?: string;
    targetId?: string;
    action?: string;
    beforeHash?: string;
    afterHash?: string;
    diff?: string;
    evidence?: string[];
    S?: number;
    C?: number;
    deltaS?: number;
    deltaC?: number;
    critic?: unknown;
    gate?: unknown;
    verdict: RsiVerdict;
    snapshotId?: string;
    reasons?: string[];
    at?: number;
}
export interface SnapshotFile {
    path: string;
    existed: boolean;
    sha256: string | null;
    size?: number;
}
export interface RsiSnapshotManifest {
    version: typeof RSI_LEDGER_VERSION;
    snapshotId: string;
    at: number;
    candidateId?: string;
    reason?: string;
    files: SnapshotFile[];
}
export declare class RsiLedgerError extends Error {
    constructor(message: string);
}
export declare class RsiLedger {
    readonly filePath: string;
    readonly snapshotDir: string;
    private readonly lockPath;
    private readonly now;
    private readonly lockStaleMs;
    constructor(options?: {
        filePath?: string;
        snapshotDir?: string;
        now?: () => number;
        lockStaleMs?: number;
    });
    private withLock;
    readAll(): RsiLedgerEntry[];
    latest(limit?: number): RsiLedgerEntry[];
    append(input: RsiLedgerInput): RsiLedgerEntry;
    /** 记录“候选被拒也留证据”的快捷方式。 */
    reject(candidateId: string, reasons: string[], extra?: Partial<RsiLedgerInput>): RsiLedgerEntry;
    private snapshotPath;
    private blobPath;
    verifySnapshot(snapshotId: string): {
        ok: boolean;
        problems: string[];
        manifest?: RsiSnapshotManifest;
    };
    snapshotFiles(snapshotId: string, files: readonly string[], options?: {
        candidateId?: string;
        reason?: string;
    }): RsiSnapshotManifest;
    /** 恢复快照：存在过的文件写回原内容（临时文件 + rename），原本不存在的文件删除。 */
    restoreSnapshot(snapshotId: string): {
        restored: string[];
        deleted: string[];
    };
}
