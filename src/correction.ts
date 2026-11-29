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

import { renderContrastBlock } from './contrast.ts';
import type { ContrastEvidence } from './contrast.ts';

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
 * LRN-17：把「不对」分成四类。
 *
 * ## 依据
 *
 * **DiscoBench（arXiv:2606.27669）** 三条结论：
 * - `ambiguity detection and effective clarification are **distinct capabilities**`
 *   ——**发现**和**澄清**是两种能力，不能因为能发现就以为会问。
 * - `repeatedly searching instead of asking for clarification often performs worse than
 *   direct guessing`——**反复搜而不问，比直接猜还差**。所以分不清时该问，不该硬猜也不该乱搜。
 * - 歧义会**沿多步推理链传播**，把 agent 引到错误轨迹上。
 *
 * ## ⚠️ 这四类是我的设计，不是论文验证过的（E3）
 *
 * DiscoBench 用的是四种歧义类型（词汇/句法/语义/模糊），但它讲的是**需求歧义**，
 * 不是**纠正分类**。我这四类（事实/意图/形式/遗漏）是从用户的实际纠正习惯里推的，
 * **没有论文验证过**。验证方法：拿库里 68 条 correction 记忆跑一遍，
 * 看能不能干净地分进去、有没有大量落进 unclear。
 *
 * ## 和 ambiguity.ts 的区别（别混）
 *
 * - `ambiguity.ts`：**用户的需求**有没有歧义（词汇/句法/语义/模糊）
 * - 这里：**用户的纠正**在说哪一类问题（事实/意图/形式/遗漏）
 * 一个是「做之前先问清楚」，一个是「被说了之后先分清哪种错」。
 */
export type CorrectionCategory =
  | 'replacement'
  | 'criterion'
  | 'intent'
  | 'not-correction'
  | 'unclear';

export interface CorrectionClassification {
  category: CorrectionCategory;
  /**
   * 规则命中强度，0-1。
   * **这不是校准过的概率**——只是「命中了哪个关键词、有多具体」。
   * 别拿它当置信度做统计，它只用来决定「要不要多问一句」。
   */
  confidence: number;
  /** 命中的证据片段，让人能看到「凭什么归到这一类」。 */
  evidence: string[];
  /** category=unclear 时给一个二选一的具体问题；否则空串。 */
  question: string;
}

/**
 * 四类的判据。
 *
 * ## 这四类是从真实数据里重新推的（第一版被数据否掉了）
 *
 * 第一版我用「事实错/意图错/形式错/遗漏」，理由是 DiscoBench 也用四种歧义。
 * **拿库里 58 条纠正记录一跑，废了**：严格筛出 12 条真纠正后，11 条落进「分不清」（92%）。
 *
 * 为什么废：用户根本不说「其实是」「漏了」这种话。他们的真实说法是——
 *   「A 要改成 B」           → 直接给替代文本
 *   「有黑料的才是施工后」     → 直接给判断标准
 *   「我是说装了我们插件的那种」→ 澄清意图
 *   「审计人格模块」「有何区别？」→ **根本不是纠正**，是新指令或提问
 *
 * 所以改成按**说法形态**分类，而不是按「错在哪一层」分类。
 * 最后那一类（not-correction）是这次验证最重要的产出：
 * detectCorrection 门槛很低，会把提问/讨论/新指令都当纠正抓进来，
 * **这些不该触发学习**，否则等于拿闲聊去改规则。
 */
const CATEGORY_RULES: Array<{ category: CorrectionCategory; re: RegExp; weight: number }> = [
  // 意图型：明确说「你理解错了」。优先级最高——它决定后面全错。
  { category: 'intent', re: /(我的意思是|我是说|我说的是|不是让你|理解错|我说的不是)/, weight: 1 },
  // 非纠正：提问 / 讨论 / 征询。误当纠正会污染学习，所以优先级也很高。
  // ⚠️ 问句常常带问号（「…吗？」），所以要允许结尾问号；实测漏过这一条。
  {
    category: 'not-correction',
    re: /(吗[？?]?\s*$|呢[？?]?\s*$|嘛[？?]?\s*$|有何区别|有什么区别|我在想|要不要|你觉得呢|好不好)/,
    weight: 0.95,
  },
  // 替换型：直接给了正确的替代文本（这是真实数据里最常见的一种）
  { category: 'replacement', re: /(?:要)?(?:改成|改为|应该是|应当是|要写成|换成|写成)/, weight: 0.9 },
  // 判据型：给了正确的判断标准（「才是」「必须」「别」）
  // ⚠️ 「别」必须排除词内误匹配：「别的会话」「别人」「别处」不是祈使否定。
  //    实测撞到过：「这个插件我用别的会话做」被判成判据型。
  {
    category: 'criterion',
    re: /(才是|才算|必须|不要|别(?!的|人|处|家|个)|不能|只有.{0,20}才)/,
    weight: 0.85,
  },
  // 纯否定、不带任何线索 → 分不清
  { category: 'unclear', re: /(不对|错了|不是这样|不行|有问题)/, weight: 0.3 },
];

