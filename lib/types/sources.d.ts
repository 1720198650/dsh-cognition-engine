export interface SourceRecord {
    id: string;
    at: number;
    kind: 'paste' | 'file' | 'web';
    title: string;
    content: string;
    contentHash: string;
    prevHash: string;
    hash: string;
    /** 来源地址或本机路径（可空） */
    locator?: string;
    /**
     * 原始网页 URL（可空）。
     *
     * **刻意不进 hash payload**：现有 82 条记录建立时没有这个字段，
     * 把它算进链上会让历史记录全部校验失败。url 只是「指针」不是内容，
     * 内容完整性由 contentHash 保护，已足够。
     */
    url?: string;
}
export declare class SourceStore {
    readonly filePath: string;
    private readonly clock;
    private records;
    constructor(options: {
        filePath: string;
        now?: () => number;
    });
    private load;
    /** 追加一条不可变来源，返回 id。 */
    append(input: {
        kind: 'paste' | 'file' | 'web';
        title: string;
        content: string;
        locator?: string;
        url?: string;
    }): SourceRecord;
    get(id: string): SourceRecord | undefined;
    list(limit?: number): SourceRecord[];
    /** 校验内容哈希 + 链。任何一条被改，从该点起断。 */
    verify(): {
        ok: boolean;
        total: number;
        brokenAt: string | null;
    };
}
