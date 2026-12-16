export interface SegmentCell {
    turnFrom: number;
    topic?: string;
    /** 起段时活跃任务的 id / 状态，用于判『任务边界』。 */
    taskId?: string;
    taskStatus?: string;
    texts: Array<{
        turn: number;
        text: string;
    }>;
}
export declare function summarizeSegmentImpl(api: any, sessionId: string, cell: SegmentCell): Promise<void>;
