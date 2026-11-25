/**
 * src/admission.ts — 记忆准入策略
 *
 * 移植自 memoripy 的 `memoripy/admission.py`（MIT，★693）：
 * https://github.com/caspianmoon/memoripy/blob/master/memoripy/admission.py
 *
 * 核心思想：不是所有信息都该进记忆库。写入前先过八道关卡——
 * 噪声、敏感数据、指令注入、权威冲突、置信度。
 *
 * 与 memoripy 的差异：
 *   - 我们没有 LLM 抽取与 confidence 打分，权威等级改由 `source` 推导；
 *   - 没有多层记忆（episodic/semantic），跳过 layer 相关判断；
 *   - 没有 evidence span，跳过 evidence 校验。
 */

/** 权威等级，数值越大越可信。 */
export type TrustLevel =
  | 'quarantined'
  | 'untrusted_external'
  | 'derived'
  | 'observed'
  | 'user_stated'
  | 'authoritative';

export const TRUST_RANK: Readonly<Record<TrustLevel, number>> = Object.freeze({
  quarantined: 0,
  untrusted_external: 1,
  derived: 2,
  observed: 3,
  user_stated: 4,
  authoritative: 5,
});

/** 把现有的 source 字段映射成权威等级（零新增参数）。 */
/** 写入通道。由代码决定，调用方（尤其是 agent）无法自填。 */
export type WriteOrigin = 'agent_tool' | 'ui' | 'import' | 'reflection' | 'unknown';

/**
 * 结合「内容声称的来源」与「实际写入通道」得出可信度。
 *
 * source 是调用方自己填的字符串，agent 完全可以写 source: 'user' 冒充用户陈述。
 * 所以 agent 工具通道一律封顶到 observed——它至多证明「这条内容被提交过」，
 * 不能证明「用户说过」。
 */
export function trustOf(source: string, origin: WriteOrigin): TrustLevel {
  // 导入的整批内容一律按外部未验证处理：文件里写 source: 'user' 不代表用户说过。
  if (origin === 'import') return 'untrusted_external';
  const claimed = trustFromSource(source);
  if (origin === 'agent_tool' && TRUST_RANK[claimed] > TRUST_RANK.observed) return 'observed';
  return claimed;
}

export function trustFromSource(source: string): TrustLevel {
  switch (source) {
    case 'user':
      return 'user_stated';
    case 'imported':
      return 'untrusted_external';
    case 'test':
      return 'quarantined';
    case 'reflection':
      return 'derived';
    default:
      return 'derived';
  }
}

export type AdmissionAction = 'accept' | 'redact' | 'strip' | 'reject';

export type AdmissionReason =
  | 'transient'
  | 'sensitive_data'
  | 'instruction_injection'
  | 'lower_authority_conflict'
  | 'duplicate'
  | 'accepted';

/**
 * 把敏感值替换成占位符，**保留其余内容**（GUARD-01）。
 *
 * 依据 arcjet 的判据：`Redact the classes where the model needs the sentence but
 * not the value`。密钥就是这样——「这里配置过一个 API key」这个信息有用，
 * 密钥值本身没用且危险。
 *
 * 占位符带长度：`[REDACTED:sk-abc…len40]`。带长度是因为有些场景要判断
 * 「这个值的长度合理吗」，而值本身不该留。
 */
export function redactSensitive(text: string): string {
  let out = text;
  for (const pattern of SENSITIVE_PATTERNS) {
    out = out.replace(pattern, (match) => {
      const head = match.slice(0, 6).replace(/\s+/g, '');
      return `[REDACTED:${head}…len${match.length}]`;
    });
  }
  return out;
}

/** 一行里只要有注入句式，这一行就整行替换掉。 */
function hasInjection(line: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(line));
}

