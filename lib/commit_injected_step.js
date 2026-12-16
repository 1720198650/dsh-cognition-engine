// 由 src/index.ts 的 apply() 拆出（commitInjectedStep → commitInjectedStepImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function commitInjectedStepImpl(api, agentId, turn) {
    {
        if (!Number.isFinite(turn) || turn <= 0)
            return;
        const before = api.renderInjectedContext();
        api.stagedDynamicContext = before.dynamicText;
        try {
            api.playbook.markInjected(before.ruleIds, turn);
        }
        catch {
            /* 记账失败不影响本轮注入 */
        }
        try {
            api.playbook.promoteTentative();
        }
        catch {
            /* 升正失败不影响本轮注入 */
        }
        if (before.noticeViolations.length > 0) {
            const used = new Set(before.noticeViolations);
            api.lastHardViolations = api.lastHardViolations.filter((violation) => !used.has(violation));
        }
        if (api.lastInjectedByAgent.size >= 64 && !api.lastInjectedByAgent.has(agentId)) {
            const oldest = api.lastInjectedByAgent.keys().next().value;
            if (typeof oldest === 'string')
                api.lastInjectedByAgent.delete(oldest);
        }
        api.lastInjectedByAgent.set(agentId, { turn, ruleIds: [...before.ruleIds], chars: before.chars });
        const combined = [before.text, api.stagedDynamicContext].filter((part) => part.length > 0).join('\n\n');
        api.lastCommittedInjection = {
            agentId,
            turn,
            at: Date.now(),
            source: before.source,
            ruleIds: [...before.ruleIds],
            systemText: before.text,
            noteText: api.stagedDynamicContext,
            combined,
        };
        try {
            api.turnTracker.setCurrentInjection(agentId, turn, before.ruleIds, before.chars);
        }
        catch {
            /* 轮次跟踪器不在（探针）时忽略 */
        }
    }
}
