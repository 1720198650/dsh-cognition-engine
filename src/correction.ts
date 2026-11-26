/**
 * src/correction.ts — 「你觉得不对」的识别（自动学习链的扳机）。
 *
 * 为什么扳机必须来自用户原话：
 * Huang et al. 2024 实测，没有外部反馈的自我修订越改越差
 * （Llama-2 CommonSenseQA 62.0 → 36.5）。所以这个模块只做一件事：
 * **判断这句话是不是在纠正我**，并且把可核对的原话抓出来当锚。
 *
 * 不做的事：不判断"谁对谁错"（那是反思环节）、不自己触发修订（要过门槛）。
 */

export interface CorrectionSignal {
  /** 是不是在纠正 */
  corrected: boolean;
  /** 可核对的原话片段（当锚用） */
  quote: string;
  /** 倾向：改事实还是改做法 */
  hint: 'fact' | 'rule' | 'unknown';
  /** 命中的是哪种说法（调试用） */
  matched: string;
}

/** 中文里的纠正句式：否定 + 更正的组合最常见。 */
const CN_PATTERNS: Array<{ name: string; re: RegExp; hint: 'fact' | 'rule' | 'unknown' }> = [
  { name: '不是这样', re: /(不是这样|不对|错了|搞错|弄错|说错|理解错)/, hint: 'unknown' },
  { name: '我说的是', re: /(我说的是|我的意思是|我要的是|我说过)/, hint: 'unknown' },
  { name: '应该/要改', re: /(应该|应当|得|要)(改成|改|用|写|做|先|再)/, hint: 'rule' },
  { name: '别/不要', re: /(别|不要|不能再|不许)(再)?(只|光|直接|自己|随便)?/, hint: 'rule' },
  { name: '事实更正', re: /(其实是|实际上是|真实是|正确的是|正确的应该是)/, hint: 'fact' }
];

