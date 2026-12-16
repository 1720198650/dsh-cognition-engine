// 由 src/index.ts 的 apply() 拆出（detectCompaction → detectCompactionImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function detectCompactionImpl(api, agentId, messages, turn) {
    {
        const chars = api.estimateMessagesChars(messages);
        const prev = api.ctxChars.get(agentId);
        api.ctxChars.set(agentId, chars);
        if (prev === undefined)
            return null;
        if (prev < api.COMPACTION_MIN_CHARS)
            return null;
        const drop = 1 - chars / prev;
        if (drop < api.COMPACTION_DROP)
            return null;
        const record = { before: prev, after: chars, drop: Math.round(drop * 100) / 100 };
        try {
            const file = api.join(api.dataDir(), 'cognition-compactions.jsonl');
            api.mkdirSync(api.dirname(file), { recursive: true });
            api.appendFileSync(file, `${JSON.stringify({ at: Date.now(), agentId, turn, ...record })}\n`, 'utf8');
        }
        catch {
            /* 留痕失败不影响检测 */
        }
        return record;
    }
}
