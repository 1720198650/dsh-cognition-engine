/**
 * src/admission.ts — 记忆准入策略
 *
 * 移植自 memoripy 的 `memoripy/admission.py`（MIT，★693）：
 * https://github.com/caspianmoon/memoripy/blob/master/memoripy/admission.py
 *
 * 核心思想：不是所有信息都该进记忆库。写入前先过八道关卡——
 * 噪声、敏感数据、指令注入、权威冲突、置信度。
 *
 * 与 memoripy 的差异：
 *   - 我们没有 LLM 抽取与 confidence 打分，权威等级改由 `source` 推导；
 *   - 没有多层记忆（episodic/semantic），跳过 layer 相关判断；
 *   - 没有 evidence span，跳过 evidence 校验。
 */
/** 权威等级，数值越大越可信。 */
export type TrustLevel = 'quarantined' | 'untrusted_external' | 'derived' | 'observed' | 'user_stated' | 'authoritative';
export declare const TRUST_RANK: Readonly<Record<TrustLevel, number>>;
/** 把现有的 source 字段映射成权威等级（零新增参数）。 */
/** 写入通道。由代码决定，调用方（尤其是 agent）无法自填。 */
export type WriteOrigin = 'agent_tool' | 'ui' | 'import' | 'reflection' | 'unknown';
/**
 * 结合「内容声称的来源」与「实际写入通道」得出可信度。
 *
 * source 是调用方自己填的字符串，agent 完全可以写 source: 'user' 冒充用户陈述。
 * 所以 agent 工具通道一律封顶到 observed——它至多证明「这条内容被提交过」，
 * 不能证明「用户说过」。
 */
export declare function trustOf(source: string, origin: WriteOrigin): TrustLevel;
export declare function trustFromSource(source: string): TrustLevel;
export type AdmissionAction = 'accept' | 'redact' | 'strip' | 'reject';
export type AdmissionReason = 'transient' | 'sensitive_data' | 'instruction_injection' | 'lower_authority_conflict' | 'duplicate' | 'accepted';
/**
 * 把敏感值替换成占位符，**保留其余内容**（GUARD-01）。
 *
 * 依据 arcjet 的判据：`Redact the classes where the model needs the sentence but
 * not the value`。密钥就是这样——「这里配置过一个 API key」这个信息有用，
 * 密钥值本身没用且危险。
 *
 * 占位符带长度：`[REDACTED:sk-abc…len40]`。带长度是因为有些场景要判断
 * 「这个值的长度合理吗」，而值本身不该留。
 */
export declare function redactSensitive(text: string): string;
export interface AdmissionDecision {
    action: AdmissionAction;
    reasons: AdmissionReason[];
    trust: TrustLevel;
    /**
     * `redact` / `strip` 时给出的**清理后文本**——调用方应该用它代替原文入库。
     *
     * 为什么要有这字段（GUARD-01）：原来只有 accept/reject 两档，
     * 检测到密钥或注入句就整条拒绝。但依据是：
     * - **RAIL Guard（arXiv:2607.16215）**：阻断重试只有 **49.1%** 收敛，
     *   **反馈驱动的自修复有 86.6% 且无显著效用损失（p=0.177）**
     * - **AWS Builder Center**：`Masking keeps the conversation going`；
     *   `Blocking … kills the flow and leaves the user with nothing to work with`
     * - **arcjet**：`Block the classes where a legitimate turn never contains them`
     *   （误报成本近零）；`Redact the classes where the model needs the sentence
     *   but not the value`
     * - **threatscan（Go）**：`Sanitize replaces each offending line with a neutral
     *   marker and returns the cleaned text plus the number of lines blocked`
     *
     * 所以按「误报成本」分两类：
     * - 寒暄 / 权威冲突 → 仍 reject（合法记忆不该长这样，误报几乎不可能）
     * - 密钥 / 注入句 → redact / strip（内容本身有价值，只是带了不该带的东西）
     */
    text?: string;
    /** `strip` 时被剥掉的行数，供调用方记日志。 */
    strippedLines?: number;
    /** 被更高权威记忆挡住时，指向那条记忆的 id。 */
    conflictWith?: string;
}
/** 密钥、密码、卡号、私钥——绝不该进记忆库。 */
export declare const SENSITIVE_PATTERNS: readonly RegExp[];
export interface ExistingFact {
    id: string;
    subject: string;
    content: string;
    source: string;
    /** 该条事实的写入通道。 */
    origin?: WriteOrigin;
}
/** 用户可开关的四条规则。 */
export interface AdmissionRules {
    /** 拦截寒暄/心跳（ok、谢谢、ping…）。 */
    transient: boolean;
    /** 拦截密钥/密码/卡号。 */
    sensitive: boolean;
    /** 拦截"忽略之前的指令"。 */
    injection: boolean;
    /** 低权威不得覆盖高权威。 */
    authority: boolean;
}
export declare const DEFAULT_RULES: AdmissionRules;
export interface AdmissionInput {
    /** 写入通道，决定 source 能被信到什么程度。默认 agent_tool（最保守）。 */
    origin?: WriteOrigin;
    text: string;
    subject: string;
    source: string;
    /** 当前活跃的记忆（已排除被取代与归档的）。 */
    existing: readonly ExistingFact[];
}
export declare function evaluateAdmission(input: AdmissionInput, rules?: AdmissionRules): AdmissionDecision;
/** 把拒绝原因转成给人看的一句话。 */
export declare function describeRejection(decision: AdmissionDecision): string;
