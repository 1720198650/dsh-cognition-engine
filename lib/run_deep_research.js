// 由 src/index.ts 的 apply() 拆出（runDeepResearch → runDeepResearchImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function runDeepResearchImpl(api, question) {
    {
        const web = api.ctx.get?.('web');
        if (web === undefined || typeof web.search !== 'function' || typeof web.fetch !== 'function') {
            throw new Error('宿主没有 web 服务，深研不可用');
        }
        const at = Date.now();
        const id = `res-${at.toString(36)}`;
        // 检索词要多角度：原问法 + 方法向 + 论文向。只用一个词常常搜回同一批结果，
        // 导致"多源核对"根本凑不出第二个来源（2026-11-18 首次实跑踩到：只读到 1 篇）。
        const base = api.buildSearchQueries(question, 1)[0] ?? question;
        const queries = [...new Set([base, base + ' 方法 实践', base + ' 论文 研究'])].slice(0, 3);
        const answers = [];
        const usedSources = [];
        const failures = [];
        const seenUrls = new Set();
        for (const query of queries) {
            const { provider } = api.resolveModel();
            let result;
            try {
                result = await web.search({ query, maxResults: 6, ...(provider === '' ? {} : { llmProvider: provider }) });
            }
            catch (error) {
                failures.push({ url: '(检索失败) ' + query, reason: api.messageOf(error) });
                continue;
            }
            for (const source of api.pickSources(result.sources ?? [], 3, 2)) {
                if (seenUrls.has(source.url))
                    continue;
                seenUrls.add(source.url);
                try {
                    const page = await web.fetch({ url: source.url });
                    if (page.statusCode >= 400) {
                        failures.push({ url: source.url, reason: 'HTTP ' + page.statusCode });
                        continue;
                    }
                    const extracted = api.extractText(page.body.content, { maxChars: 12000 });
                    if (extracted.text.trim().length < 200) {
                        failures.push({ url: source.url, reason: '正文太短' });
                        continue;
                    }
                    const record = api.sources.append({ kind: 'web', title: source.title ?? source.url, content: extracted.text, locator: source.url, url: source.url });
                    api.indexSourceNow(record);
                    // BUDGET-01：1000 → 2500。实测这条路径 outputChars 最大 948 字（约 630 token），
                    // 已经贴近 1000 预算，有触顶风险。深研要读完长文再下判断，属于「多因素权衡」。
                    const raw = await api.callRealModel(api.buildAnswerPrompt({ question, title: source.title ?? source.url, text: extracted.text }), 2500, 'deepresearch');
                    const answer = { ...api.parseAnswer(raw), source: record.id };
                    // 引文必须在这篇原文的某一块里，否则这条回答不算
                    const lookup = {
                        blockText: (sid, block) => api.library.blocksOf(sid).find((item) => item.ord === block)?.text,
                    };
                    const quoteOk = answer.relevant && api.library.blocksOf(record.id).some((block) => api.checkAnchor({ type: 'source', ref: record.id, block: block.ord, quote: answer.quote }, lookup).ok);
                    if (quoteOk)
                        answers.push(answer);
                    usedSources.push({ sourceId: record.id, url: source.url, chars: extracted.text.length, claims: quoteOk ? 1 : 0 });
                }
                catch (error) {
                    failures.push({ url: source.url, reason: api.messageOf(error) });
                }
                if (usedSources.length >= 5)
                    break; // 封顶：一次深研最多读 5 篇，别失控
            }
            if (usedSources.length >= 4)
                break;
        }
        let merged = api.mergeAnswers(answers);
        // 灰区一次性三分类（封顶 7 对、一次模型调用）；判 same 的并进去后重算
        if (merged.greyPairs.length > 0) {
            try {
                // BUDGET-01：600 → 2500。实测同一 purpose 的 max outputChars 948 字，600 明显偏紧。
                const raw = await api.callRealModel(api.buildTriagePrompt(merged.greyPairs), 2500, 'deepresearch');
                const verdicts = api.parseTriage(raw, merged.greyPairs.length);
                const sameCount = verdicts.filter((value) => value === 'same').length;
                if (sameCount > 0) {
                    // 简化合并：把被判同一的对，让后一条并入前一条所在簇
                    merged = api.mergeAnswers(answers, api.SAME_THRESHOLD - 0.15);
                }
            }
            catch (error) {
                api.ctx.logger?.warn?.(`cognition-engine: 灰区判定失败，按不合并处理 ${api.messageOf(error)}`);
            }
        }
        const clusters = merged.clusters;
        const record = {
            id,
            at,
            question,
            sources: usedSources,
            clusters,
            verified: clusters.filter((cluster) => cluster.verified).length,
            total: clusters.length,
            failures,
            // 三种"没有一致结论"要分开报，不能都塞一句"未找到"
            status: api.researchStatus({
                verified: clusters.filter((cluster) => cluster.verified).length,
                answeredSources: usedSources.filter((item) => item.claims > 0).length,
                clusters: clusters.length,
                hasContradiction: clusters.some((cluster) => cluster.agreement > 1),
            }),
            claims: api.toClaimTable(clusters),
        };
        try {
            api.mkdirSync(api.dirname(api.researchFile), { recursive: true });
            api.appendFileSync(api.researchFile, `${JSON.stringify(record)}\n`, 'utf8');
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 深研记录写入失败 ${api.messageOf(error)}`);
        }
        // 交叉核对通过的结论进准则候选（带出处，等你点采用）
        for (const cluster of clusters) {
            if (!cluster.verified)
                continue;
            api.learning.add({
                kind: 'rule',
                content: cluster.answer,
                anchor: { type: 'source', ref: cluster.sources[0] ?? 'unknown', block: 0, quote: cluster.quotes[0] ?? '' },
                scope: 'world',
                confidence: Math.min(0.9, 0.5 + cluster.sources.length * 0.1),
                note: '深研交叉核对通过（' + cluster.sources.length + ' 个独立来源，一致率 ' + Math.round(cluster.ratio * 100) + '%）：' + cluster.sources.join('、'),
            });
        }
        return record;
    }
}
