// 由 src/index.ts 的 apply() 拆出（trackSegment → trackSegmentImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
/**
 * CTX-06b（2026-12-17）：用户消息之间的空档也算段落边界。
 *
 * 为什么：原来只有「话题切换 / 累计 20 轮 / 任务边界 / 压缩」才会摘要。实测（register 日志
 * 1381 条用户消息）：同会话里两条用户消息的间隔中位数 3.4 分钟，≥30 分钟的间隔 145 处
 * （12%），而今天两个活跃会话分别只有 13、17 轮，谁都没碰到 20 轮 → 段落摘要实际很少产出。
 * 用户真实的工作形态是「一个会话跨几天、中间隔几小时再来」：空档后第一条消息应先给
 * 上一段收尾摘要，而不是把隔天的内容混进同一段。
 *
 * 30 分钟是工程默认（E3）：数据里 30/60/120 分钟分别能分出 145/111/97 个边界，取最小的 30
 * 尽量不丢短会话（还受 SEGMENT_MIN_TEXTS=3 二次保护：空档时不足 3 条的段直接跳过，不调模型）。
 */
export const SEGMENT_IDLE_GAP_MS = 30 * 60 * 1000;
export function trackSegmentImpl(api, sessionId, text) {
    {
        const turn = api.registerTurns.get(sessionId) ?? 0;
        const now = typeof api.now === 'function' ? api.now() : Date.now();
        const topic = api.topics.match(text, 1)[0]?.topic.name;
        const taskNow = api.currentActiveTask();
        const taskMark = taskNow === undefined ? {} : { taskId: taskNow.id, taskStatus: taskNow.status };
        let cell = api.segmentCells.get(sessionId);
        if (cell === undefined) {
            api.segmentCells.set(sessionId, { turnFrom: turn, ...(topic === undefined ? {} : { topic }), ...taskMark, texts: [] });
            cell = api.segmentCells.get(sessionId);
        }
        const topicChanged = cell.topic !== undefined && topic !== undefined && topic !== cell.topic;
        const tooManyTurns = turn - cell.turnFrom >= api.SEGMENT_MAX_TURNS;
        const idleGapMs = typeof api.SEGMENT_IDLE_GAP_MS === 'number' ? api.SEGMENT_IDLE_GAP_MS : SEGMENT_IDLE_GAP_MS;
        const idleGap = cell.lastAt !== undefined && now - cell.lastAt >= idleGapMs;
        // S4：任务边界（任务切换或状态推进）也是段落结束点。
        const taskBoundary = api.isTaskBoundary({ id: cell.taskId, status: cell.taskStatus }, taskNow);
        if (cell.texts.length > 0 && (topicChanged || tooManyTurns || taskBoundary || idleGap)) {
            const closing = cell;
            api.segmentCells.set(sessionId, { turnFrom: turn, ...(topic === undefined ? {} : { topic }), ...taskMark, texts: [] });
            // 一次只跑一个摘要，避免并发调用模型把预算打满
            if (!api.segmentBusy) {
                api.segmentBusy = true;
                void api.summarizeSegment(sessionId, closing)
                    .catch(() => undefined)
                    .finally(() => {
                    api.segmentBusy = false;
                });
            }
            cell = api.segmentCells.get(sessionId);
        }
        cell.texts.push({ turn, text: text.slice(0, 2000) });
        cell.lastAt = now;
        if (cell.texts.length > api.SEGMENT_MAX_TEXTS)
            cell.texts.shift();
    }
}
/**
 * 会话结束（session/disposed）时把还没摘要的那段收尾；太短（< SEGMENT_MIN_TEXTS）或空就丢弃。
 * 返回 true 表示已交给 summarizeSegment（异步跑），false 表示没启动（空/太短/正在忙）。
 * 正在忙时不删 cell（留给可能的再次 dispose / 压缩补偿路径），不在监听器里排队导致并发模型调用。
 */
export function flushSegmentImpl(api, sessionId) {
    const cell = api.segmentCells.get(sessionId);
    if (cell === undefined)
        return false;
    if (cell.texts.length < api.SEGMENT_MIN_TEXTS) {
        api.segmentCells.delete(sessionId);
        return false;
    }
    if (api.segmentBusy)
        return false;
    const closing = cell;
    api.segmentCells.delete(sessionId);
    api.segmentBusy = true;
    void api.summarizeSegment(sessionId, closing)
        .catch(() => undefined)
        .finally(() => {
        api.segmentBusy = false;
    });
    return true;
}
