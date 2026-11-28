/**
 * src/entity.ts — 实体层（UNIFY-01 / D1）
 *
 * ## 这个模块在架构里的位置
 *
 * ```
 * ① 观察（Observation）  只追加不改   cognition-verbatim.jsonl（MEM-19）
 *    ↓ 抽出提到哪些实体
 * ② 实体（Entity）       可合并留痕   ← **本模块**
 *    ↓ 断言
 * ③ 命题（Proposition）  可取代       TemporalFact
 * ```
 *
 * ## 为什么需要实体层（真问题，不是加字段）
 *
 * 现在 `TemporalFact.subject` 是**字符串分类**（`资料:审批规则`），不是实体。
 * M9-B 实测后果：232 条记忆检出 **221 处「冲突」，没有一处是真的**——
 * 因为「同 subject」只说明「同分类」，不说明「说同一件事」。
 *
 * **caura `contradiction_detector.py`**：
 * > `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to
 * > the SAME real-world entity** ... false for two people sharing a...`
 *
 * 有了实体，`same_subject` 能升级成 `same_entity`。
 *
 * ## 核心原则：宁可不合并
 *
 * **Hindsight（项目）**：
 * > `A mention has to clear a **real bar** across these signals to merge into an existing
 * > record. When it doesn't, Hindsight **creates a new entity rather than guessing**,
 * > because **a duplicate is recoverable and a bad merge is not**.`
 *
 * **重复的代价是「多一个实体」，错误合并的代价是「两条不同的事被当成一件」。**
 * 所以本模块的 `resolve()` 默认**新建**，只有名字归一化后**完全相同**才自动合并。
 *
 * ## 名字归一化：能做什么、不能做什么
 *
 * **能做**（都有依据）：
 * - **NFKC**（Unicode 标准库内置）：全角字母数字 → 半角，兼容字符 → 组合字符
 *   依据 lore-weave：`NFKC subsumes NFC`
 * - **casefold 的近似**：JS 没有 `String.prototype.casefold`，用 `toLowerCase()`
 *   依据 Unicode TR31：`same case-folded form shall be treated as equivalent`
 * - **空白折叠**：连续空白压成一个，首尾去掉
 *
 * **不能做**（零依赖的硬约束）：
 * - **完整的 Unicode casefold**：`toLowerCase()` 只覆盖大部分场景，
 *   像 `ß → ss`、`İ → i̇` 这种它做不到。**接受这个损失**，因为中文场景几乎用不到。
 * - **繁简转换**：lore-weave 用词表做 `CJK traditional->simplified`，
 *   我们**零依赖做不到**（那是几千字的映射表）。**接受这个损失**——
 *   实测语料里繁简混用极少。
 *
 * **不做过度归一化**（这条比能做什么更重要）：
 * - 不删标点：「创业变」和「创业变。」是同一个，但「创业变」和「创业变电站」
 *   **不是**——删字会制造错误合并。
 * - 不统一「变/变电站」这类简称：那是**别名**该干的事（显式登记），不是归一化偷偷干的事。
 */
/**
 * 实体类型。
 *
 * `cap` / `task` / `exp` / `env` 来自 **MAGE-04 的四子图分法**
 * （`docs/evidence-mage.md`）。其余是本项目补充的。
 *
 * **为什么不细分**：实体的「类型」目前只用于**阻止错误合并**
 * （类型不同不合并），不参与检索排序。细分没收益，反而增加分类负担。
 */
