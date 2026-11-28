/**
 * src/conflict.ts — 判断两条记忆到底是不是「真冲突」（M9-B / CONF-01~03）
 *
 * ## 这个模块要解决的问题
 *
 * 2026-11-28 实测：232 条记忆检出 **221 处「冲突」**，其中「反思:发布流程」占 **205 处（93%）**。
 * 逐条看，**没有一处是真冲突**——全是「同主题的两条不同规定」：
 *
 * ```
 * A: 防夹等安全装置异常时必须停用
 * B: 排查电动门故障应先保障安全，再按顺序判断
 * ```
 *
 * 两条都对，不互斥。让用户在这两条之间选一个保留，**问题的前提就是错的**。
 *
 * 用户的反馈原话：
 * > 「这些东西有很多是你学来的应该你自己判断，我又不懂，还有很多空的不知道为什么记进来了。」
 *
 * ## 依据（四条）
 *
 * **caura `contradiction_detector.py`**（项目，最直接）：
 * > `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to the
 * > SAME real-world entity** (exact name / known alias / role+name in context / unambiguously
 * > resolved pronoun). **false for two people sharing a...**`
 *
 * 我们的 `subject` 是**字符串分类**（`资料:审批规则`），不是实体。
 * 所以「同 subject」**根本不等于「说同一件事」**——这是 221 处假阳性的根源。
 *
 * **SKG-Eval（arXiv:2605.16650）**：
 * > `the contradiction engine evaluates inconsistencies through **progressively weaker regimes**:
 * > (i) explicit polarity contradictions, (ii) directional semantic contradictions,
 * > (iii) structural exclusivity conflicts, and (iv) residual semantic divergence`
 * >
 * > `**High-precision symbolic conflicts, such as explicit negation and antonymic reversal,
 * > are evaluated first.**`
 *
 * **「先高精度符号冲突，后语义分歧」**——这就是本模块的分级结构。
 *
 * **矛盾检测实证（Negation/Numeric/Antonym）**：
 * > `four different types of contradictions: negation, antonyms, numerical, and structural`
 * >
 * > `the best results are obtained with **negation contradiction (F1m = 98%)**,
 * > whereas **structural contradictions obtain the lowest results (F1m = 69%)**`
 *
 * **否定/数值/反义可靠，结构性（同主题）最不可靠。** 这正好解释我们为什么会错。
 *
 * **规则式冲突优先级（arXiv:2508.07742）**：
 * > `a rule-based approach to specifying a **priority relation between conflicting facts**`
 *
 * 支撑「按来源权威自动裁决」。
 *
 * ## 核心设计转变
 *
 * **从「默认是冲突」改成「默认不是冲突」**。
 *
 * 旧判据：同 subject + 相似度 ≥ 0.2 → 冲突（门槛太低，同主题任意两条都能凑）
 * 新判据：**只有命中互斥信号才是冲突**，其余一律不算
 */
/** 冲突的处置方式。 */
export type ConflictKind = 
/** 不算冲突（最常见） */
'not-conflict'
/** 引擎自己裁决，不问人 */
 | 'auto-resolve'
/** 才需要人拍板 */
 | 'ask-human';
/** 互斥信号的类型（命中才可能是真冲突）。 */
export type ConflictSignal = 'negation' | 'numeric' | 'direction' | 'similarity';
export interface ConflictVerdict {
    kind: ConflictKind;
    /** 判定理由（写进审计，可追溯） */
    reason: string;
    /** 命中的互斥信号（只有 ask-human 时才有） */
    signal?: ConflictSignal;
    /** auto-resolve 时保留哪一条 */
    keep?: 'left' | 'right';
}
export interface ConflictInput {
    subject: string;
    left: {
        content: string;
        source: string;
        validFrom: number;
    };
    right: {
        content: string;
        source: string;
        validFrom: number;
    };
    /** 内容相似度（0~1），由调用方算好传进来 */
    similarity: number;
}
/** 提取文本里的数值（数字 + 单位）。 */
export declare function extractNumbers(text: string): string[];
/** 相似度门槛：低于这个**完全不考虑**冲突（SKG-Eval：先精确后模糊）。 */
export declare const CONFLICT_MIN_SIMILARITY = 0.35;
/** 相似度门槛：高于这个才可能是「说同一件事」。 */
export declare const CONFLICT_CORE_SIMILARITY = 0.6;
/**
 * 极高相似度门槛：达到这个值本身就是一种「互斥信号」。
 *
 * 实测（2026-11-28，构造样本 + 真实数据）：
 *   同实体不同取值（真冲突）: 0.833 / 0.800 / 0.875
 *   同主题不同规定（假阳性）: 0.200
 *
 * **分离得很干净**。真实 534 对同主题里，≥0.7 只有 1 对，
 * 所以这个信号不会重新引入假阳性。
 *
 * 为什么需要它：有些真冲突**没有任何否定词/数值词/方向词**——
 * 比如「发布窗口：周三」vs「发布窗口：周五」，纯粹是同一实体的两个取值。
 */
export declare const CONFLICT_VERY_HIGH_SIMILARITY = 0.75;
/**
 * 判断两条记忆是不是真冲突。
 *
 * 判定顺序（**从高精度到低精度**，依据 SKG-Eval）：
 *
 * 1. **桶 / 反思 / 漫游 → 不参与**（连算都不算）
 * 2. **相似度太低 → 不是冲突**（< 0.35）
 * 3. **来源权威不同 → 自动裁决**（user > agent > imported），不问人
 * 4. **命中互斥信号 → 才问人**（否定 > 数值 > 方向）
 * 5. **其余 → 不是冲突**
 */
export declare function judgeConflict(input: ConflictInput): ConflictVerdict;
/** 给审计/日志用的信号中文名。 */
export declare function signalLabel(signal: ConflictSignal): string;
