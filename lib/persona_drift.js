/**
 * src/persona_drift.ts — 人格快照与偏移检测（PER-16）
 *
 * ## 为什么需要这个
 *
 * PER-18 把 `lockedPhrases` 改成**默认不锁**了。解锁之后，唯一能兜住「改坏了」的
 * 就是这个：**先拍快照，改了能比、能退**。
 *
 * ## drift 分两类（这是本模块的核心结构）
 *
 * **System Prompts as Runtime Priors**（Zenodo）—— 原文：
 * > `**Global Drift** - deviation from the rules ...`
 * >
 * > `**Local Drift** - deviation within a task as the model reinterprets intermediate
 * > outputs, accumulates noise, or compounds small errors across steps.`
 * >
 * > `**System prompts eliminate global drift** by reinitializing the interpretive state
 * > at the start of inference.`
 * >
 * > `**They do not eliminate local drift**, because local drift arises within the
 * > activation regime during multi-step reasoning.`
 *
 * | 类型 | 是什么 | 我们能做吗 |
 * |---|---|---|
 * | **global** | 偏离规则（人格/立场/边界被改动） | ✅ **能**——跟快照比对 |
 * | **local** | 任务内累积噪音、复合小误差 | ❌ **不能**——需要任务的中间输出，宿主不给 |
 *
 * **所以本模块只实现 global，local 只留接口并说明为什么做不了。**
 * 假装能做 local 是自欺。
 *
 * ## 一致性检查为什么要「链式」
 *
 * **PICON**（arXiv:2603.25620）：
 * > `**Single-turn or pairwise checks miss contradictions that only appear when three or
 * > more statements are considered together**` —— PICon's chained questioning is designed
 * > to find exactly these.
 *
 * 所以 `checkChains()` **不是两两比**，而是：
 * 1. 边界声明 vs 正文（两方）
 * 2. **边界之间互相冲突**（N 方，用 `judgeConflict` 全组合）
 *
 * ## 三角校验的思路（借 BRIDGE）
 *
 * **BRIDGE**（PMLR v306）：
 * > `latent state drift: what an agent says, what it internally represents, and what it
 * > stores in memory **can diverge silently across turns**`
 *
 * 三者：**说的（正文）/ 内部表示（lockedPhrases）/ 存储（快照）**。
 * 本模块的三项检查正好对应这三者的两两一致性。
 */
/** 从块里抽出要存快照的部分。 */
export function toSnapshotBlock(block) {
    return {
        value: block.value,
        limit: block.limit,
        lockedPhrases: [...(block.lockedPhrases ?? [])],
    };
}
/** local drift 做不了的原因（固定文案，每份报告都带）。 */
export const LOCAL_DRIFT_UNAVAILABLE = '任务内的局部偏移（local drift）检测不了：' +
    'Runtime Priors 说它「arises within the activation regime during multi-step reasoning」，' +
    '也就是需要看到任务的中间输出——宿主不给我们这个数据。' +
    'system prompt 能消除 global drift，但消除不了它。' +
    '要真做这件事得上「锚点/判定链」，那是另一个工程。';
/**
 * 比对两个块，算偏移。
 */
export function diffBlock(label, before, after) {
    const valueChanged = before.value !== after.value;
    const beforeSet = new Set(before.lockedPhrases);
    const afterSet = new Set(after.lockedPhrases);
    const lockedAdded = after.lockedPhrases.filter((p) => !beforeSet.has(p));
    const lockedRemoved = before.lockedPhrases.filter((p) => !afterSet.has(p));
    const parts = [];
    if (valueChanged) {
        parts.push(`正文改了（${before.value.length} → ${after.value.length} 字）`);
    }
    if (lockedAdded.length > 0)
        parts.push(`新增边界 ${lockedAdded.length} 条`);
    if (lockedRemoved.length > 0)
        parts.push(`**删掉边界 ${lockedRemoved.length} 条**`);
    if (parts.length === 0)
        parts.push('没变');
    return {
        label,
        valueChanged,
        lockedAdded,
        lockedRemoved,
        summary: `${label}：${parts.join('；')}`,
    };
}
/** 生成总体结论。 */
export function summarizeDrift(report) {
    if (!report.global.hasBaseline) {
        return '没有基准快照——先 `snapshot()` 拍一个，以后才能比。';
    }
    if (!report.global.docChanged && report.chains.length === 0) {
        return '跟基准一致，没有偏移。';
    }
    const bits = [];
    const removed = report.global.blocks.reduce((n, b) => n + b.lockedRemoved.length, 0);
    if (removed > 0)
        bits.push(`**删掉了 ${removed} 条边界短语**`);
    if (report.global.docChanged)
        bits.push('文档有改动');
    if (report.chains.length > 0)
        bits.push(`${report.chains.length} 处链式不一致`);
    return bits.join('；') + '。';
}
/** 从文档取两块的当前值（给调用方用）。 */
export function currentBlocks(doc) {
    return {
        persona: toSnapshotBlock(doc.blocks.persona),
        human: toSnapshotBlock(doc.blocks.human),
    };
}
