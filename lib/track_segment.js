// 由 src/index.ts 的 apply() 拆出（trackSegment → trackSegmentImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function trackSegmentImpl(api, sessionId, text) {
    {
        const turn = api.registerTurns.get(sessionId) ?? 0;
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
        // S4：任务边界（任务切换或状态推进）也是段落结束点。
        const taskBoundary = api.isTaskBoundary({ id: cell.taskId, status: cell.taskStatus }, taskNow);
        if (cell.texts.length > 0 && (topicChanged || tooManyTurns || taskBoundary)) {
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
        if (cell.texts.length > api.SEGMENT_MAX_TEXTS)
            cell.texts.shift();
    }
}