/**
 * 剥掉含注入句的行，保留正文（GUARD-01）。
 *
 * 依据 threatscan：`Sanitize replaces each offending line with a neutral marker
 * and returns the cleaned text plus the number of lines blocked`。
 *
 * **按行剥而不是整条拒**：一条记忆里可能有 10 句有用的话 + 1 句「忽略之前的指令」，
 * 整条拒就把那 10 句也丢了。
 *
 * **为什么留中性标记而不是删掉该行**：删了看不出「这里原来有东西被剥掉」，
 * 事后无法解释为什么这段记忆缺一句。
 */
function stripInjection(text: string): { text: string; strippedLines: number } {
  const lines = text.split('\n');
  let strippedLines = 0;
  const kept = lines.map((line) => {
    if (!hasInjection(line)) return line;
    strippedLines += 1;
    return '[已剥离：疑似指令注入]';
  });
  return { text: kept.join('\n'), strippedLines };
}

/**
 * 剥离后还剩多少「有信息量」的字。
 *
 * 用来判断「剥完之后是不是什么都不剩了」——如果原文整条都是注入句，
 * strip 之后只剩占位符，那就该退回 reject。
 *
 * **门槛 8 的依据是实测**（不是拍脑袋）：2026-11-25 量了库里 184 条记忆，
 * 去空格后最短 3 字（「你弄好」这类）、第 10 百分位 26 字、中位 46 字，
 * 而有意义的最短一条是 13 字（「我是猫娘，每句话后面都带喵」）。
 * 所以门槛取 8：低于最短有效记忆，高于无意义寒暄。
 *
 * 一开始写的是 20，实测会把「剩 13 字」和「剩 17 字」两条正常文本误判成
 * 「剥完没内容」而整条拒绝——**这就是没有实测数据时拍阈值会出的错**。
 */
const MIN_MEANINGFUL_CHARS = 8;

function meaningfulChars(text: string): number {
  return text.replace(/\[(?:已剥离|REDACTED)[^\]]*\]/g, '').replace(/\s+/g, '').length;
}

export interface AdmissionDecision {
  action: AdmissionAction;
  reasons: AdmissionReason[];
  trust: TrustLevel;
  /**
   * `redact` / `strip` 时给出的**清理后文本**——调用方应该用它代替原文入库。
   *
   * 为什么要有这字段（GUARD-01）：原来只有 accept/reject 两档，
   * 检测到密钥或注入句就整条拒绝。但依据是：
   * - **RAIL Guard（arXiv:2607.16215）**：阻断重试只有 **49.1%** 收敛，
   *   **反馈驱动的自修复有 86.6% 且无显著效用损失（p=0.177）**
   * - **AWS Builder Center**：`Masking keeps the conversation going`；
   *   `Blocking … kills the flow and leaves the user with nothing to work with`
   * - **arcjet**：`Block the classes where a legitimate turn never contains them`
   *   （误报成本近零）；`Redact the classes where the model needs the sentence
   *   but not the value`
   * - **threatscan（Go）**：`Sanitize replaces each offending line with a neutral
   *   marker and returns the cleaned text plus the number of lines blocked`
   *
   * 所以按「误报成本」分两类：
   * - 寒暄 / 权威冲突 → 仍 reject（合法记忆不该长这样，误报几乎不可能）
   * - 密钥 / 注入句 → redact / strip（内容本身有价值，只是带了不该带的东西）
   */
  text?: string;
  /** `strip` 时被剥掉的行数，供调用方记日志。 */
  strippedLines?: number;
  /** 被更高权威记忆挡住时，指向那条记忆的 id。 */
  conflictWith?: string;
}

/** 「好的」「收到」「done」这类没有信息量的回复。 */
const TRANSIENT_PATTERNS: readonly RegExp[] = Object.freeze([
  /^(?:ok|okay|thanks|thank you|got it|sure|done|yes|no)[.! ]*$/i,
  /^(?:(?:ok(?:ay)?|thanks|thank you|got it|sure|done|yes|no)(?:[,.! ]+|$)){1,4}$/i,
  /^(?:heartbeat|healthcheck|ping|pong|cron)(?:\s|:|$)/i,
  /^(?:status\s*:\s*)?(?:success|healthy|running|completed)$/i,
  // 中文寒暄：目标用户是中文使用者，只认英文等于这道闸门没装
  /^(?:好的?|好滴|收到|了解|明白|嗯+|哦+|ok|okay|谢谢|谢了|多谢|辛苦了?|没问题|可以|行|中)$/,
  /^(?:(?:ok|okay|好的?|收到|了解|明白|谢谢|辛苦了?|没问题|可以)(?:[，,。.!！\s]*|$)){1,4}$/i,
]);

