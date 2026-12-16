// 由 src/index.ts 的 apply() 拆出（importFromWeb → importFromWebImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function importFromWebImpl(api, rawUrl) {
    {
        const policy = api.fetchPolicy();
        const checked = api.checkUrl(rawUrl, policy);
        if (!checked.ok || checked.url === undefined || checked.host === undefined) {
            throw new Error(checked.reason ?? '网址不允许抓取');
        }
        const url = checked.url;
        const host = checked.host;
        const origin = url.origin;
        const rules = await api.readRobots(origin, host, policy);
        if (!rules.allow(url.pathname + url.search)) {
            throw new Error(`robots.txt 不允许抓这个位置：${url.pathname}${url.search}`);
        }
        const interval = Math.max(policy.minIntervalMs, rules.crawlDelayMs);
        const wait = api.throttle.waitMs(host, interval);
        if (wait > 5000) {
            throw new Error(`对这个站点抓太快了：还要等 ${Math.ceil(wait / 1000)} 秒`);
        }
        if (wait > 0)
            await new Promise((resolve) => setTimeout(resolve, wait));
        api.throttle.mark(host);
        const page = await api.fetchOnce(url.toString(), policy);
        if (!page.ok)
            throw new Error('抓取失败：HTTP ' + page.status + (page.reason === undefined ? '' : '（' + page.reason + '）'));
        // 重定向可能把我们带到白名单外（开放重定向/镜像站），落点必须重新校验
        const landed = api.checkUrl(page.finalUrl, policy);
        if (!landed.ok) {
            throw new Error('重定向落点不在白名单内，已放弃：' + (landed.reason ?? page.finalUrl));
        }
        if (!/text|html|xml|json/i.test(page.contentType)) {
            throw new Error('这个地址不是文本页面：' + page.contentType);
        }
        const extracted = api.extractText(page.text, { maxChars: 20000 });
        if (extracted.text.trim().length === 0)
            throw new Error('抓到了，但抽不出正文（可能是纯脚本页面）');
        const title = host + url.pathname;
        const source = api.sources.append({
            kind: 'web',
            title,
            content: extracted.text,
            locator: page.finalUrl,
        });
        api.ingestSource(source);
        const facts = api.memory
            .all()
            .filter((fact) => fact.deletedAt === undefined && fact.supersededBy === null && fact.archived !== true)
            .map((fact) => ({ id: fact.id, content: fact.content }));
        const cand = api.inbox.add({
            content: extracted.text,
            title,
            url: page.finalUrl,
            sourceId: source.id,
            note: '来自白名单抓取：' + page.finalUrl + '（' + page.bytes + ' 字节，抽取后 ' + extracted.text.length + ' 字）' +
                (extracted.flags.length === 0 ? '' : '；含可疑句式（' + extracted.flags.join('、') + '）'),
            source: 'web',
        }, { facts });
        return {
            sourceId: source.id,
            candidateId: cand.id,
            url: page.finalUrl,
            status: page.status,
            bytes: page.bytes,
            chars: extracted.text.length,
            flags: extracted.flags,
            truncated: page.reason ?? null,
            // 抓到了但内容很少时要说清原因，别让用户以为抓失败
            hint: extracted.flags.includes('index-page')
                ? '这页像目录/索引页，正文只有 ' + extracted.text.length + ' 字（链接被剔掉了）。抓具体文章页更有用。'
                : extracted.text.length < 800
                    ? '正文只有 ' + extracted.text.length + ' 字：太短，只存原文供检索，不会提炼结论。'
                    : null,
        };
    }
}