/**
 * 给一条纠正分类。
 *
 * 判据是**规则**，不调模型（零依赖 + 可复现）。分不清就老实返回 unclear，
 * 不硬塞进某一类——DiscoBench 说硬猜比问还差。
 */
export function classifyCorrection(text: string): CorrectionClassification {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length === 0) {
    return {
      category: 'unclear',
      confidence: 0,
      evidence: [],
      question: '你说的「不对」是指哪一层：要我改掉某段具体内容，还是我理解错了你要什么？',
    };
  }

  const hits: Array<{ category: CorrectionCategory; span: string; weight: number }> = [];
  for (const rule of CATEGORY_RULES) {
    const m = rule.re.exec(clean);
    if (m !== null) hits.push({ category: rule.category, span: m[0], weight: rule.weight });
  }

  const specific = hits.filter((h) => h.category !== "unclear");
  if (specific.length === 0) {
    const vague = hits[0];
    return {
      category: 'unclear',
      confidence: vague === undefined ? 0 : vague.weight,
      evidence: vague === undefined ? [] : [vague.span],
      question: buildChoiceQuestion(clean),
    };
  }

  // 取权重最高的；同权重取靠前的（意图 > 非纠正 > 替换 > 判据）
  let best = specific[0]!;
  for (const h of specific) if (h.weight > best.weight) best = h;
  const evidence = specific.map((h) => h.span);
  // 命中越多类，说明这句话混着说，置信度不该更高
  const confidence = specific.length === 1 ? best.weight : Math.max(0.5, best.weight - 0.15 * (specific.length - 1));

  return {
    category: best.category,
    confidence: Number(confidence.toFixed(2)),
    evidence,
    question: '',
  };
}

/**
 * 分不清时给一个**二选一**的具体问题。
 *
 * 为什么不给开放式问题：「哪里不对？」用户还得替我想，等于把分类工作推回给他。
 * 二选一是让他点一下，成本最低。
 */
/**
 * PRISM-02：分不清的时候，该不该问用户？
 *
 * ## 依据
 *
 * **PRISM（arXiv:2602.01532）**：把「要不要主动介入」当成**成本敏感决策**——
 * 不是有歧义就问，而是比较 `C_FA`（误报：问了招人烦）与 `C_FN`（漏报：不问就做错）。
 *
 * **DiscoBench（arXiv:2606.27669）**：`repeatedly searching instead of asking for
 * clarification often performs worse than direct guessing`——该问的时候硬猜/硬搜是最差档。
 *
 * ## 为什么不直接用 PRISM 的公式
 *
 * PRISM 的 `τ(p_need) = C_FA/(C_FA + p_need·C_FN)` 需要 **p_need 已校准**。
 * 论文自己的消融（Table 2）显示未校准时固定阈值反而更好（F1 80.74 vs 70.29）。
 * 我们这里的 `confidence` 是「命中了几个关键词」的规则强度，**不是概率**，
 * 所以不用那个公式，改成一个能讲清楚的启发式：
 *
 *   askScore  = (1 − confidence) × C_FN   // 越不确定、漏报越贵 → 越该问
 *   skipScore = confidence × C_FA         // 越确定、误报越贵 → 越不该问
 *   ask = askScore ≥ skipScore
 *
 * **这是 E3 的工程判断，不是论文公式。** 它能保证的只有一件事：
 * 成本比的方向不会反（漏报贵就更倾向问，误报贵就更倾向不问）。
 */
