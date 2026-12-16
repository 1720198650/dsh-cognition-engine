// 由 src/index.ts 的 apply() 拆出（petChitchat → petChitchatImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function petChitchatImpl(api, subject, mode = 'window') {
    {
        try {
            const model = api.resolveModel();
            if (model.provider.length === 0 || model.model.length === 0)
                return '';
            const llm = api.ctx.get?.('llm');
            if (llm === undefined || typeof llm.stream !== 'function')
                return '';
            // **必须带人格和语感**：用户 2026-11-29 要求「要是你说出来的」，
            // 不注入人格的话生成的是通用助手腔，不是「我」。
            // 人格走「拼进 user message」而不是 system role——本文件从没用过 system role，
            // 不赌那条没验证过的路。
            let personaText = '';
            try {
                personaText = api.persona.render();
            }
            catch {
                /* 人格读不出来就退到无语感版本，不能因此不说话 */
            }
            let voiceText = '';
            try {
                voiceText = api.voice.render(200, 2);
            }
            catch {
                /* 同上 */
            }
            let text = '';
            for await (const chunk of llm.stream({
                provider: model.provider,
                model: model.model,
                maxTokens: 120,
                // 一句话要 20 秒还没出来就别说了，气泡早就不合语境了
                signal: AbortSignal.timeout(20_000),
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'text',
                                text: mode === 'session'
                                    ? api.buildSessionCommentPrompt(subject, { persona: personaText, voice: voiceText })
                                    : api.buildChitchatPrompt(subject, { persona: personaText, voice: voiceText }),
                            },
                        ],
                    },
                ],
            })) {
                if (chunk.type === 'text-delta' && typeof chunk.text === 'string')
                    text += chunk.text;
                if (text.length > 200)
                    break;
            }
            const clean = text.replace(/\s+/g, ' ').trim();
            // 模型很可能回「好的，我看到你正在…」这种元话术，那不算吐槽。
            // 宁可这次不说，也不要把机器腔弹到气泡里——门控下次还会再判断。
            if (api.looksLikeMeta(clean) || api.looksLikeActivityMetrics(clean)) {
                api.ctx.logger?.info?.('cognition-engine: 宠物吐槽被元话术/工具次数过滤器拦下，本轮不说');
                return '';
            }
            return clean.length > 60 ? clean.slice(0, 58) + '…' : clean;
        }
        catch {
            return '';
        }
    }
}
