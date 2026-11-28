/**
 * 边界维护检查（PER-18 的 boundary maintenance）。
 *
 * ## ⚠️ 先说清一件事：`lockedPhrases` **不是安全边界**
 *
 * **boundary/GUIDE.md**（项目）把保护分成两层：
 *
 * > `There are two layers here with deliberately different jobs — and **only one of them
 * > is a security boundary**.`
 * >
 * > `1. OS-enforced egress (the **actual boundary**)`
 * > `2. The basename denylist (an **intent nudge, not containment**)`
 * >
 * > `This is **not a containment mechanism** — it is **bypassable by construction**.`
 *
 * **翻译成我们的场景**：
 *
 * | 层 | 例子 | 是不是边界 |
 * |---|---|---|
 * | **代码强制** | `ctxt-00001` 的发版六步、`purge` 的确认流程 | ✅ **真边界** |
 * | **提示词约束** | `lockedPhrases` 里的「不可逆的事先问再做」 | ❌ **只是提醒（intent nudge）** |
 *
 * **所以本模块的输出永远带一句免责**：这些检查只能发现「声明不一致」，
 * **发现不了「模型不听」**。真正的保障在代码里。
 *
 * ## 那这个检查还有什么用
 *
 * **Wiley 论文**（Attribute-Based Policy Evaluation）：
 * > `most conflicts occur among the **implicit conflicting rules**, which tend to be
 * > **ignored and are not easy to be detected**`
 *
 * **隐式约束最容易被漏掉。** 人格里写了「不要吹捧用户」，但没写进「边界：」那一行，
 * 于是 `deriveLockedPhrases()` 派不出来，`lockedPhrases` 里没有它——
 * **这条约束就只存在于自然语言里，没有任何机制盯着它**。
 *
 * **本模块就是找这类「说了但没登记」的约束。**
 *
 * ## 依据：Galtea 的 Role Adherence
 *
 * > `Checks whether your chatbot stays within its defined role **across the entire
 * > conversation**`
 *
 * **跨对话**的检查要 PER-16 的 drift 才能做（需要实际运行）。本模块只做**静态**部分。
 *
 * ## 一条来自角色边界测试的原则
 *
 * > `**多次运行都保留人物身份**时才算通过`
 * > `**条件通过必须填写负责人和复测日期，不能删除困难案例来提高通过率**`
 *
 * **不能删除困难案例来提高通过率** —— 所以本模块**不提供「忽略某些边界」的开关**。
 * 漏了就报，不让人把它压下去。
 */

/** 一条边界检查结果。 */
export interface BoundaryFinding {
  /**
   * 类型：
   * - `implicit-not-registered`：文本里有否定约束，但没进 `lockedPhrases`
   * - `registered-not-in-text`：`lockedPhrases` 里有，但人格文本里已经找不到了（陈旧登记）
   * - `no-boundary-line`：人格里没有「边界：」这一行
   */
  kind: 'implicit-not-registered' | 'registered-not-in-text' | 'no-boundary-line';
  /** 涉及的句子或短语 */
  text: string;
  /** 人话说明 */
  message: string;
}

/** 边界检查报告。 */
export interface BoundaryReport {
  /** 登记在 `lockedPhrases` 里的 */
  registered: string[];
  /** 文本里看起来像约束的句子 */
  implicit: string[];
  /** 问题清单 */
  findings: BoundaryFinding[];
  /**
   * **必须跟着报告一起给用户的免责声明**。
   *
   * 不写这句，用户会以为「检查通过 = 安全」，而那正是 boundary/GUIDE 说的误判。
   */
  disclaimer: string;
}

/** 免责声明（固定文案，每份报告都带）。 */
export const BOUNDARY_DISCLAIMER =
  '这些只是「声明一致性」检查，不是安全保证。' +
  '提示词约束是意图提醒（intent nudge），可以被构造性绕过；' +
  '真正的边界在代码里（比如发版流程的强制步骤、删除数据的确认）——' +
  '不要因为检查通过就认为「锁住了」。';

/**
 * 从人格文本里找「看起来像约束」的句子。
 *
 * 判定：一句话里出现**否定性禁止词**，且不是「边界：」那行本身。
 *
 * 否定词表跟 `entity_extract` 的思路一致（`别` 要加边界，避免命中「别的」）：
 * `不要 / 禁止 / 不能 / 不得 / 严禁 / 不可 / 不做 / 不许`
 */
