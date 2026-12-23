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
export function buildSegmentPrompt(input: SegmentPromptInput): string {
  const range = `第 ${input.turnFrom}–${input.turnTo} 轮`;
  const topicLine = input.topic === undefined ? '' : `主题：${input.topic}\n`;
  const previousSummary = (input.previousSummary ?? '').trim().slice(0, 4000);
  return [
    `下面是一段对话（${range}），请把它摘要成一个 JSON 对象。`,
    topicLine,
    '要求：',
    '1. observation：这一段在做什么。**决定性的约束必须逐字保留**——',
    '   用户的原话、具体数字、文件名、站名、照片编号、轮次号，不要转述成概括。',
    '   为什么要抠这个：摘要一旦漏掉决定性约束，后面无法自证到底定过什么，',
    '   只能说「我记得好像提过」。',
    '2. intent：用户当时想达成什么（一句话）。',
    '3. rationale：为什么这么做（一句话）。',
    '4. outcome：做完了什么，或者做到哪了（一句话）。',
    '5. unresolved：**还没决定、还没做完的事，逐字列出**。没有就给空数组 []。',
    '   为什么单独列：未决问题最容易被概括成「讨论了 X」，然后下次就不知道还在等决定。',
    '6. 失败尝试：试过但没成的做法、报错原文和失败原因必须保留下来（没有就跳过）。',
    '   为什么要抠这个：下次最怕的就是把同一个坑再踩一遍。',
    '7. 验收标准：**只看这份摘要，就能接着把活干完，不缺信息**。',
    '   关键 artifacts（文件路径、版本号、照片编号、命令或接口名）用可复用的固定结构记，',
    '   比如「路径=…；版本=…；编号=…」，不要散成一句话让人猜。',
    '8. nextActions：**接下来 2–4 条具体动作**（每条写清：做什么 → 怎么算成功）。没有就给 []。',
    '9. constraints：**决定性的约束与上次的纠偏**（用户定的规矩、格式要求、改稿的纠正）。没有就给 []。',
    '10. toolHints（可选）：下一步该用哪个工具、哪份文件。没有就给 []。',
    '',
    '硬约束：整份摘要控制在 **200–300 字**以内；用短 bullet 分条；**不复述原文**（只概括，引用只引关键词）。',
    '',
    '另外：具体名词（人名/站名/文件名/编号）原样保留，不要写成「那个站」「某份文件」——',
    '这些词是以后检索的抓手，换成代称就找不回来了。',
    '',
    ...(previousSummary.length > 0
      ? [
          '===== 上一段摘要（接着它写；它里面还没做完的事不要丢） =====',
          previousSummary,
          '===== 上一段摘要结束 =====',
          '',
        ]
      : []),
    '只输出一个 JSON 对象，不要解释、不要 markdown 代码块：',
    '{"observation":"...","intent":"...","rationale":"...","outcome":"...","unresolved":["..."],"nextActions":["..."],"constraints":["..."],"toolHints":["..."]}',
    '',
    '===== 对话正文开始 =====',
    input.transcript.slice(0, 24000),
    '===== 对话正文结束 =====',
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

function pickString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** 解析字符串数组字段：不是数组就给 []，里面非字符串的条目丢掉。 */
function pickStringArray(obj: Record<string, unknown>, key: string): string[] {
  const value = obj[key];
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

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
export function parseSegmentDigest(raw: string): SegmentDigest | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  // 从可能带 markdown 包裹的输出里抠出第一个 JSON 对象
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  const observation = pickString(obj, 'observation');
  if (observation.length === 0) return null;

  return {
    observation,
    intent: pickString(obj, 'intent'),
    rationale: pickString(obj, 'rationale'),
    outcome: pickString(obj, 'outcome'),
    unresolved: pickStringArray(obj, 'unresolved'),
    nextActions: pickStringArray(obj, 'nextActions'),
    constraints: pickStringArray(obj, 'constraints'),
    toolHints: pickStringArray(obj, 'toolHints'),
  };
}

/** 把摘要渲染成给人看的一段文本（存记忆时用 content）。 */
export function renderSegment(digest: SegmentDigest, turnFrom: number, turnTo: number): string {
  const parts = [`[第 ${turnFrom}–${turnTo} 轮] ${digest.observation}`];
  if (digest.intent.length > 0) parts.push(`意图：${digest.intent}`);
  if (digest.rationale.length > 0) parts.push(`为什么：${digest.rationale}`);
  if (digest.outcome.length > 0) parts.push(`做到：${digest.outcome}`);
  if (digest.unresolved.length > 0) parts.push(`未决：${digest.unresolved.join('；')}`);
  if (digest.constraints.length > 0) parts.push(`约束：${digest.constraints.join('；')}`);
  if (digest.nextActions.length > 0) parts.push(`下一步：${digest.nextActions.join('；')}`);
  if (digest.toolHints.length > 0) parts.push(`工具：${digest.toolHints.join('；')}`);
  return parts.join(' ｜ ');
}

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
export function isTaskBoundary(prev: TaskMark, now: TaskMark | undefined): boolean {
  if (prev.id === undefined || now === undefined || now.id === undefined) return false;
  return now.id !== prev.id || now.status !== prev.status;
}