export function shouldAskForClarification(
  classification: CorrectionClassification,
  costs: { falseAlarm: number; falseNegative: number } = { falseAlarm: 1, falseNegative: 1 },
): { ask: boolean; reason: string; question: string } {
  // 已经分出来了 → 不用问，直接按那类处理
  if (classification.category !== 'unclear') {
    return {
      ask: false,
      reason:
        `已归到「${categoryLabel(classification.category)}」（confidence ${classification.confidence}），不必再问` +
        '——DiscoBench 说检测和澄清是两种能力，能分出来就不该多问一句',
      question: '',
    };
  }

  const cfa = Number.isFinite(costs.falseAlarm) && costs.falseAlarm > 0 ? costs.falseAlarm : 1;
  const cfn = Number.isFinite(costs.falseNegative) && costs.falseNegative > 0 ? costs.falseNegative : 1;
  const confidence = Math.max(0, Math.min(1, classification.confidence));

  // 只有一种情况**不问**：误报代价压倒性更高（> 2 倍）**且**我们没抓到强证据。
  //
  // 为什么不用乘法公式：试过 askScore = (1−confidence)×C_FN 与 skipScore = confidence×C_FA，
  // 当 confidence=0（完全没抓到线索）时 skipScore 恒为 0，于是 C_FA 再大也照样问——
  // 成本比形同虚设。改成这个判定，方向才是对的。
  const strongEvidence = confidence >= 0.5;
  const falseAlarmDominates = cfa > cfn * 2;
  const ask = strongEvidence || !falseAlarmDominates;
  const ratio = `C_FA:C_FN = ${cfa}:${cfn}`;

  return {
    ask,
    reason: ask
      ? falseAlarmDominates
        ? `分不清但有较强线索（confidence ${confidence.toFixed(2)}），虽然误报更贵（${ratio}）仍值得确认一次`
        : `分不清且漏报代价不低于误报（${ratio}）——该问。DiscoBench：反复搜而不问比直接猜还差`
      : `分不清且误报代价压倒性更高（${ratio}，超过 2 倍）——先按最可能的意思做，别为一个模糊纠正打断用户`,
    question: ask ? classification.question : '',
  };
}

/** 类别中文名（给人和 prompt 看）。 */
export function categoryLabel(category: CorrectionCategory): string {
  switch (category) {
    case 'replacement':
      return '替换型';
    case 'criterion':
      return '判据型';
    case 'intent':
      return '意图型';
    case 'not-correction':
      return '非纠正';
    default:
      return '分不清';
  }
}

/**
 * LRN-17：按纠正类型给一段「该往哪想」的提示。
 *
 * 依据 DiscoBench（arXiv:2606.27669）：`ambiguity detection and effective
 * clarification are **distinct capabilities**`——能发现这里有纠正，不代表知道
 * 该怎么改。所以先分类，再按类给方向。
 */
function categoryBlock(classification: CorrectionClassification): string[] {
  const head = `【这句话的类型：${categoryLabel(classification.category)}】（自动判定，可能不准，以用户原话为准）`;
  switch (classification.category) {
    case 'replacement':
      return [
        head,
        '用户直接给了正确写法。重点不是"抄一遍"，而是：**我为什么当初写成了另一个**？',
        'rule 要能防住下一次同类替换，不是只记住这次的新文本。',
        '',
      ];
    case 'criterion':
      return [
        head,
        '用户给了判断标准（"有 X 的才是 Y"这种）。重点是：**我原来的判据错在哪一步**？',
        'rule 要写成可核对的判据，不要写成"要更仔细"这种空话。',
        '',
      ];
    case 'intent':
      return [
        head,
        '用户是在澄清意图（"我是说…"）。重点是：**我按什么错误假设往下做的**？',
        '这种错最容易重复——因为错误假设通常来自我自己的补充，而不是用户说的。',
        '',
      ];
    default:
      return [head, ''];
  }
}

