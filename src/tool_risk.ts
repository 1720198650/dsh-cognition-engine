/**
 * src/tool_risk.ts — 工具调用风险分级（GUARD-03）。
 *
 * ## 为什么要分级
 *
 * DSH 的 `approval.setPolicy` 只有两档：
 * `export type ApprovalPolicy = 'ask' | 'never';`
 * —— `ask` 是全审批（会变成橡皮图章），`never` 是全放行（会幻觉式成功）。
 *
 * 中间档没有。而工程界的共识是**按动作性质分三档**：
 *
 * - **Docker Agent Permissions**：`the historical default (read-only tools
 *   auto-approve, everything else asks)`；运行时把每次调用标成
 *   `safe` / `destructive` / `unknown`，按标签控制。
 * - **awesome-agent-architecture**：`Approval fatigue. Asking on every call
 *   trains users to approve without reading. Preapprove low-risk classes,
 *   but keep destructive actions explicit.`
 * - **agent-action-gateway**：`Unknown means destructive` /
 *   `Why: a forgotten tool must not run freely`——**未声明的一律当高危**。
 * - **livebook**：确认时要 `a message naming the target file and warning
 *   that deletion cannot be undone`。
 *
 * ## 一个必须先说清的限制
 *
 * 我们**拿不到** DSH 的 `ToolCallKind`：
 *
 * ```ts
 * export interface ToolExecutionInput {
 *   readonly callId; rootCallId?; name; schema?; arguments;
 *   agent?; toolSet?; parent?; signal;
 * }
 * ```
 *
 * 里面没有 `kind`。`ToolCallKind` 只出现在 `GenericCallView.kind?`，
 * 那是工具自己 `presentCall()` 返回给 UI 的展示视图。
 *
 * 所以这里两段式判定：
 * 1. **优先**向工具定义要 `presentCall(args).kind`——有就是精确的；
 * 2. **拿不到**（工具没实现 `presentCall`，我们自己的工具就都没实现）
 *    才按名字启发式。
 *
 * **启发式必然有遗漏**，所以 `unknown` 一律当 `destructive`——
 * 这是 agent-action-gateway 的 fail-closed 原则，宁可多问一句，
 * 也不让一个没见过名字的工具自由跑。
 */

/** 风险等级。`unknown` 取自 fail-closed 原则，判定时按 `destructive` 处理。 */
export type ToolRisk = 'safe' | 'write' | 'destructive' | 'unknown';

/** DSH 的展示层动作类型（`GenericCallView.kind`）。 */
export type ToolCallKind = 'read' | 'edit' | 'delete' | 'move' | 'search' | 'execute' | 'fetch' | 'other';

/**
 * `ToolCallKind` → `ToolRisk`。
 *
 * 映射依据 Docker Agent 的三分法：
 * - `read` / `search` / `fetch` 不动现场 → safe
 * - `edit` / `move` 动现场但可回滚 → write
 * - `delete` / `execute` 不可回滚或有任意副作用 → destructive
 * - `other` 没说是啥 → unknown（fail-closed）
 */
const KIND_TO_RISK: Record<ToolCallKind, ToolRisk> = {
  read: 'safe',
  search: 'safe',
  fetch: 'safe',
  edit: 'write',
  move: 'write',
  delete: 'destructive',
  execute: 'destructive',
  other: 'unknown',
};

/**
 * 只看动作类型的名字启发式（不含参数）。
 *
 * **顺序很重要**：先判 destructive 再判 safe。因为 `edit` 里含 `read`
 * 这种子串重合（`edit` 没有，但 `unread` 之类会有），先判宽的会误伤。
 */
const DESTRUCTIVE_NAMES = [
  /^(?:pwsh|bash|sh|shell|zsh|powershell)$/i,
  /^(?:exec|execute|run|run_command|run_code|terminal|cmd)$/i,
  /(?:^|[_-])(?:delete|remove|purge|rm|drop|truncate)(?:[_-]|$)/i,
  /(?:^|[_-])(?:move|mv|rename)(?:[_-]|$)/i,
  /^(?:write_file|writefile|edit_file|apply_patch|patch)$/i,
];

const SAFE_NAMES = [
  /^(?:read|read_file|cat|head|tail|less|more)$/i,
  /^(?:grep|rg|search|search_files|glob|find|ls|list|dir)$/i,
  /^(?:fetch|web_fetch|web_search|curl_get)$/i,
  /^(?:git_status|git_log|git_diff|git_show|git_branch)$/i,
  /^cognition_/i,
  /^(?:todo_write|todo_read)$/i,
];

/** 这个工具名按启发式算什么。 */
export function riskOfName(name: string): ToolRisk {
  const bare = name.trim();
  if (bare.length === 0) return 'unknown';
  for (const pattern of DESTRUCTIVE_NAMES) {
    if (pattern.test(bare)) return 'destructive';
  }
  for (const pattern of SAFE_NAMES) {
    if (pattern.test(bare)) return 'safe';
  }
  return 'unknown';
}

/**
 * 综合判定一次调用。
 *
 * `kind` 由调用方从 `definition.presentCall?.(args)?.kind` 取；
 * 取不到就传 `undefined`，这里退回名字启发式。
 */
export function classifyToolCall(name: string, kind: ToolCallKind | undefined): {
  risk: ToolRisk;
  source: 'kind' | 'name';
} {
  if (kind !== undefined) {
    const mapped = KIND_TO_RISK[kind];
    if (mapped !== undefined) return { risk: mapped, source: 'kind' };
  }
  return { risk: riskOfName(name), source: 'name' };
}

/** 判定该不该在 `block` 模式下拦下。unknown 按 destructive 处理。 */
export function shouldBlock(risk: ToolRisk): boolean {
  return risk === 'destructive' || risk === 'unknown';
}

/**
 * 这句用户话算不算闲聊（GUARD-04 与 CTX-12 共用）。
 *
 * **默认当干活，只认明确的闲聊词**——因为损失不对称：
 * - 误判成闲聊 → 注入了语感（可能损害推理）+ 干活工具被拒（直接把活卡死）
 * - 误判成干活 → 只是少了点说话风格（无害）
 *
 * 实测踩过一次：「继续，记得支撑」没有任务词，被正着判成闲聊，
 * 但那是干活。所以不能靠「有没有任务词」判干活，只能靠「有没有闲聊标志」判闲聊。
 *
 * **判据本身是工程选择（E3）**：论文没给「怎么判场景」，这块没有依据。
 */
const CHAT_MARKERS = /聊|闲聊|说说你|你觉得|随便聊|哈哈|天气|心情|无聊|好累|休息一下/;

export function isChatText(text: string): boolean {
  return text.trim().length > 0 && CHAT_MARKERS.test(text);
}

/**
 * 生成拒绝理由。
 *
 * 依据 livebook 的做法：确认/拒绝时要**点名目标**并**说明不可撤销**，
 * 只说「不允许」等于没解释。
 */
export function denialReason(name: string, risk: ToolRisk): string {
  const label = risk === 'unknown' ? '未识别的高危工具' : '不可撤销的操作';
  return (
    `${label}：${name}。` +
    '这类调用会改动或删除真实数据，拦截模式下默认不执行。' +
    '确实需要就跑一次不带拦截的模式，或把该工具加进 toolGateAllow。'
  );
}
