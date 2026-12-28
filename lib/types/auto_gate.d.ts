/**
 * src/auto_gate.ts — 自动门控（S6A 注入门控 + S6B 逐功能 auto 门控 + 注入预算结构）
 *
 * 原则（无惰性模块）：
 *   - auto：由确定性门控决定本次是否生效；无需求/无数据/无能力/无凭据/超预算/冷却中
 *     只让本次不生效并写原因，模块照常自动运行、继续采集。
 *   - on：跳过“自动选择”，但仍走硬门/安全/预算/回滚。
 *   - off：显式覆盖停用。
 * 门控全部是本地确定性规则，不额外调 LLM。
 */
import { type FeatureMode } from './feature_mode.ts';
export interface AutoGateSignals {
    /** 有可用的数据/历史（如已有注记/技能/素材） */
    hasData?: boolean;
    /** 有明确需求/命中任务信号 */
    hasDemand?: boolean;
    /** 能力可用（工具/检索/存储可用） */
    hasCapability?: boolean;
    /** 凭据/模型可用（需要模型的自动环节） */
    hasCredential?: boolean;
    /** 预算/频率未超 */
    budgetOk?: boolean;
    /** 冷却已过 */
    cooldownOk?: boolean;
    /** 隐私/受众门通过 */
    privacyOk?: boolean;
    /** 说明文字（无原文） */
    detail?: string;
}
export interface AutoGateDecision {
    feature: string;
    mode: FeatureMode;
    active: boolean;
    reason: string;
    signals: AutoGateSignals;
    at: number;
}
export interface AutoGateOptions {
    now?: () => number;
    /** 决策落审计（由调用方注入，建议只记录状态变化，避免刷盘） */
    audit?: (decision: AutoGateDecision) => void;
}
/** 纯决策：不写盘、不调 LLM。mode=on 仍受硬前提约束（能力/凭据/预算/隐私/冷却）。 */
export declare function decideAutoGate(feature: string, mode: FeatureMode, signals: AutoGateSignals, now?: number): AutoGateDecision;
/** 运行时门控：保留最近决策，状态变化时可选落审计。决策本身不调 LLM、不写用户数据。 */
export declare class AutoGate {
    private readonly now;
    private readonly audit;
    private readonly lastByFeature;
    constructor(options?: AutoGateOptions);
    decide(feature: string, mode: FeatureMode, signals: AutoGateSignals): AutoGateDecision;
    last(feature: string): AutoGateDecision | undefined;
    snapshot(): AutoGateDecision[];
}
export interface LearnLevelGateInput {
    mode: FeatureMode;
    /** 显式保存的档位（off/fast/deep）或旧布尔值，保留旧显式语义 */
    savedLevel?: string;
    savedAutoLearn?: boolean;
    savedDeepResearch?: boolean;
    /** 宿主提供 web 搜索+抓取能力 */
    capability: boolean;
    /** 模型 provider/model 可用 */
    modelAvailable: boolean;
    /** 多源/不一致/高不确定证据 → 升 deep */
    evidence?: boolean;
}
export interface LearnLevelGateResult {
    level: 'off' | 'fast' | 'deep';
    mode: FeatureMode;
    auto: boolean;
    reason: string;
}
/**
 * S6B learnLevel 三态门控（纯确定性）：
 *   显式保存的 learnLevel 优先保留；旧显式 autoLearn/deepResearch 保留；
 *   缺省 auto：本地不足且允许联网 + 有搜索/模型能力 → fast；只有多源/高不确定证据才升 deep；
 *   无能力/无模型 → 停留 off（仅本次不联网，写入原因，继续自动采集）。
 * 门控本身不调 LLM，不产生惰性模块。
 */
export declare function resolveLearnLevelGate(input: LearnLevelGateInput): LearnLevelGateResult;
/** 从配置解析注入类功能的模式（新字段 > 旧布尔 > auto）。 */
export declare function resolveInjectionModes(config: {
    featureModes?: Record<string, unknown>;
    contextNotesEnabled?: boolean;
    skillsEnabled?: boolean;
    episodesInject?: boolean;
}): {
    contextNotes: FeatureMode;
    skills: FeatureMode;
    episodesInject: FeatureMode;
};
export declare const DEFAULT_MAX_INJECT_CHARS = 6000;
export interface InjectionBlock {
    id: string;
    kind: 'stable' | 'dynamic';
    label: string;
    chars: number;
    included: boolean;
    reason: string;
}
export interface InjectionBudgetInfo {
    limit: number;
    used: number;
    remaining: number;
}
export interface InjectionDropped {
    id?: string;
    chars: number;
    /** 不含原文，只记原因/大小 */
    reason: string;
}
export interface StructuredInjection {
    text: string;
    dynamicText: string;
    blocks: InjectionBlock[];
    budget: InjectionBudgetInfo;
    dropped: InjectionDropped[];
}
/**
 * 把渲染结果结构化为 blocks/budget/dropped，并确保总字数不超过预算。
 * 超预算时从动态段尾部裁剪，再超才裁稳定段尾部；被裁掉的部分只记字数与原因，不留原文。
 */
export declare function structureInjection(input: {
    text: string;
    dynamicText: string;
    pendingChars?: number;
    dropped?: InjectionDropped[];
    limit?: number;
}): StructuredInjection;
/** 注入块字数可复算检查（供测试与面板）。 */
export declare function injectionCharsRecompute(info: {
    text: string;
    dynamicText: string;
    blocks: InjectionBlock[];
    budget: InjectionBudgetInfo;
}): {
    blocksSum: number;
    total: number;
    consistent: boolean;
};
