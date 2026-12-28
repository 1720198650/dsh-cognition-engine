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

import { resolveFeatureMode, type FeatureMode } from './feature_mode.ts';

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
export function decideAutoGate(
  feature: string,
  mode: FeatureMode,
  signals: AutoGateSignals,
  now: number = Date.now(),
): AutoGateDecision {
  const hardReason = (): string | undefined => {
    if (signals.hasCapability === false) return '能力不可用';
    if (signals.hasCredential === false) return '无可用模型/凭据';
    if (signals.budgetOk === false) return '超预算/频率限制';
    if (signals.cooldownOk === false) return '冷却中';
    if (signals.privacyOk === false) return '隐私/受众门未通过';
    return undefined;
  };
  if (mode === 'off') {
    return { feature, mode, active: false, reason: '显式 off（用户覆盖）', signals, at: now };
  }
  if (mode === 'on') {
    const hard = hardReason();
    if (hard !== undefined) return { feature, mode, active: false, reason: `显式 on 但硬前提不满足：${hard}`, signals, at: now };
    return { feature, mode, active: true, reason: '显式 on（跳过自动选择，仍走硬门/安全/预算/回滚）', signals, at: now };
  }
  const hard = hardReason();
  if (hard !== undefined) {
    return { feature, mode, active: false, reason: `auto 本次不生效：${hard}（模块继续自动采集）`, signals, at: now };
  }
  if (signals.hasDemand === false) {
    return { feature, mode, active: false, reason: 'auto 本次不生效：无需求信号（继续自动采集）', signals, at: now };
  }
  if (signals.hasData === false) {
    return { feature, mode, active: false, reason: 'auto 本次不生效：暂无可用数据/历史（继续自动采集）', signals, at: now };
  }
  return {
    feature,
    mode,
    active: true,
    reason: signals.detail ?? 'auto：需求与数据/能力/预算门均通过',
    signals,
    at: now,
  };
}

/** 运行时门控：保留最近决策，状态变化时可选落审计。决策本身不调 LLM、不写用户数据。 */
export class AutoGate {
  private readonly now: () => number;
  private readonly audit: ((decision: AutoGateDecision) => void) | undefined;
  private readonly lastByFeature = new Map<string, AutoGateDecision>();

  constructor(options: AutoGateOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.audit = options.audit;
  }

  decide(feature: string, mode: FeatureMode, signals: AutoGateSignals): AutoGateDecision {
    const decision = decideAutoGate(feature, mode, signals, this.now());
    const prev = this.lastByFeature.get(feature);
    this.lastByFeature.set(feature, decision);
    if (this.audit !== undefined && (prev === undefined || prev.active !== decision.active || prev.reason !== decision.reason)) {
      try {
        this.audit(decision);
      } catch {
        /* 审计失败不影响自动流程 */
      }
    }
    return decision;
  }

  last(feature: string): AutoGateDecision | undefined {
    return this.lastByFeature.get(feature);
  }

