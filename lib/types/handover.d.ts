/**
 * src/handover.ts — 自动化交接卡（POT-01）。
 *
 * 依据：lauren（@poteto）《Automate Anything with Grok Bot》（X 2026-11-18，
 * 2123159537016533493）。文章是一篇方法随笔，**没有实验数据**；这里只借它的流程结构：
 *
 *   1. 目标（最终要什么、为什么）≠ 流程（现在怎么一步步做）；
 *   2. 交代六件事：步骤 / 留意点 / 工具 / 怎么验完成 / 信息来源 / 反馈来源；
 *   3. 教「没写出来的判断」：信息冲突时信谁、什么才算完成、待定的事要跟住别重复建；
 *      再给真实例子（包括出过错或临时变通过的）；
 *   4. 顺序：先一次问一个缺的字段，字段齐了先出「复述卡」等人确认，**确认前不执行**；
 *      自动触发（routine）放最后。
 *
 * 这里全是纯函数，不调模型、不落盘、不碰宿主；状态由调用方（cognition_clarify 的入参 brief）
 * 带进来。检测只做表面信号，宁可多给一次访谈，不会阻断任何操作。
 */
export type HandoverFieldKey = 'goal' | 'process' | 'watchouts' | 'verification' | 'infoSources' | 'feedbackSources' | 'tools' | 'conflicts' | 'pending' | 'examples';
export interface HandoverFieldDef {
    key: HandoverFieldKey;
    /** 给模型看的中文字段名（复述卡里也用这个）。 */
    label: string;
    /** 一次只问这一个问题；自带一个「为什么问」的说明由 hint 承担。 */
    question: string;
    /** 这个字段为什么不能省。 */
    hint: string;
}
/**
 * 字段顺序 = 访谈顺序（poteto 文章里的顺序）：
 * 目标 → 流程 → 留意点 → 验收 → 信息来源 → 反馈来源 → 工具 → 冲突信谁 → 待定状态 → 失败例子。
 */
export declare const HANDOVER_FIELDS: readonly HandoverFieldDef[];
/** 交接卡内容：字段 → 答案（字符串或多行数组都接受）。缺的字段就是还没问。 */
export type HandoverBrief = Partial<Record<HandoverFieldKey, string | string[]>>;
export interface HandoverPlan {
    /** ask = 还有字段没交代，问下一个；restate = 齐了，出复述卡等确认。 */
    stage: 'ask' | 'restate';
    /** 当前该问的字段（stage=restate 时为空串）。 */
    field: HandoverFieldKey | '';
    /** 一次只问这一个问题（stage=restate 时为空串）。 */
    question: string;
    /** 还缺哪些字段（按 HANDOVER_FIELDS 顺序）。 */
    missingFields: HandoverFieldKey[];
}
export interface HandoverReport extends HandoverPlan {
    /** 复述卡正文；只有 stage=restate 时给出。 */
    card: string;
    /** 硬规矩：确认前不执行、不建技能/routine。 */
    rule: string;
}
export declare function looksLikeHandoverRequest(text: string): boolean;
/** 只认我们定义的字段；空串、全空白的答案不算已交代。 */
export declare function normalizeBrief(raw: unknown): HandoverBrief;
/** 还缺哪些字段（没有答案、或答案只有空白）。 */
export declare function missingHandoverFields(brief: HandoverBrief): HandoverFieldKey[];
/**
 * 下一步该干什么：
 * - 有缺的字段 → stage=ask，只问第一个缺的（一次一个）；
 * - 都齐了 → stage=restate，给复述卡等确认；**不是「可以执行了」**。
 */
export declare function planHandover(brief: HandoverBrief): HandoverPlan;
/** 复述卡：字段齐了之后给模型/人核对用；缺的字段标「（待确认）」。 */
export declare function renderHandoverCard(brief: HandoverBrief): string;
export declare const HANDOVER_RULE = "\u5148\u628A\u4E0A\u9762\u7684\u76EE\u6807\u4E0E\u6D41\u7A0B\u7528\u81EA\u5DF1\u7684\u8BDD\u590D\u8FF0\u7ED9\u7528\u6237\u3001\u7B49\u7528\u6237\u786E\u8BA4\uFF1B\u786E\u8BA4\u4E4B\u524D\u4E0D\u8981\u6267\u884C\uFF0C\u4E5F\u4E0D\u8981\u5EFA\u6280\u80FD/routine\u3002";
/**
 * 给 cognition_clarify 用的总入口：不是自动化/交接类请求返回 null（行为与旧版一致）；
 * 是的话给出「下一个该问的字段」或「复述卡」。
 */
export declare function inspectHandover(text: string, brief?: HandoverBrief): HandoverReport | null;
