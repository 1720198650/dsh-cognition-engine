/** 反思上下文条目的主题前缀（REF-07：subject = '反思:' + 主题名）。 */
export const REFLECTION_SUBJECT_PREFIX = '反思:';
/** 每个「反思:<主题>」最多保留多少条活跃条目。工程默认，未做实验比较。 */
export const REFLECTION_KEEP_PER_SUBJECT = 8;
/**
 * 是不是反思上下文条目：「错在/错因」这类思考记录。
 *
 * 判据是 subject 以「反思:」开头或 tag 带 reflection。
 * **故意不看 origin**：origin=reflection 同时被「语用模式:*」（pragmatic-pattern）使用，
 * 那是人格层教训（importance 0.8），不该跟着反思上下文一起被挡在摘要之外。
 */
export function isReflectionContextFact(fact) {
    if (Array.isArray(fact.tags) && fact.tags.includes('reflection'))
        return true;
    return typeof fact.subject === 'string' && fact.subject.startsWith(REFLECTION_SUBJECT_PREFIX);
}
/** 还活着、还参与召回/注入的条目：没软删、没被取代、没归并、没归档。 */
export function isLiveFact(fact) {
    return fact.deletedAt === undefined && fact.supersededAt === null && fact.archived !== true && fact.mergedInto === undefined;
}
/**
 * 算出该归档哪些反思上下文条目（纯函数，不改输入）。
 *
 * 只动 `isLiveFact` 的反思条目；普通记忆、已经归档/删除的一概不碰。
 * 每个 subject 内按 recordedAt 新的在前，保留前 `keepPerSubject` 条，其余返回（按 subject、id 排序保证稳定）。
 * keepPerSubject < 1 时返回空数组、不归档任何东西（防误把上限传 0 当成「全归档」）。
 */
export function planReflectionArchive(facts, keepPerSubject = REFLECTION_KEEP_PER_SUBJECT) {
    const keep = Number.isFinite(keepPerSubject) ? Math.floor(keepPerSubject) : REFLECTION_KEEP_PER_SUBJECT;
    if (keep < 1)
        return [];
    const groups = new Map();
    for (const fact of facts) {
        if (!isReflectionContextFact(fact))
            continue;
        if (!isLiveFact(fact))
            continue;
        const list = groups.get(fact.subject) ?? [];
        list.push(fact);
        groups.set(fact.subject, list);
    }
    const out = [];
    for (const subject of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
        const list = groups.get(subject);
        // 新的在前；recordedAt 相同用 id 倒序（id 里的序号越大越新）兜底，保证顺序确定。
        list.sort((a, b) => b.recordedAt - a.recordedAt || b.id.localeCompare(a.id));
        for (const fact of list.slice(keep)) {
            out.push({ id: fact.id, subject, recordedAt: fact.recordedAt, preview: fact.content.replace(/\s+/g, ' ').slice(0, 60) });
        }
    }
    return out;
}
/**
 * 真正执行反思上限：把 planReflectionArchive 选出的旧条目置为 archived=true。
 * 返回这次成功归档的 id 列表（已归档的不重复返回；不删任何数据）。routes.ts 的 REF-07 入库后调用。
 */
export function archiveExcessReflectionFacts(memory, keepPerSubject = REFLECTION_KEEP_PER_SUBJECT) {
    const archived = [];
    for (const item of planReflectionArchive(memory.all(), keepPerSubject)) {
        if (memory.setArchived(item.id, true))
            archived.push(item.id);
    }
    return archived;
}
export function summarizeGovernance(facts) {
    const liveBySource = {};
    const reflectionBySubject = {};
    let live = 0;
    let archived = 0;
    let deleted = 0;
    let superseded = 0;
    let reflectionLive = 0;
    let liveImported = 0;
    for (const fact of facts) {
        if (fact.deletedAt !== undefined)
            deleted += 1;
        if (fact.supersededAt !== null)
            superseded += 1;
        if (fact.archived === true)
            archived += 1;
        if (!isLiveFact(fact))
            continue;
        live += 1;
        const source = fact.source || '(none)';
        liveBySource[source] = (liveBySource[source] ?? 0) + 1;
        if (source === 'imported')
            liveImported += 1;
        if (isReflectionContextFact(fact)) {
            reflectionLive += 1;
            reflectionBySubject[fact.subject] = (reflectionBySubject[fact.subject] ?? 0) + 1;
        }
    }
    return { total: facts.length, live, archived, deleted, superseded, liveBySource, reflectionLive, reflectionBySubject, liveImported };
}