  snapshot(): AutoGateDecision[] {
    return [...this.lastByFeature.values()];
  }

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
export function resolveLearnLevelGate(input: LearnLevelGateInput): LearnLevelGateResult {
  if (input.savedLevel === 'off' || input.savedLevel === 'fast' || input.savedLevel === 'deep') {
    return { level: input.savedLevel, mode: 'on', auto: false, reason: `显式 learnLevel=${input.savedLevel} 保留` };
  }
  if (input.savedDeepResearch === true) {
    return { level: 'deep', mode: 'on', auto: false, reason: '旧显式 deepResearch=true → deep' };
  }
  if (input.savedAutoLearn === true) {
    return { level: 'fast', mode: 'on', auto: false, reason: '旧显式 autoLearn=true → fast' };
  }
  if (input.savedAutoLearn === false) {
    return { level: 'off', mode: 'off', auto: false, reason: '旧显式 autoLearn=false → off' };
  }
  if (input.mode === 'off') {
    return { level: 'off', mode: 'off', auto: false, reason: '显式 off（可选覆盖）' };
  }
  if (input.mode === 'on') {
    if (!input.capability || !input.modelAvailable) {
      return { level: 'off', mode: 'on', auto: false, reason: '显式 on 但硬前提不满足：无搜索/模型能力，本次不联网（继续自动采集）' };
    }
    return { level: input.evidence === true ? 'deep' : 'fast', mode: 'on', auto: false, reason: '显式 on：跳过自动选档，仍受硬前提/成本门约束' };
  }
  const decision = decideAutoGate(
    'learnLevel',
    'auto',
    {
      hasData: true,
      hasDemand: true,
      hasCapability: input.capability,
      hasCredential: input.modelAvailable,
      budgetOk: true,
      detail: input.evidence === true ? '门控选档：多源/高不确定证据 → deep' : '门控选档：本地不足且允许联网 + 搜索/模型可用 → fast',
    },
  );
  if (!decision.active) return { level: 'off', mode: 'auto', auto: true, reason: decision.reason };
  return {
    level: input.evidence === true ? 'deep' : 'fast',
    mode: 'auto',
    auto: true,
    reason: input.evidence === true ? 'auto：证据足够升 deep' : 'auto：能力与预算可用，选择 fast',
  };
}

/** 从配置解析注入类功能的模式（新字段 > 旧布尔 > auto）。 */
export function resolveInjectionModes(config: {
  featureModes?: Record<string, unknown>;
  contextNotesEnabled?: boolean;
  skillsEnabled?: boolean;
  episodesInject?: boolean;
}): { contextNotes: FeatureMode; skills: FeatureMode; episodesInject: FeatureMode } {
  const fm = config.featureModes ?? {};
  return {
    contextNotes: resolveFeatureMode({ name: 'contextNotes', modeValue: fm['contextNotes'], legacyValue: config.contextNotesEnabled }).mode,
    skills: resolveFeatureMode({ name: 'skills', modeValue: fm['skills'], legacyValue: config.skillsEnabled }).mode,
    episodesInject: resolveFeatureMode({ name: 'episodesInject', modeValue: fm['episodesInject'], legacyValue: config.episodesInject }).mode,
  };
}

/* ------------------------------------------------------------------ */
/* S6A 注入块/预算/被挤掉项（render 与 commit 共用同一份结构）          */
/* ------------------------------------------------------------------ */

export const DEFAULT_MAX_INJECT_CHARS = 6_000;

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
export function structureInjection(input: {
  text: string;
  dynamicText: string;
  pendingChars?: number;
  dropped?: InjectionDropped[];
  limit?: number;
}): StructuredInjection {
  const limit = Math.max(200, Math.trunc(input.limit ?? DEFAULT_MAX_INJECT_CHARS));
  let text = input.text.slice(0, limit);
  const roomForDynamic = Math.max(0, limit - text.length);
  let dynamicText = input.dynamicText.slice(0, roomForDynamic);
  const dropped: InjectionDropped[] = [...(input.dropped ?? [])];
  const originalTotal = input.text.length + input.dynamicText.length;
  const trimmed = originalTotal - (text.length + dynamicText.length);
  if (trimmed > 0) {
    const trimmedDynamic = Math.min(input.dynamicText.length, Math.max(0, input.dynamicText.length - dynamicText.length));
    if (trimmedDynamic > 0) dropped.push({ id: 'dynamic_tail', chars: trimmedDynamic, reason: '超出注入总预算，按尾部裁剪动态段' });
    const trimmedStable = trimmed - trimmedDynamic;
    if (trimmedStable > 0) dropped.push({ id: 'stable_tail', chars: trimmedStable, reason: '超出注入总预算，按尾部裁剪稳定段' });
  }
  if (dynamicText.length < input.dynamicText.length) {
    dynamicText = dynamicText.replace(/\s+$/, '');
  }
  if (text.length < input.text.length) {
    text = text.replace(/\s+$/, '');
  }
  const pendingChars = Math.min(input.pendingChars ?? 0, dynamicText.length);
  const blocks: InjectionBlock[] = [];
  if (pendingChars > 0) {
    blocks.push({ id: 'pending_segment_index', kind: 'dynamic', label: '临时段索引', chars: pendingChars, included: true, reason: '本回合临时段索引（CTX-08）' });
  }
  const dynamicRest = dynamicText.length - pendingChars;
  if (dynamicRest > 0) {
    blocks.push({ id: 'dynamic', kind: 'dynamic', label: '动态段（准则/注记/提示）', chars: dynamicRest, included: true, reason: '按当前命中主题/任务动态装配' });
  }
  if (text.length > 0) {
    blocks.push({ id: 'stable', kind: 'stable', label: '稳定段（立场/语感/缺口）', chars: text.length, included: true, reason: '低频稳定段，进 system prompt' });
  }
  const used = text.length + dynamicText.length;
  return {
    text,
    dynamicText,
    blocks,
    budget: { limit, used, remaining: Math.max(0, limit - used) },
    dropped,
  };
}

/** 注入块字数可复算检查（供测试与面板）。 */
export function injectionCharsRecompute(info: {
  text: string;
  dynamicText: string;
  blocks: InjectionBlock[];
  budget: InjectionBudgetInfo;
}): { blocksSum: number; total: number; consistent: boolean } {
  const blocksSum = info.blocks.reduce((sum, b) => sum + b.chars, 0);
  const total = info.text.length + info.dynamicText.length;
  return { blocksSum, total, consistent: blocksSum === total && info.budget.used === total };
}
