/**
 * src/user_text.ts — 「这真的是用户说的话吗」的过滤
 *
 * ## 为什么需要单独一个文件
 *
 * 这个坑踩过两次，两次都是同一个病根：
 *
 * 1. **LRN-17 的纠正分类**：58 条 correction 记录里 46 条是噪声
 *    （注入段、subagent 通知）。导致我第一版四分类 92% 落进「分不清」。
 * 2. **LRN-18 的重复模式**：939 条 register 里检出 10 个「重复模式」，
 *    前 4 名全是噪声——「工作准则·索引」被当成用户说了 93 次，
 *    `Background subagent finished` 32 次。
 *
 * **病根**：这些管道（register / corrections / injection）都监听 `user/message` 事件，
 * 但 `user/message` 不只承载用户打字——宿主注入的上下文块、subagent 完成通知、
 * 模型切换提示、附件路径，全都走同一个事件。
 *
 * 所以凡是「从用户消息里提取信号」的模块，都必须先过这一层。
 *
 * ## 判据来源
 *
 * 这些标记不是猜的，是实测从 `cognition-register.jsonl` 的真实数据里捞出来的：
 *
 * | 出现次数 | 内容 |
 * |---|---|
 * | 93 | `【工作准则·索引】（正文用 cognition_recall 按 id 取…` |
 * | 32 | `Background subagent rXXXX finished and …` |
 * | 31 | `<path>D:\\dshgz\\_work\\…` |
 * | 19 | `[model changed: assistant turns above this point…` |
 * | — | `【本会话我尚未确认的假设】` / `【主题附注…` / `【资料库相关结论…` / `【上次同类情形】` |
 */
/**
 * 宿主/运行时自动注入的上下文块，**不是人说的话**。
 *
 * 这些块也走 `user/message`（实测确认）。如果不过滤，
 * 「工作准则·索引」会被统计成「用户说了 93 次同一句话」。
 */
const INJECTED_BLOCK_MARKERS = [
    '【工作准则·索引】',
    '【本会话我尚未确认的假设】',
    '【主题附注',
    '【资料库相关结论',
    '【上次同类情形】',
    '【我对上下文的注记',
    '【匹配到的技能',
    '【对比证据（',
    // 2026-11-29 实测漏进来 3 次：`【跨会话记忆】` 是宿主注入的跨会话摘要块，
    // 走 `user/message` 但不是用户说的。
    // **这是 FEED-03 之后的第二次漏**——以后加新注入块，要同步这张表。
    '【跨会话记忆】',
];
/** 系统通知：subagent 完成、模型切换、审批策略变更等。 */
const SYSTEM_NOTICE_PATTERNS = [
    /^Background subagent\b/,
    // ⚠️ `\w+` 匹配不上带连字符的 id（实测 `Agent rev1118-a2 sent a message` 漏了）
    /^Agent [\w-]+ sent a message\b/,
    /^The user changed the approval policy\b/,
    /^\[model changed:/i,
    /^Model changed:/i,
    /^Time sampled while preparing turn\b/,
    /^Tokens prefixed with @/,
    // 定时任务提醒（实测漏进来 4 次）
    /^\[SCHEDULE REMINDER\b/i,
    // 宿主注入的配置块（实测漏进来 4 次）
    /^\[dsh-subagent-default-model\]/i,
    /^\[dsh-/i,
    // 目标轮次块（实测漏进来 3 次）
    /^<goal_round>/i,
    // 其他尖括号包裹的宿主块（`<path>` 另有专门判断）
    /^<(?:goal_round|system|context|reminder)[\s>]/i,
];
/**
 * 纯路径/附件块。
 *
 * ⚠️ **不能要求 `<path>...</path>` 成对闭合**：实测 `excerpt` 被截断到 40 字，
 * `<path>D:\dshgz\2026工作\11.08\西湖变疏散指示灯修复\微` 根本没有闭合标签，
 * 所以「成对匹配」的正则一条都匹配不上，路径全部漏进模式检测。
 *
 * 改成两类判据：
 * 1. 以 `<path>` 开头 → 附件块（不管闭合没闭合）
 * 2. 整条就是一个路径（`C:\` / `\\` / `/` 开头，或只有一个盘符路径）
 */
const ATTACHMENT_PREFIX = /^<path>/i;
const PURE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/)[^\s，。；、]{2,}$/;
/**
 * 判断一段 `user/message` 文本是不是**真的用户在说话**。
 *
 * @returns 是 → true；是注入块/系统通知/纯路径 → false
 */
export function isRealUserText(text) {
    const t = (text ?? '').trim();
    if (t.length === 0)
        return false;
    // 注入块：只要开头是标记就不算（标记都在块首）
    for (const marker of INJECTED_BLOCK_MARKERS) {
        if (t.startsWith(marker))
            return false;
    }
    // 系统通知
    for (const re of SYSTEM_NOTICE_PATTERNS) {
        if (re.test(t))
            return false;
    }
    // 附件块 / 纯路径
    if (ATTACHMENT_PREFIX.test(t))
        return false;
    if (PURE_PATH.test(t))
        return false;
    return true;
}
/**
 * 过滤一批文本，只留用户真说的话。
 *
 * 不改变顺序，不修改元素。
 */
export function filterRealUserText(items) {
    return items.filter((item) => isRealUserText(item.text));
}
