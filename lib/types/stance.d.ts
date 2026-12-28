export type StanceKind = 'goal' | 'prefer' | 'forbid';
/**
 * 结构化链接（UNIFY-02）：这条立场/人格是从哪来的。
 *
 * ## 为什么不能只靠 `origin` 字符串
 *
 * **sci-rag-kit ADR（项目）**：
 * > `A reference to a paper nobody ingested is **not a graph edge, it is a dangling
 * > pointer**, and **the corpus should not carry pointers it cannot resolve**.`
 *
 * **ai-memory（项目）**：
 * > `**validate_citation) rejects bare strings**; callers must use one of the typed
 * > schemes.`
 *
 * 现在的 `origin: '准则 ctxt-00003'` 是**裸字符串**——
 * 既查不出 ctxt-00003 还在不在，也聚不出「这条准则被多少立场引用过」。
 *
 * ## 跟 ai-memory-mcp 的做法对齐
 *
 * > `A **Persona** is a curator-generated Markdown profile of an entity, synthesised
 * > from a cluster of MemoryKind::Reflection rows`
 * >
 * > `The substrate writes one `derived_from` `memory_link` edge per source reflection
 * > so the KG walker can follow the **Persona → Reflection → Observation chain
 * > end-to-end**.`
 *
 * 我们也想能走这条链：立场 → 准则 → 用户原话。
 */
export interface StanceLink {
    /**
     * 指向什么东西：
     * - `rule`：工作准则（`ctxt-*` / `LRN-*` 这类 id）
     * - `fact`：一条记忆（`mem-*`）
     * - `source`：资料库里的资料（`src-*`）
     * - `persona`：人格块里的条目
     */
    kind: 'rule' | 'fact' | 'source' | 'persona';
    /** 目标 id（如 `ctxt-00003` / `mem-7-249d46` / `src-35`） */
    id: string;
    /** 可选备注（人看的，不参与校验） */
    note?: string;
}
/** 校验结果：能解析的 / 悬空的。 */
export interface LinkCheck {
    valid: StanceLink[];
    /** 解析不到的——**不该留着**，sci-rag-kit 明确说「语料库不该带解析不了的指针」 */
    dangling: StanceLink[];
}
export interface StanceItem {
    id: string;
    kind: StanceKind;
    text: string;
    /**
     * 只对 forbid 有意义：候选/记忆里出现这些词就算违反。
     * 必须谨慎填——过宽的词会误杀正常内容。
     */
    deny?: string[];
    active: boolean;
    /** 从哪来的：用户原话 / 已有准则 id / 人工 */
    origin: string;
    /**
     * 结构化链接（UNIFY-02）。**`origin` 保留是因为它是人读的**，
     * 但机器要能校验就得靠这个。
     *
     * 为空表示「来源不明」——不是错误，但没法追溯。
     */
    links?: StanceLink[];
    /** S8 工具护栏：旧规则缺省按 audit（只记录不阻断）；不设 remind */
    enforcement?: 'audit' | 'ask' | 'deny';
    /** S8 结构化匹配：tools 精确（工具名），args 有界小写字面子串（无 regex） */
    match?: {
        tools?: string[];
        args?: string[];
    };
    /** 规则来源：用户显式 / 自动候选 / 种子 */
    enforcementSource?: 'user' | 'auto' | 'seed';
    /** 自动候选的证据引用（哈希/编号，不含原文） */
    evidenceRefs?: string[];
    validTo?: number;
    createdAt: number;
    updatedAt: number;
}
/**
 * 校验一组链接：哪些能解析、哪些悬空（UNIFY-02）。
 *
 * **sci-rag-kit ADR（项目）**：
 * > `the corpus should not carry pointers it cannot resolve`
 *
 * **Provenance-Carrying Retrieval（Zenodo）**：
 * > `**Provenance must be a gate, never a score**`
 * >
 * > `**Provenance is an admission predicate, not a weighted input to a ranking
 * > function.**`
 *
 * 所以这里**只是准入门槛**：能解析的留下，解析不了的挑出来让调用方处理。
 * 不做「按溯源质量打分」——那是把 gate 当 score，明确被点名反对。
 *
 * @param links 要校验的链接
 * @param exists 解析器：告诉你「这个 kind 的这个 id 还在不在」
 */
