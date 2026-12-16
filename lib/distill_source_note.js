// 由 src/index.ts 的 apply() 拆出（distillSourceNote → distillSourceNoteImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function distillSourceNoteImpl(api, record) {
    {
        const reason = api.distillSkipReason(record.content);
        if (reason !== null) {
            return api.library.saveNote({
                sourceId: record.id,
                at: Date.now(),
                status: 'skipped',
                title: record.title,
                summary: record.content.trim().slice(0, 200),
                points: [],
                error: reason,
            });
        }
        api.library.setPending(record.id, record.title);
        const failed = (error) => api.library.saveNote(api.fallbackNote({ sourceId: record.id, title: record.title, text: record.content, at: Date.now(), error }));
        if (api.reflectionMode !== 'real') {
            return failed('未开启真实模型：切块已建好，可检索；把设置页切到「真实模型」后可在收件页重新提炼');
        }
        try {
            const built = api.buildSourceNotePrompt({
                title: record.title,
                text: record.content,
                topics: api.topics.all().map((topic) => topic.name),
                maxPoints: 5,
            });
            const raw = await api.callRealModel(built.prompt, 2000, 'source');
            const parsed = api.parseSourceNote(raw);
            /**
             * 摘要洗白防护：模型写出来的 summary/points 也要再过一遍可疑句式扫描。
             *
             * 否则注入句会被"提炼"成结论，之后以「已提炼结论」的身份被检索返回，
             * 相当于用我们自己的可信度给攻击者背书（docs/l2-security.md 第四节）。
             */
            const derived = api.scanFlags([parsed.summary, ...parsed.points].join('\n'));
            const risky = derived.filter((flag) => ['instruction-override', 'summary-injection', 'wrapper-spoof', 'role-marker', 'tool-nl', 'tool-json', 'exfil-md', 'exfil-url', 'chat-template'].includes(flag));
            return api.library.saveNote({
                sourceId: record.id,
                at: Date.now(),
                status: risky.length === 0 ? 'ready' : 'suspicious',
                title: record.title,
                summary: parsed.summary,
                points: parsed.points,
                ...(parsed.quotes.some((quote) => quote.length > 0) ? { quotes: parsed.quotes } : {}),
                ...(parsed.topic === undefined ? {} : { topic: parsed.topic }),
                ...(risky.length === 0 ? {} : { flags: risky }),
            });
        }
        catch (error) {
            return failed(api.messageOf(error));
        }
    }
}
