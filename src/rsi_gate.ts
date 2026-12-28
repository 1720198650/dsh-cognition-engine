/**
 * src/rsi_gate.ts — 分层 critic 与逐候选门控（S5）
 *
 * 顺序：
 *   1. 逐 artifact 确定性校验（缺校验器 → fail-closed）
 *   2. 可选独立 LLM critic（仅当 criticProvider/criticModel 与主模型真正不同且预算内；
 *      调用失败/超时/无法解析 → fail-closed；主动弃权或不可核对证据 → 不否决、只记风险）
 *   3. 逐候选统计门：profile 证据是否足够（不够 → insufficient 本次不生效并写原因）+
 *      δ_i floor（ΔS ≥ δ）+ 成本/频率/隐私门
 *   4. 写 rsi_ledger（accepted/rejected；insufficient 记 rejected 附原因？不——单独记 insufficient 理由）
 *
 * anytime-valid 在线监控/回滚、Hyperband 多保真评估调度归 rsi_measure（S14 校准验收）；
 * Pareto 归 S11/候选池；这里都不做逐候选门。
 */

import { RsiLedger, type RsiLedgerEntry } from './rsi_ledger.ts';

export type RsiArtifactType =
  | 'playbook'
  | 'skill'
  | 'context_note'
  | 'path_rule'
  | 'stance_rule'
  | 'persona';

export type RsiCandidateAction =
  | 'add'
  | 'update'
  | 'retire'
  | 'archive'
  | 'revive'
  | 'rewrite';

export interface RsiArtifactCandidate {
  /** 候选幂等 id（同时用作账本键） */
  id: string;
  artifactType: RsiArtifactType | string;
  action: RsiCandidateAction;
  /** 运行时 store 里的目标 id（update/retire/archive/revive/rewrite 必填） */
  targetId?: string;
  component?: string;
  hypothesis?: string;
  parentId?: string;
  before?: string;
  after?: string;
  diff?: string;
  payload: Record<string, unknown>;
  evidenceRefs: string[];
  cost?: number;
  frequency?: number;
}

export interface RsiCriticVerdict {
  decision: 'approve' | 'reject' | 'abstain';
  reason: string;
  /** 拒绝时必须给的可核对证据（须能在 before/after/diff 中找到） */
  evidence?: string[];
}

export interface RsiCritic {
  provider: string;
  model: string;
  review(candidate: RsiArtifactCandidate): Promise<RsiCriticVerdict>;
}

export interface RsiGateInput {
  profileSummary?: { gate: 'sufficient' | 'insufficient'; evidenceCount?: number };
  /** 成对留出评估的 ΔS */
  deltaS?: number | null;
  /** 本地校准得到的 δ_i floor；未校准时 null */
  deltaFloor?: number | null;
  budget?: { spent?: number; limit?: number };
  /** 最近 1 小时已接受候选数（调用方维护） */
  recentAccepted?: number;
  /** 是否允许调用 critic（预算门） */
  criticBudgetOk?: boolean;
}

export interface RsiGateCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export interface RsiGateResult {
  candidateId: string;
  decision: 'accepted' | 'rejected' | 'insufficient';
  reasons: string[];
  checks: RsiGateCheck[];
  critic: {
    used: boolean;
    independent: boolean;
    verdict?: string;
    reason?: string;
    risk?: string;
  };
  ledgerEntry?: RsiLedgerEntry;
  at: number;
}

const MAX_DIFF_CHARS = 12_000;
const MAX_STRING_CHARS = 4_000;
const MAX_LIST_ITEMS = 32;

const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{12,}/,
  /gh[pousr]_[A-Za-z0-9]{16,}/,
  /AKIA[0-9A-Z]{12,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|token|password|passwd)\s*[:=]\s*['"]?[A-Za-z0-9_\-./+]{10,}/i,
  /authorization\s*:\s*bearer\s+[A-Za-z0-9_\-.]{10,}/i,
];

const ABSOLUTE_PATH_PATTERNS: RegExp[] = [
  /^[A-Za-z]:[\\/]/,
  /^\\\\/,
  /^\/(?:home|Users|root|etc|var|tmp|mnt|opt)\//,
];

const ALLOWED_KEYS: Record<string, readonly string[]> = {
  playbook: ['content', 'section', 'boundary', 'evidenceText', 'title'],
  skill: ['name', 'trigger', 'steps', 'doneWhen', 'ruleIds'],
  context_note: ['text', 'origin', 'evidenceRefs'],
  path_rule: ['pattern', 'glob', 'paths', 'text', 'note', 'playbookIds', 'scope'],
  stance_rule: ['kind', 'text', 'deny', 'enforcement', 'match', 'sourceRuleId'],
  persona: ['dimension', 'text', 'key', 'value'],
};