const EN_PATTERNS: Array<{ name: string; re: RegExp; hint: 'fact' | 'rule' | 'unknown' }> = [
  { name: 'no-wrong', re: /\b(that's wrong|not right|incorrect|you'?re wrong|mistaken)\b/i, hint: 'unknown' },
  { name: 'i-said', re: /\b(i said|what i meant|i meant|i asked for)\b/i, hint: 'unknown' },
  { name: 'should', re: /\b(should|must|need to)\s+(use|write|do|run|be)\b/i, hint: 'rule' },
  { name: 'dont', re: /\b(don'?t|do not|never)\s+\w+/i, hint: 'rule' },
  { name: 'actually', re: /\b(actually|in fact|the correct)\b/i, hint: 'fact' }
];

/**
 * 识别纠正信号。
 *
 * 门槛刻意压低（一句话里出现"不对/错了/我说的是"就算），因为：
 * 漏判的代价 = 我继续错；误判的代价 = 多生成一条候选，你点一下丢弃。
 * 但**证据门槛不在这里**——这里只负责发现，改不改由 autorevise 的门槛决定。
 */
export function detectCorrection(text: string): CorrectionSignal {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < 4) return { corrected: false, quote: '', hint: 'unknown', matched: '' };
  for (const pattern of [...CN_PATTERNS, ...EN_PATTERNS]) {
    if (!pattern.re.test(clean)) continue;
    return {
      corrected: true,
      // 原话直接当锚：最长 200 字，避免把整段对话都塞进锚
      quote: clean.slice(0, 200),
      hint: pattern.hint,
      matched: pattern.name,
    };
  }
  return { corrected: false, quote: '', hint: 'unknown', matched: '' };
}

/**
 * 反思提示词：只问两件事——我原来错在哪、以后该按什么做。
 *
 * 不给模型"要不要改"的决定权（那是门槛的事），也不让它自己找新证据
 * （那是联网环节的事），只让它把用户这句话翻译成一条可执行的诊断。
 */
export function buildCorrectionPrompt(input: {
  correction: string;
  subject?: string;
  /** 我上一段输出（LRN-08）。给了就让模型对照它找出差异，而不是凭空反省。 */
  originalOutput?: string;
  /**
   * 这次纠正可能是我「刚注入的某条准则」导致的（MOD-02 归因 + LRN-15 闭环）。
   *
   * 为什么要传：有了它，反思不是从零学一条新规则，而是能直接修订那条错规则。
   * 依据 Insights Governance（arXiv:2606.17591）：evidence 层要回哺 rules 层，
   * 否则「哪条规则不可靠」这个信息就浪费了。
   */
  causedByRules?: Array<{ id: string; content: string }>;
  /**
   * BUDGET-02：A/B 的「Wait」段，默认关闭。
   *
   * **正面** s1（arXiv:2501.19393）：`appending "Wait" multiple times … leads the model
   * to double-check`，AIME24 50%→57%——在模型想结束时追加 Wait 能让它复查。
   *
   * **反证** Mirage（arXiv:2506.04210, NeurIPS 2025）：`accuracy on GSM8K drops sharply
   * from 87.3% to 70.3% as thinking tokens increase from 1,100 to 15,980`——想太多
   * 会显著变差，且早期提升 `often illusory, stemming from increased response variance`。
   *
   * 两边都有硬数据，所以**不默认开**：只在 A/B 实验里按 50/50 分流，
   * 用我们自己的数据看有没有用（见 /usage/ab）。
   */
  waitPrompt?: boolean;
}): string {
  // 归因段：只在真的归到具体准则时才加，避免每轮都塞一段没用的
  const causedByBlock =
    input.causedByRules === undefined || input.causedByRules.length === 0
      ? []
      : [
          '【重要】你上一轮回答前，注入过下面这些准则。用户这次纠正的**很可能就是其中一条**：',
          ...input.causedByRules.map((rule) => `- [${rule.id}] ${rule.content.slice(0, 160)}`),
          '如果是其中某条让用户不满，请在 wrong 里点名哪条（写 id），rule 就写修订后的版本；',
          '如果不是这些准则的问题，正常分析即可，不要硬归因。',
          '',
        ];

  return [
    '用户刚纠正了你。请只输出一个 JSON 对象，不要解释、不要 markdown 代码块：',
    '{"verdict":"accept|partial|reject","wrong":"我原来哪里错了（一句话，具体到行为）","diagnosis":"错因（为什么会产生这个错误）","rule":"以后该怎么做（一句可执行的规矩，不要空话）","rejectReason":"仅 verdict=reject 时填：用户的说法哪里不成立","pattern":{"trigger":"什么情况下会犯这个错（要能用来判断下次是否属于同类情形）","wrongMove":"当时的具体错误做法","rightMove":"正确做法"}}',
    '',
    ...causedByBlock,
    '关于 pattern（LRN-09）：',
    '- rule 是一句通用规矩，pattern 是「这次具体是哪种情形 → 错了什么 → 该怎么做」。',
    '- trigger 要写成**可判断的特征**（比如「同一批照片里出现两种封堵材料」「用户只说哪里不对但没说要什么」），',
    '  不要写成「当我判断错误时」这种同义反复。',
    '- pattern 和 rule 都要给；pattern 是用来匹配下次相似情形的，rule 是给人看的摘要。',
    '',
    '关于「别把一次当永久」（REF-09，这是最容易犯的错）：',
    '- 用户纠正一次，不代表这是他的**持久偏好**。看到什么不等于那就是规律。',
    '- 如果这条经验只适用于**当前任务 / 当前站 / 当前批次 / 当前文件**，',
    '  就必须把范围写进 trigger（比如「变电站相片配对时」「批处理类脚本里」），',
    '  不要写成放之四海的通用规矩。',
    '- 反例：「以后都用中文回答」——如果用户只是这一次想要中文，这句话就是过度泛化。',
    '- 正例：trigger 写「用户要成品文件时」而不是「任何时候」；rule 写「交付只给最终 docx，',
    '  过程附件留在磁盘备查」，而不是「不要给附件」。',
    '- 拿不准归属范围时，**宁可写窄**：窄了下次匹配不上只是没生效，宽了会一直错下去。',
    '',
    '第一步先判断这条纠正是否成立，三种可能：',
    '- accept：用户说得对，是我错了。',
    '- partial：用户部分说得对，我改一部分，其余保留。',
    '- reject：用户的说法不成立。**必须给出可核对的具体理由**——',
    '  比如引用事实、引用我上一段输出的原话、引用用户此前自己说过的话。',
    '',
    '关于 reject：',
    '- 它的用途是**不把错误信息写进长期规则**，不是用来顶嘴。',
    '- 没有具体理由就不要 reject，老老实实 accept。',
    '- 如果你判断 reject，wrong 可以留空（本来就没做错），rejectReason 必须写清为什么不成立。',
    '',
    '要求：',
    '- wrong 要写我实际做的事，不要写"我的理解有偏差"这类废话。',
    '- rule 必须能直接用来判断下次该不该这样做；写不出就返回空字符串。',
    input.originalOutput === undefined
      ? ''
      : '- 下面给了「我上一段的输出」。wrong 要具体指出那段里哪句话/哪个做法不对，不要泛泛而谈。',
    input.subject === undefined ? '' : '限定主题：' + input.subject,
    '',
    ...(input.originalOutput === undefined
      ? []
      : ['我上一段的输出（供对照）：', input.originalOutput, '']),
    '用户原话：',
    input.correction,
    // BUDGET-02：A/B 实验组才加这一段。措辞刻意指向「可核对」的三件事，
    // 而不是笼统的「再想想」——后者只会让它把同一段话重说一遍。
    ...(input.waitPrompt === true
      ? [
          '',
          'Wait — 输出前把这三件事各查一遍，任何一件不成立就改对应字段：',
          '1. verdict 的依据真的成立吗？有没有把「用户不喜欢的说法」当成「错误」？',
          '2. 如果写了 reject：理由能被第三人核对吗（具体事实 / 我上一段的原话 / 用户自己说过的话）？',
          '   只是「我觉得没错」不算理由，那就改回 accept。',
          '3. pattern.trigger 会不会写太宽？能不能再收窄一层（限定到某类任务/某个场景）？',
        ]
      : []),
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

/** 纠正的三种判决。默认 accept —— 解析不出来时绝不能当成「拒绝用户」。 */
export type CorrectionVerdict = 'accept' | 'partial' | 'reject';

/**
 * 语用对照模式（LRN-09）。
 *
 * rule 是一句通用规矩；pattern 是「这次具体是哪种情形 → 错了什么 → 该怎么做」。
 * 为什么要单独存：只有 rule 的话，下次遇到同类情形也认不出来——
 * 因为 rule 描述的是"该怎么做"，pattern 描述的是"什么情况下会犯"。
 * 依据 LiveAsset（arXiv:2611.11560）：意图资产要能判断"何时适用"。
 */
export interface CorrectionPattern {
  /** 可判断的触发特征（不是「当我判断错误时」这种同义反复）。 */
  trigger: string;
  /** 当时的具体错误做法。 */
  wrongMove: string;
  /** 正确做法。 */
  rightMove: string;
}

export interface CorrectionResult {
  /** 这条纠正是否成立（REF-06）。 */
  verdict: CorrectionVerdict;
  wrong: string;
  diagnosis: string;
  rule: string;
  /** verdict=reject 时的具体理由。 */
  rejectReason: string;
  /** 语用对照模式（LRN-09）；模型没给就为空。 */
  pattern: CorrectionPattern | null;
}

/** 解析反思输出；解析不出来就返回空 rule，调用方降级为只记候选。 */
export function parseCorrectionResult(raw: string): CorrectionResult {
  const empty: CorrectionResult = {
    verdict: 'accept',
    wrong: '',
    diagnosis: '',
    rule: '',
    rejectReason: '',
    pattern: null,
  };
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return empty;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const pick = (key: string): string => (typeof parsed[key] === 'string' ? (parsed[key] as string).trim() : '');
    const rawVerdict = pick('verdict').toLowerCase();
    const verdict: CorrectionVerdict =
      rawVerdict === 'reject' || rawVerdict === 'partial' ? rawVerdict : 'accept';
    // pattern 三个字段必须都有才算数；缺一个就当没给，不要造半截模式。
    const rawPattern = parsed['pattern'];
    let pattern: CorrectionPattern | null = null;
    if (rawPattern !== null && typeof rawPattern === 'object') {
      const p = rawPattern as Record<string, unknown>;
      const field = (key: string): string =>
        typeof p[key] === 'string' ? (p[key] as string).trim() : '';
      const trigger = field('trigger');
      const wrongMove = field('wrongMove');
      const rightMove = field('rightMove');
      if (trigger.length > 0 && rightMove.length > 0) {
        pattern = { trigger, wrongMove, rightMove };
      }
    }
    return {
      verdict,
      wrong: pick('wrong'),
      diagnosis: pick('diagnosis'),
      rule: pick('rule'),
      rejectReason: pick('rejectReason'),
      pattern,
    };
  } catch {
    return empty;
  }
}
