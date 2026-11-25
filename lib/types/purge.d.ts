/**
 * src/purge.ts — 按会话清掉我们自己的派生数据（CLN-06）。
 *
 * ## 边界：只删「会话维度」的派生数据
 *
 * 我们只有三个文件带 `sessionId`：
 * `cognition-injection.jsonl` / `cognition-register.jsonl` / `cognition-style.jsonl`。
 *
 * **绝不碰**：记忆（facts，按主题不按会话）、准则（playbook）、资料（sources）、
 * **审计（audit）**。前三个是跨会话资产；审计是「发生过什么」的账，按 VERUM
 * （Governance Tuple）的 invariant：`No deletes, no mutations, ever`——
 * 删审计等于篡改历史。删除这件事本身会 append 一条审计，所以「删过」仍有据可查。
 *
 * ## 依据
 *
 * - **kandev《Task 05: Retire deleted sessions and purge delivery orphans》**：
 *   `Purge every attributable delivery category` / `in bounded restartable work` /
 *   `block textual ID recreation until its purge finishes`。
 * - **Ethyca《Right to be forgotten》**：`Data discovery is incomplete … the first
 *   task is identifying every system that holds the individual's data`——
 *   所以先把「哪些文件有 sessionId」摸清，而不是见文件就扫。
 * - **crewship gdpr**：`reason is REQUIRED`（空理由 400）；`Of the tables the
 *   cascade enumerates below, no row belonging to this workspace still names the
 *   subject once the cascade completes`；`does not touch another workspace's rows`。
 * - **right-to-erasure 参考实现**：三步 `cascading deletes` → `verify deletion
 *   complete`（删完要重读验证没有残留）。
 * - **hermes-agent**：`A row under an active turn lease … is never a candidate`。
 * - **arXiv:2609.36414**（Eternal Sunshine）：`current LLMs fail to delete such
 *   information — even when they claim to have forgotten it`。
 */
/**
 * 校验 sessionId。
 *
 * 为什么必须校验：这个值会直接参与文件过滤，虽然我们不拼路径（不用它做文件名），
 * 但一个畸形值（空、超长、含换行）会让「过滤」变成「匹配所有」或「匹配不到」。
 * session-purge 的护栏第一条就是「session id 必须匹配格式」。
 */
export declare function validateSessionId(id: unknown): {
    ok: boolean;
    reason?: string;
};
export interface PurgeFileResult {
    file: string;
    /** 文件原本的行数。 */
    before: number;
    /** 写回后的行数。 */
    after: number;
    /** 删掉的行数（before - after）。 */
    removed: number;
    /** 出错时的原因；有值说明这个文件没改成功。 */
    error?: string;
}
/**
 * 从一个 jsonl 文件里删掉某会话的所有行。
 *
 * - **原子写**：临时文件 + rename，中途失败不会把原文件截断成半截。
 * - **坏行保留**：解析不了的行**照样保留**——删不掉的坏数据不该被顺手清掉，
 *   那会变成「以为是删会话，其实清了一批别的东西」。
 * - **dryRun**：只算不写。
 */
export declare function purgeJsonlBySession(filePath: string, sessionId: string, options?: {
    dryRun?: boolean;
}): PurgeFileResult;
/**
 * 删完之后重读验证：确认这个会话在这些文件里一行都不剩。
 *
 * 依据 right-to-erasure 参考实现的第 3 步 `verify deletion complete`——
 * 删了不等于删干净，要数一遍。
 */
export declare function verifySessionGone(filePath: string, sessionId: string): {
    clean: boolean;
    residual: number;
};
/** 给一个文件做单文件备份（带 `.bak-`，会被 backup.ts 的 shouldBackupFile 排除）。 */
export declare function backupFileBeside(filePath: string): string | null;
/**
 * 日志脱敏专用规则：**只认「密钥形状」，不认信用卡号**。
 *
 * 为什么不直接用 admission 的 `SENSITIVE_PATTERNS`：那里有一条
 * `/\b(?:\d[ -]*?){13,19}\b/`（信用卡号）。用在「记忆写入」时是对的——
 * 用户可能真贴卡号；但用在「日志脱敏」上误伤率极高：13 位时间戳、
 * URL 里的 17/19 位数字 ID 全被当成卡号替换掉。
 *
 * 实测（2026-11-25 dryRun）就撞到了：4 个"命中"里只有 1 个是真密钥
 * （`api_key = sk-test...`），另外 3 个是 corrections 的时间戳字段和
 * autolearn 的 url 字段。**照原规则执行会把数据改坏。**
 *
 * 所以这里只留「明确是密钥/口令」的三类，并把纯数字模式彻底拿掉。
 */
export declare const LOG_SECRET_PATTERNS: readonly RegExp[];
/** 用日志专用规则脱敏一段文本。 */
export declare function redactLogSecrets(text: string): string;
export interface RedactFileResult {
    file: string;
    /** 可解析的行数。 */
    lines: number;
    /** 被改写过的行数。 */
    changedLines: number;
    error?: string;
}
/**
 * 对一个 jsonl 文件做字段级脱敏。
 *
 * - **只改能解析的 JSON 行**；坏行原样保留（不该因为脱敏把坏数据也动了）。
 * - **原子写**：临时文件 + rename。
 * - **dryRun**：只算不写。
 *
 * @param redact 脱敏函数（默认用 admission 的 redactSensitive）
 */
export declare function redactJsonlFile(filePath: string, options?: {
    dryRun?: boolean;
    redact?: (text: string) => string;
}): RedactFileResult;
/**
 * 脱敏后重读验证：还有没有密钥形状的残留。
 *
 * 先把 `[REDACTED:…]` 占位符剥掉再检查——否则占位符里的前后缀可能被规则误判成新密钥。
 */
export declare function verifyNoSecrets(filePath: string, patterns: readonly RegExp[]): {
    clean: boolean;
    hits: number;
};
