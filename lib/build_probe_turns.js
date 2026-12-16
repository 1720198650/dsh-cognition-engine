// 由 src/index.ts 的 apply() 拆出（buildProbeTurns → buildProbeTurnsImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function buildProbeTurnsImpl(api, limit = 60) {
    {
        const readJsonl = (path) => {
            try {
                return api.readFileSync(path, 'utf8')
                    .replace(/^\uFEFF/, '')
                    .split('\n')
                    .map((line) => line.trim())
                    .filter((line) => line.length > 0)
                    .map((line) => {
                    try {
                        return JSON.parse(line.replace(/^\uFEFF/, ''));
                    }
                    catch {
                        return undefined;
                    }
                })
                    .filter((row) => row !== undefined);
            }
            catch {
                return [];
            }
        };
        const inject = readJsonl(api.join(api.dataDir(), 'cognition-injection.jsonl'));
        const register = readJsonl(api.join(api.dataDir(), 'cognition-register.jsonl'));
        const excerptOf = new Map();
        for (const row of register) {
            const key = `${String(row.sessionId ?? '')}#${String(row.turn ?? '')}`;
            if (typeof row.excerpt === 'string' && row.excerpt.trim().length > 0)
                excerptOf.set(key, row.excerpt.trim());
        }
        const turns = [];
        for (const row of inject) {
            const verdict = String(row.verdict ?? '');
            if (verdict !== 'correction' && verdict !== 'confirmation')
                continue;
            const key = `${String(row.sessionId ?? '')}#${String(row.turn ?? '')}`;
            const excerpt = excerptOf.get(key);
            if (excerpt === undefined)
                continue;
            turns.push({
                sessionId: String(row.sessionId ?? ''),
                turn: Number(row.turn ?? 0),
                excerpt,
                verdict,
                ...(typeof row.at === 'number' ? { at: row.at } : {}),
            });
        }
        return turns.slice(-limit);
    }
}
