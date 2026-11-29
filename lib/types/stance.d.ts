export type StanceKind = 'goal' | 'prefer' | 'forbid';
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
    createdAt: number;
    updatedAt: number;
}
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
    }>): {
        seeded: number;
        skipped: boolean;
    };
    add(input: {
        kind: StanceKind;
        text: string;
        deny?: string[];
        origin?: string;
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