export type EntityKind = 'cap' | 'task' | 'exp' | 'env' | 'person' | 'place' | 'thing' | 'unknown';
/** 一个实体。 */
export interface Entity {
    /** `ent-<hash 前 12 位>`，由规范化后的名字算出 */
    id: string;
    /** 规范名（人看的，保留原始写法） */
    canonical: string;
    /**
     * 别名（同一实体的不同说法）。
     *
     * **不包含 canonical 本身**——依据 lore-weave ADR：
     * `writes entity_alias_map rows for each alias **EXCEPT the entity's own
     * canonical_name** (that's already implicit via the entity's id)`
     */
    aliases: string[];
    /** 类型 */
    kind: EntityKind;
    /** 第一次出现的时间（yantrikdb 的 `first_seen`） */
    firstSeenAt: number;
    /** 最后一次确认的时间（yantrikdb 的 `last_confirmed`） */
    lastConfirmedAt: number;
    /** 出现次数（yantrikdb 的 `occurrence_count`） */
    occurrenceCount: number;
    /**
     * 支持这个实体的观察 id（`vrb-xxx`）。
     *
     * **只存 id 不存内容**——原文在 `verbatim` 里，这里只做指针。
     */
    observationIds: string[];
    /**
     * 合并历史。
     *
     * **合并必须留痕**：依据 IETF Agent Audit Trail
     * （`agent keys not be authorised to tombstone their own records`），
     * 合并不能静默——要能查「谁跟谁合并了、为什么」。
     */
    mergeHistory: Array<{
        from: string;
        to: string;
        at: number;
        reason: string;
    }>;
}
/** 存储文档。 */
export interface EntityDoc {
    schema: 'cognition.entities';
    version: 1;
    entities: Entity[];
    updatedAt: number;
}
export interface EntityStoreOptions {
    filePath: string;
    now?: () => number;
    /** 上限，默认 2000。超出按「最久没确认」淘汰。 */
    maxEntities?: number;
}
/** 默认上限。 */
export declare const ENTITY_MAX = 2000;
/**
 * 把名字规范化，用于**去重比较**（不是用来显示）。
 *
 * 步骤（顺序有讲究）：
 * 1. **NFKC**：全角 → 半角，兼容字符归一
 * 2. **小写**：`toLowerCase()`（近似 casefold，JS 没有完整的）
 * 3. **空白折叠**：连续空白压成一个空格，首尾去掉
 * 4. **去掉包裹空白和常见分隔符**：`（）()【】[]` 这类在中文里常跟名字混写
 *
 * **不删内容字符**——删了会制造错误合并（「创业变」vs「创业变电站」）。
 */
export declare function normalizeEntityName(name: string): string;
/** 由规范化名字算实体 id。 */
export declare function entityIdOf(name: string): string;
export declare class EntityStore {
    #private;
    readonly filePath: string;
    constructor(options: EntityStoreOptions);
    /** 按 id 取。 */
    get(id: string): Entity | undefined;
    /**
     * 按名字或别名找（**用规范化后的比较**）。
     *
     * 返回 `undefined` 表示没有——**不猜**。
     */
    findByName(name: string): Entity | undefined;
    /** 全部实体（副本）。 */
    list(): Entity[];
    /** 统计。 */
    stats(): {
        total: number;
        byKind: Record<string, number>;
        withObservations: number;
        merged: number;
    };
    /**
     * **解析**一个名字到实体（UNIFY-01 D2 的核心，这里先给最小版）。
     *
     * 行为：
     * 1. 归一化后能精确命中已有实体 → **确认它**（更新 lastConfirmed / count），返回 `{ entity, created: false }`
     * 2. 命中某实体的别名 → 同上
     * 3. **否则新建**（依据 Hindsight：`creates a new entity rather than guessing`）
     *
     * **不做的**：模糊匹配、相似度合并。那是 D2 的事，而且
     * **默认不自动合并**——候选合并要留给人确认。
     */
    resolve(input: {
        name: string;
        kind?: EntityKind;
        observationId?: string;
    }): {
        entity: Entity;
        created: boolean;
    };
    /** 加别名。别名**不能等于** canonical（依据 lore-weave ADR）。 */
    addAlias(id: string, alias: string): boolean;
    /**
     * 合并两个实体（`from` 并入 `to`）。
     *
     * **必须给理由**——依据 IETF Agent Audit Trail：
     * `agent keys not be authorised to tombstone their own records`，
     * 合并不能静默。
     *
     * `from` 的 canonical 会变成 `to` 的别名，`from` 的观察和合并史都并过去。
     */
    merge(fromId: string, toId: string, reason: string): boolean;
    /** 清空（测试用）。 */
    clear(): void;
}
