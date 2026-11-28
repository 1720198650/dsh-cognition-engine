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
export declare const BOUNDARY_DISCLAIMER: string;
/**
 * 从人格文本里找「看起来像约束」的句子。
 *
 * 判定：一句话里出现**否定性禁止词**，且不是「边界：」那行本身。
 *
 * 否定词表跟 `entity_extract` 的思路一致（`别` 要加边界，避免命中「别的」）：
 * `不要 / 禁止 / 不能 / 不得 / 严禁 / 不可 / 不做 / 不许`
 */
export declare function extractImplicitConstraints(value: string): string[];
/**
 * 跑边界维护检查。
 *
 * @param value 人格块的正文
 * @param lockedPhrases 当前登记的边界短语
 */
export declare function auditBoundaries(value: string, lockedPhrases: readonly string[]): BoundaryReport;
/** 把报告渲染成注入用的短文本（没有问题时返回空串）。 */
export declare function renderBoundaryReport(report: BoundaryReport, maxChars?: number): string;