export declare function validateLinks(links: readonly StanceLink[], exists: (kind: StanceLink['kind'], id: string) => boolean): LinkCheck;
/** 把链接数组规范化：去空、去重、限制条数。 */
export declare function normalizeLinks(input: unknown): StanceLink[] | undefined;
export declare class StanceStore {
    readonly filePath: string;
    private readonly clock;
    private data;
    constructor(options: {
        filePath: string;
        now?: () => number;
    });
    private load;
    private persist;
    /**
     * 种种子（PER-19）——**只种没种过的**。
     *
     * ## 修的是什么 bug
     *
     * `index.ts` 原来的逻辑：`if (stance.list().length === 0) { 种五条 }`。
     * 用户把立场全删光后重启 → `length === 0` → **又长回来**。
     *
     * 这不是我们独有的问题——腾讯云上就有人问同一个：
     * > `当他删除测试数据（由 Seed 方法引入）时，下次他登录到应用程序时，它仍然存在`
     * > `种子方法将始终运行，所以是的——您的数据将被重新创建`
     *
     * ## 幂等性
     *
     * **Wheels `seedOnce()`**：`Data that should exist gets declared once, idempotently`
     *
     * 本方法跑多少次结果都一样：已经种过的（在 `seededTexts` 里）跳过，
     * 用户手动改过文本也算「种过」——种子不会再覆盖用户的修改。
     *
     * @returns 这次种了几条；`skipped` 表示全部跳过（都种过）
     */
    seedIfNeeded(seed: ReadonlyArray<{
        kind: StanceKind;
        text: string;
        deny?: string[];
        origin?: string;
        enforcement?: 'audit' | 'ask' | 'deny';
        match?: {
            tools?: string[];
            args?: string[];
        };
        enforcementSource?: 'user' | 'auto' | 'seed';
        evidenceRefs?: string[];
        validTo?: number;
    }>): {
        seeded: number;
        skipped: boolean;
    };
    add(input: {
        kind: StanceKind;
        text: string;
        deny?: string[];
        origin?: string;
        /** UNIFY-02：结构化来源（origin 是人读的，这个是机器校验的） */
        links?: StanceLink[];
        enforcement?: 'audit' | 'ask' | 'deny';
        match?: {
            tools?: string[];
            args?: string[];
        };
        enforcementSource?: 'user' | 'auto' | 'seed';
        evidenceRefs?: string[];
        validTo?: number;
    }): StanceItem;
    remove(id: string): boolean;
    /**
     * 部分更新一条立场（PER-20）。**PATCH 语义**。
     *
     * ## 为什么需要这个（修的是什么）
     *
     * 现在只能「删了重加」，后果：
     * - **id 变了**（`st-3` → `st-9`），任何引用它的地方全断
     * - **`origin` 丢了**（「用户原话 2026-11-19」变成默认值）——溯源没了
     * - **`createdAt` 被重置**，打乱 `render(320)` 的截断顺序（它按添加顺序）
     *
     * ## PATCH 语义的依据
     *
     * **FieldMask / OpenAPI**：
     * > `The HTTP kind of an update operation which uses a field mask must be set to
     * > **PATCH instead of PUT** in order to satisfy HTTP semantics (**PUT must only be
     * > used for full updates**)`
     *
     * **CMIS-129**：
     * > `we'll be using **PATCH instead of PUT for partial updates**`
     * > `This does a **partial replacement** ... **except properties can be omitted**`
     *
     * ## 关键：区分「没传」和「显式清空」
     *
     * | 调用 | 结果 |
     * |---|---|
     * | `update(id, {})` | 什么都不改 |
     * | `update(id, { deny: [] })` | **清空 deny** |
     * | `update(id, { deny: ['x'] })` | 改成 `['x']` |
     * | `update(id, { active: false })` | 停用（**不删**） |
     *
     * 用 `in` 判断属性存在——`{ deny: [] }` 和 `{}` 在运行时能分开。
     *
     * @returns 更新后的副本；找不到 id 或校验不过返回 `undefined`（不抛错）
     */
    update(id: string, patch: {
        text?: string;
        kind?: StanceKind;
        deny?: string[];
        origin?: string;
        active?: boolean;
        /** UNIFY-02：传空数组 = 清空；不传 = 不改 */
        links?: StanceLink[];
        enforcement?: 'audit' | 'ask' | 'deny';
        match?: {
            tools?: string[];
            args?: string[];
        };
        enforcementSource?: 'user' | 'auto' | 'seed';
        evidenceRefs?: string[];
        validTo?: number;
    }): StanceItem | undefined;
    list(activeOnly?: boolean): StanceItem[];
    /**
     * 违反判据检查：候选/记忆文本命中任一 active forbid 的 deny 词即算违反。
     *
     * 只做**明确词命中**，不做语义推断——宁可漏判也不误杀正常内容。
     */
    violates(text: string): {
        violates: boolean;
        rule?: StanceItem;
        word?: string;
    };
    /**
     * 渲染成注入段：目标在前、判据在后。限额 chars，超了按顺序截。
     *
     * 不打分、不排序、不给"倾向"——顺序就是添加顺序，人能预测。
     */
    render(maxChars?: number): string;
}
