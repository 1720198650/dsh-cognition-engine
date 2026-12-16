// 由 src/index.ts 的 apply() 拆出（runDistill → runDistillImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function runDistillImpl(api, options = {}) {
    {
        if (api.reflectionMode === 'off') {
            throw new Error('反思引擎未开启：准则蒸馏需要真实模型，请在设置页切到「真实模型」');
        }
        if (api.reflectionMode === 'local') {
            throw new Error('本地占位引擎无法蒸馏准则：它只会输出固定模板，请切换到「真实模型」');
        }
        // 已被任何准则引用过的记忆不再重复喂给模型
        const referenced = new Set(api.playbook.all().flatMap((entry) => entry.sourceIds));
        const uncovered = api.memory
            .all()
            .filter((fact) => fact.deletedAt === undefined && fact.supersededAt === null && !fact.archived)
            .filter((fact) => !referenced.has(fact.id))
            .sort((a, b) => b.importance - a.importance || b.recordedAt - a.recordedAt)
            .slice(0, 20)
            .map((fact) => ({ id: fact.id, subject: fact.subject, content: fact.content }));
        const prompt = api.buildDistillPrompt({
            entries: api.playbook.all(),
            memories: uncovered,
            maxCandidates: options.maxCandidates ?? 5,
            // 有缺口时蒸馏优先针对它们，而不是泛泛归纳
            gaps: api.gaps.open().map((g) => ({ id: g.id, text: g.text })),
        });
        const raw = await api.callRealModel(prompt, 4000, 'distill');
        const parsed = api.parseDistillResult(raw);
        // 标记直接生效：helpful/harmful 可以再改，风险低
        let marked = 0;
        for (const item of parsed.marks) {
            if (api.playbook.mark(item.id, item.mark))
                marked += 1;
        }
        // 候选进 pending，必须人工审核
        const submitted = [];
        const blocked = [];
        for (const candidate of parsed.candidates) {
            // 「八类不学」硬过滤（S6）：无依据 / 含密钥 / 一次性事实 / 环境绑定 直接不进库。
            // soft 命中的照常提交，只是把标记带出去让人看一眼——一刀切会误杀有用内容。
            const verdict = api.shouldReject(candidate.content, {
                hasUserEvidence: (candidate.sourceIds ?? []).length > 0,
            });
            if (verdict.reject) {
                blocked.push({
                    content: candidate.content,
                    code: api.summarize(verdict.hits),
                    reason: verdict.hits.filter((hit) => hit.severity === 'hard').map((hit) => hit.reason).join('；'),
                });
                continue;
            }
            // 相对表达（"7d"）与 ISO 日期都由 parseMoment 归一成毫秒；解析不了就当长期有效。
            const validTo = candidate.validUntil === undefined ? null : (api.parseMoment(candidate.validUntil) ?? null);
            const outcome = api.playbook.submit({
                section: candidate.section,
                content: candidate.content,
                when: candidate.when,
                sourceIds: candidate.sourceIds,
                validTo,
            });
            submitted.push({
                content: candidate.content,
                section: candidate.section ?? '未分类',
                accepted: outcome.accepted,
                ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
                ...(outcome.entry === undefined ? {} : { id: outcome.entry.id }),
                ...(validTo === null ? {} : { validTo }),
                ...(outcome.entry?.conflictWith === undefined ? {} : { conflictWith: outcome.entry.conflictWith }),
                // soft 标记：超粒度/平手冲突/口误/投机主题，提交了但要标注
                ...(verdict.hits.length === 0 ? {} : { softFlags: api.summarize(verdict.hits) }),
            });
        }
        await api.playbook.flush();
        return {
            reflection: parsed.reflection,
            marked,
            candidates: submitted,
            /** 被「八类不学」拦下的候选（含命中原因），让人知道模型想学什么但被拒。 */
            blocked,
            uncoveredMemories: uncovered.length,
            parseFailed: parsed.raw !== undefined,
            // 解析失败时把模型原文前 600 字带出来，否则无法判断是格式问题还是内容问题。
            ...(parsed.raw === undefined
                ? {}
                : {
                    rawLength: parsed.raw.length,
                    rawTail: parsed.raw.slice(-120),
                    rawPreview: parsed.raw.slice(0, 300),
                }),
            stats: api.playbook.stats(),
        };
    }
}