function hasSecret(text: string): boolean {
  return SECRET_PATTERNS.some((re) => re.test(text));
}

function hasAbsolutePath(text: string): boolean {
  return ABSOLUTE_PATH_PATTERNS.some((re) => re.test(text.trim()));
}

function hasTraversal(text: string): boolean {
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(text);
}

function isNonEmptyString(value: unknown, max = MAX_STRING_CHARS): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function stringArray(value: unknown, maxItems = MAX_LIST_ITEMS): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    out.push(item);
  }
  return out;
}

/** 对 payload 做全局隐私/大小扫描；返回问题列表。 */
function scanPayload(payload: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const keys = Object.keys(payload);
  if (keys.length > 32) problems.push('payload 字段过多（>32）');
  const walk = (value: unknown, path: string, depth: number): void => {
    if (depth > 4) {
      problems.push(`${path} 嵌套过深`);
      return;
    }
    if (typeof value === 'string') {
      if (value.length > MAX_STRING_CHARS) problems.push(`${path} 字符串超长`);
      if (hasSecret(value)) problems.push(`${path} 疑似含密钥/凭据`);
      if (hasAbsolutePath(value)) problems.push(`${path} 含绝对路径（禁止存用户 home/系统路径）`);
      return;
    }
    if (Array.isArray(value)) {
      if (value.length > MAX_LIST_ITEMS) problems.push(`${path} 数组过长`);
      value.forEach((item, i) => walk(item, `${path}[${i}]`, depth + 1));
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, `${path}.${k}`, depth + 1);
    }
  };
  walk(payload, 'payload', 0);
  return problems;
}

function validateSchema(artifactType: string, payload: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const allowed = ALLOWED_KEYS[artifactType];
  if (allowed === undefined) return [`未注册的 artifact 校验器：${artifactType}（fail-closed）`];
  for (const key of Object.keys(payload)) {
    if (!allowed.includes(key)) problems.push(`payload 含未允许字段 ${key}`);
  }
  switch (artifactType) {
    case 'playbook':
      if (!isNonEmptyString(payload['content'], 2_000)) problems.push('playbook.content 必须是非空字符串（≤2000）');
      if (payload['section'] !== undefined && !isNonEmptyString(payload['section'], 120)) problems.push('playbook.section 非法');
      if (payload['boundary'] !== undefined && !isNonEmptyString(payload['boundary'], 500)) problems.push('playbook.boundary 非法');
      break;
    case 'skill': {
      if (!isNonEmptyString(payload['name'], 80)) problems.push('skill.name 必须是非空字符串（≤80）');
      else if (!/^[A-Za-z0-9\u4e00-\u9fff][\w\u4e00-\u9fff .:-]*$/.test(payload['name'] as string)) problems.push('skill.name 含非法字符');
      if (!isNonEmptyString(payload['trigger'], 500)) problems.push('skill.trigger 必须是非空字符串（≤500）');
      const steps = stringArray(payload['steps'], 16);
      if (steps === null || steps.length === 0 || steps.some((s) => s.trim().length === 0 || s.length > 500)) problems.push('skill.steps 必须是 1..16 条非空字符串（≤500）');
      if (!isNonEmptyString(payload['doneWhen'], 300)) problems.push('skill.doneWhen 必须是非空字符串（≤300）');
      break;
    }
    case 'context_note':
      if (!isNonEmptyString(payload['text'], 200)) problems.push('context_note.text 必须是非空字符串（≤200）');
      break;
    case 'path_rule': {
      const raw = payload['pattern'] ?? payload['glob'] ?? payload['paths'];
      const patterns: string[] = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : [];
      if (patterns.length === 0 || patterns.length > 16) problems.push('path_rule 需要 1..16 个 glob');
      for (const p of patterns) {
        if (p.trim().length === 0 || p.length > 300) problems.push('path_rule glob 长度非法');
        if (hasTraversal(p) || hasAbsolutePath(p) || p.startsWith('/') || p.startsWith('~')) problems.push(`path_rule glob 非法（绝对路径或 .. 穿越）：${p}`);
        if (/[\u0000-\u001f]/.test(p)) problems.push('path_rule glob 含控制字符');
      }
      if (payload['text'] !== undefined && !isNonEmptyString(payload['text'], 500)) problems.push('path_rule.text 非法');
      break;
    }
    case 'stance_rule': {
      const kind = payload['kind'];
      if (kind !== undefined && kind !== 'forbid') problems.push('stance_rule.kind 只能是 forbid');
      if (!isNonEmptyString(payload['text'], 500)) problems.push('stance_rule.text 必须是非空字符串（≤500）');
      const enforcement = payload['enforcement'];
      if (enforcement !== undefined && enforcement !== 'audit' && enforcement !== 'ask' && enforcement !== 'deny') problems.push('stance_rule.enforcement 只能是 audit/ask/deny');
      const match = payload['match'];
      if (match !== undefined) {
        if (match === null || typeof match !== 'object' || Array.isArray(match)) problems.push('stance_rule.match 必须是对象');
        else {
          const m = match as Record<string, unknown>;
          for (const key of Object.keys(m)) if (key !== 'tools' && key !== 'args') problems.push(`stance_rule.match 含未允许字段 ${key}`);
          for (const key of ['tools', 'args'] as const) {
            const arr = m[key];
            if (arr === undefined) continue;
            if (!Array.isArray(arr) || arr.length === 0 || arr.length > 16) problems.push(`stance_rule.match.${key} 需要 1..16 项`);
            else for (const item of arr) {
              if (typeof item !== 'string' || item.trim().length === 0 || item.length > 120) problems.push(`stance_rule.match.${key} 含非法项`);
            }
          }
        }
      }
      break;
    }
    case 'persona': {
      if (!isNonEmptyString(payload['text'] ?? payload['value'], 500)) problems.push('persona.text 必须是非空字符串（≤500）');
      if (payload['dimension'] !== undefined && !['autonomy', 'directness', 'evidence', 'low_friction'].includes(String(payload['dimension']))) problems.push('persona.dimension 非法');
      break;
    }
    default:
      break;
  }
  return problems;
}

