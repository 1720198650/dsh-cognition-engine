/**
 * src/stance_guard.ts — 立场 → 工具护栏（S8）
 *
 * 匹配语义（§3.6）：
 *   - tools：工具名精确匹配（不区分大小写会让 `Read`/`read` 混为一谈？按精确字面，大小写敏感；
 *     为兼容宿主命名，统一按原样比较）
 *   - args：有界小写字面子串（无 regex）；只看字符串叶子，总长度上限 4000
 *   - 无 match 的旧规则：按旧 `deny` 词在「工具名 + 参数 JSON」小写包含匹配（行为兼容）
 *   - 缺 enforcement 的旧规则 → audit（只记录不阻断）
 *   - 冲突按 deny > ask > audit
 *   - 不设 remind
 *   - 审计只存 rule id / 工具名 / 原因 / 字段哈希，不存原始敏感参数
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { StanceItem } from './stance.ts';
import { riskOfName } from './tool_risk.ts';
import type { RsiArtifactCandidate } from './rsi_gate.ts';
import { resolveDataFile } from './util.ts';

export type StanceEnforcement = 'audit' | 'ask' | 'deny';

export interface StanceExecInput {
  name?: unknown;
  arguments?: unknown;
  agent?: { id?: unknown };
  signal?: unknown;
}

export interface StanceGuardOutcome {
  /** allow = 继续 next()；audit = 记录后继续；ask = 交宿主审批（缺审批宿主 deny）；deny = 拒绝 */
  action: 'allow' | 'audit' | 'ask' | 'deny';
  ruleIds: string[];
  reason?: string;
  /** 脱敏后的审计事件（不含原始参数） */
  audit: Array<{
    ruleId: string;
    toolName: string;
    enforcement: StanceEnforcement;
    reason: string;
    argsHash?: string;
    risk?: string;
  }>;
  /** 被跳过的规则/调用原因 */
  skipped: Array<{ ruleId?: string; reason: string }>;
  /** 命中的旧规则（无显式 enforcement）是否有 destructive/unknown 的 ask 候选资格 */
  autoAskCandidates: string[];
}

const MAX_ARGS_CHARS = 4_000;
const MAX_MATCH_TERMS = 16;
const MAX_TERM_CHARS = 120;

function shortHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/** 收集参数里的字符串叶子（有界、防循环引用）。 */
function collectStrings(value: unknown, out: string[], budget: { used: number }, depth = 0): void {
  if (budget.used >= MAX_ARGS_CHARS || depth > 6) return;
  if (typeof value === 'string') {
    const slice = value.slice(0, Math.min(value.length, MAX_ARGS_CHARS - budget.used));
    out.push(slice);
    budget.used += slice.length;
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, budget, depth + 1);
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) collectStrings(v, out, budget, depth + 1);
  }
}

function validTerms(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length === 0 || value.length > MAX_MATCH_TERMS) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const term = item.trim();
    if (term.length === 0 || term.length > MAX_TERM_CHARS) return null;
    out.push(term);
  }
  return out;
}

function enforcementOf(item: StanceItem): StanceEnforcement | 'invalid' {
  const raw = item.enforcement;
  if (raw === undefined || raw === null) return 'audit';
  if (raw === 'audit' || raw === 'ask' || raw === 'deny') return raw;
  return 'invalid';
}

/**
 * 对一次工具调用评估所有 active forbid 规则（纯函数，便于夹具测试）。
 */
