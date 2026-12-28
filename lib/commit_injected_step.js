// 由 src/index.ts 的 apply() 拆出（commitInjectedStep → commitInjectedStepImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
/** 从磁盘恢复最近一次已提交的注入快照（重启后使用）。坏文件/缺失 → null。 */
export function loadCommittedInjection(api) {
    try {
        const file = api.join(api.dataDir(), 'cognition-last-injection.json');
        if (!api.existsSync(file))
            return null;
        const parsed = JSON.parse(api.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        if (parsed === null || typeof parsed !== 'object')
            return null;
        if (typeof parsed['turn'] !== 'number' || !Number.isFinite(parsed['turn']) || parsed['turn'] <= 0)
            return null;
        if (typeof parsed['at'] !== 'number' || !Number.isFinite(parsed['at']))
            return null;
        if (typeof parsed['combined'] !== 'string' || typeof parsed['systemText'] !== 'string' || typeof parsed['noteText'] !== 'string')
            return null;
        if (!Array.isArray(parsed['ruleIds']))
            return null;
        const source = parsed['source'];
        if (source !== 'playbook' && source !== 'digest' && source !== 'none')
            return null;
        return {
            agentId: typeof parsed['agentId'] === 'string' ? parsed['agentId'] : '',
            turn: parsed['turn'],
            at: parsed['at'],
            source,
            ruleIds: parsed['ruleIds'].map(String),
            systemText: parsed['systemText'],
            noteText: parsed['noteText'],
            combined: parsed['combined'],
            ...(Array.isArray(parsed['blocks']) ? { blocks: parsed['blocks'] } : {}),
            ...(parsed['budget'] !== null && typeof parsed['budget'] === 'object' ? { budget: parsed['budget'] } : {}),
            ...(Array.isArray(parsed['dropped']) ? { dropped: parsed['dropped'] } : {}),
            restored: true,
        };
    }
    catch {
        return null;
    }
}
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
        const snapshot = {
            agentId,
            turn,
            at: Date.now(),
            source: before.source,
            ruleIds: [...before.ruleIds],
            systemText: before.text,
            noteText: api.stagedDynamicContext,
            combined,
            ...(Array.isArray(before.blocks) ? { blocks: before.blocks } : {}),
            ...(before.budget !== undefined ? { budget: before.budget } : {}),
            ...(Array.isArray(before.dropped) ? { dropped: before.dropped } : {}),
        };
        api.lastCommittedInjection = snapshot;
        // 跨重启保留“最近一次已提交的注入快照”：面板显示的是上次真实提交，
        // 不会因为重启后内存为空就误报“尚未提交 / 0 字”。写盘失败不影响本轮注入。
        try {
            const file = api.join(api.dataDir(), 'cognition-last-injection.json');
            const temp = `${file}.tmp`;
            api.writeFileSync(temp, JSON.stringify({ version: 1, ...snapshot }), 'utf8');
            api.renameSync(temp, file);
        }
        catch {
            /* 快照持久化失败不影响本轮注入 */
        }
        try {
            if (api.injectionLog !== undefined && typeof api.injectionLog.recordFromCommit === 'function') {
                api.injectionLog.recordFromCommit(agentId, turn, before.ruleIds, before.chars, {
                    ...(Array.isArray(before.blocks) ? { blocks: before.blocks } : {}),
                    ...(before.budget !== undefined ? { budget: before.budget } : {}),
                    ...(Array.isArray(before.dropped) ? { dropped: before.dropped } : {}),
                });
            }
        }
        catch {
            /* 注入账本写失败不影响本轮注入 */
        }
        try {
            api.turnTracker.setCurrentInjection(agentId, turn, before.ruleIds, before.chars);
        }
        catch {
            /* 轮次跟踪器不在（探针）时忽略 */
        }
    }
}
