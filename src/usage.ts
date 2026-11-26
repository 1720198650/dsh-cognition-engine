/**
 * src/usage.ts — 用量账本（成本看板）
 *
 * 目的：让"花了多少"变成可见的数字，而不是靠感觉。
 * 只记元数据（用途、字符数、模型名），**不记提示词正文**——省空间，也不留隐私。
 *
 * 估算口径（写在代码里，避免口径漂移）：
 *   - 中文约 0.75 token / 字（保守取 0.8 会导致高估，这里取 0.75）
 *   - 单价由配置给，默认 ¥2 / 百万 tokens（DeepSeek 量级）
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface UsageEntry {
  at: number;
  purpose: string;
  promptChars: number;
  outputChars: number;
  model: string;
  /**
   * 这次调用实际用的推理档位（BUDGET-03）。
   *
   * 为什么必须记：原来不记，就无法事后核对「判定类到底给了 high 还是还在 off」。
   * 可选字段——老记录没有它，读的时候按 undefined 处理。
   */
  effort?: string;
  /**
   * 本次调用给的 maxTokens 预算（BUDGET-01）。
   *
   * 为什么记：判断「这个用途的预算够不够」只有两种可靠办法——
   * ① 输出是否触顶（hitMaxTokens）；② 输出长度离上限多远。
   * 不记这个，讨论「judge 该给 700 还是 3000」就只能靠猜。
   */
  maxTokens?: number;
  /**
   * 本次输出是否触及 maxTokens 上限（BUDGET-01）。
   *
   * **这是「预算不够」的唯一硬信号。** 依据 Mirage（arXiv:2506.04210）：
   * 不是预算越大越好，超过阈值会退化——所以要看「有没有真的被卡住」，
   * 而不是一律往上加。
   */
  hitMaxTokens?: boolean;
  /**
   * BUDGET-02：这次调用属于哪个 A/B 组。
   *
   * - `wait`：reflection prompt 末尾带了「Wait」复查段
   * - `control`：没带
   *
   * 只有 A/B 开关打开时才会有这个字段。**用途是事后能分开统计两组的输出长度**，
   * 不是用来证明「哪组更好」——质量判据靠 CPE 回归，不靠这个。
   */
  abGroup?: 'wait' | 'control';
}

/**
 * BUDGET-01：判断某个用途的 token 预算够不够。
 *
 * 返回四档：
 * - `under-budget`：有触顶记录，**确实被卡住**，该加
 * - `near-limit`：最长输出已接近预算 80%，有触顶风险
 * - `enough`：没触顶且离上限远，**不该加**
 * - `no-budget-data`：没有 maxTokens 记录（旧数据），无法判断
 *
 * ## 依据
 *
 * **s1（arXiv:2501.19393）**：`budget forcing … lengthening it by appending "Wait"
 * multiple times`，AIME24 50%→57%——延长思考确实能修复错误推理。
 *
 * **但 Mirage（arXiv:2506.04210, NeurIPS 2025）给了强反面证据**：
 * `while extended thinking initially improves accuracy, continued reasoning beyond a
 * threshold **degrades performance**—a phenomenon we term overthinking`；
 * `these early gains are often **illusory, stemming from increased response variance
 * rather than genuine reasoning improvements**`。
 *
 * 所以判据不是「越大越好」，而是「**有没有真的被卡住**」。
 * 没有触顶证据就加预算，只是让它多想——按 Mirage 那可能更差。
 *
 * ## 换算说明
 *
 * `approxTokens = maxOutputChars * 2` 是**保守估计**（中文约 1 字 ≈ 1.5-2 token）。
 * 只用来判断「离上限多远」，不做精确核算。
 */
export type BudgetVerdict = 'under-budget' | 'near-limit' | 'enough' | 'no-budget-data';

