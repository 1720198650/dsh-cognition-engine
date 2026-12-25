/** 从磁盘恢复最近一次已提交的注入快照（重启后使用）。坏文件/缺失 → null。 */
export declare function loadCommittedInjection(api: any): any | null;
export declare function commitInjectedStepImpl(api: any, agentId: string, turn: number): void;
