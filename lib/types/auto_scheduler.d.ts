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
import type { SuccessTrace, SuccessTraceStore, SuccessStrength } from './success_trace.ts';
/** 蒸馏冷却：两次自动蒸馏之间至少隔这么久（默认 30 分钟）。 */
export declare const DISTILL_COOLDOWN_MS: number;
/** 一次蒸馏最多看多少条轨迹。 */
export declare const DISTILL_WINDOW = 20;
export interface SemanticizeInput {
    /** 簇内每条轨迹的「用户要什么」。 */
    tasks: string[];
    /** 簇内每条轨迹的「模型做了什么」（已截断）。 */
    answers: string[];
    /** 工具序列（聚类依据，可供模型参考）。 */
    toolSequence: string[];
    /** 规则版归纳结果，作为参考与回退。 */
    fallback: {
        name: string;
        steps: string[];
        doneWhen: string;
    };
}
export interface SemanticizeResult {
    name?: string;
    steps?: string[];
    doneWhen?: string;
}
export interface AutoSchedulerDeps {
    traces: SuccessTraceStore;
    skills: SkillStore;
    /** 写一行诊断（可选；不传就不记）。 */
    log?: (kind: string, detail: Record<string, unknown>) => void;
    /** 测试用：注入当前时间。 */
    now?: () => number;
    /**
     * 可选的模型版 Reflector（Trace2Skill arXiv:2603.25158 的核心）。
     * 给了就用模型把多条轨迹归纳成 name/steps/doneWhen；没给或抛错就回退规则版。
     * 由 index.ts 用宿主 LLM 注入；纯后台、带冷却，不影响会话主链。
     */
    semanticize?: (input: SemanticizeInput) => Promise<SemanticizeResult | null>;
    /**
     * S9：自动技能不再直接 skills.add，改为产候选 → rsi_gate → ledger/snapshot → SkillStore。
     * 不传时保留旧行为（直接 add，仅测试/旧调用兼容）。
     */
    submitSkill?: (input: {
        name: string;
        trigger: string;
        steps: string[];
        doneWhen: string;
        sourceTraceIds: string[];
    }) => Promise<{
        accepted: boolean;
        reason?: string;
    }>;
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
    maybeDistill(): Promise<DistillOutcome>;
}
/**
 * S2a 资产验证闸门：技能入库前的结构筛（纯规则、可独立判定，不问模型）。
 *
 * 为什么不能问模型：Proof-Gated Skill Compilation（NeurIPS 2026）做了 560 次
 * 让前沿"教师"模型自查并宣称验证通过，独立执行只确认 52 次 —— **89% 的自报
 * 验证是假的**。所以判据必须是可独立判定的结构证据，不是模型的自我报告。
 *
 * 本函数是准入的**前置结构筛**，不替代 Certifying That an Agent Skill Helps
 * （arXiv:2611.40028）要求的"有/无技能配对 + 统计检验"；后者需要评分函数 s
 * 与任务集（见 docs/scoring.md）。对齐 Zep Agent Skills（arXiv:2611.01386）的
 * Curator 角色：只用可验证证据，不合格不进库。
 *
 * S2a-1b：拒绝理由不再是一句"不合格"，而是**归类的缺陷**。照 SwarmAgentic
 * （arXiv:2506.15672 §4.2 Flaw Identification）把失败结构化的做法——它把缺陷分
 * 成"缺失 / 冗余 / 模糊 / 上下文不完整 / 结果错位"几族，好处是拒绝原因可聚合、
 * 能直接告诉蒸馏侧该补什么。五类与判据的对应：
 *   ambiguous-name      名字模糊      → 名字是工具名拼接，或名字只是工具标识符
 *   missing-semantics   缺语义        → 全部步骤是裸工具名（模型不知道做什么）
 *   incomplete-context  上下文不完整  → 部分步骤是裸工具名（缺对象/参数）
 *   redundant           冗余          → 有完全重复的步骤
 *   misaligned-outcome  结果错位      → doneWhen 缺失，或写的是生成理由
 *
 * 注：SwarmAgentic 消融显示"失败驱动调整"边际最小（完整 8.8 → 去掉 8.4），
 * 所以这里只借它的**缺陷分类学**，不引入它的 PSO 迭代。
 */
export type SkillDefectKind = 'ambiguous-name' | 'missing-semantics' | 'incomplete-context' | 'redundant' | 'misaligned-outcome';
export interface SkillDefect {
    kind: SkillDefectKind;
    /** 给面板/日志看的中文短标签。 */
    label: string;
    /** 具体哪里有问题。 */
    detail: string;
}
export interface SkillVerdict {
    ok: boolean;
    defects: SkillDefect[];
    /** defects 的扁平文字版，兼容旧的日志与 reason 拼接。 */
    reasons: string[];
}
export declare function validateSkillCandidate(c: {
    name: string;
    trigger: string;
    steps: readonly string[];
    doneWhen?: string;
}): SkillVerdict;
/** 一条轨迹的「做什么」步骤：优先用已存的语义 steps；老数据（存的是 tool:xxx）从 answer 现抽。 */
export declare function semanticStepsOf(trace: SuccessTrace): string[];
/** 归纳多条轨迹的步骤：取在 ≥2 条轨迹出现的共识步骤（按首现顺序）；不足则取最长一条。 */
export declare function deriveSkillSteps(traces: readonly SuccessTrace[]): string[];
/** 提炼技能名：从簇内 task 取一条最具体的「要做什么」，清掉指令词与补充说明。 */
export declare function deriveSkillName(traces: readonly SuccessTrace[], pattern: {
    name: string;
    sharedKeywords: string[];
}): string;
/** 提炼完成标志：从 answer 里找「完成/通过/全绿」之类的结论句；退而用 approval，再退用首句。 */
export declare function deriveDoneWhen(traces: readonly SuccessTrace[]): string;
