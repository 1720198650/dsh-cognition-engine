// 由 src/index.ts 的 apply() 拆出（recordFeedback → recordFeedbackImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function recordFeedbackImpl(api, message) {
    {
        const kind = api.classifyFeedback(message);
        if (kind === 'neutral')
            return { kind, scored: [] };
        const latest = api.injectionLog.latest();
        if (latest === undefined)
            return { kind, scored: [] };
        const verdict = api.injectionLog.markVerdict(latest.sessionId, latest.turn, kind);
        // OPS-04：判定没落上要留痕，不能安静当成成功。
        if (verdict.outcome === 'missing') {
            try {
                api.audit.append({
                    op: 'injection.verdict-missed',
                    id: `${latest.sessionId}#${latest.turn}`,
                    subject: kind,
                    origin: 'agent_tool',
                    detail: '这一轮的判定没落上，注入记录会停在 pending',
                });
            }
            catch {
                /* 留痕失败不挡主流程 */
            }
        }
        api.applyFeedback(kind, verdict.ruleIds, message, latest.sessionId);
        return { kind, scored: verdict.ruleIds };
    }
}