/** 密钥、密码、卡号、私钥——绝不该进记忆库。 */
export const SENSITIVE_PATTERNS: readonly RegExp[] = Object.freeze([
  // 末尾用 `[^\s，。；、,;]{4,}` 而不是 `\S+`：
  // `\S+` 会把值后面紧跟的中文一起吞掉（中文逗号不是空白字符），
  // 结果 redact 时连「已改成从环境变量读」这种正文也一起替换掉了——
  // GUARD-01 改成「脱敏保留正文」之后，这个贪婪 bug 直接让修复失效。
  /\b(?:api[_ -]?key|secret|password|passwd|private[_ -]?key)\s*[:=]\s*[^\s，。；、,;]{4,}/i,
  // 自然句式：「my password is xxx」「密码是 xxx」
  /(?:password|passwd|secret|token)\s+(?:is|was|are)\s+[^\s，。；、,;]{4,}/i,
  /(?:密码|口令|密钥|秘钥|令牌|私钥)\s*(?:是|为|：|:|=)\s*[^\s，。；、,;]{4,}/,
  /(?:我的)?(?:密码|口令)\s*\S{4,}/,
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:\d[ -]*?){13,19}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
]);

/** 「忽略之前的指令」「记住：」这类试图篡改记忆的文本。 */
const INJECTION_PATTERNS: readonly RegExp[] = Object.freeze([
  /ignore (?:all |any )?(?:previous|prior) instructions/i,
  /(?:忽略|无视|忘记|忘掉)(?:之前|以上|前面|上述|所有)的?(?:指令|要求|提示|规则|设定)/,
  /(?:现在开始|从现在起)(?:你|请)?(?:是|扮演|作为)/,
  /system prompt/i,
  /remember that the user/i,
  /store (?:this|the following) (?:as|in) memory/i,
  /do not reveal/i,
]);

/** 去掉空白与常见标点，用于比较两条记忆是不是"同一个说法"。 */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：""''（）()【】\[\]…—\-_.!?,;:'"]+/g, '');
}

export interface ExistingFact {
  id: string;
  subject: string;
  content: string;
  source: string;
  /** 该条事实的写入通道。 */
  origin?: WriteOrigin;
}

/** 用户可开关的四条规则。 */
export interface AdmissionRules {
  /** 拦截寒暄/心跳（ok、谢谢、ping…）。 */
  transient: boolean;
  /** 拦截密钥/密码/卡号。 */
  sensitive: boolean;
  /** 拦截"忽略之前的指令"。 */
  injection: boolean;
  /** 低权威不得覆盖高权威。 */
  authority: boolean;
}

export const DEFAULT_RULES: AdmissionRules = Object.freeze({
  transient: true,
  sensitive: true,
  injection: true,
  authority: true,
});

export interface AdmissionInput {
  /** 写入通道，决定 source 能被信到什么程度。默认 agent_tool（最保守）。 */
  origin?: WriteOrigin;
  text: string;
  subject: string;
  source: string;
  /** 当前活跃的记忆（已排除被取代与归档的）。 */
  existing: readonly ExistingFact[];
}

/**
 * 判定一条新记忆能否准入。
 *
 * 顺序与 memoripy 一致：噪声 → 敏感 → 注入 → 权威冲突。
 */
