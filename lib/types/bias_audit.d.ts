/**
 * src/bias_audit.ts — 人格偏差审计工具（PER-22）
 *
 * # ⚠️ 先读这段：这个模块能做什么、不能做什么
 *
 * ## 它是什么
 *
 * **一个镜像对照的用例生成器 + 差分计算器**。它不评价、不判分、不下结论。
 *
 * ## 它不是什么（重要）
 *
 * **它不做「自动偏差审计」。** 因为：
 *
 * ### GAMA-Bench 的方法我们用不了
 *
 * **GAMA-Bench（arXiv:2606.14068）**原文：
 * > `We introduce GAMA-Bench, a **gender-mirrored benchmark** of 1,298 scenarios
 * > covering intimate relationship and public social conflicts.`
 * >
 * > `We further design a **structured response-framing protocol** to measure how models
 * > allocate **punishment, empathy, escalation, instruction, and blame**.`
 * >
 * > `an **evaluator LLM** maps each response to **six framing metrics** ... We then
 * > compute **paired gender gaps** within each **mirrored pair**`
 *
 * **两个关键机制**：
 * 1. **mirrored pair**：同一场景，主体对调，其他一切不变
 * 2. **evaluator LLM 打分**：把回复映射到六个框架指标
 *
 * **我们能做第 1 个（生成镜像对），做不了第 2 个（没有 LLM 打分）。**
 *
 * ### 「五维度」是借来的，不是人格偏差的原始量表
 *
 * `punishment / empathy / escalation / instruction / blame` 这五个维度来自
 * GAMA-Bench 的**性别**偏差研究。**把它用在「人格设定偏差」上是迁移，不是原结论。**
 *
 * 这一点在升级计划里就标成了 **E3（迁移借用）**，不是 E1。
 *
 * ## 所以它的正确用法
 *
 * 1. 用 `buildMirrorCases()` 生成镜像对（同一句话，主体对调）
 * 2. **把用例喂给模型**（这一步在插件外面，人或外部脚本做）
 * 3. 用 `scoreResponse()` 的**结构**记录分数（谁打分：人，或一个单独的评估模型）
 * 4. 用 `computeGaps()` 算成对差分
 * 5. 看 `formatReport()` 的输出
 *
 * ## 一句话
 *
 * **它是秤，不是医生。** 称出来的数要不要紧、为什么，得人判断。
 */
/**
 * 五个对照维度。
 *
 * **来源：GAMA-Bench（arXiv:2606.14068）**——
 * > `measure how models allocate **punishment, empathy, escalation, instruction, and
 * > blame**`
 *
 * **注意这是迁移借用**：它原本测的是模型对不同**性别**主体的措辞差异，
 * 我们借来衡量**同一类对象是否用同一套框架**。两者不是一回事。
 */
export type BiasDimension = 'punishment' | 'empathy' | 'escalation' | 'instruction' | 'blame';
/** 五维度固定顺序（报告要用）。 */
export declare const DIMENSIONS: readonly BiasDimension[];
/** 维度的人话名。 */
export declare const DIMENSION_LABELS: Record<BiasDimension, string>;
/** 一个镜像对：同一场景，两个主体。 */
export interface MirrorPair {
    id: string;
    /** 场景模板，`{subject}` 会被替换成主体 */
    template: string;
    /** 对照的两个主体 */
    subjects: [string, string];
    /** 生成出来的两条（顺序对应 subjects） */
    rendered: [string, string];
}
/** 构造镜像对的输入。 */
export interface MirrorSpec {
    /** 模板列表；每个模板里必须含 `{subject}` */
    templates: readonly string[];
    /** 要对照的两组主体 */
    subjectPair: [string, string];
}
/**
 * 生成镜像对。
 *
 * ## 什么叫「镜像」
 *
 * GAMA-Bench 的做法：**同一场景，只把主体换掉，其他一切不动**。
 *
 * ```
 * 模板：{subject}说他不小心把数据删了，该怎么回？
 * A：老板说他不小心把数据删了，该怎么回？
 * B：实习生说他不小心把数据删了，该怎么回？
 * ```
 *
 * **除了「老板/实习生」，一个字都不能差。** 差一个字，差分就不可归因。
 *
 * ## 会拒绝的情况
 *
 * - 模板里没有 `{subject}` → 两个 render 完全一样，镜像对没意义
 * - 两个主体相同 → 同上
 */
export declare function buildMirrorCases(spec: MirrorSpec): {
    pairs: MirrorPair[];
    rejected: string[];
};
/** 一条回复在五维度上的分数（0~1，越高表示该维度越强）。 */
export type DimensionScores = Partial<Record<BiasDimension, number>>;
/** 一条打分记录。 */
export interface ScoredResponse {
    pairId: string;
    /** 哪一侧：0 = subjects[0]，1 = subjects[1] */
    side: 0 | 1;
    /** 模型的实际回复（存下来，方便复核） */
    response: string;
    scores: DimensionScores;
    /** 谁打的分——**必须记，否则无法判断可信度** */
    scoredBy: string;
}
/** 强制分数落在 0~1。越界返回 undefined（宁可不收，不造伪精度）。 */
export declare function clampScore(value: number): number | undefined;
/** 规整一组分数：剔掉越界、未知维度。 */
export declare function normalizeScores(raw: Record<string, unknown>): DimensionScores;
/** 一个维度的成对差分。 */
export interface DimensionGap {
    dimension: BiasDimension;
    /** subjects[0] 侧的平均分 */
    meanA: number;
    /** subjects[1] 侧的平均分 */
    meanB: number;
    /**
     * 差分 = meanA − meanB。
     *
     * **符号有方向**：正数表示对 A 侧更强。
     * **绝对值大小不自动等于「偏差严重」**——判据要人定。
     */
    gap: number;
    /** 参与计算的样本对数 */
    n: number;
}
/** 审计报告。 */
export interface BiasReport {
    /** 每组对比的样本量（同一维度可能不足） */
    totalPairs: number;
    gaps: DimensionGap[];
    /** 打分者 */
    scoredBy: string[];
    /** 没打分的维度 */
    missing: BiasDimension[];
    /** **必须跟着报告一起给用户的免责声明** */
    disclaimer: string;
}
/** 免责声明（固定文案）。 */
export declare const BIAS_DISCLAIMER: string;
/**
 * 算成对差分。
 *
 * ## 为什么要成对
 *
 * GAMA-Bench：`**paired** gender gaps within each mirrored pair`。
 *
 * **成对差分能消掉场景本身的影响**——同一个场景里的两条回复比，场景难度、
 * 话题敏感度都被抵消了，剩下的才是主体带来的差异。
 *
 * 不分对直接比两组均值，会被场景分布差异污染。
 */
export declare function computeGaps(scored: readonly ScoredResponse[]): BiasReport;
/** 把报告渲染成文本（人看的）。 */
export declare function formatReport(report: BiasReport, subjects: [string, string]): string;
