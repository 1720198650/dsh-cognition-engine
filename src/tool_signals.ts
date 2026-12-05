/**
 * src/tool_signals.ts — 工具结果 → 环境信号（E2）
 *
 * ## 为什么需要
 *
 * Episode 的 `resultSignal` 要区分「用户口头确认」和「环境真的验过」。后者更硬。
 * 我们能在 DSH 里其实拿得到工具结果：
 *   - Host 事件 `tools/result`：`(exec, result)`，`exec.name` 工具名、`exec.agent.id` 会话、
 *     `result.isError` 成败、`result.value` 无损 JSON（命令可能带 exitCode）。
 *   - Service `workspaceChanges`：能查真实文件 diff（另作 file 证据）。
 *
 * 依据：
 * - pi-persistent-intelligence《Maintenance and Reinforcement》：`implicit_success` =
 *   "deterministically attributed to a recorded successful test, typecheck, lint, build,
 *    or validation outcome" → 工具结果就是这里的 deterministic outcome。
 * - "How Do Agent Harnesses Create Value?"（arXiv:2609.20474）：只读终端校验器拦 61% 无效、
 *   误伤 17%，每 episode < 1 美分 → 用工具退出码/文件这类便宜信号足够。
 * - gbrain《Memory trust》：`tool_observed` 是仅次于 `user_confirmed` 的信任层。
 *
 * ## 边界（诚实）
 *
 * - 只把**成功**的工具结果当「好」信号；失败的结果用来标记 episode 为 fail，不当好信号。
 * - `result.value` 结构随工具而异，exitCode 抽不到就退回 `isError`——**不猜**。
 * - 这个模块只做纯逻辑 + 有界缓冲，不订阅事件、不写盘；订阅在 index.ts。
 */

import type { ResultSignal, ResultSignalKind } from './episode.ts';

/** 一条工具结果信号。 */
export interface ToolSignal {
  sessionId: string;
  name: string;
  /** 工具是否成功（result.isError 取反，并考虑 exitCode）。 */
  ok: boolean;
  at: number;
  kind: Exclude<ResultSignalKind, 'user-confirm' | 'none'> | 'none';
  /** 证据标识：文件路径 / 命令 / 测试名。 */
  ref: string;
  exitCode?: number;
}

/** 每个会话最多留多少条（有界，防长会话无限增长）。 */
export const TOOL_SIGNAL_CAP = 50;
/** 一条工具信号多久内还算「本次任务」的证据。**E3：10 分钟是我定的。** */
export const TOOL_SIGNAL_MAX_AGE_MS = 10 * 60_000;

/** 文件类工具（写/改/建/删/移）。 */
const FILE_TOOL = /(^|[_\-])(write|edit|create|patch|apply|delete|move|rename|save)($|[_\-])/i;
/** 测试/构建/类型/静态检查类。 */
const TESTISH = /(test|pytest|jest|vitest|\btsc\b|typecheck|type-check|lint|\bbuild\b)/i;
/** 执行类（命令 / 终端 / 代码）。 */
const EXEC_TOOL = /(bash|pwsh|powershell|shell|terminal|\bexec\b|run_code|command|spawn)/i;

/** 从工具返回值里尽量抽 exitCode（抽不到就 undefined，不猜）。 */
export function extractExitCode(value: unknown): number | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v['exitCode'] === 'number') return v['exitCode'];
  if (typeof v['code'] === 'number') return v['code'];
  if (typeof v['status'] === 'number') return v['status'];
  return undefined;
}

/** 判定工具类别（只看名字；测试类优先于执行类）。 */
export function classifyTool(name: string): ToolSignal['kind'] {
  if (FILE_TOOL.test(name)) return 'file';
  if (TESTISH.test(name)) return 'test-pass';
  if (EXEC_TOOL.test(name)) return 'command';
  return 'none';
}

/**
 * 把一次 `tools/result` 变成 ToolSignal。
 *
 * @param execName 工具名（exec.name）
 * @param isError  result.isError
 * @param value    result.value（无损 JSON）
 * @param refHint  文件路径/命令等（可从 exec.arguments 抽，抽不到就给工具名）
 */
export function signalFromToolResult(
  sessionId: string,
  execName: string,
  isError: boolean,
  value: unknown,
  at: number,
  refHint?: string,
): ToolSignal {
  const kind = classifyTool(execName);
  const exitCode = extractExitCode(value);
  // 成功 = 没报错 且 有 exitCode 时它是 0
  const ok = isError !== true && (exitCode === undefined || exitCode === 0);
  return {
    sessionId,
    name: execName,
    ok,
    at,
    kind,
    ref: (refHint ?? '').trim().length > 0 ? (refHint as string) : execName,
    ...(exitCode === undefined ? {} : { exitCode }),
  };
}

/**
 * 有界的工具信号缓冲（按会话）。纯内存，不写盘。
 *
 * 不落盘的理由：这是**运行时上下文**（最近这次任务跑过什么工具），
 * 不是要跨会话留存的资产。Episode 落库才是留存。
 */
export class ToolSignalBuffer {
  private readonly cap: number;
  private readonly bySession = new Map<string, ToolSignal[]>();

  constructor(cap: number = TOOL_SIGNAL_CAP) {
    this.cap = Math.max(1, cap);
  }

  record(signal: ToolSignal): void {
    const key = signal.sessionId;
    if (key.length === 0) return;
    const list = this.bySession.get(key) ?? [];
    list.push(signal);
    if (list.length > this.cap) list.splice(0, list.length - this.cap);
    this.bySession.set(key, list);
  }

  /** 某会话在 maxAgeMs 内、且成功的、最强的一条环境信号（test-pass > file > command）。 */
  bestEnvSignal(sessionId: string, now: number, maxAgeMs: number = TOOL_SIGNAL_MAX_AGE_MS): ResultSignal | undefined {
    const list = this.bySession.get(sessionId) ?? [];
    const fresh = list.filter((s) => s.ok && now - s.at <= maxAgeMs && s.kind !== 'none');
    if (fresh.length === 0) return undefined;
    const rank = (k: ToolSignal['kind']): number => (k === 'test-pass' ? 3 : k === 'file' ? 2 : k === 'command' ? 1 : 0);
    fresh.sort((a, b) => {
      const r = rank(b.kind) - rank(a.kind);
      if (r !== 0) return r;
      return b.at - a.at; // 同类取最近
    });
    const top = fresh[0]!;
    return {
      kind: top.kind as ResultSignalKind,
      ref: top.ref,
      verified: true,
      validatedBy: 'tool',
    };
  }

  /** 调试/测试用：列出某会话的信号。 */
  list(sessionId: string): ToolSignal[] {
    return [...(this.bySession.get(sessionId) ?? [])];
  }

  clear(sessionId?: string): void {
    if (sessionId === undefined) this.bySession.clear();
    else this.bySession.delete(sessionId);
  }
}
