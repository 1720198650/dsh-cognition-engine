/**
 * src/auto_scheduler.ts — 把「有但没人调」的模块挂到自动触发点
 *
 * ## 为什么要这个文件（2026-12-06 用户要求）
 *
 * 「不能有全手动的死模块，找一个合适的地方完成自动。」
 *
 * 实测发现的死模块（import 了但 0 引用 / 压根没 import）：
 *   success_trace（成功轨迹——技能库宣称「从轨迹蒸馏」，实际 sourceTraceIds 全是空）
 *   candidate（RRF 三路融合） / admission（准入） / bandit（Thompson 选臂）
 *   repeat_pattern（重复模式） / lookup_route（先查自己） / proactive_scan（主动接火）
 *
 * 本文件把它们串成两条**真自动**的链：
 *
 *   链 A（每轮，纯规则、零模型）：
 *     turn/end ─→ observeTurn() ─→ SuccessTraceStore.record()
 *
 *   链 B（冷却到期 + 够次数，纯规则、零模型）：
 *     轨迹 ─→ repeat_pattern.detectRepeatedPatterns()
 *          ─→ bandit.selectArm() 选最该固化的那个模式
 *          ─→ admission.redactSensitive() 脱敏
 *          ─→ skill.add({ sourceTraceIds })  ← 这一步让「从轨迹蒸馏」变成真的
 *
 * ## 为什么不挂 lookup_route / proactive_scan 进这两条链
 *
 *   lookup_route 会改变「要不要联网」的行为，接错会让人多花钱，要先有真实检索日志才敢接；
 *   proactive_scan 需要「待办/缺口/过期准则」三份输入，属于定时扫描，不属回合结算。
 *   两者留在原模块，等有数据再接（不假装已经接好）。
 *
 * 零依赖：只用本仓模块 + 标准库。
 */
import type { SkillStore } from './skill.ts';
import type { SuccessTraceStore, SuccessStrength } from './success_trace.ts';
/** 蒸馏冷却：两次自动蒸馏之间至少隔这么久（默认 30 分钟）。 */
export declare const DISTILL_COOLDOWN_MS: number;
/** 一次蒸馏最多看多少条轨迹。 */
export declare const DISTILL_WINDOW = 20;
export interface AutoSchedulerDeps {
    traces: SuccessTraceStore;
    skills: SkillStore;
    /** 写一行诊断（可选；不传就不记）。 */
    log?: (kind: string, detail: Record<string, unknown>) => void;
    /** 测试用：注入当前时间。 */
    now?: () => number;
}
export interface ObserveTurnInput {
    sessionId: string;
    turn: number;
    /** 本轮用户要干什么（用户原话，会脱敏）。 */
    task: string;
    /** 模型给出的结论（截断）。拿不到就给空串——不编。 */
    answer: string;
    /** 用户的认可/纠正（空串 = 没表态）。 */
    approval: string;
    /** 本轮注入了哪些准则。 */
    ruleIds: readonly string[];
    /** strong = 用户明确认可；weak = 用户没纠正继续说了别的。 */
    strength: SuccessStrength;
}
export interface DistillOutcome {
    /** 新建技能名；没建就是 undefined。 */
    created?: string;
    /** 为什么没建 / 建了依据什么（给面板和日志看）。 */
    reason: string;
    /** 参与判断的模式数。 */
    patterns: number;
}
export declare class AutoScheduler {
    #private;
    constructor(deps: AutoSchedulerDeps);
    /**
     * 链 A：每轮结束记一条成功轨迹。
     *
     * 只在「用户确实表了态」时记——strong（明确认可）或 weak（没纠正）。
     * 两条都没有就不记，避免把偶然成功当证据（MeRL 的 reward hacking）。
     */
    observeTurn(input: ObserveTurnInput): void;
    /**
     * 链 B：从轨迹里找重复模式，固化成一个技能。
     *
     * 三重门槛，缺一不可：
     *   1. 冷却到期（默认 30 分钟）—— 防止每轮都算一遍；
     *   2. 至少 3 条轨迹 + 至少 3 次重复（repeat_pattern 的默认口径「2 次是偶然」）；
     *   3. 技能库没满（MAX_SKILLS）且不同名。
     *
     * 选哪个模式：bandit.selectArm —— 按成功率的后验分布挑，不是简单取最多的。
     */
    maybeDistill(): DistillOutcome;
}
