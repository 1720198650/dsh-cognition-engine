/**
 * src/memory_governance.ts — 记忆仓库治理（2026-12-17）。
 *
 * 起因（真实数据只读审计，见 scripts/memory-governance.mjs）：
 *   - 活跃记忆 273 条，agent 写的 136、imported 98、user 38；「反思:发布流程」一个主题就 32 条。
 *   - conflict.ts 早就把 `反思:` 排除在冲突判定之外（思考记录不是当前真值），
 *     但 buildCoreDigest 每轮仍拿它们参与排序——它们是「踩坑记录」，该能被检索，
 *     但不该天天占着每轮都注入的跨会话语义摘要的位置。
 *   - 同一主题越攒越多（backlog MEM-02），新反思进来没有上限。
 *
 * 这里做三件事（全部可逆，不删数据）：
 *   1) `isReflectionContextFact`：识别反思上下文条目（subject 以「反思:」开头，或 tag 带 reflection）。
 *      注意：**不能只看 origin === 'reflection'**——47 条「语用模式:*」（pragmatic-pattern）
 *      也带 origin=reflection，但它们是「什么场合→该怎么改」的人格层教训（importance 0.8），
 *      本来就该参与注入；这里只排除「错在/错因」这类反思上下文（实测 52 条活跃）。
 *   2) `buildCoreDigest`（views.ts）不再把反思上下文排进跨会话摘要（strict 召回仍可命中）。
 *   3) `planReflectionArchive`：每个 `反思:<主题>` 只留最近 `REFLECTION_KEEP_PER_SUBJECT` 条活跃，
 *      超出的最旧那些标 `archived=true`（=退出 strict 召回，历史可查，setArchived(false) 可恢复）。
 *      routes.ts 的 REF-07 写入后调用它，新增一条就自动归档最旧的一条。
 *
 * 上限 8 是工程默认（E3 判断，没有论文验证过 8 优于 6 或 10）：
 * 目的是防「越用越差」的无界堆积（Always-On 综述：持续合并会跌破无记忆基线——仅方向支撑），
 * 不是宣称 8 是科学最优。改上限只需改这一个常量。
 */
import type { TemporalFact } from './memory.ts';
/** 反思上下文条目的主题前缀（REF-07：subject = '反思:' + 主题名）。 */
export declare const REFLECTION_SUBJECT_PREFIX = "\u53CD\u601D:";
/** 每个「反思:<主题>」最多保留多少条活跃条目。工程默认，未做实验比较。 */
export declare const REFLECTION_KEEP_PER_SUBJECT = 8;
type ReflectionLike = Pick<TemporalFact, 'subject' | 'origin'> & {
    tags?: readonly string[];
};
/**
 * 是不是反思上下文条目：「错在/错因」这类思考记录。
 *
 * 判据是 subject 以「反思:」开头或 tag 带 reflection。
 * **故意不看 origin**：origin=reflection 同时被「语用模式:*」（pragmatic-pattern）使用，
 * 那是人格层教训（importance 0.8），不该跟着反思上下文一起被挡在摘要之外。
 */
export declare function isReflectionContextFact(fact: ReflectionLike): boolean;
/** 还活着、还参与召回/注入的条目：没软删、没被取代、没归并、没归档。 */
export declare function isLiveFact(fact: TemporalFact): boolean;
export interface ReflectionPlanItem {
    id: string;
    subject: string;
    recordedAt: number;
    /** 截短的正文前缀，给审计报告看是哪条。 */
    preview: string;
}
/**
 * 算出该归档哪些反思上下文条目（纯函数，不改输入）。
 *
 * 只动 `isLiveFact` 的反思条目；普通记忆、已经归档/删除的一概不碰。
 * 每个 subject 内按 recordedAt 新的在前，保留前 `keepPerSubject` 条，其余返回（按 subject、id 排序保证稳定）。
 * keepPerSubject < 1 时返回空数组、不归档任何东西（防误把上限传 0 当成「全归档」）。
 */
export declare function planReflectionArchive(facts: readonly TemporalFact[], keepPerSubject?: number): ReflectionPlanItem[];
/** 计划里只需要的最小存储接口（TemporalMemoryStore 满足；测试也能传假对象）。 */
export interface ArchivableMemory {
    all(): readonly TemporalFact[];
    setArchived(id: string, archived: boolean): boolean;
}
/**
 * 真正执行反思上限：把 planReflectionArchive 选出的旧条目置为 archived=true。
 * 返回这次成功归档的 id 列表（已归档的不重复返回；不删任何数据）。routes.ts 的 REF-07 入库后调用。
 */
export declare function archiveExcessReflectionFacts(memory: ArchivableMemory, keepPerSubject?: number): string[];
/** 审计汇总（只读；给脚本/面板用）。 */
export interface GovernanceSummary {
    total: number;
    live: number;
    archived: number;
    deleted: number;
    superseded: number;
    liveBySource: Record<string, number>;
    reflectionLive: number;
    reflectionBySubject: Record<string, number>;
    liveImported: number;
}
export declare function summarizeGovernance(facts: readonly TemporalFact[]): GovernanceSummary;
export {};
