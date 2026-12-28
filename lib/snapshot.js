// 由 src/index.ts 的 apply() 拆出（snapshot → snapshotImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function snapshotImpl(api) {
    {
        return {
            memory: api.memory.stats(),
            /** 标记为 test 的事实条数：页面上用来提醒「这些不是真事」。 */
            samples: api.memory.all().filter((fact) => fact.source === 'test').length,
            tasks: {
                pending: api.taskManager.get_pending_tasks().length,
                due: api.taskManager.check_due_tasks().length,
            },
            /** 沉积层总开关（默认关；关着只是不再写新事件，已有链不删） */
            sediment: { enabled: (api.config.sedimentEnabledMode ?? (api.config.sedimentEnabled === true ? 'on' : 'auto')) !== 'off' },
            proactive: {
                pending: api.proactiveStore.pending().length,
                recordOnly: api.proactiveStore.phase === 'P1',
                phase: api.proactiveStore.phase,
                adoptionRate: api.proactiveStore.adoptionRate(),
                samples: api.proactiveStore.document.stats.adopted + api.proactiveStore.document.stats.dismissed,
                rules: api.proactiveStore.document.rules.filter((rule) => rule.active).length,
            },
            model: (() => {
                const resolved = api.resolveModel();
                return {
                    enabled: api.reflectionMode !== 'off',
                    mode: api.reflectionMode,
                    autoReflect: api.autoReflect,
                    effort: api.reflectionEffort,
                    efforts: api.availableEfforts,
                    provider: resolved.provider,
                    model: resolved.model,
                    available: resolved.provider !== '' && resolved.model !== '',
                };
            })(),
            locked: api.lockToken !== null,
            storageFile: api.basename(api.stateStore.path),
            playbook: {
                ...api.playbook.stats(),
                /** 当前注入的是准则本、原始记忆摘要，还是都不注入（与注入段同源）。 */
                injectSource: api.renderInjectedContext().source,
            },
            /**
             * 自动反馈闭环的体检数据。
             *
             * `tracking` 是关键：false 说明这个进程没收到过 session/event——
             * 要么宿主没有事件能力，要么挂载点变了。观察期先看这一项。
             */
            feedback: {
                enabled: api.config.autoFeedback === true,
                tracking: api.turnTrackingSeen,
                ...api.injectionLog.statistics(),
            },
            persona: {
                present: api.persona.present,
                chars: api.persona.usage().rendered,
                revision: api.persona.document?.revision ?? 0,
                pending: api.persona.pending().length,
            },
            style: {
                enabled: api.config.styleEnabled,
                turns: api.styleStore.sampleSummary().turns,
                status: api.styleStore.sampleSummary().sufficient ? api.styleStore.compare().status : 'insufficient',
                chars: api.styleStore.sampleSummary().chars,
            },
            cpe: {
                cases: api.cpe.document.holdout.cases.length,
                frozenAt: api.cpe.document.holdout.frozenAt,
                baseline: api.cpe.document.baseline?.passRate ?? null,
                status: api.cpe.document.lastCheck?.status ?? 'insufficient',
            },
            budget: (() => {
                api.budget.syncActiveRules(api.playbook.stats().active);
                const status = api.budget.status();
                return {
                    week: status.week,
                    quota: status.quota,
                    used: status.used,
                    remaining: status.remaining,
                    paused: status.paused,
                    pauseReason: status.pauseReason,
                };
            })(),
            shadow: api.shadow.stats(),
            retrieval: (() => {
                const overview = api.recallLog.overview();
                const evaluated = api.retrievalEval.evaluate(api.recallIdsOf);
                return {
                    logged: overview.total,
                    zeroRate: overview.zeroRate,
                    cases: evaluated.cases,
                    top1: evaluated.top1,
                    top3: evaluated.top3,
                    status: evaluated.status,
                };
            })(),
            topics: api.topics.stats(),
            storageWarning: api.stateStore.warning,
            rules: api.memory.getRules(),
            updatedAt: Date.now(),
        };
    }
}