export function evaluateStanceGuard(
  items: readonly StanceItem[],
  exec: StanceExecInput,
  options: { now?: number } = {},
): StanceGuardOutcome {
  const now = options.now ?? Date.now();
  const audit: StanceGuardOutcome['audit'] = [];
  const skipped: StanceGuardOutcome['skipped'] = [];
  const toolName = typeof exec.name === 'string' ? exec.name : '';
  if (toolName.trim().length === 0) {
    return { action: 'allow', ruleIds: [], audit, skipped: [{ reason: '缺少工具名，跳过立场护栏' }], autoAskCandidates: [] };
  }
  const argsText: string = (() => {
    const strings: string[] = [];
    collectStrings(exec.arguments, strings, { used: 0 });
    let joined = strings.join('\n');
    if (joined.length === 0 && exec.arguments !== undefined && exec.arguments !== null && typeof exec.arguments !== 'string') {
      try {
        joined = JSON.stringify(exec.arguments) ?? '';
      } catch {
        joined = '';
      }
    }
    return joined.slice(0, MAX_ARGS_CHARS);
  })();
  const lowerArgs = argsText.toLowerCase();
  const lowerTool = toolName.toLowerCase();
  const legacyText = `${lowerTool} ${lowerArgs}`.slice(0, MAX_ARGS_CHARS + 200);
  const argsHash = shortHash(argsText);
  const risk = riskOfName(toolName);

  const matched: Array<{ item: StanceItem; enforcement: StanceEnforcement; legacy: boolean }> = [];
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue;
    if (item.active !== true || item.kind !== 'forbid') continue;
    if (typeof item.text !== 'string' || item.text.trim().length < 2) continue;
    if (item.validTo !== undefined && item.validTo <= now) {
      skipped.push({ ruleId: item.id, reason: '规则已过期（validTo）' });
      continue;
    }
    const enforcement = enforcementOf(item);
    if (enforcement === 'invalid') {
      skipped.push({ ruleId: item.id, reason: `未知 enforcement=${String(item.enforcement)}，按 audit 处理` });
      audit.push({ ruleId: item.id, toolName, enforcement: 'audit', reason: 'invalid enforcement → audit', argsHash, risk });
    }
    const effective: StanceEnforcement = enforcement === 'invalid' ? 'audit' : enforcement;
    const match = item.match;
    if (match !== undefined && match !== null) {
      if (match !== null && typeof match === 'object') {
        const toolsRaw = (match as { tools?: unknown }).tools;
        const argsRaw = (match as { args?: unknown }).args;
        const tools = toolsRaw === undefined ? undefined : validTerms(toolsRaw);
        const args = argsRaw === undefined ? undefined : validTerms(argsRaw);
        const toolsInvalid = toolsRaw !== undefined && tools === null;
        const argsInvalid = argsRaw !== undefined && args === null;
        if (toolsInvalid || argsInvalid || ((tools == null || tools.length === 0) && (args == null || args.length === 0))) {
          skipped.push({ ruleId: item.id, reason: 'match 无效/超限（tools/args 需 1..16 项且 ≤120 字），跳过' });
          audit.push({ ruleId: item.id, toolName, enforcement: effective, reason: 'invalid match → skip', argsHash, risk });
          continue;
        }
        const toolsUse = tools === null ? undefined : tools;
        const argsUse = args === null ? undefined : args;
        const toolsOk = toolsUse === undefined ? true : toolsUse.includes(toolName);
        const argsOk = argsUse === undefined ? true : argsUse.some((term) => term.length > 0 && lowerArgs.includes(term.toLowerCase()));
        if (toolsOk && argsOk) matched.push({ item, enforcement: effective, legacy: false });
      }
      continue;
    }
    // 旧规则：deny 词包含匹配（仅明确词命中）
    const deny = Array.isArray(item.deny) ? item.deny : [];
    const words = deny.filter((w): w is string => typeof w === 'string' && w.trim().length >= 2);
    if (words.length === 0) {
      // 没有结构化 match 也没有 deny 词：不猜语义，不匹配（旧 violates 同义）
      skipped.push({ ruleId: item.id, reason: '旧规则无 deny 词/match，不参与工具护栏匹配' });
      continue;
    }
    const hit = words.find((w) => legacyText.includes(w.toLowerCase()));
    if (hit !== undefined) matched.push({ item, enforcement: effective, legacy: true });
  }

  if (matched.length === 0) {
    return { action: 'allow', ruleIds: [], audit, skipped, autoAskCandidates: [] };
  }

  const rank: Record<StanceEnforcement, number> = { audit: 0, ask: 1, deny: 2 };
  let top: StanceEnforcement = 'audit';
  for (const m of matched) if (rank[m.enforcement] > rank[top]) top = m.enforcement;

  const ruleIds: string[] = [];
  for (const m of matched) {
    ruleIds.push(m.item.id);
  }
  const autoAskCandidates = matched
    .filter((m) => m.legacy && m.item.enforcement === undefined && (risk === 'destructive' || risk === 'unknown'))
    .map((m) => m.item.id);

  for (const m of matched) {
    audit.push({
      ruleId: m.item.id,
      toolName,
      enforcement: m.enforcement,
      reason: m.legacy ? 'deny 词命中（旧规则）' : 'match 精确命中',
      argsHash,
      risk,
    });
  }
  const denyRules = matched.filter((m) => m.enforcement === 'deny').map((m) => `[${m.item.id}] ${m.item.text}`);
  const askRules = matched.filter((m) => m.enforcement === 'ask').map((m) => `[${m.item.id}] ${m.item.text}`);
  if (top === 'deny') {
    return { action: 'deny', ruleIds, reason: `违反立场护栏（deny）：${denyRules.join('；')}`, audit, skipped, autoAskCandidates };
  }
  if (top === 'ask') {
    return { action: 'ask', ruleIds, reason: `命中立场护栏 ask：${askRules.join('；')}。需要用户审批。`, audit, skipped, autoAskCandidates };
  }
  return { action: 'audit', ruleIds, reason: '命中立场规则（audit：只记录，不阻断）', audit, skipped, autoAskCandidates };
}

