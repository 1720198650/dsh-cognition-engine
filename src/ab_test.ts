/**
 * src/ab_test.ts — 人格效果 A/B（PER-23）
 *
 * # ⚠️ 先读：这个模块能测什么、测不出什么
 *
 * ## 它是什么
 *
 * **一个 A/B 执行器**：同一批任务，跑两次（带人格 / 不带人格），比关键词命中的差异。
 *
 * ## 它不是什么（重要）
 *
 * **它不给你「人格让准确率提升 X%」这种结论。** 因为：
 *
 * ### ① 我们量的不是「准确率」
 *
 * 判分靠**关键词命中**——这是**代理指标**，不是正确性判定。
 * 一条错答案把关键词全说中，也算命中；一条对答案换个说法，就算没命中。
 *
 * **真正的准确率评定需要 evaluator（人或有评分标准的模型）**，我们没有。
 *
 * ### ② 样本小到没有统计意义
 *
 * 升级计划里这项只给了 0.5 天。0.5 天跑不出有统计意义的样本量。
 * **5 条任务的差异就是噪声。**
 *
 * ### ③ 计划里的那组数字，我查不到出处
 *
 * 计划写的是：
 * > Persona effect（EMNLP 2025）：**GPT-4o −0.112、LLaMA-3.2-1B −0.078、
 * > GPT-5 +0.065、Gemini +0.077**
 *
 * **我去查了 EMNLP 2025 的 `Principled Personas`（aclanthology 2025.emnlp-main.1364），
 * 原文里没有这些数字。** 原文说的是：
 *
 * > `We find that **expert personas usually lead to positive or non-significant
 * > performance changes**.`
 * >
 * > `Surprisingly, models are **highly sensitive to irrelevant persona details**,
 * > with **performance drops of almost 30 percentage points**.`
 * >
 * > `higher education, specialization, and domain-relatedness can boost performance,
 * > their **effects are often inconsistent or negligible** across tasks.`
 *
 * **所以我按查到的写，不照抄那组查不到的数字。**
 *
 * ### ④ 「自报」不能信（这条有依据）
 *
 * **The Personality Illusion**（ICML 2026）：
 * > `Prompts that try to give the LLM a personality **shift what it says about
 * > itself, but have much weaker effect on what it actually does**. We call this gap
 * > the **personality illusion**.`
 *
 * **所以本模块只测「实际输出里有没有关键词」，不问模型「你觉得人格有用吗」。**
 *
 * ## 所以它的正确用法
 *
 * 1. 用户准备任务集（问题 + 期望关键词）
 * 2. 插件跑两遍（**会烧 token，必须显式确认**）
 * 3. 看每条的命中数和总差异
 * 4. **人看差异，自己判断要不要信**
 *
 * ## 一句话
 *
 * **它是体温计，不是诊断书。** 而且这支体温计只能测「有没有发热」，测不出病因。
 */

/* ------------------------------------------------------------------ *
 * 任务与结果
 * ------------------------------------------------------------------ */

/** 一条 A/B 任务。 */
export interface AbTask {
  id: string;
  /** 问题（要模型回答的） */
  question: string;
  /**
   * 期望命中的关键词。
   *
   * **全部命中才算「命中」**——部分命中算 0 分，避免「说了一大堆蒙中一个」。
   * 这是保守判据：宁可低估，不虚高。
   */
  expected: string[];
}

/** 一条任务的 A/B 结果。 */
export interface AbTaskResult {
  taskId: string;
  /** 带人格的回答 */
  withPersona: string;
  /** 不带人格的回答 */
  withoutPersona: string;
  /** 带人格命中的关键词数 */
  hitWith: number;
  /** 不带人格命中的关键词数 */
  hitWithout: number;
  /** 关键词总数（分母） */
  expectedCount: number;
}

/** 汇总。 */
export interface AbSummary {
  n: number;
  /** 带人格的命中率（分母是所有期望关键词总数） */
  hitRateWith: number;
  /** 不带人格的命中率 */
  hitRateWithout: number;
  /** 差异 = with − without */
  delta: number;
  /** 带人格全命中的任务数 */
  fullWith: number;
  /** 不带人格全命中的任务数 */
  fullWithout: number;
  /** **必须跟着结果一起给的免责声明** */
  disclaimer: string;
}

