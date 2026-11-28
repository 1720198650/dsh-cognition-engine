/**
 * src/audit.ts — 追加式审计日志
 *
 * 每次记忆变更写一行 JSONL，只追加不修改，用于回答「这条记忆是谁、什么时候、
 * 通过什么通道写进来的」。文件按大小轮转，避免无限增长。
 *
 * 写入是 fire-and-forget：审计失败绝不能影响主流程。
 */
export interface AuditEvent {
    /** 操作类型：remember / forget / update / delete / restore / consolidate / clear / import。 */
    op: string;
    id?: string;
    subject?: string;
    /** 内容指纹，不存原文，避免审计日志变成第二份记忆库。 */
    hash?: string;
    source?: string;
    origin?: string;
    detail?: string;
    /**
     * **变更前的值**（OPS-02）。
     *
     * 依据 **breadcrumbs**（项目）：`Log the prior value before an overwrite, **in the
     * same call**`——不记旧值，事后无法回答「这条原来是什么」。
     *
     * 依据 **The Governance Tuple**（Zenodo）：`An outcome is traceable if the complete
     * causal path from a root intent to O can be reconstructed from the audit record`。
     *
     * 0.15.0 发版时踩过：`restore()` 缺 `supersededAt`，记忆静默消失，没有任何报错。
     * 有旧值就能查「它什么时候变的、变成什么」。
     *
     * ⚠️ **只存 hash + 前 60 字，不存全文**——
     * 审计日志刻意不存原文（`避免审计日志变成第二份记忆库`）。
     * 全文在 {@link VerbatimStore} 里（MEM-19），两者互补：
     *   verbatim 存全文（取证），audit 存指针 + 摘要（追溯）
     */
    before?: {
        hash?: string;
        subject?: string;
        preview?: string;
    };
    /** 变更后的值（同 before 的约束：只存 hash + 摘要） */
    after?: {
        hash?: string;
        subject?: string;
        preview?: string;
    };
    /** 为什么改（取代理由 / 删除原因 / 手动修正说明） */
    reason?: string;
}
export interface AuditLogOptions {
    filePath?: string;
    /** 单文件上限，超过就轮转成 .1。默认 5MB。 */
    maxBytes?: number;
}
export declare class AuditLog {
    private readonly filePath;
    private readonly maxBytes;
    private chain;
    constructor(options?: AuditLogOptions);
    get path(): string;
    /** 追加一条；永不抛错。 */
    append(event: AuditEvent): void;
    /** 读取最近 N 条（默认 20）。 */
    tail(limit?: number): Promise<string[]>;
    /** 等待排队中的写入落盘（测试与卸载时用）。 */
    flush(): Promise<void>;
    private rotateIfNeeded;
}
