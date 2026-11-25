/**
 * src/read_failure.ts — 读失败的显式标记（OPS-03）。
 *
 * ## 为什么需要它
 *
 * 原来多处写成：
 *
 * ```ts
 * try {
 *   hits = library.search(...);
 * } catch {
 *   return '';        // ← 读取失败
 * }
 * if (hits.length === 0) return '';   // ← 读取成功但没有内容
 * ```
 *
 * **两个 `return ''` 完全无法区分。** 资料库读不出来时，模型看到的是「没有相关资料」，
 * 用户也看不到任何提示——把「系统坏了」伪装成「这天很平静」。
 *
 * ## 依据
 *
 * **Anthropic《Building effective agent automations》规则 2**：
 * `If an MCP server is down or its token has expired … the agent sees nothing from that
 * source and reports "nothing new."` 该文的三条对策是：保留 bookmark、用其他源照常出稿、
 * **并在末尾写明哪个源这次读不到**。
 *
 * **arXiv:2606.14589《When Errors Become Narratives: A Longitudinal Taxonomy of Silent
 * Failures in a Production LLM Agent Runtime》**：一个长期运行的个人助手 agent 运行时，
 * 8 周 22 起事故，全量根因复盘后发现一个**元模式**——「错误信号从未浮出水面」。
 * 我们这个插件的形态（常驻、定时巡检、记忆平面、工具治理）跟它高度相似。
 *
 * **futureagi《Agent Harness Silent Failures》**：`A swallowed tool failure often shows up
 * as a tool that was called and produced nothing usable`——被吞掉的失败，表现就是「什么也没产出」。
 *
 * **CNCF《You can't debug what you can't see》**：`Agents don't crash with stack traces.
 * They … produce plausible-looking output that's subtly wrong.`
 *
 * ## 两个设计约束
 *
 * 1. **系统提示里的标记必须是固定文本**：带时间戳/次数会每轮变 → prompt cache 每轮失效
 *    （CTX-02 的账：命中 $0.003 vs 未命中 $0.15 / 1M）。所以提示里只放固定句，
 *    细节（时间、错误原因）写 audit。
 * 2. **hidden note 里的可以更具体**：它本来每轮就变，不存在 cache 问题。
 */
/** 固定标记：无时间戳、无计数，可安全放进 system prompt。 */
export declare const UNAVAILABLE_MARK = "\uFF08\u672C\u8F6E\u8BFB\u53D6\u5931\u8D25\uFF0C\u4E0D\u662F\u300C\u6CA1\u6709\u5185\u5BB9\u300D\uFF09";
/**
 * 给 hidden note 用的一行提示。
 *
 * @param what 哪一块读不出来（「资料库」「上次同类情形」「项目认知」）
 */
export declare function unavailableLine(what: string): string;
/** audit 里记失败时用的 op 名，集中一处，免得各处写错。 */
export declare const READ_FAILURE_OP = "read.failure";
