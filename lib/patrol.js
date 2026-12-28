// 由 src/index.ts 的 apply() 拆出（patrol → patrolImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function patrolImpl(api) {
    {
        try {
            await api.tasksReady;
            // 主动闸门扫描（S7）：放在最前面——即使没有逾期任务也要记录 wouldDo
            try {
                api.runProactiveScan();
            }
            catch (error) {
                api.ctx.logger?.warn?.(`cognition-engine: 主动扫描失败 ${api.messageOf(error)}`);
            }
            // P1 记忆生命周期：长期没被想起的记忆退出 strict 召回（不删数据）
            const archived = api.memory.autoArchive({ idleDays: 180, maxActivation: 1 });
            if (archived.length > 0)
                api.refreshEvidence();
            if (archived.length > 0) {
                api.ctx.logger?.info?.(`cognition-engine: 已归档 ${archived.length} 条长期未访问的记忆`);
                api.touch();
            }
            // E4：经验台账巡检——推进生命周期（候选→生效→过期→剪枝）+ 有界淘汰。
            // 复用 patrol 这个既有后台节拍（memory.autoArchive 也挂这里），**不新增定时器**。
            // 依据 ReMe（2512.10696）acquire→reuse→refine 生命周期；HELM（EMNLP 2026）按 freshness 收敛过期证据。
            const episodesMode = api.config.episodesEnabledMode ?? (api.config.episodesEnabled ? 'on' : 'off');
            const episodesGate = episodesMode === 'off'
                ? undefined
                : api.autoGate?.decide('episodesEnabled', episodesMode, {
                    hasData: api.episodeStore.all().length > 0,
                    hasDemand: true,
                    hasCapability: true,
                    budgetOk: true,
                });
            if (episodesMode !== 'off' && (episodesGate === undefined || episodesGate.active || episodesMode === 'on')) {
                try {
                    const swept = api.episodeStore.sweep();
                    if (swept.pruned.length > 0) {
                        api.ctx.logger?.info?.(`cognition-engine: 经验台账巡检剪枝 ${swept.pruned.length} 条`);
                        api.audit.append({ op: 'episode.swept', subject: 'episodeStore', origin: 'agent_tool', detail: `pruned ${swept.pruned.length}` });
                    }
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 经验台账巡检失败 ${api.messageOf(error)}`);
                }
            }
            else if (episodesMode !== 'off' && episodesGate !== undefined && !episodesGate.active) {
                try {
                    api.audit.append({ op: 'auto_gate.skip', subject: 'episodesEnabled', origin: 'runtime', detail: episodesGate.reason });
                }
                catch {
                    /* 审计失败不影响巡检 */
                }
            }
            // P3-2 到期下沉：过期未完成的任务转 EXPIRED，并写一条普通记忆（不删任务）
            const expiredTasks = await api.taskManager.expireDue(Date.now());
            if (expiredTasks.length > 0) {
                for (const task of expiredTasks) {
                    try {
                        api.memory.ingest({
                            content: `任务到期未完成：${task.description}` +
                                (task.expiresAt === undefined ? '' : `（原定 ${new Date(task.expiresAt).toISOString().slice(0, 10)}）`) +
                                `。最后线索：${task.context.slice(-2).join('；') || '无'}`,
                            subject: '未完成事项',
                            source: 'agent',
                            importance: 0.4,
                        });
                    }
                    catch (error) {
                        api.ctx.logger?.warn?.(`cognition-engine: 过期任务下沉失败 ${api.messageOf(error)}`);
                    }
                }
                api.refreshEvidence();
                api.touch();
                api.ctx.logger?.info?.(`cognition-engine: ${expiredTasks.length} 个任务到期，已下沉为记忆`);
            }
            // wiki 增量巡检（默认关）：只刷"变化条数达到阈值"的主题；没有变化不写盘
            const wikiMode = api.config.wikiIncrementalMode ?? (api.config.wikiIncremental ? 'on' : 'off');
            const wikiGate = wikiMode === 'off'
                ? undefined
                : api.autoGate?.decide('wikiIncremental', wikiMode, {
                    hasData: api.topics.all().length > 0,
                    hasDemand: true,
                    hasCapability: api.wikiRef !== undefined && api.wikiSourcesRef !== undefined,
                    budgetOk: true,
                    detail: '有数据且待刷变化 ≥ 阈值才写盘',
                });
            if (wikiMode !== 'off' && (wikiGate === undefined || wikiGate.active || wikiMode === 'on') && api.wikiRef !== undefined && api.wikiSourcesRef !== undefined) {
                for (const topic of api.topics.all()) {
                    try {
                        const sources = api.wikiSourcesRef(topic.id);
                        const result = api.updateWikiIncrementally({
                            prev: api.wikiRef.read(topic.id),
                            topicId: topic.id,
                            topicName: topic.name,
                            facts: sources.facts,
                            tasks: sources.tasks,
                            rules: sources.rules,
                        });
                        if (result.changed && result.diff.total >= api.config.wikiIncrementalMinChanges) {
                            api.wikiRef.save(result.page);
                        }
                    }
                    catch (error) {
                        api.ctx.logger?.warn?.(`cognition-engine: wiki 增量失败 ${api.messageOf(error)}`);
                    }
                }
            }
            else if (wikiMode !== 'off' && wikiGate !== undefined && !wikiGate.active) {
                try {
                    api.audit.append({ op: 'auto_gate.skip', subject: 'wikiIncremental', origin: 'runtime', detail: wikiGate.reason });
                }
                catch {
                    /* 审计失败不影响巡检 */
                }
            }
            // patrol 自动跑 dreaming（离线整合）：只写一份报告、不改任何数据。
            // 原来 runDream 只在 HTTP 路由里，等于「有功能但要人点」——用户要求不能有不自动模块，挂进这个后台节拍。
            try {
                const dreamReport = api.runDreaming({
                    facts: api.memory.all().map((fact) => ({
                        id: fact.id,
                        subject: fact.subject,
                        content: fact.content,
                        supersededAt: fact.supersededAt,
                        deletedAt: fact.deletedAt,
                        archived: fact.archived,
                    })),
                    rules: api.playbook.all().map((entry) => ({
                        id: entry.id,
                        section: entry.section,
                        content: entry.content,
                        status: entry.status,
                        topicIds: entry.topicIds,
                        evidenceStatus: entry.evidence?.status,
                    })),
                    topicCount: api.topics.all().length,
                });
                api.writeFileSync(api.join(api.dataDir(), 'cognition-dream.json'), JSON.stringify(dreamReport, null, 2) + '\n', 'utf8');
            }
            catch (error) {
                api.ctx.logger?.warn?.(`cognition-engine: 离线整合失败 ${api.messageOf(error)}`);
            }
            const due = api.taskManager.check_due_tasks();
            const target = due[0];
            if (target === undefined)
                return;
            const overdueHours = Math.round(target.overdueMs / 3_600_000);
            // 自动复盘要花 3 次模型调用（≈3100 tokens），默认不跑。
            // 关掉时仍然写一条提示，「提醒」这个功能保留，只是不烧 token。
            const reflectGate = typeof api.autoReflectGate === 'function' ? api.autoReflectGate() : { allow: api.autoReflect === true, reason: '' };
            if (!api.autoReflect || api.reflectionMode !== 'real' || reflectGate.allow !== true) {
                api.ctx.logger?.info?.(`cognition-engine: 巡视发现 ${due.length} 个待催办任务，已记录提示（未自动复盘：${reflectGate.reason || '自动复盘不满足硬门'}）`);
                await api.taskManager.update_task_progress(target.id, target.status, `自动巡视：已超期 ${overdueHours} 小时，待处理`);
                return;
            }
            api.ctx.logger?.info?.(`cognition-engine: 巡视发现 ${due.length} 个待催办任务，后台复盘 ${target.id}`);
            api.noteAutoReflect?.();
            const result = await api.worker.submit(`长程任务「${target.description}」已 ${overdueHours} 小时没有更新，下一步应该推进什么`);
            const firstLine = (result.synthesis.split(/\r?\n/)[0] ?? '').slice(0, 200);
            await api.taskManager.update_task_progress(target.id, target.status, `自动巡视：${firstLine}`);
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 巡视失败 ${api.messageOf(error)}`);
        }
    }
}
