// 由 src/index.ts 的 apply() 拆出（callRealModel → callRealModelImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function callRealModelImpl(api, prompt, maxTokens = 4000, purpose = 'other') {
    {
        const llm = api.ctx.get?.('llm');
        if (llm === undefined || typeof llm.stream !== 'function')
            throw new Error('llm 服务不可用');
        const { provider, model } = api.resolveModel();
        if (provider === '' || model === '') {
            throw new Error('未找到可用模型：请在 cordis.patch.yml 设 llmProvider / llmModel');
        }
        // BUDGET-03：按用途挑推理档位（判定类 high / 抽取类 low），不再一律压到 off。
        // 依据见 src/effort.ts 的注释：SABER 说直接禁用推理会 severe drop，
        // 而「What Effort Level Should I Choose?」说拉满 max 会 42x 成本且「frequently fails
        // on tasks that lower effort solved」。
        const reasoningEffort = await api.resolveEffort(llm, provider, model, purpose);
        let text = '';
        let reasoning = '';
        let hitMaxTokens = false;
        // 诊断用：记录收到过哪些 chunk 类型，空内容时能说清是模型没吐字还是字段名对不上。
        const seen = new Map();
        for await (const chunk of llm.stream({
            provider,
            model,
            maxTokens,
            ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
            // 单段最多等 90 秒，避免模型卡住把整个反思流程挂死
            signal: AbortSignal.timeout(90_000),
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        })) {
            const type = String(chunk.type ?? 'unknown');
            seen.set(type, (seen.get(type) ?? 0) + 1);
            if (chunk.type === 'text-delta' && typeof chunk.text === 'string')
                text += chunk.text;
            if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string')
                reasoning += chunk.text;
            if (chunk.type === 'finish') {
                if (chunk.reason?.kind === 'error') {
                    // 把 failure 里的 code / status / message 带出来。
                    // 原来只写「模型返回错误」，等于把唯一的诊断线索丢了——
                    // 实测就是这样：蒸馏失败时只看到这四个字，查不出是档位不支持、限流还是别的。
                    const failure = chunk.reason
                        .failure;
                    const detail = [
                        failure?.code,
                        failure?.status === undefined ? '' : `HTTP ${failure.status}`,
                        failure?.message,
                    ]
                        .filter((part) => typeof part === 'string' && part.length > 0)
                        .join(' ');
                    throw new Error(detail.length > 0 ? `模型返回错误：${detail}` : '模型返回错误');
                }
                if (chunk.reason?.kind === 'max-tokens')
                    hitMaxTokens = true;
            }
        }
        if (text.trim().length === 0) {
            // 只出推理不出正文 = 预算被思考过程吃光，不是模型故障。
            if (reasoning.length > 0 || hitMaxTokens) {
                throw new Error(`模型只输出了推理过程（${reasoning.length} 字${hitMaxTokens ? '，已触及 maxTokens 上限' : ''}），` +
                    `正文被 token 预算截断。已尝试推理档位 ${reasoningEffort ?? '默认'}；调大 maxTokens（当前 ${maxTokens}）后重试。`);
            }
            const shapes = [...seen.entries()].map(([type, count]) => `${type}×${count}`).join(', ');
            throw new Error(`模型返回空内容（收到 chunk：${shapes.length > 0 ? shapes : '无'}）`);
        }
        api.recordUsage(api.usageFile, {
            at: Date.now(),
            purpose,
            promptChars: prompt.length,
            outputChars: text.length,
            // 用 resolveModel() 解析后的实际值。原来写的是 config.llmProvider ?? ''——
            // 配置没设时就记成 ":"，等于把「哪个模型跑的」这个信息丢了。
            model: `${provider}:${model}`,
            // BUDGET-03：记下这次实际用的档位，否则「有没有按用途分档」无法事后核对。
            effort: reasoningEffort ?? 'default',
            // BUDGET-01：记下本次预算和是否触顶。
            //
            // 为什么必须记这个：判断「某用途的 maxTokens 够不够」只有两种可靠办法——
            // ① 看输出是否触顶（hitMaxTokens）；② 看输出长度分布离上限多远。
            // 没有这个字段，讨论「judge 该给 700 还是 3000」就只能靠猜。
            //
            // 依据 Mirage（arXiv:2506.04210, NeurIPS 2025）：
            // `while extended thinking initially improves accuracy, continued reasoning beyond
            // a threshold degrades performance—a phenomenon we term overthinking`；
            // `these early gains are often illusory, stemming from increased response variance
            // rather than genuine reasoning improvements`。
            // **所以不是「预算越大越好」，而是「刚好够用」——必须先能量出来。**
            maxTokens,
            hitMaxTokens,
        });
        return text;
    }
}