/** 确定性的逐 artifact 校验（导出供测试/候选生成前预检）。 */
export function validateArtifactCandidate(candidate: RsiArtifactCandidate): string[] {
  const problems: string[] = [];
  if (!isNonEmptyString(candidate.id, 120)) problems.push('候选缺 id');
  const type = String(candidate.artifactType ?? '');
  const payload = candidate.payload;
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    problems.push('payload 必须是对象');
    return problems;
  }
  const lifecycle = candidate.action === 'retire' || candidate.action === 'archive' || candidate.action === 'revive';
  if (lifecycle) {
    const allowed = ALLOWED_KEYS[type];
    if (allowed === undefined) {
      problems.push(`未注册的 artifact 校验器：${type}（fail-closed）`);
    } else {
      if (typeof candidate.targetId !== 'string' || candidate.targetId.trim().length === 0) problems.push(`${candidate.action} 需要 targetId`);
      for (const key of Object.keys(payload)) {
        if (!['id', 'targetId', 'reason'].includes(key)) problems.push(`payload 含未允许字段 ${key}`);
      }
    }
  } else {
    problems.push(...validateSchema(type, payload));
  }
  if (!Array.isArray(candidate.evidenceRefs) || candidate.evidenceRefs.length === 0) problems.push('缺少 evidenceRefs（无证据不允许过门）');
  else if (candidate.evidenceRefs.some((ref) => typeof ref !== 'string' || ref.trim().length === 0 || ref.length > 200)) problems.push('evidenceRefs 非法');
  problems.push(...scanPayload(payload));
  if (candidate.diff !== undefined) {
    if (typeof candidate.diff !== 'string' || candidate.diff.length > MAX_DIFF_CHARS) problems.push('diff 超长');
    else if (hasSecret(candidate.diff)) problems.push('diff 疑似含密钥/凭据');
  }
  for (const field of ['before', 'after'] as const) {
    const v = candidate[field];
    if (v !== undefined && (typeof v !== 'string' || v.length > MAX_DIFF_CHARS)) problems.push(`${field} 超长`);
  }
  if (candidate.cost !== undefined && (typeof candidate.cost !== 'number' || !Number.isFinite(candidate.cost) || candidate.cost < 0)) problems.push('cost 非法');
  if (candidate.frequency !== undefined && (typeof candidate.frequency !== 'number' || !Number.isFinite(candidate.frequency) || candidate.frequency < 0)) problems.push('frequency 非法');
  return problems;
}

function evidenceMatches(text: string, evidence: string[] | undefined): boolean {
  if (!Array.isArray(evidence) || evidence.length === 0) return false;
  const haystack = text.toLowerCase();
  return evidence.some((e) => {
    if (typeof e !== 'string') return false;
    const needle = e.trim().toLowerCase();
    if (needle.length < 4) return false;
    return haystack.includes(needle);
  });
}

