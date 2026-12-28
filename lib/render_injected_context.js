// 由 src/index.ts 的 apply() 拆出（renderInjectedContext → renderInjectedContextImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
import { DEFAULT_MAX_INJECT_CHARS, structureInjection, } from "./auto_gate.js";
export function renderInjectedContextImpl(api) {
    {
        // 面板可把注入关掉：此时什么都不塞（缺口/假设也不塞，避免"关了还有东西"）
        // 未注册注入时也不能在 /state、/injected 里显示「已注入」。
        if (!api.config.injectMemory || api.injectMode === 'off') {
            const limit = Math.max(200, Math.trunc(api.config.maxInjectChars ?? DEFAULT_MAX_INJECT_CHARS));
            return {
                text: '', dynamicText: '', source: 'none', ruleIds: [], chars: 0, noticeViolations: [],
                blocks: [], budget: { limit, used: 0, remaining: limit }, dropped: [],
            };
        }
        /** 把 CTX-08 的临时索引并进动态段（与旧 parts.join('\n\n') 的次序一致）。 */
        const finish = (partial) => {
            const pathHint = typeof api.pathRuleHint === 'string' ? api.pathRuleHint : '';
            const mergedDynamic = pathHint.length > 0 ? `${partial.dynamicText}${pathHint}` : partial.dynamicText;
            const rawDynamic = api.pendingSegmentIndexText.length === 0
                ? mergedDynamic
                : [api.pendingSegmentIndexText, mergedDynamic].filter((part) => part.length > 0).join('\n\n');
            const structured = structureInjection({
                text: partial.text,
                dynamicText: rawDynamic,
                pendingChars: api.pendingSegmentIndexText.length,
                dropped: partial.dropped ?? [],
                limit: api.config.maxInjectChars ?? DEFAULT_MAX_INJECT_CHARS,
            });
            const { dropped, ...rest } = partial;
            void dropped;
            return {
                ...rest,
                text: structured.text,
                dynamicText: structured.dynamicText,
                blocks: structured.blocks,
                budget: structured.budget,
                dropped: structured.dropped,
                chars: structured.text.length + structured.dynamicText.length,
            };
        };
        // 待补缺口很短（通常 0~3 行），接在准则本后面——
        // 它提醒模型「这些是你还不知道的」，避免在同一个地方反复卡壳。
        const gapText = api.gaps.renderSection();
        const withGaps = (text) => (gapText.length === 0 ? text : `${text}\n\n${gapText}`);
        // 假设台账放最前面：早轮假设被后续所有推理继承，越靠前越容易被"看见"。
        const assumptionText = api.lastSessionId === null ? '' : api.assumptionLedger.render(api.lastSessionId);
        const withAssumptions = (text) => assumptionText.length === 0 ? text : `${assumptionText}\n\n${text}`;
        // 立场放最前面：它决定"怎么判断"，后面所有内容都在这个框架下读
        const stanceText = api.stance.render(320);
        // ── CTX-12：按场合决定要不要注入语感 ─────────────────────────────
        //
        // 支撑：arXiv:2408.08631（摘要原文）——role-playing prompts
        //   `sometimes distract LLMs, degrading their reasoning abilities in 7 out of 12
        //   datasets in llama3`。**工程任务注入人格是有害的。**
        //
        // 为什么只砍语感、不砍立场：
        //   立场是「怎么判断」（可验证>好听），干活时同样需要；
        //   语感是「说话方式」，最接近该文说的 persona。
        //
        // 为什么只分两档（干活 / 闲聊）：
        //   该文区分的是「role-playing prompt vs neutral prompt」，不是三种以上场合。
        //   多分档是给自己制造误判空间——「tech 还是 doc」判错的代价可能大于收益。
        //
        // **判据是我的工程选择（E3）**：论文没给「怎么判场景」，这块没有依据。
        //
        // 为什么反过来判（默认干活、只认明确闲聊）：
        //   误判成闲聊 → 注入了语感 → 可能损害推理（有害）
        //   误判成干活 → 没注入语感 → 只是少了点说话风格（无害）
        //   损失不对称，所以宁可默认不注入。
        // 实测踩过一次：「继续，记得支撑」没有任务词，被正着判成闲聊，
        // 但那是干活。所以不能靠「有没有任务词」判干活，只能靠「有没有闲聊标志」判闲聊。
        const isChatTalk = api.isChatText(api.lastUserText);
        // 语感样本：放在立场之后。只给句子，不给规则——规则会变成套话。
        // 闲聊时才注入（CTX-12）。
        // LINK-07：注入前用立场（forbid）过滤语感样本。
        //
        // 为什么必须过滤：语感样本从外部语料抓（漫游线），可能包含违反 must-not 的内容。
        // 不过滤等于引擎自己在教模型违规。
        //
        // 依据 sepia（项目）：`a direct conflict between a persona move and the venue register
        // is **surfaced**` / `the conflict is reported as **Persona cost:**`
        // —— 关键不是「过滤掉就算」，是**说清因为哪条规则丢了什么**。
        //
        // 静默丢弃会让人以为语料不够，实际是被规则挡了。所以 dropped 留下来能查。
        const voiceResult = api.config.voiceMaxChars <= 0 || !isChatTalk
            ? { text: '', dropped: [] }
            : api.voice.renderFiltered(api.config.voiceMaxChars, 3, (text) => {
                const v = api.stance.violates(text);
                return v.violates
                    ? {
                        blocked: true,
                        reason: `违反 forbid「${v.rule?.text ?? '?'}」（命中「${v.word ?? '?'}」）`,
                    }
                    : { blocked: false };
            });
        const voiceText = voiceResult.text;
        const withStance = (text) => {
            const head = [stanceText, voiceText].filter((part) => part.length > 0).join('\n\n');
            return head.length === 0 ? text : `${head}\n\n${text}`;
        };
        /**
         * 资料层提示：把学到的结论**自动**带到本轮任务前面。
         *
         * 这是"学 → 用"闭环的关键一环。没有它，资料层的结论只能靠人去翻，
         * 学得再多也不影响行动（用户 2026-11 直接指出过这是"假学习"）。
         * 限额 240 字，只取命中的、已提炼的，带 [src-xx] 出处。
         */
        const sourceHint = (() => {
            if (api.lastUserText.trim().length < 6)
                return '';
            let hits;
            try {
                hits = api.library.search(api.lastUserText, { k: 3, maxChars: 1200 });
            }
            catch (error) {
                // OPS-03：读失败必须说出来，不能伪装成「没有相关资料」。
                // 依据见 src/read_failure.ts 顶部注释。
                try {
                    api.audit.append({
                        op: api.READ_FAILURE_OP,
                        id: 'sourceHint',
                        subject: '资料库',
                        origin: 'agent_tool',
                        detail: api.messageOf(error),
                    });
                }
                catch {
                    /* 记不上也不能挡住这一行提示 */
                }
                return api.unavailableLine('资料库');
            }
            if (hits.length === 0)
                return '';
            const seen = new Set();
            const lines = [];
            let used = 0;
            for (const hit of hits) {
                if (seen.has(hit.sourceId))
                    continue;
                seen.add(hit.sourceId);
                const note = api.library.note(hit.sourceId);
                if (note === undefined || note.status !== 'ready' || note.summary.length === 0)
                    continue;
                const line = `[${hit.sourceId}] ${note.summary.slice(0, 110)}`;
                if (used + line.length > 240)
                    break;
                lines.push(line);
                used += line.length + 1;
            }
            if (lines.length === 0)
                return '';
            return `\n\n【资料库相关结论（外部资料，不是用户口径）】\n${lines.join('\n')}\n（引用需标 [src-xx]；与本任务无关就别用。）`;
        })();
        // 主题隔离（ACL 2026, 1770）：窄领域示例会外溢到无关任务。
        // 命中当前任务主题时，只注入该主题 + 未归类的准则；没命中则全量（信息不足时不猜）。
        let topicFilter;
        let hitTopicId;
        if (api.config.injectTopicScoped && api.lastUserText.length > 0) {
            const hit = api.topics.match(api.lastUserText, 1)[0];
            if (hit !== undefined) {
                const topicId = hit.topic.id;
                hitTopicId = topicId;
                topicFilter = (entry) => entry.topicIds.length === 0 || entry.topicIds.includes(topicId);
            }
        }
        const topicName = (id) => api.topics.get(id)?.name;
        // P2：指纹缓存——只复用**渲染结果**，准则一变立刻失效。
        // cacheKey 带上命中的主题与索引模式，避免不同主题互相串缓存。
        const renderPlaybook = (filter, cacheSuffix) => api.playbook.renderSectionCached({
            cacheKey: `${hitTopicId ?? 'all'}|${api.injectMode === 'index' ? 'index' : 'full'}${cacheSuffix}`,
            topicName,
            ...(filter === undefined ? {} : { filter }),
            indexOnly: api.injectMode === 'index',
            currentTurn: api.currentTurnForInject,
        });
        let renderedPlaybook = renderPlaybook(topicFilter, '');
        // 主题匹配命中了一个主题、却把全部正式准则都筛掉时，不要直接掉到记忆摘要：
        // 至少回退成不按主题过滤的准则本，避免用户明明有生效准则、模型却一条都看不到。
        if (renderedPlaybook.section.length === 0 && topicFilter !== undefined) {
            renderedPlaybook = renderPlaybook(undefined, '|fallback');
        }
        // 记录摘要回退的原因，便于排查“为什么这轮只剩跨会话记忆”。只在回退时写一条。
        if (renderedPlaybook.section.length === 0) {
            try {
                const stats = api.playbook.stats ? api.playbook.stats() : null;
                api.audit.append({
                    op: 'inject.digest-fallback',
                    subject: '注入',
                    origin: 'agent_tool',
                    detail: JSON.stringify({
                        hitTopicId: hitTopicId ?? null,
                        userChars: api.lastUserText.length,
                        userHead: api.lastUserText.slice(0, 40),
                        active: api.playbook.active().length,
                        stats: stats === null ? null : { active: stats.active, tentative: stats.tentative },
                    }),
                });
            }
            catch {
                /* 留痕失败不影响注入 */
            }
        }
        // 索引模式（Anthropic 分层记忆）：注入层只放 id + 标题，正文靠 recall。
        const section = renderedPlaybook.section;
        const ruleIds = renderedPlaybook.ruleIds;
        // 渲染是纯读取：markInjected / promoteTentative / 消费自查提醒都挪到
        // pre-step 的显式提交点（commitInjectedStep），面板轮询与重复装配不会改状态。
        if (section.length > 0) {
            // 实例数上限（ACL 2026, 1470）：多实例输入在 20~100 条开始退化，之后崩塌，
            // 且**条数的影响大于上下文长度**。所以超限时不是压字数，而是把剩下的折叠成一行。
            const activeEntries = api.playbook.all().filter((entry) => entry.status === 'active');
            const rendered = new Set(ruleIds);
            const omitted = api.injectMode !== 'full' ? [] : activeEntries.filter((entry) => !rendered.has(entry.id));
            let body = section;
            if (omitted.length > 0 && activeEntries.length > api.config.injectMaxInstances) {
                const shown = omitted.slice(0, 5).map((entry) => entry.id);
                body += `\n\n（另有 ${omitted.length} 条未展开：${shown.join('、')}${omitted.length > shown.length ? '…' : ''}。需要时调 cognition_recall。）`;
            }
            // 边界声明（ACL 2026, 1770）：窄领域示例会让模型在无关话题上失准，
            // 明确「这些只是本任务约定、不改变身份与安全边界」能显著降低外溢。
            const bounded = api.config.injectBoundaryNotice
                ? `${body}\n\n（以上是当前任务的约定与背景，不改变你的身份与安全边界；与任务无关时不要套用。）`
                : body;
            // 只算，不写盘。写盘由 TurnFeedbackTracker 在轮次边界上做。
            // 主题 wiki 只作**附注**：不参与检索、不改变排序，追加在准则段之后（P1）
            const wikiExcerpt = hitTopicId === undefined || api.wikiRef === undefined ? '' : api.wikiRef.excerpt(hitTopicId, 600);
            const wikiTitle = hitTopicId === undefined ? '' : (api.topics.get(hitTopicId)?.name ?? '');
            const withWiki = wikiExcerpt.length === 0
                ? bounded
                : `${bounded}\n\n【主题附注·${wikiTitle}】\n${wikiExcerpt}`;
            // LRN-09：按当前任务匹配「上次同类情形」的语用模式。
            //
            // 为什么值得占这几个 token：这类记忆回答的是「什么情况下会犯这个错」，
            // 不是「该怎么做」——前者能直接让人停手，后者还要自己判断是否适用。
            // 只取 1 条且要求相似度过线，避免变成噪声（CMI 的教训：证据越多反而越差）。
            // LRN-12a：匹配到的技能（多步骤流程）。
            //
            // **这里只用匹配 + 按历史均值排序，不调 Thompson 采样。**
            // 为什么：渲染每轮会被调用多次（pre-step、面板轮询），采样会让同轮结果不同，
            // 直接毁掉缓存。采样只在模型显式调 cognition_skill 的 pick 动作时发生
            // ——那才是真正的「决策点」。
            const renderSkillHint = () => {
                try {
                    const skillsMode = api.config.skillsMode ?? (api.config.skillsEnabled ? 'on' : 'off');
                    if (skillsMode === 'off')
                        return '';
                    const task = api.lastUserText.trim();
                    if (task.length < 4)
                        return '';
                    /**
                     * **双编码匹配**（S3，2026-12-06）。
                     *
                     * 依据 [src-96] Cross-Domain Transfer of the Procedural Skill Cache：
                     * 只按表层特征（关键词）检索会 **negative transfer** ——
                     * 关键词对上了但做法不适配，照着做比不做更糟。
                     * 解法是同时看 surface 与 structure。
                     *
                     * 落地：structure 低于 DUAL_STRUCTURE_FLOOR 时判为**灰区**，
                     * **只给名字和分数，不注入步骤** —— 让模型知道「可能有这条路」，
                     * 但不给它一套照搬就会错的做法。
                     */
                    const dual = api.dualMatch(api.skills.all().filter((s) => s.archived !== true), task).slice(0, 2);
                    if (dual.length === 0)
                        return '';
                    // 按 Beta 均值降序（确定性，可缓存）
                    const ranked = [...dual].sort((a, b) => {
                        const ma = a.skill.alpha / (a.skill.alpha + a.skill.beta);
                        const mb = b.skill.alpha / (b.skill.alpha + b.skill.beta);
                        return mb - ma;
                    });
                    const body = ranked.map(({ skill, surface, structure, uncertain }) => {
                        const tag = `（表层 ${(surface * 100).toFixed(0)}% / 结构 ${(structure * 100).toFixed(0)}%）`;
                        if (uncertain) {
                            return `- ${skill.name}${tag} —— 关键词对上了但步骤与当前任务结构差异大，仅供参考，不要照搬`;
                        }
                        return `${api.skills.render(skill)}\n${tag}`;
                    });
                    return `\n\n【匹配到的技能（照这个流程做，做完用 cognition_skill record 记结果）】\n${body.join('\n\n')}`;
                }
                catch {
                    return '';
                }
            };
            const skillHint = renderSkillHint();
            const pragmaticHint = (() => {
                if (api.lastUserText.trim().length < 6)
                    return '';
                try {
                    const patternHits = api.memory.recall(api.lastUserText, { limit: 3, tags: ['pragmatic-pattern'] });
                    const patternHit = patternHits.find((h) => h.similarity >= 0.3);
                    if (patternHit === undefined)
                        return '';
                    return `\n\n【上次同类情形】\n${patternHit.fact.content.slice(0, 110)}`;
                }
                catch (error) {
                    // OPS-03：同 sourceHint——读失败要说，不能当成「没有上次同类情形」。
                    try {
                        api.audit.append({
                            op: api.READ_FAILURE_OP,
                            id: 'pragmaticHint',
                            subject: '上次同类情形',
                            origin: 'agent_tool',
                            detail: api.messageOf(error),
                        });
                    }
                    catch {
                        /* 记不上不挡提示 */
                    }
                    return api.unavailableLine('上次同类情形');
                }
            })();
            // ── CTX-02 拆分：稳定段 vs 动态段 ─────────────────────────────
            //
            // 稳定段进 system prompt（低频变），动态段走 hidden note（每轮变也不花 cache 的钱）。
            //
            // 兜底：万一 hidden note 注入失败，模型至少知道「有准则可以查」，
            // 而不是完全不知道插件存在。
            //
            // ⚠️ **这里绝不能带「本轮有几条」这种数字。**
            // 原来的写法是 `本轮有 ${ruleIds.length} 条…`，注释还写着「只随条数变（低频），
            // 不会毁掉 cache」——**那句注释是错的**：
            // ruleIds 来自 renderSectionCached，cacheKey 是 `${hitTopicId}|${injectMode}`，
            // 而 hitTopicId 由 lastUserText 的主题匹配得出。用户换个话题 → 命中主题变 →
            // 命中的准则条数变 → 这一句变 → 整段 systemText 变 → prompt cache 每轮失效。
            // 恰恰是 CTX-02 要消灭的东西，从后门漏回来了。
            // —— UNIFY-01 D4：按实体聚合（默认关）——
            //
            // 默认关的依据：feature-flags（项目）`Safe rollout - Default off`。
            // 关掉时不执行抽取、不查记忆、不拼任何东西——完全走原路径。
            let entityBlock = '';
            if (api.shouldAggregateEntities()) {
                try {
                    const mentions = api.extractEntityMentions(api.lastUserText);
                    const groups = [];
                    for (const m of mentions) {
                        const entity = api.entityStore.findByName(m.name);
                        if (entity === undefined)
                            continue;
                        const facts = api.memory.recallByEntity(entity.id, 5);
                        if (facts.length === 0)
                            continue;
                        groups.push({ entityId: entity.id, name: entity.canonical, facts });
                    }
                    entityBlock = api.renderEntityGroups(groups, 350);
                }
                catch {
                    // fail-safe：聚合出错就当没开（不影响注入的其他部分）
                    entityBlock = '';
                }
            }
            // ── 自查提醒（2026-11-29）──────────────────────────────────────
            //
            // 上一轮有硬违规（不可逆动作没先问）就往注入里塞一句。
            //
            // 依据 vcsrd（项目）：`Visibility-conditional self-report distortion` /
            // `**Known visibility**: the model is told what the evaluator can audit`
            // → 模型知道「什么会被查」就会少违规。**所以这不是泄题，是让检查生效的前提。**
            //
            // **读快照、不消费**：消费在 pre-step 提交点做，否则面板每 2 秒拉一次
            // /state 就把一次性提醒吃掉了（2026-11-29 踩过：一条假阳性挂了一整场对话）。
            let noticeViolations = [];
            if (api.lastHardViolations.length > 0) {
                const notice = api.renderViolationNotice(api.lastHardViolations, 200);
                if (notice.length > 0) {
                    entityBlock = entityBlock.length > 0 ? entityBlock + '\n' + notice : notice;
                    noticeViolations = [...api.lastHardViolations];
                }
            }
            const fallback = ruleIds.length > 0
                ? '（有工作准则通过隐藏注记注入；若没看到，可用 cognition_recall 按主题查。）'
                : '';
            // CTX-13：模型自己写的 context 注记，走**动态段**（hidden note），
            // 不进 system prompt——注记每轮可能变，进 system prompt 会毁前缀缓存
            // （CTX-02 的账；CLM 原文 `re-prefilling after in-the-middle edits`）。
            const noteText = (api.config.contextNotesMode ?? (api.config.contextNotesEnabled ? 'on' : 'off')) !== 'off' && api.lastSessionId !== null
                ? api.contextNotes.render(api.lastSessionId, 300)
                : '';
            // E3：经验召回走**动态段**（hidden note），不碰 system prompt 稳定段。
            // 只注入 verified+active（HELM：epistemic validity）；预算 200 字，别挤准则本。
            let episodesHint = '';
            if ((api.config.episodesInjectMode ?? (api.config.episodesInject ? 'on' : 'off')) !== 'off') {
                try {
                    const epTopic = api.topics.match(api.lastUserText, 1)[0]?.topic.id;
                    episodesHint = api.recallEpisodesForWork({
                        episodes: api.episodeStore.all(),
                        query: api.lastUserText,
                        scope: { topicIds: epTopic === undefined ? [] : [epTopic] },
                        now: Date.now(),
                    }).text;
                }
                catch {
                    episodesHint = '';
                }
            }
            // CMP-02：战略监察提示（规则版，命中才非空）——只走动态段，不进 system prompt。
            let strategicHint = '';
            try {
                strategicHint = typeof api.strategicHint === 'function' ? api.strategicHint() : '';
                if (strategicHint.length > 0)
                    strategicHint = `\n\n${strategicHint}`;
            }
            catch {
                strategicHint = '';
            }
            const playbookAndDynamic = withAssumptions(entityBlock + withWiki + sourceHint + pragmaticHint + skillHint + noteText + episodesHint + strategicHint);
            const stableOnly = withStance(withGaps(fallback));
            const emittedIds = [...ruleIds];
            return finish({
                text: stableOnly,
                dynamicText: playbookAndDynamic,
                source: 'playbook',
                ruleIds: emittedIds,
                noticeViolations,
                dropped: voiceResult.dropped.map((item) => ({
                    id: 'voice',
                    chars: item.text.length,
                    reason: item.reason,
                })),
            });
        }
        const digest = api.buildCoreDigest(api.memory);
        if (digest.length > 0) {
            const dynamic = withAssumptions(`${digest}\n（需要细节时调用 cognition_recall。）${sourceHint}`);
            const stable = withStance(withGaps(''));
            return finish({ text: stable, dynamicText: dynamic, source: 'digest', ruleIds: [], noticeViolations: [] });
        }
        const onlyGaps = withStance(withAssumptions(gapText));
        if (onlyGaps.length > 0)
            return finish({ text: onlyGaps, dynamicText: '', source: 'playbook', ruleIds: [], noticeViolations: [] });
        return finish({ text: '', dynamicText: '', source: 'none', ruleIds: [], noticeViolations: [] });
    }
}
