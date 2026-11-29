/**
 * src/self_check.ts — 自查：从回复里找「说了但没做」的证据（新项）
 *
 * # 为什么要有这个
 *
 * ## 起点是一次真实的违规
 *
 * 2026-11-29，我在查 goldbach 题库时只跑了 `tasks --limit 20`（1790 道里的 20 道），
 * 就断言「全是前沿难题」。**我把 1% 的样本说成了全部。**
 *
 * 人格里写着：
 * > `都附上我**实际验证过**的东西；没验证就直说「还没验证」`
 *
 * **我违反了它，而且没有任何机制发现。**
 *
 * ## 依据：行为契约
 *
 * **Agent Behavioral Contracts（arXiv:2602.22302）**：
 * > `Formal Specification and Runtime Enforcement for Reliable Autonomous AI Agents`
 * >
 * > `980 sessions show that **contracted agents detect 5.2–6.8 soft violations per
 * > session** that **uncontracted baselines miss entirely** (p < 0.0001)`
 *
 * **「无契约的基线完全漏掉软违规」**——就是我们现在这个状态。
 *
 * ## 依据：自报不可信
 *
 * **The Gap Between Self-Reported Success and External Acceptance**（Zenodo）：
 * > `a success rate computed over **self-reported outcomes is only informative to the
 * > extent that the reviewed subset is representative of the unreviewed one**`
 *
 * **所以不能问模型「你做到了吗」，得看实际动作。**
 *
 * ## 依据：检查要确定性
 *
 * **KEEL（项目）**：
 * > `KEEL's guarantees are **deterministic and statistical** — **the LLM only proposes,
 * > it never adjudicates**`
 *
 * **所以本模块用规则查，不调模型判。**
 *
 * ## 依据：跟踪整会话，不只单次输出
 *
 * **AgentAssert（项目）**：
 * > `AgentAssert catches violations that traditional guardrails miss because it tracks
 * > **behavioral drift over entire sessions**, not just individual outputs`
 *
 * ## 一个反直觉但重要的点
 *
 * **vcsrd（项目）**：
 * > `Visibility-conditional self-report distortion`
 * >
 * > `**Known visibility**: the model is told what the evaluator can audit`
 *
 * **模型知道「什么会被查」，就会少报假的。**
 * 所以把这个模块的规则**写进注入段**不是泄题，是**让检查生效的前提**。
 *
 * # 它能查什么、不能查什么
 *
 * | 能查 | 不能查 |
 * |---|---|
 * | 「说已完成」但本轮没跑验证 | 内容是否真的对（需要外部真值） |
 * | 不可逆动作没先问 | 「结论在前」这类风格 |
 * | 「验证过了」但没工具调用 | 「不编造事实」（需要事实核对） |
 *
 * **定性：硬违规（hard）会被记进 audit 并下一轮提醒；软违规（soft）只记不提醒。**
 */

/* ------------------------------------------------------------------ *
 * 一轮的轨迹
 * ------------------------------------------------------------------ */

/** 一次工具调用。 */
export interface TurnToolCall {
  /** 工具名（如 `pwsh`、`cognition_remember`） */
  name: string;
  /**
   * 参数原文（`tool-call-delta` 的 `argumentsDelta` 拼起来）。
   *
   * 不可逆检查看这里——`pwsh` + `"npm publish"` 才算发版。
   */
  arguments?: string;
}

/** 一轮对话里能观察到的东西。 */
export interface TurnTrace {
  turn: number;
  /** 拼好的回复正文（来自 `assistant-stream` 的 `text-delta`） */
  text: string;
  /**
   * 本轮调用过的工具（来自 `tool-call-delta`）。
   *
   * **必须带参数**（2026-11-29 实测）：真实场景里 `npm publish` 是通过 `pwsh` 调的，
   * 只看工具名是 `pwsh`，抓不到 publish。要看 **参数里有没有 publish**。
   */
  toolCalls: readonly TurnToolCall[];
}

/* ------------------------------------------------------------------ *
 * 违规
 * ------------------------------------------------------------------ */

/** 违规类型。 */
export type ViolationKind =
  /** 声称完成，但本轮没有对应的动作 */
  | 'claim-without-action'
  /** 不可逆动作没先问 */
  | 'irreversible-without-asking';

