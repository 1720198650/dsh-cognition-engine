/**
 * src/segment.ts — 段落摘要（CTX-06）。
 *
 * 为什么要有：
 *   上下文一旦被压缩，前面定过的事就没了，而且**用户和我都不知道丢了什么**。
 *   TierMem（arXiv:2602.17913）把这个叫 **write-before-query barrier**：
 *   摘要在写的时候就做了决定，但那时还不知道将来会问什么。
 *   它给出的后果名字更狠——**unverifiable omissions**：丢掉的约束无法被追溯。
 *   该文实测纯摘要方案的省略率 **UOR 14.7%–23.3%**，也就是约 1/5 的关键信息会丢。
 *
 * 所以这里的设计不是「把对话压缩成一段话」，而是：
 *   ① 四字段结构（Deep Personalization arXiv:2611.13457 §3.1）
 *   ② **带 turnFrom/turnTo** 指回原始轮次（TierMem: linked to their raw sources）
 *   ③ **未决问题逐字保留**（我加的，标 E3：未决问题最容易被摘要抹平）
 *
 * ACON-01（2026-12-17）按 ACON（ICML 2026, PMLR 306:55321–55375, arXiv:2510.00615v2）
 * 官方历史压缩 prompt 的 PRIORITIZE 五条，补了原来缺的四条（都只是提示词要求，不改解析/存储）：
 *   ④ 错误/失败尝试及原因必须保留，防重复犯错
 *   ⑤ 验收句：只看这份摘要就能无信息损失地接着干
 *   ⑥ artifacts 用可复用的结构化格式记（路径=…；版本=…）
 *   ⑦ 可带上一段摘要（previousSummary）接力，别丢掉还没做完的事
 *
 * CMP-01 / CMP-05（2026-12-22，COMPASS, ACL 2026, arXiv:2510.08790）：
 *   ⑧ 补 Context Manager 六段模板里我们缺的三段：
 *      nextActions（Next Actions，2–4 步 + 成功判据）/ constraints（Critical Constraints & Corrections）
 *      / toolHints（Tool Hints，可选）
 *   ⑨ 硬约束：整份 ≤200–300 字、短 bullet、不复述原文
 *      （Appendix B.2：「Keep the output compact (typically ≤ 200–300 tokens)」）
 */
/**
 * 一段对话的摘要。
 *
 * 字段来源：
 * - observation / intent / rationale：Deep Personalization 的四个结构化输出字段
 *   （原文是 observation / user intent / rationale / y_t）
 * - outcome：把 `y_t`（是否出手的二元决策）换成「做完没有」——
 *   我们的场景不是二元决策，是「这一段推进到哪了」
 * - unresolved：我自己加的，**不是论文要求**，理由见 buildSegmentPrompt
 */
export interface SegmentDigest {
    /** 这一段在做什么。关键约束逐字保留。 */
    observation: string;
    /** 用户当时想达成什么。 */
    intent: string;
    /** 为什么这么做。 */
    rationale: string;
    /** 做完了什么，或者做到哪了。 */
    outcome: string;
    /** 还没决定 / 还没做完的事，逐字列出。 */
    unresolved: string[];
    /** CMP-01（COMPASS Appendix B.2 的 Next Actions）：接下来 2–4 条具体动作，每条写清「做什么 → 怎么算成功」。 */
    nextActions: string[];
    /** CMP-01（Critical Constraints & Corrections）：决定性的约束 + 上次的纠偏，逐条列出。 */
    constraints: string[];
    /** CMP-01（Tool Hints，可选）：下一步该用哪个工具 / 哪份文件。 */
    toolHints: string[];
}
export interface SegmentPromptInput {
    /** 这一段覆盖的轮次范围。 */
    turnFrom: number;
    turnTo: number;
    /** 这一段的对话正文（已经拼好的纯文本）。 */
    transcript: string;
    /** 主题（如果能判出来）。 */
    topic?: string;
    /**
     * 上一段的摘要（ACON-01；可选）。
     *
     * 为什么：ACON 的历史压缩 prompt 会带 `[PREVIOUS SUMMARY]`——新摘要要接着上一段写，
     * 否则每一段都只看自己那段正文，跨段还没做完的事就断了。
     * 没传就与旧行为完全一致（不多一节、不多字）。
     */
    previousSummary?: string;
}
/**
 * 构造摘要提示词。
 *
 * 刻意写死的三条要求，每条都有代价说明——**只下命令不给原因，模型会当噪声忽略**：
 * 1. 关键约束逐字保留：TierMem 的 unverifiable omissions 就是这么发生的
 * 2. 具体名词不转述：专名是检索抓手，转述成「那个站」以后就找不回来
 * 3. unresolved 逐字列：未决问题最容易被概括成「讨论了 X」
 */
export declare function buildSegmentPrompt(input: SegmentPromptInput): string;
/**
 * 解析模型输出。
 *
 * 容错策略：**能解析出 observation 就算成功**，其余字段缺了给空串。
 * 理由：摘要的价值一大半在 observation（决定性约束在那儿）；
 * 因为 intent 缺失就整段丢弃，等于白花一次调用。
 *
 * 但 **observation 也缺失就返回 null** —— 那样的输出没有任何信息量，
 * 存下来只会污染记忆库。
 */
export declare function parseSegmentDigest(raw: string): SegmentDigest | null;
/** 把摘要渲染成给人看的一段文本（存记忆时用 content）。 */
export declare function renderSegment(digest: SegmentDigest, turnFrom: number, turnTo: number): string;
/** 任务标记：用于判断段落边界是否落在任务切换/推进处。 */
export interface TaskMark {
    id?: string;
    status?: string;
}
/**
 * S4：是否是「任务边界」——活跃任务换了，或状态推进了（PENDING→IN_PROGRESS→COMPLETED）。
 *
 * 依据 Context-Folding（arXiv:2510.11967 / ICML 2026）：摘要应对齐子任务边界，
 * 而不是在任意点丢细节（"reasoning is preserved during execution and only compacted
 * once its utility is realized"）。任务切换/完成就是天然的边界。
 * 任一 id 缺失时返回 false（判不了就不触发，宁可按轮数兜底）。
 */
export declare function isTaskBoundary(prev: TaskMark, now: TaskMark | undefined): boolean;
