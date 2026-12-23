/**
 * src/strategic_monitor.ts — 规则版「战略监察」（CMP-02，COMPASS, ACL 2026, arXiv:2510.08790）
 *
 * 抄的是 COMPASS 的 Meta-Thinker 的**判例**，不是它的实现：
 *   - Table 1 的四种战略决策：Local Error → Persist；Global Dead-end → Pivot（换法）；
 *     Verified Solution → Conclude；Incorrect Solution → Continue（再核）。
 *   - Table 3：去掉 Meta-Thinker，BrowseComp 35.4 → 15.2，Strategy Adequacy 0.69 → 0.55。
 *
 * COMPASS 的 Meta-Thinker 是异步的 LLM 监察；我们零依赖、不调模型，只能做**规则版**：
 * 只看最近一小段 tools/result 的「工具名 + 参数指纹 + 是否报错」，命中两条规则就给一句提示。
 *
 *   1) loop    —— 同一个工具 + 同样参数出现 ≥3 次（同一条路原样重试）→ 提示换法（Pivot）
 *   2) failure —— 最近连续 ≥3 次工具调用 isError → 提示先核对/换工具（Verify）
 *
 * 不做「Conclude（收尾）」：没有可靠的规则信号，硬编会乱喊停（宁可不做，不猜）。
 * 用它的数字时注意：35.4→15.2 是 Gemini 2.5 Pro 在 BrowseComp 上、LLM 监察的数，不是规则版的预期。
 */

export interface StrategicObservation {
  /** 工具名（可能带 mcp 前缀）。 */
  tool: string;
  /** 参数指纹：参数对象稳定序列化后的短串（用来判「同参数」）。 */
  argsKey: string;
  /** 这次工具调用是否报错（tools/result 的 isError）。 */
  isError: boolean;
}

export interface StrategicState {
  /** 自上次用户消息以来（或上次 reset）的观测，只留最近 16 条。 */
  recent: StrategicObservation[];
}

export interface StrategicSignal {
  /** loop=同调用重复（该换法）；failure=连续报错（该先核对）。 */
  kind: 'loop' | 'failure';
  /** 注入 dynamicText 的一句话（自带【】标记）。 */
  text: string;
}

export const STRATEGIC_RECENT_MAX = 16;
export const STRATEGIC_LOOP_THRESHOLD = 3;
export const STRATEGIC_FAILURE_THRESHOLD = 3;

export function newStrategicState(): StrategicState {
  return { recent: [] };
}

/** 稳定序列化参数（键排序，截 300 字）——用来判「同样的参数」。 */
export function strategicArgsKey(args: unknown): string {
  if (args === undefined || args === null) return '';
  try {
    const seen = new Set<unknown>();
    const norm = (value: unknown): unknown => {
      if (value === null || typeof value !== 'object') return value;
      if (seen.has(value)) return '[circular]';
      seen.add(value);
      if (Array.isArray(value)) return value.map(norm);
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value as Record<string, unknown>).sort()) {
        out[key] = norm((value as Record<string, unknown>)[key]);
      }
      return out;
    };
    const s = JSON.stringify(norm(args));
    return s.length > 300 ? s.slice(0, 300) : s;
  } catch {
    return '';
  }
}

export function recordStrategicObservation(state: StrategicState, obs: StrategicObservation): void {
  state.recent.push(obs);
  if (state.recent.length > STRATEGIC_RECENT_MAX) {
    state.recent.splice(0, state.recent.length - STRATEGIC_RECENT_MAX);
  }
}

export function resetStrategicState(state: StrategicState): void {
  state.recent.length = 0;
}

/** 看当前状态有没有该说的战略提示（纯读，不改状态）。 */
export function strategicSignalOf(state: StrategicState): StrategicSignal | null {
  const recent = state.recent;

  // 规则 1：同一个工具 + 同样参数出现 ≥3 次 → 同一条路在打转 → 换法（Pivot）
  if (recent.length >= STRATEGIC_LOOP_THRESHOLD) {
    const counts = new Map<string, number>();
    for (const obs of recent) {
      if (obs.argsKey.length === 0) continue; // 没有参数指纹就不判（免得把同名无参调用误判成循环）
      const key = `${obs.tool}\u0000${obs.argsKey}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts) {
      if (count >= STRATEGIC_LOOP_THRESHOLD) {
        const tool = key.split('\u0000')[0] ?? '';
        return {
          kind: 'loop',
          text: `【战略提醒·换法】${tool} 用同样的参数已经试了 ${count} 次——同一路径大概率走不通了。换个查法或换个来源，别原样重试（Pivot）。`,
        };
      }
    }
  }

  // 规则 2：最近连续 ≥3 次工具调用 isError → 先核对参数/换工具（Verify）
  let consecutive = 0;
  for (let i = recent.length - 1; i >= 0 && recent[i]!.isError; i--) consecutive++;
  if (consecutive >= STRATEGIC_FAILURE_THRESHOLD) {
    return {
      kind: 'failure',
      text: `【战略提醒·先核对】最近连续 ${consecutive} 次工具调用报错——先核对参数或换一个工具，别照原样重试（Verify）。`,
    };
  }

  return null;
}