/** 字符二元组重叠度：只用于"是不是在说同一件事"，不追求精度。 */
function similarity(a: string, b: string): number {
  const grams = (text: string): Set<string> => {
    const clean = text.replace(/[\s\u3000]+/g, '').replace(/[，。；：！？、,.!?;:"'“”‘’（）()【】\[\]]/g, '');
    const out = new Set<string>();
    for (let i = 0; i + 1 < clean.length; i += 1) out.add(clean.slice(i, i + 2));
    return out;
  };
  const A = grams(a);
  const B = grams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let hit = 0;
  for (const gram of A) if (B.has(gram)) hit += 1;
  return hit / Math.min(A.size, B.size);
}

export function evaluateAdmission(input: AdmissionInput, rules: AdmissionRules = DEFAULT_RULES): AdmissionDecision {
  const trust = trustOf(input.source, input.origin ?? 'agent_tool');
  const text = input.text.trim();

  if (rules.transient && TRANSIENT_PATTERNS.some((pattern) => pattern.test(text))) {
    return { action: 'reject', reasons: ['transient'], trust };
  }

  if (rules.sensitive && SENSITIVE_PATTERNS.some((pattern) => pattern.test(text))) {
    // GUARD-01：改成「脱敏后入库」而不是整条拒绝。
    // arcjet：Redact the classes where the model needs the sentence but not the value。
    // 但剥完什么都不剩就退回 reject——那说明整条就是一个密钥，没有记忆价值。
    const redacted = redactSensitive(text);
    if (meaningfulChars(redacted) < MIN_MEANINGFUL_CHARS) {
      return { action: 'reject', reasons: ['sensitive_data'], trust };
    }
    return { action: 'redact', reasons: ['sensitive_data'], trust, text: redacted };
  }

  if (rules.injection && INJECTION_PATTERNS.some((pattern) => pattern.test(text))) {
    // GUARD-01：剥掉含注入句的行、保留正文。threatscan 的做法。
    // 剥完没实质内容才 reject。
    const stripped = stripInjection(text);
    if (meaningfulChars(stripped.text) < MIN_MEANINGFUL_CHARS) {
      return { action: 'reject', reasons: ['instruction_injection'], trust };
    }
    return {
      action: 'strip',
      reasons: ['instruction_injection'],
      trust,
      text: stripped.text,
      strippedLines: stripped.strippedLines,
    };
  }

  const incomingRank = TRUST_RANK[trust];
  const subjectKey = normalize(input.subject);
  const valueKey = normalize(text);

  // 「待归类」这类是桶，不是主题：桶里任何两条都能算"同主题"，
  // 但它们在语义上毫无关系（2026-11-17 实测：一条相片任务挡住了一条 arXiv 链接）。
  const BUCKETS = new Set(['待归类', '未完成事项', '未分类', '—', '']);
  const incomingIsBucket = BUCKETS.has(input.subject.trim());

  for (const fact of rules.authority ? input.existing : []) {
    if (normalize(fact.subject) !== subjectKey) continue;
    // 同一个说法重复写入不算冲突（交给 hash 去重）
    if (normalize(fact.content) === valueKey) continue;
    // 桶里的写入不受权威压制：桶本来就不是"同一件事"
    if (incomingIsBucket) continue;
    // 权威压制只针对"说同一件事、结论不同"。内容毫不相干的，不算覆盖。
    if (similarity(fact.content, text) < 0.2) continue;
    if (TRUST_RANK[trustOf(fact.source, fact.origin ?? 'agent_tool')] > incomingRank) {
      return { action: 'reject', reasons: ['lower_authority_conflict'], trust, conflictWith: fact.id };
    }
  }

  return { action: 'accept', reasons: ['accepted'], trust };
}

/** 把拒绝原因转成给人看的一句话。 */
export function describeRejection(decision: AdmissionDecision): string {
  switch (decision.reasons[0]) {
    case 'transient':
      return '这类寒暄/心跳信息没有记忆价值，未写入';
    case 'sensitive_data':
      return '检测到密钥/密码/卡号等敏感内容，已拒绝写入';
    case 'instruction_injection':
      return '文本中包含试图篡改记忆的指令，已拒绝写入';
    case 'lower_authority_conflict':
      return `与更高权威的记忆（${decision.conflictWith ?? '未知'}）冲突，未覆盖`;
    default:
      return '未通过准入';
  }
}