export function judgeBudget(input: {
  currentBudget: number | null;
  maxOutputChars: number;
  hitMaxTokensCount: number;
}): { verdict: BudgetVerdict; advice: string; approxTokens: number } {
  const approxTokens = input.maxOutputChars * 2;
  if (input.currentBudget === null) {
    return {
      verdict: 'no-budget-data',
      approxTokens,
      advice: '缺 maxTokens 记录，无法判断（BUDGET-01 之前的旧数据）',
    };
  }
  if (input.hitMaxTokensCount > 0) {
    return {
      verdict: 'under-budget',
      approxTokens,
      advice: `有 ${input.hitMaxTokensCount} 次触顶记录：确实被卡住，可以加预算`,
    };
  }
  if (approxTokens > input.currentBudget * 0.8) {
    return {
      verdict: 'near-limit',
      approxTokens,
      advice: `最长输出约 ${approxTokens} token，已接近预算 ${input.currentBudget} 的 80%：有触顶风险`,
    };
  }
  return {
    verdict: 'enough',
    approxTokens,
    advice: '没有触顶且离上限远：不该加（Mirage：超过阈值反而退化）',
  };
}
export function recordUsage(filePath: string, entry: UsageEntry): void {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    /* 记不上不影响主流程 */
  }
}

function readJsonl(filePath: string): Record<string, unknown>[] {
  if (!existsSync(filePath)) return [];
  const out: Record<string, unknown>[] = [];
  for (const line of readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      out.push(JSON.parse(trimmed) as Record<string, unknown>);
    } catch {
      /* 坏行跳过 */
    }
  }
  return out;
}

const CHARS_PER_TOKEN = 0.75;

export interface UsageSummary {
  injection: { turns: number; totalChars: number; todayChars: number; monthChars: number; estTokens: number };
  model: {
    calls: number;
    monthCalls: number;
    todayCalls: number;
    promptChars: number;
    outputChars: number;
    estTokens: number;
    byPurpose: Record<string, number>;
  };
  pricePerMTokens: number;
  /** 估算花费（元），注入 + 输出的粗略合计 */
  estCostYuan: number;
  estTokensPerTurn: number;
}

export function summarizeUsage(options: {
  injectionFile: string;
  usageFile: string;
  now?: number;
  pricePerMTokens?: number;
}): UsageSummary {
  const now = options.now ?? Date.now();
  const today = new Date(now);
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const monthKey = todayKey.slice(0, 7);
  const keyOf = (ms: number): string => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const injections = readJsonl(options.injectionFile) as { at?: number; chars?: number }[];
  let totalChars = 0;
  let todayChars = 0;
  let monthChars = 0;
  for (const row of injections) {
    const chars = Number(row.chars ?? 0);
    totalChars += chars;
    if (typeof row.at === 'number') {
      const key = keyOf(row.at);
      if (key === todayKey) todayChars += chars;
      if (key.startsWith(monthKey)) monthChars += chars;
    }
  }

  const usage = readJsonl(options.usageFile) as Partial<UsageEntry>[];
  let calls = 0;
  let monthCalls = 0;
  let todayCalls = 0;
  let promptChars = 0;
  let outputChars = 0;
  const byPurpose: Record<string, number> = {};
  for (const row of usage) {
    calls += 1;
    promptChars += Number(row.promptChars ?? 0);
    outputChars += Number(row.outputChars ?? 0);
    const purpose = String(row.purpose ?? 'other');
    byPurpose[purpose] = (byPurpose[purpose] ?? 0) + 1;
    if (typeof row.at === 'number') {
      const key = keyOf(row.at);
      if (key === todayKey) todayCalls += 1;
      if (key.startsWith(monthKey)) monthCalls += 1;
    }
  }

  const injectionTokens = Math.round(totalChars * CHARS_PER_TOKEN);
  const modelTokens = Math.round((promptChars + outputChars) * CHARS_PER_TOKEN);
  const price = options.pricePerMTokens ?? 2;
  const estCostYuan = Number((((injectionTokens + modelTokens) / 1_000_000) * price).toFixed(4));
  const turns = injections.length;

  return {
    injection: {
      turns,
      totalChars,
      todayChars,
      monthChars,
      estTokens: injectionTokens,
    },
    model: {
      calls,
      monthCalls,
      todayCalls,
      promptChars,
      outputChars,
      estTokens: modelTokens,
      byPurpose,
    },
    pricePerMTokens: price,
    estCostYuan,
    estTokensPerTurn: turns === 0 ? 0 : Math.round(totalChars / turns),
  };
}