export function extractImplicitConstraints(value: string): string[] {
  // ⚠️ **只认硬禁止词**（2026-11-29 实测修的）。
  //
  // 第一版用了 `不要|禁止|不能|不得|严禁|不可|不做|不许|别` 全表，
  // 拿真实人格（250 字）跑出来 3 条全是误报：
  //
  //   「你问能不能时，能就说能、不能就说不能」  ← 语气要求
  //   「一两句就够，别把天聊成绩效汇报」        ← 说话风格
  //   「分不清就先按干活办，别把正事聊成闲话」  ← 行为准则
  //
  // **人格文本里的「别/不要/不能」大量是风格描述，不是边界。**
  // 全表匹配等于把风格当边界报，噪音大到没人会看报告。
  //
  // 收紧到**硬禁止**：`不做 / 不许 / 禁止 / 严禁 / 不得 / 不可`。
  //
  // **代价**：「不编造事实」「不替你臆测需求」这种 `不 + 动词` 的表述**匹配不到**。
  // 按「宁可漏，不可误」——而且这类表述本来就该写在「边界：」行里（已经登记了）。
  const PROHIBITION = /(?:不做|不许|禁止|严禁|不得|不可)/;
  const out: string[] = [];
  for (const rawLine of value.split(/[\n。；;]/)) {
    const line = rawLine.trim();
    if (line.length < 4) continue;
    // 「边界：」那一行是显式声明，不算隐式
    if (line.startsWith('边界：') || line.startsWith('边界:')) continue;
    if (!PROHIBITION.test(line)) continue;
    out.push(line);
  }
  return out;
}

/**
 * 跑边界维护检查。
 *
 * @param value 人格块的正文
 * @param lockedPhrases 当前登记的边界短语
 */
export function auditBoundaries(value: string, lockedPhrases: readonly string[]): BoundaryReport {
  const registered = lockedPhrases.filter((p) => p.trim().length > 0);
  const implicit = extractImplicitConstraints(value);
  const findings: BoundaryFinding[] = [];

  // 1. 有没有「边界：」这一行
  // 「边界：」出现在哪都算（真实人格里它是单独一行，但测试/手写可能是「我是X。边界：…」）
  const hasBoundaryLine = /边界[：:]/.test(value);
  if (!hasBoundaryLine) {
    findings.push({
      kind: 'no-boundary-line',
      text: '',
      message:
        '人格里没有「边界：」这一行。约束只能靠自然语言表达，' +
        '`deriveLockedPhrases()` 派不出任何锁定短语——也就是没有任何机制盯着它们。',
    });
  }

  // 2. 隐式约束有没有进 lockedPhrases
  //
  // **匹配方式是宽松的子串包含**：登记短语出现在句子里就算覆盖。
  // 为什么宽松：真正精确的语义匹配需要 LLM，我们零依赖。
  // 宽松的代价是**漏报**（登了一句近似的就算覆盖了）——按「宁可漏，不可误」。
  for (const sentence of implicit) {
    const covered = registered.some((p) => sentence.includes(p) || p.includes(sentence));
    if (!covered) {
      findings.push({
        kind: 'implicit-not-registered',
        text: sentence,
        message:
          `这句话在表达约束，但没进「边界：」声明：「${sentence.slice(0, 40)}」。` +
          '它只存在于自然语言里，没有机制盯着它。建议把它的要点写进边界行。',
      });
    }
  }

  // 3. 登记了但文本里找不到（陈旧登记）
  for (const phrase of registered) {
    if (!value.includes(phrase)) {
      findings.push({
        kind: 'registered-not-in-text',
        text: phrase,
        message:
          `「${phrase}」登记在 lockedPhrases 里，但人格正文里已经找不到它了。` +
          '可能是正文被改过、登记没跟上——这种不一致会让「锁住」变成空转。',
      });
    }
  }

  return { registered, implicit, findings, disclaimer: BOUNDARY_DISCLAIMER };
}

/** 把报告渲染成注入用的短文本（没有问题时返回空串）。 */
export function renderBoundaryReport(report: BoundaryReport, maxChars = 300): string {
  if (report.findings.length === 0) return '';
  const lines: string[] = ['【边界声明不一致】'];
  let used = lines[0]!.length;
  for (const f of report.findings.slice(0, 5)) {
    const line = '· ' + f.message;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}
