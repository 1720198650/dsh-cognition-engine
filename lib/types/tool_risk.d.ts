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
/** 这个工具名按启发式算什么。 */
export declare function riskOfName(name: string): ToolRisk;
/**
 * 综合判定一次调用。
 *
 * `kind` 由调用方从 `definition.presentCall?.(args)?.kind` 取；
 * 取不到就传 `undefined`，这里退回名字启发式。
 */
export declare function classifyToolCall(name: string, kind: ToolCallKind | undefined): {
    risk: ToolRisk;
    source: 'kind' | 'name';
};
/** 判定该不该在 `block` 模式下拦下。unknown 按 destructive 处理。 */
export declare function shouldBlock(risk: ToolRisk): boolean;
export declare function isChatText(text: string): boolean;
/**
 * 生成拒绝理由。
 *
 * 依据 livebook 的做法：确认/拒绝时要**点名目标**并**说明不可撤销**，
 * 只说「不允许」等于没解释。
 */
export declare function denialReason(name: string, risk: ToolRisk): string;
