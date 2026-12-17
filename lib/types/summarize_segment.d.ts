export interface SegmentCell {
    turnFrom: number;
    topic?: string;
    /** 起段时活跃任务的 id / 状态，用于判『任务边界』。 */
    taskId?: string;
    taskStatus?: string;
    /** 最近一条用户消息的时间（ms）；CTX-06b 空档分段用（断电/旧数据可能没有）。 */
    lastAt?: number;
    texts: Array<{
        turn: number;
        text: string;
    }>;
}
export declare function summarizeSegmentImpl(api: any, sessionId: string, cell: SegmentCell): Promise<void>;