export interface RsiGateOptions {
  ledger?: RsiLedger;
  now?: () => number;
  critic?: RsiCritic;
  mainModel?: { provider?: string; model?: string };
  maxCost?: number;
  maxPerHour?: number;
}

export class RsiGate {
  private readonly ledger: RsiLedger | undefined;
  private readonly now: () => number;
  private readonly critic: RsiCritic | undefined;
  private readonly mainModel: { provider?: string; model?: string };
  private readonly maxCost: number;
  private readonly maxPerHour: number;

  constructor(options: RsiGateOptions = {}) {
    this.ledger = options.ledger;
    this.now = options.now ?? (() => Date.now());
    this.critic = options.critic;
    this.mainModel = options.mainModel ?? {};
    this.maxCost = options.maxCost ?? 1;
    this.maxPerHour = options.maxPerHour ?? 20;
  }

  private criticIndependent(): boolean {
    const critic = this.critic;
    if (critic === undefined) return false;
    const mainProvider = (this.mainModel.provider ?? '').trim().toLowerCase();
    const mainModel = (this.mainModel.model ?? '').trim().toLowerCase();
    const cProvider = critic.provider.trim().toLowerCase();
    const cModel = critic.model.trim().toLowerCase();
    if (cProvider.length === 0 || cModel.length === 0) return false;
    return cProvider !== mainProvider || cModel !== mainModel;
  }

