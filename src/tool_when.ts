/**
 * src/tool_when.ts — TOOLS-01：条件注册的判据。
 *
 * ## 做什么
 *
 * 判断某个工具在当前这一步要不要暴露给模型。第一个（也是目前唯一）用例是
 * `cognition_clarify`：只在用户消息看起来有歧义时出现。
 *
 * ## 依据
 *
 * - Anthropic《Manage tool context》：工具定义本身占上下文；`Tool search` 适合
 *   `Many tools (10+), most of which aren't needed every [turn]`。
 * - Claude Code 官方文档：`Tool selection accuracy degrades with more than 30-50 tools
 *   loaded at once`；`50 tools can use 10-20K tokens`。
 * - 《Too Many Tools Break Mid-Size Models》（Zenodo 21274521）：>20 个工具时，
 *   可靠行为只在 **4-10 个工具/次**，超出后 86% 调用静默失败（不调用、不报错）。
 * - Volt（Zenodo 20371211）：动态工具召回降 74-78% prompt tokens；工具选择 +12pp。
 *
 * ## 诚实边界（重要）
 *
 * 上面那些数字是 **30-50+ 个工具**的场景。**我们只有 7 个工具**，远低于阈值，
 * 所以这个机制对我们**不是修准确率**（我们本来就没有那个病），
 * 只是砍掉一次没用的 `clarify` 调用（消息清楚时它调了也只会返回 ambiguous=false）
 * 并省一点 token。**别把论文的数字安到我们头上。**
 *
 * ## 为什么不更激进
 *
 * 隐藏工具是有风险的：模型需要而看不到，就只能猜或放弃。所以判据**默认偏保守**——
 * 只要不确定（消息为空 / 太短 / 含歧义词 / 拿不到），就**保留工具可见**。
 * 只有明确「这是一句长度正常、没有任何歧义信号的请求」时才隐藏。
 */

/** 出现这些词/符号就当作「可能有歧义」，保留 clarify 可见。 */
const AMBIGUITY_MARKERS: readonly RegExp[] = [
  /[?？]/, // 疑问
  /或者|还是|要么|要不然|要不要|是不是|行不行|可不可以|能不能/, // 二选一 / 征询
  /随便|都行|都可以|看着办|你定|你看着|随便你/, // 甩手
  /大概|差不多|大约|左右|可能|也许|不确[定定]/, // 模糊量词
  /那个|这个|那[个些]|这[个些]/, // 指示词没有明确指代
  /什么的|之类的|等等|之类/, // 开放列举
  /改一下|弄一下|优化下|弄下|搞一下|调一下/, // 极短的动作指令，缺宾语
];

/** 文本短于这个长度，无从判断，一律保留 clarify。 */
export const AMBIGUOUS_MIN_CHARS = 6;

/**
 * 这句话看起来有歧义吗？
 *
 * 只做**表面信号**判断（问号/二选一/甩手/指示词/开放列举/极短动作）。
 * 深层的语义歧义它判不出来——那需要模型自己判断，而模型只有在拿到 clarify 时
 * 才能问。所以这个函数只负责「宁可多给，不要错藏」。
 */
export function looksAmbiguous(text: string): boolean {
  const t = text.trim();
  if (t.length === 0) return true; // 空 = 不确定 = 保留
  if (t.length < AMBIGUOUS_MIN_CHARS) return true; // 太短 = 判断不了 = 保留
  return AMBIGUITY_MARKERS.some((re) => re.test(t));
}

/**
 * 当前这一步要不要暴露 `cognition_clarify`。
 *
 * @param lastUserText 该 agent 最近一条用户消息；拿不到传 undefined。
 *
 * 返回 true = 暴露（默认）；false = 隐藏。
 * **只有在「消息长度正常且没有任何歧义信号」时才返回 false。**
 */
export function shouldExposeClarify(lastUserText: string | undefined): boolean {
  if (lastUserText === undefined) return true; // 拿不到 = 保留（安全）
  return looksAmbiguous(lastUserText);
}
