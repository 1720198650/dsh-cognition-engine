/**
 * src/backup.ts — 记忆数据的备份与恢复（M0 / OPS-01）。
 *
 * 为什么要有：2026-11-23 实测，`cognition-state.json` 里 174 条记忆、
 * 加上准则/学习队列/资料库/语感等，**总共约 2.3 MB，全部裸奔没有任何备份**。
 * 写坏一次就全没。
 *
 * 三条设计约束：
 *   1. **零外部依赖**——只用 node:fs / node:zlib / node:path。用 gzip 而不是 zip，
 *      因为 node 内置 zlib，不需要第三方库。
 *   2. **跨盘优先**——默认备份到数据目录的**上一级**（通常同盘），但如果配置了
 *      backupDir 就放那儿。同盘备份在磁盘故障时救不了命，所以文档里要写明。
 *   3. **恢复前先给现状留一份**——恢复错了还能退回来。这条比"恢复成功"更重要。
 */
/** 一个备份文件的元信息。 */
export interface BackupEntry {
    /** 文件名，如 `cognition-backup-20261123-004512.json.gz` */
    name: string;
    /** 绝对路径 */
    path: string;
    /** 创建时间（毫秒） */
    at: number;
    /** 压缩后字节数 */
    bytes: number;
    /** 内含文件数 */
    files: number;
    /** 解压后的内容指纹（用于校验完整性） */
    digest: string;
}
export interface BackupPayload {
    /** 备份时的时间戳 */
    at: number;
    /** 数据目录的绝对路径（恢复时校验） */
    dataDir: string;
    /** 文件名 → 文本内容 */
    files: Record<string, string>;
    /** 每个文件的 sha256，恢复后可校验 */
    hashes: Record<string, string>;
}
export declare function shouldBackupFile(name: string): boolean;
/** 从文件名里挑出要备份的，并按名字排序（保证同一份数据每次备份顺序一致）。 */
export declare function listBackupableFiles(dataDir: string): string[];
/** `2026-11-23 00:45:12` → `20261123-004512`（文件名友好，可排序）。 */
export declare function stampForName(at: number): string;
/** 从文件名反解时间戳；解不出返回 null。 */
export declare function atFromName(name: string): number | null;
export interface CreateBackupResult {
    entry: BackupEntry;
    /** 判断这一份是否跨盘（备份目录与数据目录不在同一个根盘） */
    crossVolume: boolean;
}
/**
 * 创建一份备份。
 *
 * 返回 `crossVolume`——因为**同盘备份在磁盘故障时救不了命**，
 * 界面上要如实告诉用户这一点，不能让人以为"有备份就安全了"。
 */
export declare function createBackup(options: {
    dataDir: string;
    backupDir: string;
    now?: number;
}): CreateBackupResult;
/** 列出目录里所有备份，最新的在前。 */
export declare function listBackups(backupDir: string): BackupEntry[];
/** 只保留最近 keep 份，返回被删掉的文件名。keep <= 0 表示不删。 */
export declare function pruneBackups(backupDir: string, keep: number): string[];
export interface RestoreResult {
    /** 恢复了哪些文件 */
    restored: string[];
    /** 因为内容不一致被跳过的文件（校验失败） */
    skipped: Array<{
        name: string;
        reason: string;
    }>;
    /** 恢复前给现状留的那份备份的路径——**这是回退的唯一凭据** */
    safetyBackup: string;
    /** 备份里的时间戳 */
    backupAt: number;
}
/**
 * 从备份恢复。
 *
 * **关键步骤**：先把当前数据目录整体备份一份（`safetyBackup`），再覆盖。
 * 因为「恢复错了」比「没恢复」更难收拾——没有安全备份的话，误恢复一次就真没了。
 */
export declare function restoreBackup(options: {
    archivePath: string;
    dataDir: string;
    /** 安全备份放哪；不传就放 dataDir 的父目录 */
    safetyDir?: string;
    now?: number;
}): RestoreResult;