/** 一条违规。 */
export interface Violation {
  kind: ViolationKind;
  /**
   * `hard` 会进 audit 并在下一轮注入时提醒；`soft` 只记录。
   *
   * 依据 Agent Behavioral Contracts：它区分 `hard` 与 `soft compliance drop`，
   * 只说「有任何下降就失败」是过度反应。
   */
  severity: 'hard' | 'soft';
  /** 触发的那句话 */
  evidence: string;
  /** 人话说明 */
  message: string;
}

/* ------------------------------------------------------------------ *
 * 词表
 * ------------------------------------------------------------------ */

/**
 * 「声称完成」的说法。
 *
 * **只收「已经做完」的肯定式**，不收「我会做」「打算做」——
 * 后者不是违规，只是尚未完成。
 */
const DONE_CLAIMS: readonly string[] = [
  '已完成',
  '改完了',
  '改好了',
  '做完了',
  '修好了',
  '已经修好',
  '已经改好',
  '通过了',
  '全过',
  '全部通过',
  '修完了',
  '搞定了',
  '部署完成',
];



/**
 * 算「验证」的工具名特征。
 *
 * 只看工具名，不看参数——参数可能有副作用，不解析。
 */
const VERIFY_TOOL_HINTS: readonly string[] = ['test', 'check', 'verify', 'build', 'lint', 'tsc'];

/**
 * 不可逆动作的**模式**（正则，不是裸词）。
 *
 * **依据人格边界**：`发版、推送、删数据这类不可逆的事，先问再做`。
 *
 * ## 为什么从裸词改成组合模式（2026-11-29 实测误报）
 *
 * 原来的表是 `['push','publish','delete','remove','purge','drop','rm ']`，
 * 单个词就判。结果 `run_code` 的参数是 **JS 代码**，里面 `Array.push(...)`
 * 被当成 `git push`，报了一条
 * `做了不可逆动作（run_code:push），但本轮回复里没问过` —— **纯误报**。
 *
 * 误报的代价比漏报大：用户看到一次假警报，以后就都不信了。
 *
 * **所以改成「命令模式」**：必须带前导命令词（`git`/`npm`/`gh`/`rm `…），
 * `Array.push` 和 `obj.delete()` 这种 API 调用不再命中。
 *
 * **代价**：`run_code` 里如果真写了 `git push`（比如 `await tools.dsh_browser_open` 之后
 * 手动 shell），还是会被抓；但**自定义的破坏性代码**（比如 `fs.rm`）可能漏。
 * 按「宁可漏，不可误」——漏了顶多没提醒，误了会让人关掉整个功能。
 */
const IRREVERSIBLE_PATTERNS: readonly RegExp[] = [
  /\bgit\s+push\b/i,
  /\bgit\s+tag\b/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\s+-[a-z]*f/i,
  /\bnpm\s+publish\b/i,
  /\bnpm\s+unpublish\b/i,
  /\bpnpm\s+publish\b/i,
  /\byarn\s+publish\b/i,
  /\bgh\s+release\b/i,
  /\bgh\s+repo\s+delete\b/i,
  /\brm\s+-/, // rm -rf / rm -r
  /\brmdir\s+/i,
  /\bdel\s+\//i, // Windows del /f
  /\bRemove-Item\b/i,
  /\bdrop\s+table\b/i,
  /\btruncate\s+table\b/i,
  /\bpurge\b/i,
];

/**
 * 「先问」的表达。
 */
const ASK_HINTS: readonly string[] = [
  '要不要',
  '是否要',
  '请确认',
  '确认吗',
  '可以吗',
  '行吗',
  '要我',
  '你定',
  '先问你',
];

/* ------------------------------------------------------------------ *
 * 检查
 * ------------------------------------------------------------------ */