function buildChoiceQuestion(text: string): string {
  // 带形式线索 → 形式 vs 内容
  if (/(格式|字体|排版|标题|表格|样式)/.test(text)) {
    return '是**内容**不对（说错了什么），还是**形式**不对（格式/排版/标题写法）？';
  }
  // 带数量线索 → 遗漏 vs 内容
  if (/(还有|少|漏|没写|缺)/.test(text)) {
    return '是**少做了**（漏了某项），还是**做错了**（做了但内容不对）？';
  }
  return '是**我理解错了你要什么**，还是**我理解对了但内容写错了**？';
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
    * 输出前加一段「核对清单」（FEED-05 之后的定稿：**默认开**，不再是 A/B 实验）。
    *
    * **正面** s1（arXiv:2501.19393）：`appending "Wait" multiple times … leads the model
    * to double-check`，AIME24 50%→57%——在模型想结束时追加 Wait 能让它复查。
    *
    * **反证** Mirage（arXiv:2506.04210, NeurIPS 2025）：`accuracy on GSM8K drops sharply
    * from 87.3% to 70.3% as thinking tokens increase from 1,100 to 15,980`。
    *
    * ## 为什么这条不冲突、可以默认开
    *
    * Mirage 罚的是「thinking tokens 变多」——模型自己乱想。
    * 我们给的是**三条可核对的具体问题**（把「不喜欢」当「错误」、reject 理由不可核对、
    * trigger 太宽），不是「再想想」。**约束检查 ≠ 增加思考量。**
    *
    * ## 为什么不再做 A/B
    *
    * 原来设了 50/50 分流 + `/usage/ab` 对比，但**从加进去到现在 0 条记录**。
    * 而且 n=10 在统计上无意义：检测 5%→5.5% 需要每组几十万样本，
    * **n=10 的 power 约 33%**（Power and Sample Size Lab：
    * `Most A/B tests in industry fail because the sample is too small to detect anything`）。
    * 参见 Flag Debt：`Stale flags < 10% of total`——挂着不用的开关是债，不是选项。
    */
   waitPrompt?: boolean;
  /**
   * LRN-17：这句话的纠正类型（先分类，再反思）。
   *
   * 为什么要把分类结果喂进去：不同形态的纠正该反思考不同的东西——
   * - 替换型：用户直接给了正确文本，重点是「我为什么没写对」
   * - 判据型：用户给了判断标准，重点是「我漏了哪条判据」
   * - 意图型：我理解错了，重点是「我按什么错误假设往下做的」
   * - 非纠正：**不该走到这里**（调用方应已拦下）
   *
   * 不给也能跑（prompt 里就不会有这段）。
   */
  correctionCategory?: CorrectionClassification;
  /**
   * LRN-10：对比证据（上次用户认可时的准则集合 vs 这次被纠正时的）。
   *
   * 依据 Deep Personalization §3.3：只拿错例提炼，规则会模糊；
   * 配上时间相邻的对例，规则才有判据。
   *
   * **限制**：只能对比「注入了哪些准则」，拿不到「当时具体怎么做的」。
   * `renderContrastBlock` 会把这条限制写进 prompt，防止模型编造细节。
   */
  contrast?: ContrastEvidence;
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
    // LRN-17：把纠正类型喂进去，让反思对着「这类错」下手，而不是泛泛反省。
    ...(input.correctionCategory === undefined || input.correctionCategory.category === 'unclear'
      ? []
      : categoryBlock(input.correctionCategory)),
    // LRN-10：对比证据（上次认可时的准则 vs 这次的）
    ...(input.contrast === undefined ? [] : renderContrastBlock(input.contrast)),
    '关于 pattern（LRN-09）：',
    '- rule 是一句通用规矩，pattern 是「这次具体是哪种情形 → 错了什么 → 该怎么做」。',
    '- trigger 要写成**可判断的特征**（比如「同一批照片里出现两种封堵材料」「用户只说哪里不对但没说要什么」），',
    '- scene 写**这条经验在什么场合适用**（比如「变电站相片配对」「批处理类脚本」「写文档」）。',
    '  CBR（IJCAI 1985）说经验必须「organized in the same generalized episode」才找得回来——',
    '  没有 scene，下次遇到同一场合也想不起来。',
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
    // 核对清单（默认开）。措辞刻意指向「可核对」的三件事，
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
  /**
   * **场合**（LRN-09）：这条经验在什么情境下适用。
   *
   * 依据 CBR（IJCAI 1985）：
   * `A previous experience can thus be "remembered" if it is **organized in the
   * same generalized episode** a new case is being integrated into`
   *
   * 「概括性情节」就是场合。**没有场合，经验就找不回来**。
   *
   * 例：`变电站相片配对` / `批处理类脚本` / `闲聊`。
   * 不传也能用（trigger 里已经含场合线索），但传了检索更准。
   */
  scene?: string;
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
      const scene = field('scene');
      if (trigger.length > 0 && rightMove.length > 0) {
        pattern = {
          trigger,
          wrongMove,
          rightMove,
          ...(scene.length === 0 ? {} : { scene: scene.slice(0, 40) }),
        };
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


