// 由 src/index.ts 的 apply() 拆出（summarizeSegment → summarizeSegmentImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
import { verbatimIdOf } from "./verbatim.js";
export async function summarizeSegmentImpl(api, sessionId, cell) {
    {
        const turnFrom = cell.turnFrom;
        const turnTo = cell.texts[cell.texts.length - 1]?.turn ?? turnFrom;
        const base = { sessionId, turnFrom, turnTo, texts: cell.texts.length };
        if (cell.texts.length < api.SEGMENT_MIN_TEXTS) {
            api.logSegmentOutcome({ ...base, outcome: 'skip-short', reason: `只有 ${cell.texts.length} 条 < ${api.SEGMENT_MIN_TEXTS}` });
            return;
        }
        if (turnTo <= turnFrom) {
            api.logSegmentOutcome({ ...base, outcome: 'skip-range', reason: `turnTo ${turnTo} <= turnFrom ${turnFrom}` });
            return;
        }
        const transcript = cell.texts
            .map((item) => `[第${item.turn}轮] ${item.text}`)
            .join('\n')
            .slice(0, 24000);
        if (transcript.trim().length < 40) {
            api.logSegmentOutcome({ ...base, outcome: 'skip-transcript', reason: `转写只有 ${transcript.trim().length} 字` });
            return;
        }
        let digestRaw = '';
        // ACON-01：上一段摘要接力（同一个会话里上一次成功入库的段落摘要）。
        // 没有就传空串，buildSegmentPrompt 不会多出「上一段摘要」那一节。
        const previousSummary = typeof api.lastSegmentSummaries?.get === 'function' ? (api.lastSegmentSummaries.get(sessionId) ?? '') : '';
        try {
            digestRaw = await api.callRealModel(api.buildSegmentPrompt({
                turnFrom,
                turnTo,
                transcript,
                ...(cell.topic === undefined ? {} : { topic: cell.topic }),
                ...(previousSummary.length > 0 ? { previousSummary } : {}),
            }), 2000, 'segment');
        }
        catch (error) {
            api.logSegmentOutcome({ ...base, outcome: 'llm-error', reason: api.messageOf(error).slice(0, 200) });
            api.ctx.logger?.warn?.(`cognition-engine: 段落摘要调用失败 ${api.messageOf(error)}`);
            return;
        }
        const digest = api.parseSegmentDigest(digestRaw);
        if (digest === null) {
            // 解析不出 observation 就丢弃——存个没信息量的东西只会污染记忆库
            api.logSegmentOutcome({ ...base, outcome: 'parse-failed', reason: '抠不出 observation', rawHead: digestRaw.slice(0, 500) });
            api.ctx.logger?.warn?.('cognition-engine: 段落摘要解析失败，已丢弃');
            return;
        }
        const content = api.renderSegment(digest, turnFrom, turnTo);
        const tags = ['segment', `turn-from:${turnFrom}`, `turn-to:${turnTo}`];
        if (cell.topic !== undefined)
            tags.push(`topic:${cell.topic}`);
        // SCOM-01（SeCom，ICLR 2025）：摘要是 gist，原文是 detail。
        // 摘要成功后把**送去摘要的那份转写**封进 VerbatimStore，并让这条段落记忆带 rawId。
        // 顺序很关键：先算 rawId（文本的纯函数）→ ingest（失败就不封存，不留孤儿）→ seal(factId) 回链。
        // 原文只在 `cognition_recall` 命中后 `withSource:true` 时取，不进每轮注入；旧段落不回填。
        const sealSegmentVerbatim = typeof api.sealSegmentVerbatim === 'function';
        const rawId = sealSegmentVerbatim ? verbatimIdOf(transcript) : undefined;
        try {
            const fact = api.memory.ingest({
                content,
                subject: `段落:${cell.topic ?? '未分组'}`,
                tags,
                importance: 0.7,
                source: 'segment',
                ...(rawId === undefined ? {} : { rawId }),
                // links 指回原始轮次（TierMem: linked to their raw sources）。
                // MemoryAnchor 只能放一个锚，所以 anchor 存起始轮（可被 checkAnchor 校验），
                // 范围另存在 tags 的 turn-from / turn-to 里。
                anchor: {
                    type: 'turn',
                    ref: `turn:${turnFrom}`,
                    quote: cell.texts[0]?.text.slice(0, 200) ?? '',
                },
                ...(sessionId.length > 0 ? { scope: 'session', sessionId } : {}),
            });
            if (rawId !== undefined && typeof fact?.id === 'string') {
                // 原文封存失败不能把已经入库的摘要变成「入库失败」——记忆是资产，原文是取证材料。
                // 失败时只告警：记忆上的 rawId 会查不到原文（withSource 会明说 missing，不拿摘要冒充）。
                try {
                    const sealedId = api.sealSegmentVerbatim({ text: transcript, sessionId, factId: fact.id });
                    if (typeof sealedId === 'string' && sealedId !== rawId) {
                        api.ctx.logger?.warn?.(`cognition-engine: 段落原文 id 不一致（预期 ${rawId}，实际 ${sealedId}）`);
                    }
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 段落原文封存失败 ${api.messageOf(error).slice(0, 200)}`);
                }
            }
            void api.stateStore.flush();
            // 只有成功入库才更新「上一段摘要」，失败的不接力（免得把没存下的东西当既定事实）。
            if (typeof api.lastSegmentSummaries?.set === 'function')
                api.lastSegmentSummaries.set(sessionId, content);
            api.logSegmentOutcome({ ...base, outcome: 'ok' });
        }
        catch (error) {
            api.logSegmentOutcome({ ...base, outcome: 'ingest-error', reason: api.messageOf(error).slice(0, 200) });
            api.ctx.logger?.warn?.(`cognition-engine: 段落摘要入库失败 ${api.messageOf(error)}`);
        }
    }
}
