/**
 * src/contrast.ts — LRN-10：对比证据（错例 + 时间相邻的对例）
 *
 * ## 为什么需要
 *
 * **Deep Personalization §3.3**：
 * 只拿错例提炼，规则会模糊——
 * ```
 * 只有错的：你纠正「6742→6751 判反了」
 *          → 规则「方向别判反」（模糊，没法判断下次）
 * 加上对的：你上次说「6410→6411 对」
 *          → 规则「同部位特写配特写；6742/6751 是跨景别」（有判据）
 * ```
 *
 * **ExpeL（arXiv:2308.10144）**：经验要含成功与失败。只有单模式学习时，
 * HotpotQA 和 ALFWorld 表现出**相反的量化差异（36%/31% 和 50%/55%）**。
 *
 * **PATH-Bench（arXiv:2608.01149）**：`strong transfer does not ensure retention`——
 * 记住不等于用得上，所以对比要取**时间相邻**的（邻近的才可比）。
 *
 * ## 我们能做什么 / 做不到什么
 *
 * **能做到**：算出两次注入的准则集合差异。
 * - `onlyInCurrent`（这次有、上次确认时没有）→ **嫌疑准则**：加了它才出错
 * - `onlyInConfirmed`（上次有、这次没有）→ 上次靠它做对，这次没注入
 * - `shared`（两次都有）→ 准则本身没问题，问题在**场景差异**
 *
 * **做不到**：拿不到「上次那轮助手具体怎么做的」——
 * 我们没有逐轮输出存档（`lastAssistantTexts` 只留最后一次）。
 * 所以给不出「上次的配对操作 vs 这次的」这种粒度。
 * **这一点要如实说，不能用「准则集合差异」冒充「做法对比」。**
 */

/** 一条对比证据。 */
export interface ContrastEvidence {
  /** 上次用户明确认可的那一轮。 */
  confirmedTurn: number;
  /** 那轮注入的准则。 */
  confirmedRuleIds: string[];
  /** 这次被纠正时注入的准则。 */
  currentRuleIds: string[];
  /** 这次有、上次没有 → 嫌疑准则。 */
  onlyInCurrent: string[];
  /** 上次有、这次没有。 */
  onlyInConfirmed: string[];
  /** 两次都有。 */
  shared: string[];
  /** 一句话解读，给 prompt 用。 */
  reading: string;
}

/**
 * 把「确认过的一轮」和「当前被纠正的一轮」配成对比。
 *
 * @param confirmedTurn 上次确认的轮次号
 * @param confirmedRuleIds 那轮注入的准则
 * @param currentTurn 当前轮次号
 * @param currentRuleIds 当前注入的准则
 */
export function buildContrast(
  confirmedTurn: number,
  confirmedRuleIds: readonly string[],
  currentTurn: number,
  currentRuleIds: readonly string[],
): ContrastEvidence {
  const confirmed = [...new Set(confirmedRuleIds)];
  const current = [...new Set(currentRuleIds)];
  const confirmedSet = new Set(confirmed);
  const currentSet = new Set(current);

  const onlyInCurrent = current.filter((id) => !confirmedSet.has(id));
  const onlyInConfirmed = confirmed.filter((id) => !currentSet.has(id));
  const shared = current.filter((id) => confirmedSet.has(id));

  // 解读顺序：先看「新增的」（最可能是元凶），再看「共有的」（说明是场景问题）
  let reading: string;
  if (onlyInCurrent.length > 0) {
    reading =
      `第 ${confirmedTurn} 轮用户明确认可时，注入的是 [${confirmed.join(', ')}]；` +
      `这一轮多出了 [${onlyInCurrent.join(', ')}]。` +
      '**这几条是嫌疑：加进来之后才出的错。**先想它们是不是被用错了场景。';
  } else if (onlyInConfirmed.length > 0) {
    reading =
      `第 ${confirmedTurn} 轮用户认可时有的 [${onlyInConfirmed.join(', ')}] 这一轮没注入。` +
      '上次靠它们做对，这次缺了——**先想是不是少了一条该用的**。';
  } else if (shared.length > 0) {
    reading =
      `第 ${confirmedTurn} 轮和这一轮注入的准则完全相同（[${shared.join(', ')}]）。` +
      '**所以问题不在准则本身，在场景判断**：同一条准则，那次用对了，这次用错了。' +
      '重点写清楚「什么场景下该这么用」，而不是改准则措辞。';
  } else {
    reading = '两次注入的准则集合都为空，没有可对比的。';
  }

  void currentTurn;
  return {
    confirmedTurn,
    confirmedRuleIds: confirmed,
    currentRuleIds: current,
    onlyInCurrent,
    onlyInConfirmed,
    shared,
    reading,
  };
}

/**
 * 兜底上限：跨了多少轮就放弃配对比（默认 500）。
 *
 * **注意判据不是这个数。** 真正的判据是「两次之间有没有发生过纠正」
 * （见 injectionLog.hasCorrectionBetween）——中间改过就说明场景变了，
 * 没改过则隔多久都还能参照。
 *
 * 这个数只是防止拿史前的对例硬配。E3：500 没有论文依据，
 * 是按「一个长会话的量级」估的。
 */
export const CONTRAST_MAX_TURN_GAP = 500;

/** 对比证据在 prompt 里的段落（纯函数，便于测）。 */
export function renderContrastBlock(evidence: ContrastEvidence): string[] {
  return [
    '【对比证据（LRN-10）】',
    evidence.reading,
    '注意：我们只拿得到「两次注入了哪些准则」，拿不到「当时具体怎么做的」。',
    '所以不要假装知道上次的细节——要写就写「准则 + 场景」的关系。',
    '',
  ];
}

