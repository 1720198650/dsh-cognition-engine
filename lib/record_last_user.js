// 由 src/index.ts 的 apply() 拆出（recordLastUser → recordLastUserImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function recordLastUserImpl(api, agentId, messages, turn) {
    {
        if (!Array.isArray(messages) || messages.length === 0)
            return;
        // 从后往前找最后一条 user 消息
        for (let i = messages.length - 1; i >= 0; i -= 1) {
            const m = messages[i];
            if (!m || m.role !== 'user')
                continue;
            let text = '';
            if (typeof m.content === 'string') {
                text = m.content;
            }
            else if (Array.isArray(m.content)) {
                text = m.content
                    .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
                    .join(' ');
            }
            text = text.trim();
            if (text.length === 0)
                return;
            if (api.lastUserTexts.size >= api.LAST_USER_MAX && !api.lastUserTexts.has(agentId)) {
                // 简单淘汰最旧的一条，避免无界增长
                const oldest = api.lastUserTexts.keys().next().value;
                if (typeof oldest === 'string')
                    api.lastUserTexts.delete(oldest);
            }
            api.lastUserTexts.set(agentId, { text: text.slice(0, 2000), turn, at: Date.now() });
            // 让本轮 pre-step 的 commit / 动态上下文立刻看到当前用户文本，
            // 不要等 session/event 的 user/message 再到（那会晚于第一次提交，
            // 导致第一步用上一轮的主题选准则、第二步又换一份）。
            try {
                if (typeof api.setLastUserText === 'function')
                    api.setLastUserText(text.slice(0, 2000));
            }
            catch {
                /* 只读探针/旧测试没给 setter 时忽略 */
            }
            // 验证用：把最近一次捕获落盘（覆盖写，不是 append），确认 pre-step 真的在触发。
            try {
                const probe = api.join(api.dataDir(), 'cognition-ctx-last.json');
                api.writeFileSync(`${probe}.tmp`, JSON.stringify({ agentId, turn, at: Date.now(), chars: text.length, preview: text.slice(0, 160) }), 'utf8');
                api.renameSync(`${probe}.tmp`, probe);
            }
            catch {
                /* 验证落盘失败不影响主流程 */
            }
            return;
        }
    }
}