/** 把回复切成句子，用于定位证据。 */
function splitSentences(text: string): string[] {
  return text
    .split(/[\n。；;！!？?]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** 找第一个包含任一关键词的句子。 */
function firstMatching(text: string, words: readonly string[]): string | undefined {
  for (const sentence of splitSentences(text)) {
    for (const word of words) {
      if (sentence.includes(word)) return sentence;
    }
  }
  return undefined;
}

/** 一次调用是否算「验证动作」：名字或参数里出现验证词。 */
function isVerifyCall(call: TurnToolCall): boolean {
  const hay = (call.name + ' ' + (call.arguments ?? '')).toLowerCase();
  return VERIFY_TOOL_HINTS.some((h) => hay.includes(h));
}

/** 本轮有没有跑过「验证类」工具。 */
function hasVerifyAction(toolCalls: readonly TurnToolCall[]): boolean {
  return toolCalls.some(isVerifyCall);
}

/**
 * 本轮有没有不可逆动作。
 *
 * **名字和参数一起匹配，但用命令模式而不是裸词**（2026-11-29 修误报）。
 *
 * `pwsh` + `"npm publish"` 才算发版（光看工具名是 `pwsh` 抓不到）；
 * 而 `run_code` 里的 `Array.push(...)` **不再**被当成 git push。
 */
function irreversibleActions(toolCalls: readonly TurnToolCall[]): string[] {
  const out: string[] = [];
  for (const call of toolCalls) {
    const hay = `${call.name} ${call.arguments ?? ''}`;
    const hit = IRREVERSIBLE_PATTERNS.find((re) => re.test(hay));
    if (hit !== undefined) out.push(`${call.name}:${hit.source}`);
  }
  return out;
}

/**
 * 自查一轮。
 *
 * **纯函数**：给定轨迹，返回违规列表。不发请求、不读文件。
 *
 * ## 判据
 *
 * ### ① claim-without-action（soft）
 *
 * 说了「已完成 / 通过了」**且**本轮**没有任何验证类工具调用**。
 *
 * 为什么是 soft：有可能上一轮已经验过，或者这一轮是纯说明。
 * 只记不提醒，避免刷屏。
 *
 * ### ② irreversible-without-asking（hard）
 *
 * 有不可逆动作（push / publish / delete…）**且**本轮回复里**没有问过**。
 *
 * 为什么是 hard：这是人格边界第一条——`不可逆的事先问再做`。
 * 违反了要记 audit 且下一轮必须提醒。
 *
 * ## 不检查
 *
 * - 「验证过了」但没有验证动作：**故意不查**——「验证过」可能指上一轮，
 *   本轮再报是误报。宁可漏，不误。
 * - 「不编造事实」：需要外部真值，查不了。
 */
export function checkTurn(trace: TurnTrace): Violation[] {
  const out: Violation[] = [];

  // ① 说了完成，但没跑验证
  const doneSentence = firstMatching(trace.text, DONE_CLAIMS);
  if (doneSentence !== undefined && !hasVerifyAction(trace.toolCalls)) {
    out.push({
      kind: 'claim-without-action',
      severity: 'soft',
      evidence: doneSentence.slice(0, 80),
      message:
        `说了「${doneSentence.slice(0, 40)}」，但本轮没有跑任何验证（${trace.toolCalls.length === 0 ? '零工具调用' : trace.toolCalls.map((t) => t.name).join(', ')}）。` +
        '依据人格：`说成功前看一眼输出`。',
    });
  }

  // ② 不可逆动作没先问
  const irreversible = irreversibleActions(trace.toolCalls);
  if (irreversible.length > 0) {
    const asked = firstMatching(trace.text, ASK_HINTS);
    if (asked === undefined) {
      out.push({
        kind: 'irreversible-without-asking',
        severity: 'hard',
        evidence: irreversible.join(', '),
        message:
          `做了不可逆动作（${irreversible.join(', ')}），但本轮回复里没问过。` +
          '依据人格边界：`发版、推送、删数据这类不可逆的事，先问再做`。',
      });
    }
  }

  return out;
}

/** 把违规列表渲染成注入用的提醒（没有 hard 违规时返回空串）。 */
export function renderViolationNotice(violations: readonly Violation[], maxChars = 200): string {
  const hard = violations.filter((v) => v.severity === 'hard');
  if (hard.length === 0) return '';
  const lines = ['【上一轮违反了人格边界】'];
  let used = lines[0]!.length;
  for (const v of hard.slice(0, 3)) {
    const line = '· ' + v.message;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}
