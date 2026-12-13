/**
 * src/tools.ts — 七个工具的定义
 *
 * 从 index.ts 拆出来的原因：index.ts 只该负责「接线」（建实例、注册、路由、清理），
 * 工具的参数表和执行体属于另一层关注点，混在一起会让入口文件膨胀到八百多行。
 *
 * 所有工具都是纯函数式定义，状态全部来自 deps，不持有任何自己的状态。
 */
import { TemporalMemoryStore } from "./memory.js";
import { buildRecallGuidance } from "./recall_guidance.js";
import { fuseRrf, judgeSufficiency, rankGroup, routeQuery } from "./candidate.js";
import { buildCoreDigest } from "./views.js";
import { eventIdOf, eventSiblings } from "./event_memory.js";
import { ProactiveGate } from "./proactive.js";
import { LongHorizonTaskManager } from "./task_manager.js";
import { completionNeedsEvidence } from "./task_manager.js";
import { inspectRequirement } from "./ambiguity.js";
// LINK-06：任务↔记忆互连（SEU 选择性使用）
import { filterCandidates, pickHelpfulHistory } from "./task_memory.js";
import { memoryConfidence } from "./views.js";
import { asRecord, optionalString, pick, requireString, textOutput, parseMoment } from "./util.js";
export function createTools(deps) {
    const { memory, topics, refreshEvidence, playbookRate, gapRecorder, taskManager, proactive, reflection, touch, tasksReady, config, currentReflectionMode, distillPlaybook } = deps;
    const remember = {
        name: 'cognition_remember',
        description: '写入双时态记忆；supersedes 取代旧事实（保留 id/hash，可历史召回）。返回 id、hash、残留冲突。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['text'],
            properties: {
                text: { type: 'string', description: '事实原文。' },
                subject: { type: 'string', description: '主题键，默认取冒号前短语。' },
                tags: { type: 'array', items: { type: 'string' }, description: '标签。' },
                importance: { type: 'number', description: '重要度 0..1。' },
                validFrom: { type: 'number', description: '开始为真的 Unix 毫秒。' },
                supersedes: { type: 'string', description: '被取代的旧事实 id。用返回里的 likelyConflicts 挑，别凭记忆猜。' },
                supersedeReason: { type: 'string', description: '取代理由（一句话）。带 supersedes 时强烈建议填，便于事后审计。' },
                source: {
                    type: 'string',
                    description: '来源：user/agent/test/imported，默认 agent。',
                },
                kind: {
                    type: 'string',
                    enum: ['fact', 'correction'],
                    description: 'correction = 纠正记录，会自动置顶到跨会话摘要。',
                },
                scope: {
                    type: 'string',
                    enum: ['global', 'workspace', 'session'],
                    description: '作用域，默认 global；session 自动绑定当前会话。',
                },
                scene: {
                    type: 'array',
                    items: { type: 'string' },
                    description: '场合标签（MEM-12）。空/不传 = 不限场合。常用：tech（改代码/调试）、doc（写文档/发版）、chat（闲聊）。只在某类场合成立的结论要标上，否则会被拿去别的场合用。',
                },
                decay: {
                    type: 'number',
                    description: '衰减倍率 1-10（MEM-21），默认 1。短期经验给 1（按基准半衰期淡出），持久规律给 10（慢 10 倍）。不传 = 1，行为与旧版一致。',
                },
                verbatim: {
                    type: 'string',
                    description: 'MEM-19：原始出处（用户原话/文档原文）。不传就封存 text 本身（写入时的原样）。' +
                        '传了就把这段当原文存下来，以后能核对摘要有没有写歪。' +
                        '依据 BPMA：把记忆当可变事实缓存会让 `provenance is destroyed at write time`。',
                },
                derivedFrom: {
                    type: 'object',
                    description: 'UNIFY-01：这条结论由哪几条观察推出来的，传 { observationIds: ["mem-xxx", "vrb-xxx"] }。' +
                        '观察被删除时这条命题会被标「依据不足」（连坐撤销），但不会被删。' +
                        '依据 PALIMPSEST：`withdraw conclusions whose premises are withdrawn`。' +
                        '不传就没有依据链，也就不会连坐。',
                    properties: {
                        observationIds: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['observationIds'],
                    additionalProperties: false,
                },
            },
        },
        output: textOutput,
        async execute(args, exec) {
            const input = asRecord(args);
            const text = requireString(input, 'text');
            const scopeValue = (optionalString(input, 'scope') ?? 'global');
            const agentId = exec?.agent?.id;
            const kind = optionalString(input, 'kind') ?? 'fact';
            const isCorrection = kind === 'correction';
            const rawTags = Array.isArray(input.tags) ? input.tags : [];
            const mergedTags = isCorrection ? Array.from(new Set(['correction', ...rawTags])) : rawTags;
            const rawImportance = typeof input.importance === 'number' ? input.importance : undefined;
            const supersedes = optionalString(input, 'supersedes');
            // 写入前先找候选（不改数据，只提示）：模型不必再凭记忆猜 id。
            // 已有 supersedes 时不再提示，避免噪音。
            const likelyConflicts = supersedes === undefined
                ? memory.similarLive(text, optionalString(input, 'subject'), config.conflictHintThreshold ?? 0.55, 3)
                : [];
            // MEM-19：写入时封存原文。
            //
            // 依据 BPMA（Zenodo）：把记忆当可变事实缓存会让
            // `provenance is destroyed at write time`——存了原文才能回查、才能核对摘要。
            //
            // **这里封的是 `text` 本身**（模型准备写进记忆的那段），不是用户原话。
            // 原因：工具拿不到「用户原话 ↔ 这条记忆」的确定映射（模型可能把三句话提炼成一条）。
            // 封 text 至少能保证「写入时的原样」不被后来的修改覆盖。
            // 真要存用户原话，模型可以显式传 verbatim 参数（见下）。
            const explicitVerbatim = optionalString(input, 'verbatim');
            const sealed = deps.sealVerbatim?.({
                text: explicitVerbatim ?? text,
                kind: explicitVerbatim === undefined ? 'manual' : 'user',
                ...(agentId === undefined ? {} : { sessionId: agentId }),
            });
            const fact = memory.ingest({
                content: text,
                source: optionalString(input, 'source') ?? 'agent',
                // 工具通道由代码钉死，调用方无法伪造
                origin: 'agent_tool',
                ...pick(input, ['subject', 'validFrom', 'supersedes', 'supersedeReason']),
                ...(mergedTags.length > 0 ? { tags: mergedTags } : {}),
                // MEM-12：场合标签原样透传。空数组/非数组都当「不限场合」。
                ...(Array.isArray(input.scene) && input.scene.length > 0
                    ? { scene: input.scene.filter((s) => typeof s === 'string' && s.trim().length > 0).map((s) => s.trim()) }
                    : {}),
                importance: isCorrection ? Math.max(0.85, rawImportance ?? 0) : rawImportance,
                // MEM-21：衰减倍率原样透传（ingest 里会夹回 1-10）。
                ...(typeof input.decay === 'number' ? { decay: input.decay } : {}),
                ...(sealed === undefined ? {} : { rawId: sealed }),
                // UNIFY-01：断言者**引擎自动填**，不靠模型传。
                //
                // 依据 W3C PROV："records who asserted the lineage" / "accountable assertion"。
                //
                // 为什么自动填而不是让模型传：模型不知道自己的 id（agentId 是宿主给的），
                // 而且这是**引擎该负责的溯源**，不是模型的职责。
                //
                // kind 固定 'agent'：走到这里说明是通过工具写的，行为主体是 agent。
                // 「用户亲口说的」靠 `source: 'user'` 表达（那是**内容来源**，不是**断言者**）。
                assertedBy: {
                    kind: 'agent',
                    ...(agentId === undefined ? {} : { id: agentId }),
                },
                // derivedFrom 让模型可以显式传（它知道依据哪几条原文）
                ...(Array.isArray(input.derivedFrom)
                    ? {
                        derivedFrom: {
                            observationIds: input.derivedFrom.filter((x) => typeof x === 'string'),
                        },
                    }
                    : {}),
                scope: scopeValue,
                ...(scopeValue === 'session' && agentId !== undefined ? { sessionId: agentId } : {}),
            });
            // 重建多级图式层次（CAM 的 run_hierarchy）；图很小，成本可忽略
            touch();
            // 沉积层：只有真实取代才可能产生一次熏习（纯补充不会进来）
            if (supersedes !== undefined) {
                try {
                    deps.sedimentObserve?.(supersedes, fact.id, optionalString(input, 'supersedeReason'));
                }
                catch {
                    /* 沉积层失败不能影响记忆写入 */
                }
            }
            return JSON.stringify({
                stored: {
                    id: fact.id,
                    subject: fact.subject,
                    hash: fact.hash,
                    validFrom: fact.validFrom,
                    validTo: fact.validTo,
                    recordedAt: fact.recordedAt,
                },
                superseded: supersedes ?? null,
                // REF-08：agent 想取代用户亲口说的记忆时，引擎拦下了，必须让模型看见。
                // 依据 Instruction Hierarchy：`Build defenses that do not depend on the
                // hierarchy holding`——规则在引擎层生效，模型只是被告知结果。
                ...(fact.reviewRequired === undefined
                    ? {}
                    : {
                        reviewRequired: fact.reviewRequired,
                        reviewHint: '这条取代被引擎拦下了：目标记忆是用户亲口说的（source=user），agent 不能单方面盖掉它。' +
                            '两条现在并存。要改请让用户自己确认，或明确说明这是用户要求的修改。',
                    }),
                ...(likelyConflicts.length === 0 ? {} : { likelyConflicts }),
                ...(likelyConflicts.length === 0
                    ? {}
                    : {
                        hint: '有语义相近的现存记忆（见 likelyConflicts）。如果这条是在纠正/更新它们，' +
                            '请用 supersedes=<id> + supersedeReason=<为什么> 重写一次；如果只是补充，忽略本提示即可。',
                    }),
                conflicts: memory.conflicts(),
                memory: memory.stats(),
            });
        },
    };
    const recall = {
        name: 'cognition_recall',
        description: '召回记忆。strict 当前真值 / historical 该时刻为真 / belief 当时已知 / associative 联想（不过滤时间）。render 走 Inline&Spill，expand 按图式带关联。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['query'],
            properties: {
                query: { type: 'string', description: '检索语句。' },
                mode: {
                    type: 'string',
                    enum: ['strict', 'historical', 'belief', 'associative'],
                    description: '口径，默认 strict。',
                },
                validTime: {
                    type: ['number', 'string'],
                    description: 'historical 的时刻。可给人话："3天前" / "昨天" / "2026-11-01" / "2小时前"；也可给毫秒。不给则取当前时刻。',
                },
                recordedTime: {
                    type: ['number', 'string'],
                    description: 'belief 的时刻（那时我已知什么）。格式同 validTime。',
                },
                limit: { type: 'number', description: '条数，默认 5。' },
                subject: { type: 'string', description: '限定主题。' },
                tags: { type: 'array', items: { type: 'string' }, description: '标签（全含）。' },
                render: { type: 'boolean', description: '近期给正文，久远只给 ID。' },
                inlineChars: { type: 'number', description: 'render 单条上限，默认 240。' },
                expand: { type: 'boolean', description: '带出同图式关联。' },
                fuse: {
                    type: 'boolean',
                    description: 'LINK-08b：三路融合召回（记忆/资料/准则）。先按 query 意图路由只查相关的路，多路命中才用 RRF 融合，并给出「够不够」的充分性判断。默认 false = 只查记忆（老行为）。',
                },
                scope: {
                    type: 'string',
                    enum: ['all', 'global', 'workspace', 'session'],
                    description: '作用域，默认 all。',
                },
            },
        },
        output: textOutput,
        async execute(args, exec) {
            const input = asRecord(args);
            const query = requireString(input, 'query');
            const rawMode = optionalString(input, 'mode') ?? 'strict';
            if (rawMode !== 'strict' && rawMode !== 'historical' && rawMode !== 'belief' && rawMode !== 'associative') {
                throw new Error('mode 只能是 strict / historical / belief / associative');
            }
            const agentId = exec?.agent?.id;
            const options = {
                mode: rawMode,
                ...pick(input, ['limit', 'subject', 'tags', 'inlineChars', 'scope']),
                ...(parseMoment(input.validTime) === undefined ? {} : { validTime: parseMoment(input.validTime) }),
                ...(parseMoment(input.recordedTime) === undefined ? {} : { recordedTime: parseMoment(input.recordedTime) }),
                ...(agentId === undefined ? {} : { sessionId: agentId }),
            };
            // S8 检索度量：记下这次召回（render 分支也一样要记，否则少一半样本）
            const logRecall = (rows, rendered) => {
                try {
                    deps.onRecall?.({
                        query,
                        mode: rawMode,
                        ids: rows.map((row) => row.fact.id),
                        scores: rows.map((row) => (typeof row.score === 'number' ? row.score : 0)),
                        count: rows.length,
                        ...(rendered ? { rendered: true } : {}),
                    });
                }
                catch {
                    /* 记日志失败不影响召回 */
                }
            };
            // LINK-08b：三路融合召回。先路由再融合（依据 Azure 动态知识源路由 / ORDER / Learning to Route）：
            // 不无脑查所有源，先按 query 线索只查相关的路；一个都没命中时默认记忆路。
            if (input.fuse === true) {
                const routes = routeQuery(query);
                const lim = typeof input.limit === 'number' ? Math.max(1, Math.floor(input.limit)) : 5;
                const groups = [];
                const counts = {};
                if (routes.memory) {
                    const hits = memory.recall(query, { ...options, limit: lim });
                    counts.memory = hits.length;
                    if (hits.length > 0) {
                        groups.push(hits.map((h) => ({
                            kind: 'memory',
                            id: h.fact.id,
                            rawScore: typeof h.score === 'number' ? h.score : 0,
                            text: String(h.fact.content ?? '').slice(0, 200),
                        })));
                    }
                }
                if (routes.source && deps.searchSources !== undefined) {
                    const hits = deps.searchSources(query, lim);
                    counts.source = hits.length;
                    if (hits.length > 0) {
                        groups.push(hits.map((h) => ({ kind: 'source', id: h.id, rawScore: h.score, text: h.text.slice(0, 200) })));
                    }
                }
                if (routes.rule && deps.searchPlaybook !== undefined) {
                    const hits = deps.searchPlaybook(query, lim);
                    counts.rule = hits.length;
                    if (hits.length > 0) {
                        groups.push(hits.map((h) => ({ kind: 'rule', id: h.id, rawScore: h.score, text: h.text.slice(0, 200) })));
                    }
                }
                const ranked = groups.map((g) => rankGroup(g));
                const nonEmpty = ranked.filter((g) => g.length > 0);
                const fused = nonEmpty.length >= 2
                    ? fuseRrf(groups)
                    : (nonEmpty[0] ?? []).map((c) => ({ ...c, fused: c.rawScore, seenIn: [c.kind] }));
                const candidates = fused.slice(0, lim);
                const verdict = judgeSufficiency(query, candidates.map((c) => ({ content: c.text })));
                return JSON.stringify({ routes, counts, candidates, sufficiency: verdict });
            }
            if (input.render === true) {
                logRecall(memory.recall(query, options), true);
                return JSON.stringify(memory.render(query, options));
            }
            const hits = memory.recall(query, options);
            logRecall(hits, false);
            // 顺藤摸瓜（expand）：把命中记忆的同主题其他记忆一并带出。
            // 联想模式（associative）自动带上这个扩展。
            // 这是"主题是适用范围键"的直接应用——同主题就同场景，值得一起看。
            let related = [];
            // RET-10：沿 links 的一跳扩展（最多 2 条、≤60 字摘要、跳死链）。
            let oneHop = [];
            // StructMem：按共享时间锚重建的同一事件的其他条目（式4）。
            let eventSiblingsOut = [];
            if ((input.expand === true || rawMode === 'associative') && hits.length > 0) {
                const topicIds = new Set(hits.flatMap((hit) => hit.fact.topicIds));
                const hitIds = new Set(hits.map((hit) => hit.fact.id));
                if (topicIds.size > 0) {
                    related = memory
                        .all()
                        .filter((fact) => fact.deletedAt === undefined && !hitIds.has(fact.id))
                        .filter((fact) => fact.topicIds.some((id) => topicIds.has(id)))
                        .slice(0, 5)
                        .map((fact) => fact.content);
                }
                // RET-10：依据 CMI（arXiv:2610.36308）——证据 64→512 tokens 准确率 45%→32%，
                // 所以扩展刻意极小：2 条、每条一行摘要、只走活链、只走一跳不传递闭包。
                try {
                    oneHop = memory.expandOneHop(hits.map((hit) => hit.fact.id), { limit: 2, maxChars: 60 });
                }
                catch {
                    /* 扩展失败不影响召回主结果 */
                }
                // StructMem（ACL 2026, arXiv:2604.21748）§3.2 式(4)：按共享时间锚重建事件。
                //
                // 与上面的 expandOneHop **互补，不是重复**：
                //   - expandOneHop 走**写时建的显式链**（A-MEM 的 links）——「我知道这两条有关系」
                //   - 这里走**读时按 τ 重建**——「这两条是同一轮里一起发生的」
                //
                // 论文的价值点正在这里：`This temporal coupling enables reconstruction of complete
                // factual-relational events during retrieval.` 一条事实单独看可能没意义，
                // 跟同一轮的另一条一起看才完整。
                //
                // 上限照 RET-10 的教训（CMI：扩太多反而降准确率），只带 3 条、只给摘要。
                try {
                    const hitFacts = hits.map((hit) => hit.fact);
                    const seen = new Set(hitFacts.map((fact) => fact.id));
                    for (const fact of hitFacts) {
                        if (eventSiblingsOut.length >= 3)
                            break;
                        const siblings = eventSiblings(fact, memory.all(), { limit: 3, exclude: seen });
                        for (const sibling of siblings) {
                            if (eventSiblingsOut.length >= 3)
                                break;
                            seen.add(sibling.id);
                            eventSiblingsOut.push({
                                id: sibling.id,
                                eventId: eventIdOf(sibling),
                                summary: sibling.content.length > 60 ? `${sibling.content.slice(0, 57)}…` : sibling.content,
                                perspective: sibling.perspective === 'relation' ? 'relation' : 'fact',
                            });
                        }
                    }
                }
                catch {
                    /* 事件扩展失败不影响召回主结果 */
                }
            }
            // 召回会给命中项加激活量（"用进废退"的入口）。这些改动必须落盘，
            // 否则重启后 activation 回到旧值，"越常用越牢"只在内存里成立一次。
            if (hits.length > 0)
                touch();
            // 解读层（HyperHarness 的 apply 段，arXiv:2611.29062 式 3）。
            //
            // 放在 hits **前面**：让模型先读到「这批证据该怎么看」，
            // 再看具体内容。放在后面等于让它先形成印象再看到提醒，效果差。
            //
            // 只陈述数据事实（几条被取代、分数差多少、跨几个主题），
            // 不猜用户意图、不替模型下结论。
            const guidance = buildRecallGuidance(hits.map((hit) => ({
                id: hit.fact.id,
                subject: hit.fact.subject,
                score: hit.score,
                confidence: memoryConfidence(hit.fact),
                ...(hit.fact.validFrom === undefined ? {} : { validFrom: hit.fact.validFrom }),
                ...(hit.fact.validTo === undefined ? {} : { validTo: hit.fact.validTo }),
                ...(hit.fact.supersededBy === undefined ? {} : { supersededBy: hit.fact.supersededBy }),
            })));
            return JSON.stringify({
                mode: rawMode,
                count: hits.length,
                guidance,
                ...(related.length === 0 ? {} : { related }),
                // RET-10：一跳扩展出来的邻居（只给 id + 标题 + 一行摘要，正文让它自己再取）
                ...(oneHop.length === 0 ? {} : { oneHop }),
                // StructMem（ACL 2026）：同一事件（同一轮/同一次工具调用/同一时间桶）里的其他条目。
                // 这是「按时间锚重建事件」，不是「按语义相似扩展」——所以给 eventId，
                // 让模型看得出这几条是「一起发生的」，而不是「碰巧相关」。
                ...(eventSiblingsOut.length === 0 ? {} : { sameEvent: eventSiblingsOut }),
                hits: hits.map((hit) => ({
                    id: hit.fact.id,
                    subject: hit.fact.subject,
                    content: hit.fact.content,
                    score: Number(hit.score.toFixed(4)),
                    similarity: Number(hit.similarity.toFixed(4)),
                    decay: Number(hit.decay.toFixed(4)),
                    validFrom: hit.fact.validFrom,
                    validTo: hit.fact.validTo,
                    supersededBy: hit.fact.supersededBy,
                    confidence: memoryConfidence(hit.fact),
                    // LINK-05：把出处锚一起带出来（原来召回不返回 anchor，是「功能断连」）。
                    //
                    // MEM-09 写入时存了 anchor（含 quote 逐字引文），MEM-10 有 /memory/source
                    // 能反查原文——但召回时不返回，模型看到一条记忆却不知道它凭什么这么说。
                    //
                    // 依据：CIMA（Zenodo 20146160）Every published answer either cites markers
                    // that resolve to specific source spans；memcite No evidence, no memory …
                    // the citation is automatically re-validated. Stale memories get flagged, not
                    // silently served；EvidenT（EMNLP 2026）preserve source-span traceability。
                    //
                    // 没有锚就明说 no-anchor，不假装有依据。
                    anchor: hit.fact.anchor === undefined
                        ? { status: 'no-anchor', note: '这条记忆没有出处（写入时没带锚）' }
                        : {
                            type: hit.fact.anchor.type,
                            ref: hit.fact.anchor.ref,
                            quote: hit.fact.anchor.quote,
                            // ok / gone / unverified。gone 要让人看见，不能当没事。
                            status: deps.verifyAnchor?.(hit.fact.anchor) ?? 'unverified',
                            ...(deps.verifyAnchor === undefined
                                ? { note: '未配置锚校验，无法确认原文是否还在' }
                                : {}),
                        },
                })),
            });
        },
    };
    const reflect = {
        name: 'cognition_reflect',
        description: '三段式辩证反思：THESIS → 对抗性 ANTITHESIS（CONTRADICTION/EVIDENCE 成对）→ SYNTHESIS，严格串行。给 draft 则跳过第一步；save 存结论。action=playbook 时改为「准则蒸馏」：从记忆提炼跨会话可复用的工作准则，候选进待审队列（需真实模型）。默认关闭，设置页开启。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['query'],
            properties: {
                query: { type: 'string', description: '要反思的问题；playbook/rate 时随便填。' },
                ruleId: { type: 'string', description: 'rate 用：准则 id。' },
                usageKind: { type: 'string', description: 'rate 用：applied/appliedGood/appliedBad/missed/userCorrected。appliedGood/appliedBad 属于自报，只留痕，不参与准则升降级。' },
                evidence: { type: 'string', description: 'rate 用：自报 appliedGood / appliedBad 时必填，至少 8 个字的具体依据（可核对的事实，不是「感觉不错」）。' },
                action: {
                    type: 'string',
                    enum: ['reflect', 'playbook', 'rate', 'gap'],
                    description: 'playbook = 从记忆里提炼可复用的工作准则（需要真实模型，候选进待审）；默认 reflect = 三段式辩证反思。',
                },
                draft: { type: 'string', description: '已有回答；给了就跳过第一步，直接批评并合成。' },
                save: { type: 'boolean', description: '把 synthesis 存成记忆（subject=结论:问题）。' },
            },
        },
        output: textOutput,
        async execute(args) {
            const input = asRecord(args);
            const query = requireString(input, 'query');
            // 准则蒸馏：一条独立用途，不走三段式
            // 分项打标：记到对应分项，而不是笼统 +/-1
            // 卡壳即记：把「我不知道什么」登记下来，下次针对性补
            if (optionalString(input, 'action') === 'gap') {
                const text = optionalString(input, 'query') ?? '';
                if (text.trim().length === 0)
                    throw new Error('gap 需要 query 说明缺什么');
                if (gapRecorder === undefined)
                    throw new Error('缺口登记不可用：插件未初始化');
                const result = gapRecorder(text, optionalString(input, 'draft'));
                touch();
                return JSON.stringify(result);
            }
            if (optionalString(input, 'action') === 'rate') {
                const ruleId = requireString(input, 'ruleId');
                const kind = optionalString(input, 'usageKind') ?? 'applied';
                const allowed = ['applied', 'appliedGood', 'appliedBad', 'missed', 'userCorrected'];
                if (!allowed.includes(kind))
                    throw new Error(`usageKind 只能是 ${allowed.join(' / ')}`);
                if (playbookRate === undefined)
                    throw new Error('打标不可用：插件未初始化');
                // 自报必须带可核对的具体依据：没有 evidence 的「用得好」只是一句自我感觉，
                // 而把打分权交给被评对象就是在给它刷分的激励（arXiv:2511.23092）。
                // 这条 evidence 只作为线索留痕，不参与准则生死判断。
                const evidence = (optionalString(input, 'evidence') ?? '').trim();
                if (kind === 'appliedGood' || kind === 'appliedBad') {
                    if (evidence.length < 8) {
                        throw new Error('自报 appliedGood / appliedBad 必须带 evidence（至少 8 个字的具体依据，如「用户说这次结果对了」）');
                    }
                }
                if (!playbookRate(ruleId, kind, evidence.length > 0 ? evidence : (optionalString(input, 'draft') ?? ''))) {
                    throw new Error(`准则不存在：${ruleId}`);
                }
                touch();
                return JSON.stringify({ ruleId, usageKind: kind, ok: true, countedAs: 'self-report' });
            }
            if (optionalString(input, 'action') === 'playbook') {
                if (distillPlaybook === undefined)
                    throw new Error('准则蒸馏不可用：插件未初始化');
                const result = await distillPlaybook({ maxCandidates: 5 });
                touch();
                return JSON.stringify(result);
            }
            const draft = optionalString(input, 'draft');
            const result = draft === undefined
                ? await reflection.reflect(query)
                : await reflection.reflectDraft(query, draft);
            const saved = input.save === true ? deps.persistReflection(result) : undefined;
            if (saved !== undefined)
                touch();
            // 只回真正有用的四块：transcript 会把三段再抄一遍，phases 恒为固定顺序，durationMs 对模型无用。
            return JSON.stringify({
                query: result.query,
                ...(currentReflectionMode?.() === 'local'
                    ? { warning: '⚠️ 本地占位输出：未调用模型，内容为固定模板，不可作为判断依据' }
                    : {}),
                thesis: result.thesis,
                contradictions: result.contradictions,
                synthesis: result.synthesis,
                ...(saved === undefined ? {} : { saved: { id: saved.id, subject: saved.subject } }),
            });
        },
    };
    const state = {
        name: 'cognition_state',
        description: '查看认知引擎状态：记忆库统计、主题分布、待办与跨会话摘要。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {},
        },
        output: textOutput,
        async execute() {
            return JSON.stringify({
                memory: memory.stats(),
                /** 同一 subject 下同时有效的互斥事实（记忆层冲突）。 */
                memoryConflicts: memory.conflicts().map((item) => ({
                    leftPreview: memory.get(item.leftId)?.content.slice(0, 120) ?? '',
                    rightPreview: memory.get(item.rightId)?.content.slice(0, 120) ?? '',
                    subject: item.subject,
                    leftId: item.leftId,
                    rightId: item.rightId,
                })),
                /**
                 * 按主题分组的矛盾：同一主题下的记忆之间存在互斥。
                 *
                 * 这是原「图式间矛盾边」的重实现——不依赖任何图结构，
                 * 直接用 memory.conflicts() 的结果按 topicIds 分组。
                 */
                topicTensions: (() => {
                    const conflicts = memory.conflicts();
                    if (conflicts.length === 0)
                        return [];
                    const byId = new Map(memory.all().map((fact) => [fact.id, fact]));
                    return topics
                        .active()
                        .map((topic) => {
                        const pairs = conflicts.filter((c) => {
                            const left = byId.get(c.leftId);
                            const right = byId.get(c.rightId);
                            return (left !== undefined &&
                                right !== undefined &&
                                left.topicIds.includes(topic.id) &&
                                right.topicIds.includes(topic.id));
                        });
                        return { topicId: topic.id, name: topic.name, count: pairs.length };
                    })
                        .filter((item) => item.count > 0);
                })(),
                /** 跨会话核心记忆块（≤400 字）。 */
                digest: buildCoreDigest(memory),
                tasks: {
                    pending: taskManager.get_pending_tasks().length,
                    due: taskManager.check_due_tasks().length,
                },
                proactive: {
                    pending: proactive.pending().length,
                    recordOnly: proactive.isRecordOnly,
                },
            });
        },
    };
    const forget = {
        name: 'cognition_forget',
        description: '删除记忆。默认是**软删除（可恢复）**——数据保留、从所有召回口径隐藏，可用 restore 撤回；' +
            '确认要彻底删才传 purge:true（不可恢复）。至少给一个条件：id 单条 / source 按来源批量 / subject 按主题批量。' +
            '依据：Always-On Agents 综述（arXiv:2606.30306）指出 agent 系统普遍缺 rollback handle，' +
            '删除类副作用无法追溯修复；故默认留撤销窗口。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                id: { type: 'string', description: '事实 id。' },
                source: { type: 'string', description: '来源，如 test / reflection / agent。' },
                subject: { type: 'string', description: '主题。' },
                restore: { type: 'boolean', description: '恢复之前软删除的记忆（需给 id）。' },
                purge: { type: 'boolean', description: '物理彻底删除，不可恢复。默认 false = 软删除可恢复。' },
            },
        },
        output: textOutput,
        async execute(args) {
            const input = asRecord(args);
            const id = optionalString(input, 'id');
            const source = optionalString(input, 'source');
            const subject = optionalString(input, 'subject');
            const restore = input.restore === true;
            const purge = input.purge === true;
            // 恢复分支：只按 id 恢复一条软删除记忆
            if (restore) {
                if (id === undefined)
                    throw new Error('restore 需要给 id');
                const ok = memory.restoreDeleted(id);
                touch();
                return JSON.stringify({ restored: ok ? 1 : 0, memory: memory.stats() });
            }
            if (id === undefined && source === undefined && subject === undefined) {
                throw new Error('cognition_forget 需要至少一个条件：id / source / subject（或 restore:true + id）');
            }
            let removed = 0;
            if (purge) {
                if (id !== undefined)
                    removed += memory.remove(id) ? 1 : 0;
                if (source !== undefined)
                    removed += memory.removeBySource(source);
                if (subject !== undefined)
                    removed += memory.removeBySubject(subject);
            }
            else {
                // S2b：默认可逆——软删除，数据保留，restore 可撤回
                if (id !== undefined)
                    removed += memory.softDelete(id) ? 1 : 0;
                if (source !== undefined)
                    removed += memory.softDeleteBySource(source);
                if (subject !== undefined)
                    removed += memory.softDeleteBySubject(subject);
            }
            // 删了记忆就要重算准则证据链，否则依赖它的准则会变成「没有主人的结论」
            if (removed > 0)
                refreshEvidence?.();
            touch();
            return JSON.stringify({
                removed,
                mode: purge ? 'purge' : 'soft',
                undoable: !purge,
                ...(purge ? {} : { hint: '软删除，可用 cognition_forget({restore:true, id}) 撤回' }),
                memory: memory.stats(),
            });
        },
    };
    const cognitionContext = {
        name: 'cognition_context',
        description: '新会话开头先调：核心记忆摘要 + 各主题下进行中的事。' +
            'action=note 时可追加一条「我对上下文的注记」（只追加，不能中间插入或删除单条）；' +
            'action=clear 清空本会话注记。注记会出现在下一轮的隐藏注记里。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            properties: {
                action: {
                    type: 'string',
                    enum: ['read', 'note', 'clear'],
                    description: 'read（默认）：读摘要与进行中的事；note：追加一条注记；clear：清空本会话注记。',
                },
                note: {
                    type: 'string',
                    description: 'action=note 时的注记内容（≤200 字）。写「什么该保留 / 什么可以丢」这类自我提醒，不要写成对用户的承诺。',
                },
            },
        },
        output: textOutput,
        async execute(args = {}) {
            const action = args.action ?? 'read';
            // CTX-13：写注记。**只追加，不插入**——CLM 原文 `re-prefilling after in-the-middle
            // edits`，中间编辑会毁前缀缓存，所以这里刻意不提供「按位置编辑」。
            if (action === 'note' || action === 'clear') {
                if (deps.contextNotes === undefined) {
                    return JSON.stringify({
                        ok: false,
                        reason: 'context 注记功能未开启（需要在配置里启用 contextNotesEnabled）',
                    });
                }
                const sessionId = deps.currentSessionId?.() ?? null;
                if (sessionId === null) {
                    return JSON.stringify({ ok: false, reason: '拿不到当前会话 id，注记按会话隔离，无法写入' });
                }
                if (action === 'clear') {
                    const cleared = deps.contextNotes.clear(sessionId);
                    return JSON.stringify({ ok: true, action: 'clear', cleared });
                }
                const text = (args.note ?? '').trim();
                if (text.length === 0) {
                    return JSON.stringify({ ok: false, reason: 'action=note 时必须给 note' });
                }
                const result = deps.contextNotes.append(sessionId, text);
                return JSON.stringify({
                    ok: true,
                    action: 'note',
                    stored: result.text,
                    count: result.count,
                    ...(result.dropped ? { note: '注记已满，最旧的一条被挤掉' } : {}),
                    effect: '下一轮的隐藏注记里会出现；不进 system prompt（保缓存）。',
                });
            }
            const digest = buildCoreDigest(memory);
            // 进行中的事按主题归拢：任务不是独立台账，挂在主题下。
            const pending = tasksReady === undefined ? [] : await tasksReady.then(() => taskManager.get_pending_tasks());
            const byTopic = new Map();
            for (const task of pending) {
                for (const topicId of task.topicIds ?? []) {
                    const list = byTopic.get(topicId) ?? [];
                    list.push(task.description);
                    byTopic.set(topicId, list);
                }
            }
            const ongoing = [...byTopic.entries()].map(([topicId, items]) => ({
                topic: topics.get(topicId)?.name ?? topicId,
                items,
            }));
            const loose = pending.filter((task) => (task.topicIds ?? []).length === 0).map((task) => task.description);
            // 顺带把已有注记读回来，模型才知道自己写过什么
            const sessionId = deps.currentSessionId?.() ?? null;
            const notes = sessionId === null || deps.contextNotes === undefined ? [] : deps.contextNotes.list(sessionId);
            return JSON.stringify({
                digest,
                empty: digest.length === 0 && pending.length === 0 && notes.length === 0,
                total: memory.stats().total,
                ...(ongoing.length === 0 ? {} : { ongoing }),
                ...(loose.length === 0 ? {} : { unclassifiedTasks: loose }),
                ...(notes.length === 0 ? {} : { contextNotes: notes.map((item) => item.text) }),
            });
        },
    };
    const manageLongTask = {
        name: 'manage_long_task',
        description: '记录跨会话没做完的事，挂到主题下。create/update/list/due/delete。' +
            '用户说「先做一半」「明天继续」或明显要分多轮时用 create，并传 topicIds；一次能说完的小事不要建。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['action'],
            properties: {
                action: {
                    type: 'string',
                    enum: ['create', 'update', 'list', 'due', 'delete'],
                    description: '操作。',
                },
                description: { type: 'string', description: 'create：任务目标。' },
                id: { type: 'string', description: 'update / delete：任务 id。' },
                status: {
                    type: 'string',
                    enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED'],
                    description: 'update：新状态。',
                },
                context: { type: 'string', description: 'update：追加线索，换行分隔。' },
                evidence: {
                    type: 'string',
                    description: 'update 到 COMPLETED 时必填：可核对的完成证据（文件路径 / 命令输出摘要 / 链接）。' +
                        '没有证据只能停在 IN_PROGRESS（依据 ACL 2026 best paper：模型系统性幻觉「已完工」）。',
                },
                startAt: { type: 'number', description: 'create：任务开始时间（毫秒）。' },
                order: { type: 'number', description: 'create：排序号，小的在前。' },
                parallel: { type: 'boolean', description: 'create：是否与相邻任务并行推进。' },
                expiresAt: {
                    type: 'number',
                    description: 'create：到期时间（毫秒）。到期未完成会自动转 EXPIRED 并下沉为一条普通记忆，不删除。',
                },
            },
        },
        output: textOutput,
        async execute(args) {
            await tasksReady;
            const input = asRecord(args);
            const action = requireString(input, 'action');
            switch (action) {
                case 'create': {
                    const task = await taskManager.create_task(requireString(input, 'description'), {
                        ...(typeof input.startAt === 'number' ? { startAt: input.startAt } : {}),
                        ...(typeof input.endAt === 'number' ? { endAt: input.endAt } : {}),
                        ...(typeof input.order === 'number' ? { order: input.order } : {}),
                        ...(typeof input.parallel === 'boolean' ? { parallel: input.parallel } : {}),
                        ...(typeof input.expiresAt === 'number' ? { expiresAt: input.expiresAt } : {}),
                        ...(Array.isArray(input.topicIds)
                            ? { topicIds: input.topicIds.map(String).filter((x) => x.length > 0) }
                            : {}),
                    });
                    // LINK-06（SEU）：新建任务时只挑「同类 + 相似」的少量历史经验，不把历史全塞。
                    // PATH-Bench（arXiv:2608.01149）：`admitting helpful items while filtering
                    // out potential interference`。
                    let helpfulHistory = [];
                    try {
                        helpfulHistory = pickHelpfulHistory(task.description, taskManager.all().filter((t) => t.id !== task.id && t.status === 'COMPLETED'), task.topicIds ?? [], 3);
                    }
                    catch {
                        /* 历史经验取不到不影响建任务 */
                    }
                    return JSON.stringify({
                        task,
                        store: taskManager.path,
                        ...(helpfulHistory.length === 0 ? {} : { helpfulHistory }),
                    });
                }
                case 'update': {
                    const id = requireString(input, 'id');
                    const rawStatus = requireString(input, 'status');
                    if (rawStatus !== 'PENDING' && rawStatus !== 'IN_PROGRESS' && rawStatus !== 'COMPLETED') {
                        throw new Error('status 只能是 PENDING / IN_PROGRESS / COMPLETED');
                    }
                    const clue = optionalString(input, 'context');
                    // 完成必须有证据。目的论偏差（ACL 2026 最佳论文）：模型会系统性幻觉"已完成"，
                    // 即使文本明确说没完成。所以"完成"这个动作必须能被外部核对。
                    const evidence = (optionalString(input, 'evidence') ?? '').trim();
                    if (completionNeedsEvidence(rawStatus, evidence)) {
                        throw new Error('标记 COMPLETED 需要 evidence（至少 8 个字：文件路径 / 命令输出 / 链接）。' +
                            '没有证据请先记 IN_PROGRESS——"做完了"和"验证过"是两件事。');
                    }
                    const mergedClue = evidence.length > 0
                        ? [...(clue === undefined ? [] : clue.split(/\r?\n/)), `完成证据：${evidence}`]
                        : (clue === undefined ? undefined : clue.split(/\r?\n/));
                    const task = await taskManager.update_task_progress(id, rawStatus, mergedClue);
                    // LINK-06（SEU）：完成时**不自动写记忆**——PATH-Bench 明确否掉那个简单做法。
                    // 先提炼候选，再过滤（重复/太短/与证据冲突），只返回「可以落库的」。
                    // 模型看到 accepted 后自己决定要不要 cognition_remember，插件不替它写。
                    let memoryCandidates;
                    if (rawStatus === 'COMPLETED' && evidence.length > 0) {
                        try {
                            // 候选来源：任务描述 + 完成证据（这两样才是可复用的部分）
                            const raw = [];
                            const desc = task.description.trim();
                            if (desc.length >= 12)
                                raw.push({ text: `任务经验：${desc}`, taskId: task.id });
                            if (evidence.length >= 12)
                                raw.push({ text: `完成要点：${evidence}`, taskId: task.id });
                            const outcome = filterCandidates(raw, memory.all().map((f) => f.content), evidence);
                            memoryCandidates = { accepted: outcome.accepted, rejected: outcome.rejected };
                        }
                        catch {
                            /* 提炼失败不影响任务更新 */
                        }
                    }
                    return JSON.stringify({
                        task,
                        store: taskManager.path,
                        ...(memoryCandidates === undefined ? {} : { memoryCandidates }),
                    });
                }
                case 'list': {
                    return JSON.stringify({
                        pending: taskManager.get_pending_tasks(),
                        all: taskManager.all(),
                        store: taskManager.path,
                    });
                }
                case 'due': {
                    return JSON.stringify({
                        heartbeatHours: config.heartbeatHours,
                        due: taskManager.check_due_tasks(),
                    });
                }
                case 'delete': {
                    const id = requireString(input, 'id');
                    const removed = await taskManager.delete_task(id);
                    return JSON.stringify({ removed, store: taskManager.path });
                }
                default: {
                    throw new Error(`未知 action：${action}`);
                }
            }
        },
    };
    // LRN-12a：技能层。多步骤流程固化成 skill，选择走 Thompson bandit（MAGE-03）。
    const skill = {
        name: 'cognition_skill',
        description: '技能库：多步骤流程（比如「发版流程」「照片文档整理」）。' +
            '动作：list 列全部 / match 按任务找相关的 / pick 用 Thompson 采样选一个 / ' +
            'record 记这次用得成功还是失败 / add 手工加 / propose 从成功轨迹提议。' +
            '**技能是自然语言步骤，不是可执行代码**——照着做，别指望它自己跑。' +
            '依据 Voyager（2305.16291）：技能库能让能力快速复利、缓解灾难性遗忘。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['action'],
            properties: {
                action: {
                    type: 'string',
                    enum: ['list', 'match', 'pick', 'record', 'add', 'propose'],
                    description: '要做什么。',
                },
                task: { type: 'string', description: 'match/pick 用：当前任务原话。' },
                id: { type: 'string', description: 'record 用：技能 id。' },
                outcome: {
                    type: 'string',
                    enum: ['success', 'failure', 'neutral'],
                    description: 'record 用：这次用得怎么样。neutral = 用了但不知道好不好。',
                },
                name: { type: 'string', description: 'add 用：技能名（短）。' },
                trigger: { type: 'string', description: 'add 用：什么任务算匹配（写关键词，空格分隔）。' },
                steps: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'add 用：有序步骤。最多 12 条。',
                },
                doneWhen: { type: 'string', description: 'add 用：完成标志。' },
            },
        },
        output: textOutput,
        async execute(args) {
            const input = asRecord(args);
            const action = requireString(input, 'action');
            const store = deps.skills;
            if (store === undefined) {
                return JSON.stringify({ error: '技能层没启用（配置里没有 skills）' });
            }
            touch();
            switch (action) {
                case 'list':
                    return JSON.stringify({ skills: store.list() });
                case 'match': {
                    const task = requireString(input, 'task');
                    return JSON.stringify({ matched: store.match(task) });
                }
                case 'pick': {
                    const task = requireString(input, 'task');
                    // MAGE-03：Thompson 采样在这里发生（真正的决策点），不在每轮渲染里。
                    const r = store.pick(task);
                    return JSON.stringify(r);
                }
                case 'record': {
                    const id = requireString(input, 'id');
                    const raw = requireString(input, 'outcome');
                    const outcome = raw === 'success' || raw === 'failure' ? raw : 'neutral';
                    return JSON.stringify({ ok: store.record(id, outcome) });
                }
                case 'add': {
                    const stepsRaw = input.steps;
                    const steps = Array.isArray(stepsRaw) ? stepsRaw.map((s) => String(s)) : [];
                    const id = store.add({
                        name: requireString(input, 'name'),
                        trigger: requireString(input, 'trigger'),
                        steps,
                        ...(typeof input.doneWhen === 'string' ? { doneWhen: input.doneWhen } : {}),
                    });
                    return JSON.stringify({
                        ok: id !== undefined,
                        id,
                        ...(id === undefined
                            ? { why: '名字/触发词/步骤不能为空，同名不重复，总数上限 30' }
                            : {}),
                    });
                }
                case 'propose':
                    // 只提议不写入：自动造技能会把一次偶然固化成标准流程。
                    return JSON.stringify({ proposals: store.propose(), note: '只是提议，要写进库请用 add' });
                default:
                    return JSON.stringify({ error: 'unknown action: ' + action });
            }
        },
    };
    const clarify = {
        name: 'cognition_clarify',
        description: '开工前检查需求有没有歧义（词汇/句法/语义/模糊）。命中就给出**一个问题**；不歧义就返回 ambiguous=false。' +
            '动手改东西之前先调它，避免替用户瞎猜（依据 arXiv:2604.21505：模型不会自己发现歧义）。',
        parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['text'],
            properties: {
                text: { type: 'string', description: '用户这次的需求原话。' },
            },
        },
        output: textOutput,
        async execute(args) {
            const input = asRecord(args);
            const report = inspectRequirement(requireString(input, 'text'));
            touch();
            return JSON.stringify(report);
        },
    };
    return [remember, recall, forget, reflect, state, cognitionContext, manageLongTask, skill, clarify];
}
