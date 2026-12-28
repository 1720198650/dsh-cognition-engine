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
 * | 31 | `<path><workspace>\\_work\\…` |
 * | 19 | `[model changed: assistant turns above this point…` |
 * | — | `【本会话我尚未确认的假设】` / `【主题附注…` / `【资料库相关结论…` / `【上次同类情形】` |
 */
/**
 * 判断一段 `user/message` 文本是不是**真的用户在说话**。
 *
 * @returns 是 → true；是注入块/系统通知/纯路径 → false
 */
export declare function isRealUserText(text: string): boolean;
/**
 * 过滤一批文本，只留用户真说的话。
 *
 * 不改变顺序，不修改元素。
 */
export declare function filterRealUserText<T extends {
    text: string;
}>(items: readonly T[]): T[];