/** S8：从旧 forbid 规则构造自动 ask 候选（只对 destructive/unknown 且精确命中的工具调用生成）。 */
export function buildStanceAskCandidate(
  item: StanceItem,
  options: { candidateId: string; evidenceRefs: string[]; toolName: string; argsHash: string },
): RsiArtifactCandidate | null {
  if (item.active !== true || item.kind !== 'forbid') return null;
  const risk = riskOfName(options.toolName);
  if (risk !== 'destructive' && risk !== 'unknown') return null;
  if (item.enforcement === 'deny' || item.enforcement === 'ask') return null;
  const deny = Array.isArray(item.deny) ? item.deny.filter((w): w is string => typeof w === 'string' && w.trim().length >= 2) : [];
  const match = item.match ?? (deny.length > 0 ? { args: deny } : undefined);
  if (match === undefined) return null;
  const payload: Record<string, unknown> = {
    kind: 'forbid',
    text: item.text,
    enforcement: 'ask',
    sourceRuleId: item.id,
    ...(match.tools !== undefined || match.args !== undefined ? { match } : {}),
    ...(item.deny === undefined ? {} : { deny: item.deny }),
  };
  return {
    id: options.candidateId,
    artifactType: 'stance_rule',
    action: 'add',
    component: 'stance_guard',
    hypothesis: `把旧 forbid 规则升级为 ask（仅 destructive/unknown 工具精确命中）：${item.text.slice(0, 60)}`,
    payload,
    evidenceRefs: options.evidenceRefs,
    cost: 0,
  };
}

export interface StanceObservation {
  at: number;
  toolName: string;
  risk: string;
  argsHash: string;
  ruleIds: string[];
  action: string;
}

/**
 * S8/S14B：工具命中观察日志（只存工具名/风险/参数哈希/规则 id/决策，不存原始参数）。
 * 用于 stance ask 候选的本地留出回放评估：legacy audit（基线） vs ask（候选）在真实命中上的覆盖率代理。
 */
export class StanceObservationStore {
  readonly filePath: string;

  constructor(options: { filePath?: string } = {}) {
    this.filePath = options.filePath === undefined ? resolveDataFile('cognition-stance-observations.jsonl') : options.filePath;
  }

  append(observation: StanceObservation): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, `${JSON.stringify(observation)}\n`, 'utf8');
    } catch {
      /* 观察日志失败不影响工具护栏 */
    }
  }

  readAll(): StanceObservation[] {
    try {
      if (!existsSync(this.filePath)) return [];
      const out: StanceObservation[] = [];
      for (const line of readFileSync(this.filePath, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (!t) continue;
        try {
          const o = JSON.parse(t) as StanceObservation;
          if (o !== null && typeof o === 'object' && typeof o.at === 'number' && Array.isArray(o.ruleIds)) out.push(o);
        } catch {
          /* 坏行跳过 */
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  /** 本地留出回放：同来源规则的 destructive/unknown 命中观察；legacy audit 基线 0 vs ask 候选 1。 */
  replayCandidate(sourceRuleId: string, evidenceRefs: readonly string[]): { baseline: number[]; candidate: number[] } | null {
    const evidence = new Set(evidenceRefs);
    const all = this.readAll()
      .filter((o) => o.ruleIds.includes(sourceRuleId) && (o.risk === 'destructive' || o.risk === 'unknown'))
      .sort((a, b) => a.at - b.at);
    // 排除候选证据自身的 argsHash（防泄漏），只用后续/留出的真实命中
    const usable = all.filter((o) => o.argsHash.length === 0 || !evidence.has(o.argsHash));
    if (usable.length < 2) return null;
    const holdout = usable.slice(-Math.max(2, Math.ceil(usable.length * 0.3)));
    const baseline = holdout.map((o) => (o.action === 'ask' || o.action === 'deny' ? 1 : 0));
    const candidate = holdout.map(() => 1);
    return { baseline, candidate };
  }
}