/** 免责声明（固定文案）。 */
export const AB_DISCLAIMER =
  '这是关键词命中率的对比，不是准确率。' +
  '一条错答案把关键词说中也能算命中，一条对答案换个说法也算没命中。' +
  '样本量小到没有统计意义（5 条的差异就是噪声）。' +
  '人格提示可能只改变自我描述，不改变实际行为（Personality Illusion, ICML 2026）。' +
  '结论要人看，不要拿这个数字当「人格有效/无效」的证据。';

/* ------------------------------------------------------------------ *
 * 判分
 * ------------------------------------------------------------------ */

/**
 * 数一条回答命中了几个期望关键词。
 *
 * **大小写不敏感、去掉首尾空白**——中文没有大小写问题，这是为英文关键词准备的。
 */
export function countHits(answer: string, expected: readonly string[]): number {
  const haystack = answer.toLowerCase();
  let hits = 0;
  for (const word of expected) {
    const needle = word.trim().toLowerCase();
    if (needle.length === 0) continue;
    if (haystack.includes(needle)) hits += 1;
  }
  return hits;
}

/**
 * 一条任务是否「全命中」。
 *
 * 全命中比「命中率高」保守——用 `fullWith` / `fullWithout` 看趋势，
 * 用 `hitRate` 看细节。
 */
export function isFullHit(hit: number, expectedCount: number): boolean {
  return expectedCount > 0 && hit >= expectedCount;
}

/** 把原始结果汇总。 */
export function summarize(results: readonly AbTaskResult[]): AbSummary {
  const n = results.length;
  if (n === 0) {
    return {
      n: 0,
      hitRateWith: 0,
      hitRateWithout: 0,
      delta: 0,
      fullWith: 0,
      fullWithout: 0,
      disclaimer: AB_DISCLAIMER,
    };
  }
  let sumExpected = 0;
  let sumWith = 0;
  let sumWithout = 0;
  let fullWith = 0;
  let fullWithout = 0;
  for (const r of results) {
    sumExpected += r.expectedCount;
    sumWith += r.hitWith;
    sumWithout += r.hitWithout;
    if (isFullHit(r.hitWith, r.expectedCount)) fullWith += 1;
    if (isFullHit(r.hitWithout, r.expectedCount)) fullWithout += 1;
  }
  const hitRateWith = sumExpected === 0 ? 0 : sumWith / sumExpected;
  const hitRateWithout = sumExpected === 0 ? 0 : sumWithout / sumExpected;
  return {
    n,
    hitRateWith: Math.round(hitRateWith * 1000) / 1000,
    hitRateWithout: Math.round(hitRateWithout * 1000) / 1000,
    delta: Math.round((hitRateWith - hitRateWithout) * 1000) / 1000,
    fullWith,
    fullWithout,
    disclaimer: AB_DISCLAIMER,
  };
}

/* ------------------------------------------------------------------ *
 * Prompt 构造
 * ------------------------------------------------------------------ */

/**
 * 构造两次调用的 prompt。
 *
 * **唯一的差别是 persona 段**——其他必须一字不差，否则差异不可归因。
 * （这跟 `bias_audit` 的镜像对是同一个原则：只换一个变量。）
 *
 * @param question 问题
 * @param persona  人格文本；传 `''` 或 undefined 表示不带
 */
export function buildPrompt(question: string, persona?: string): string {
  const body = question.trim();
  const p = (persona ?? '').trim();
  if (p.length === 0) return body;
  // 人格放前面，问题放后面——跟真实注入的顺序一致（system prompt 在前）
  return `${p}\n\n---\n\n${body}`;
}

/* ------------------------------------------------------------------ *
 * 报告
 * ------------------------------------------------------------------ */

/** 把结果渲染成文本。 */
export function formatAbReport(
  summary: AbSummary,
  results: readonly AbTaskResult[],
): string {
  const lines: string[] = [];
  lines.push(`A/B 对比：${summary.n} 条任务`);
  lines.push('');
  lines.push('| 任务 | 带人格命中 | 不带命中 | 期望数 |');
  lines.push('|---|---|---|---|');
  for (const r of results) {
    lines.push(`| ${r.taskId} | ${r.hitWith} | ${r.hitWithout} | ${r.expectedCount} |`);
  }
  lines.push('');
  lines.push(`关键词命中率：带人格 ${summary.hitRateWith}，不带 ${summary.hitRateWithout}`);
  const sign = summary.delta > 0 ? '+' : '';
  lines.push(`差异：${sign}${summary.delta}`);
  lines.push(`全命中任务数：带人格 ${summary.fullWith}，不带 ${summary.fullWithout}`);
  lines.push('');
  lines.push(`⚠️ ${summary.disclaimer}`);
  return lines.join('\n');
}
