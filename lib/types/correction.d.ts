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
     * BUDGET-02：A/B 的「Wait」段，默认关闭。
     *
     * **正面** s1（arXiv:2501.19393）：`appending "Wait" multiple times … leads the model
     * to double-check`，AIME24 50%→57%——在模型想结束时追加 Wait 能让它复查。
     *
     * **反证** Mirage（arXiv:2506.04210, NeurIPS 2025）：`accuracy on GSM8K drops sharply
     * from 87.3% to 70.3% as thinking tokens increase from 1,100 to 15,980`——想太多
     * 会显著变差，且早期提升 `often illusory, stemming from increased response variance`。
     *
     * 两边都有硬数据，所以**不默认开**：只在 A/B 实验里按 50/50 分流，
     * 用我们自己的数据看有没有用（见 /usage/ab）。
     */
    waitPrompt?: boolean;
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