  async evaluate(candidate: RsiArtifactCandidate, input: RsiGateInput = {}): Promise<RsiGateResult> {
    const at = this.now();
    const checks: RsiGateCheck[] = [];
    const reasons: string[] = [];
    const criticInfo: RsiGateResult['critic'] = { used: false, independent: false };

    // 1) 逐 artifact 确定性校验（fail-closed）
    const schemaProblems = validateArtifactCandidate(candidate);
    checks.push({ name: 'deterministic', pass: schemaProblems.length === 0, detail: schemaProblems.length === 0 ? 'schema/隐私/大小校验通过' : schemaProblems.join('；') });
    const finish = (decision: RsiGateResult['decision'], extraReasons: string[] = []): RsiGateResult => {
      const allReasons = [...reasons, ...extraReasons];
      let ledgerEntry: RsiLedgerEntry | undefined;
      if (this.ledger !== undefined) {
        try {
          ledgerEntry = this.ledger.append({
            candidateId: candidate.id,
            ...(candidate.parentId === undefined ? {} : { parentId: candidate.parentId }),
            ...(candidate.component === undefined ? {} : { component: candidate.component }),
            ...(candidate.hypothesis === undefined ? {} : { hypothesis: candidate.hypothesis }),
            artifactType: String(candidate.artifactType),
            ...(candidate.targetId === undefined ? {} : { targetId: candidate.targetId }),
            action: candidate.action,
            ...(candidate.before === undefined ? {} : { beforeHash: hashText(candidate.before) }),
            ...(candidate.after === undefined ? {} : { afterHash: hashText(candidate.after) }),
            ...(candidate.diff === undefined ? {} : { diff: candidate.diff.slice(0, 2_000) }),
            evidence: [...candidate.evidenceRefs],
            ...(input.deltaS === undefined || input.deltaS === null ? {} : { deltaS: input.deltaS }),
            ...(candidate.cost === undefined ? {} : { C: candidate.cost }),
            critic: criticInfo,
            gate: { checks, input: { profileGate: input.profileSummary?.gate, deltaS: input.deltaS ?? null, deltaFloor: input.deltaFloor ?? null } },
            verdict: decision === 'accepted' ? 'accepted' : 'rejected',
            reasons: allReasons,
          });
        } catch {
          /* 账本写失败不影响门控结论，由调用方审计 */
        }
      }
      return {
        candidateId: candidate.id,
        decision,
        reasons: allReasons,
        checks,
        critic: criticInfo,
        ...(ledgerEntry === undefined ? {} : { ledgerEntry }),
        at,
      };
    };

    if (schemaProblems.length > 0) {
      reasons.push('确定性校验失败（fail-closed）');
      return finish('rejected');
    }

    // 2) 成本/频率/隐私门（确定性）
    const cost = candidate.cost ?? 0;
    const budget = input.budget;
    const budgetOk = budget?.limit === undefined || budget.limit === undefined
      ? cost <= this.maxCost
      : (budget.spent ?? 0) + cost <= (budget.limit ?? this.maxCost);
    checks.push({ name: 'cost', pass: budgetOk, detail: budgetOk ? `成本 ${cost} 在预算内` : `成本 ${cost} 超出预算` });
    if (!budgetOk) {
      reasons.push('成本/预算门未通过');
      return finish('rejected');
    }
    const freqOk = (input.recentAccepted ?? 0) < this.maxPerHour;
    checks.push({ name: 'frequency', pass: freqOk, detail: freqOk ? '频率在限内' : `最近 1 小时接受数达到上限 ${this.maxPerHour}` });
    if (!freqOk) {
      reasons.push('频率门未通过');
      return finish('rejected');
    }

    // 3) 可选独立 LLM critic
    const independent = this.criticIndependent();
    criticInfo.independent = independent;
    if (this.critic !== undefined && independent && input.criticBudgetOk !== false) {
      criticInfo.used = true;
      try {
        const verdict = await this.critic.review(candidate);
        criticInfo.verdict = verdict.decision;
        criticInfo.reason = verdict.reason.slice(0, 400);
        if (verdict.decision !== 'approve' && verdict.decision !== 'reject' && verdict.decision !== 'abstain') {
          reasons.push('critic 输出无法解析（fail-closed）');
          checks.push({ name: 'critic', pass: false, detail: '无法解析的输出' });
          return finish('rejected');
        }
        const evidenceText = [candidate.before ?? '', candidate.after ?? '', candidate.diff ?? '', JSON.stringify(candidate.payload)].join('\n');
        if (verdict.decision === 'reject') {
          if (evidenceMatches(evidenceText, verdict.evidence)) {
            reasons.push(`独立 critic 拒绝：${verdict.reason.slice(0, 200)}`);
            checks.push({ name: 'critic', pass: false, detail: 'critic 拒绝且有可核对证据' });
            return finish('rejected');
          }
          criticInfo.risk = 'critic 拒绝但未提供可核对证据：不否决，仅记风险';
          checks.push({ name: 'critic', pass: true, detail: criticInfo.risk });
        } else if (verdict.decision === 'abstain') {
          criticInfo.risk = 'critic 主动弃权：不否决，仅记风险';
          checks.push({ name: 'critic', pass: true, detail: criticInfo.risk });
        } else {
          checks.push({ name: 'critic', pass: true, detail: '独立 critic 通过' });
        }
      } catch (error) {
        reasons.push(`critic 调用失败/超时（fail-closed）：${error instanceof Error ? error.message : String(error)}`);
        checks.push({ name: 'critic', pass: false, detail: '调用失败/超时' });
        return finish('rejected');
      }
    } else if (this.critic === undefined || !independent) {
      checks.push({ name: 'critic', pass: true, detail: '无独立 critic：跳过 LLM critic，确定性+统计门照常运行' });
    } else {
      checks.push({ name: 'critic', pass: true, detail: 'critic 预算不足：跳过 LLM critic，确定性+统计门照常运行' });
    }

    // 4) 统计门：profile 证据 + δ_i floor
    const pGate = input.profileSummary?.gate ?? 'insufficient';
    checks.push({ name: 'profile', pass: pGate === 'sufficient', detail: pGate === 'sufficient' ? 'profile 证据充分' : 'profile 证据不足（insufficient）' });
    if (pGate !== 'sufficient') {
      reasons.push('证据不足（insufficient）：本次不生效，继续自动采集');
      return finish('insufficient');
    }
    const deltaFloor = input.deltaFloor ?? null;
    const deltaS = input.deltaS ?? null;
    if (deltaFloor === null || !Number.isFinite(deltaFloor) || deltaS === null || !Number.isFinite(deltaS)) {
      checks.push({ name: 'delta', pass: false, detail: 'δ_i 尚未校准或 ΔS 缺失' });
      reasons.push('δ_i 未校准/无成对留出 ΔS（insufficient）：本次不生效，继续自动采集');
      return finish('insufficient');
    }
    const deltaOk = deltaS >= deltaFloor;
    checks.push({ name: 'delta', pass: deltaOk, detail: deltaOk ? `ΔS=${deltaS.toFixed(4)} ≥ δ=${deltaFloor.toFixed(4)}` : `ΔS=${deltaS.toFixed(4)} < δ=${deltaFloor.toFixed(4)}` });
    if (!deltaOk) {
      reasons.push(`ΔS 未超过噪声下限 δ=${deltaFloor.toFixed(4)}`);
      return finish('rejected');
    }
    reasons.push('确定性/隐私/预算/频率/统计门全部通过');
    return finish('accepted');
  }
}

function hashText(text: string): string {
  // 轻量 FNV-1a；账本里只是去重/对照用，完整 sha256 由 ledger 快照负责
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
