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
/**
 * 识别纠正信号。
 *
 * 门槛刻意压低（一句话里出现"不对/错了/我说的是"就算），因为：
 * 漏判的代价 = 我继续错；误判的代价 = 多生成一条候选，你点一下丢弃。
 * 但**证据门槛不在这里**——这里只负责发现，改不改由 autorevise 的门槛决定。
 */
export declare function detectCorrection(text: string): CorrectionSignal;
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
export type CorrectionCategory = 'replacement' | 'criterion' | 'intent' | 'not-correction' | 'unclear';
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
 * 给一条纠正分类。
 *
 * 判据是**规则**，不调模型（零依赖 + 可复现）。分不清就老实返回 unclear，
 * 不硬塞进某一类——DiscoBench 说硬猜比问还差。
 */
export declare function classifyCorrection(text: string): CorrectionClassification;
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
export declare function shouldAskForClarification(classification: CorrectionClassification, costs?: {
    falseAlarm: number;
    falseNegative: number;
}): {
    ask: boolean;
    reason: string;
    question: string;
};
/** 类别中文名（给人和 prompt 看）。 */
export declare function categoryLabel(category: CorrectionCategory): string;
/**
 * 反思提示词：只问两件事——我原来错在哪、以后该按什么做。
 *
 * 不给模型"要不要改"的决定权（那是门槛的事），也不让它自己找新证据
 * （那是联网环节的事），只让它把用户这句话翻译成一条可执行的诊断。
 */
export declare function buildCorrectionPrompt(input: {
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
    causedByRules?: Array<{
        id: string;
        content: string;
    }>;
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
}): string;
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
export declare function parseCorrectionResult(raw: string): CorrectionResult;
