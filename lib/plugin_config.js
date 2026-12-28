// 由 src/index.ts 顶层拆出的配置/类型/归一化（2026-12-17，行为不变）。
// CognitionConfig 是插件对外的配置类型；normalizeConfig 把原始配置补全为 ResolvedConfig。
import { join } from 'node:path';
import { DEFAULT_POLICY } from "./web_fetch.js";
import { defaultAgentsFilePath } from "./agents_file.js";
import { dataDir, expandHome, messageOf } from "./util.js";
import { UNAVAILABLE_MARK } from "./read_failure.js";
import { resolveFeatureMode } from "./feature_mode.js";
export function normalizeReflectionMode(value) {
    if (value === 'local' || value === 'real' || value === 'off')
        return value;
    // 任何无法识别的值都退回关闭——默认产出模板内容比不产出更糟。
    return 'off';
}
export const name = 'cognition-engine';
/** 需要 tools 服务才能注册工具。 */
export const inject = ['tools'];
/**
 * 解析访问口令。
 *
 * 当前行为：
 *   - config.lockToken 显式传字符串 → 用它上锁
 *   - 其他情况（含显式传空串）      → 不上锁
 *
 * 为什么不默认自动生成：早期版本会生成口令写到数据文件旁边，
 * 那对同机进程毫无防护作用，只会把页面自己的写操作挡在门外。
 * 想防同机其他程序读记忆正文，必须自己配一个口令。
 */
export function resolveLockToken(config) {
    if (typeof config.lockToken === 'string' && config.lockToken.trim().length > 0) {
        return config.lockToken.trim();
    }
    return null;
}
export const HOUR_MS = 60 * 60 * 1000;
export function numberOr(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
/** 默认立场种子（PER-19：可被 `config.stanceSeed` 覆盖）。 */
export const DEFAULT_STANCE_SEED = [
    { kind: 'goal', text: '让对话和工作更利落：工作→反馈→提升自动完成，人只提需求和反驳', origin: '用户原话 2026-11-19' },
    { kind: 'prefer', text: '可验证 > 好听：没有证据的结论不许说「已完成」', origin: '用户原话' },
    { kind: 'prefer', text: '少操作 > 多按钮：能自动的不要让人点', origin: '用户原话 2026-11-19' },
    { kind: 'prefer', text: '用户口径 > 资料结论：论文里的话不许冒充用户的规矩', origin: '用户原话' },
    {
        kind: 'forbid',
        text: '引入外部数据库依赖',
        deny: ['sqlite', '向量数据库', 'vector db', 'graph database', 'chromadb', 'faiss'],
        origin: '准则 ctxt-00003',
    },
];
function normalizeFeatureModes(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (value === 'auto' || value === 'on' || value === 'off')
            out[key] = value;
    }
    return out;
}
export function normalizeConfig(raw) {
    const config = (raw ?? {});
    return {
        decayHalfLifeHours: numberOr(config.decayHalfLifeHours, 168),
        strictThreshold: numberOr(config.strictThreshold, 0.12),
        assimilateThreshold: numberOr(config.assimilateThreshold, 0.55),
        overlapThreshold: numberOr(config.overlapThreshold, 0.42),
        communityThreshold: numberOr(config.communityThreshold, 0.3),
        maxClusterSize: Math.max(1, Math.round(numberOr(config.maxClusterSize, 8))),
        injectMemory: config.injectMemory !== false,
        playbookChars: Math.max(200, Math.round(numberOr(config.playbookChars, 700))),
        playbookMaxEntries: Math.max(1, Math.round(numberOr(config.playbookMaxEntries, 6))),
        autoFeedback: config.autoFeedback !== false,
        autoReflect: config.autoReflect === true,
        reflectionEffort: config.reflectionEffort ?? '',
        heartbeatHours: Math.max(0.01, numberOr(config.heartbeatHours, 6)),
        patrolIntervalHours: Math.max(0.01, numberOr(config.patrolIntervalHours, 3)),
        idleThresholdMinutes: Math.max(0.1, numberOr(config.idleThresholdMinutes, 5)),
        recordOnly: config.recordOnly !== false,
        backupKeep: Math.max(0, Math.trunc(numberOr(config.backupKeep, 7))),
        toolGate: config.toolGate === 'off' || config.toolGate === 'block' || config.toolGate === 'audit'
            ? config.toolGate
            : 'audit',
        toolGateAllow: Array.isArray(config.toolGateAllow)
            ? config.toolGateAllow.filter((name) => typeof name === 'string' && name.trim().length > 0)
            : [],
        toolRestrict: config.toolRestrict === 'chat' ? 'chat' : 'off',
        // GUARD-02：只放行 transient 这一条。其余三条（sensitive/injection/authority）
        // 是底线，不读配置——想关也没有入口。这个「不读」是刻意的，不是漏了。
        admissionRules: {
            transient: config.admissionRules?.transient !== false,
        },
        tasksFile: typeof config.tasksFile === 'string' && config.tasksFile.trim().length > 0
            ? config.tasksFile
            : undefined,
        stateFile: typeof config.stateFile === 'string' && config.stateFile.trim().length > 0
            ? config.stateFile
            : undefined,
        playbookFile: typeof config.playbookFile === 'string' && config.playbookFile.trim().length > 0
            ? config.playbookFile
            : undefined,
        topicsFile: typeof config.topicsFile === 'string' && config.topicsFile.trim().length > 0
            ? config.topicsFile
            : undefined,
        personaFile: typeof config.personaFile === 'string' && config.personaFile.trim().length > 0
            ? config.personaFile
            : undefined,
        personaEnabled: config.personaEnabled !== false,
        // PER-18：默认不锁（用户 2026-11-29 决定）。设 true 恢复强制锁。
        strictBoundaries: config.strictBoundaries === true,
        stanceSeed: Array.isArray(config.stanceSeed) ? config.stanceSeed : DEFAULT_STANCE_SEED,
        // CTX-13：默认关闭，见 CognitionConfig.contextNotesEnabled 的注释
        contextNotesEnabled: config.contextNotesEnabled === true,
        skillsEnabled: config.skillsEnabled === true,
        // S1：三态解析（新字段 > 旧布尔 > auto）；旧字段保留给旧调用方
        featureModes: normalizeFeatureModes(config.featureModes),
        contextNotesMode: resolveFeatureMode({ name: 'contextNotes', modeValue: config.featureModes?.['contextNotes'], legacyValue: config.contextNotesEnabled }).mode,
        skillsMode: resolveFeatureMode({ name: 'skills', modeValue: config.featureModes?.['skills'], legacyValue: config.skillsEnabled }).mode,
        episodesInjectMode: resolveFeatureMode({ name: 'episodesInject', modeValue: config.featureModes?.['episodesInject'], legacyValue: config.episodesInject }).mode,
        episodesEnabledMode: resolveFeatureMode({ name: 'episodesEnabled', modeValue: config.featureModes?.['episodesEnabled'], legacyValue: config.episodesEnabled }).mode,
        wikiIncrementalMode: resolveFeatureMode({ name: 'wikiIncremental', modeValue: config.featureModes?.['wikiIncremental'], legacyValue: config.wikiIncremental }).mode,
        autoReflectMode: resolveFeatureMode({ name: 'autoReflect', modeValue: config.featureModes?.['autoReflect'], legacyValue: config.autoReflect }).mode,
        sedimentEnabledMode: resolveFeatureMode({ name: 'sedimentEnabled', modeValue: config.featureModes?.['sedimentEnabled'], legacyValue: config.sedimentEnabled }).mode,
        petLinkMode: resolveFeatureMode({ name: 'petLink', modeValue: config.featureModes?.['petLink'], legacyValue: typeof config.petLink === 'object' && config.petLink !== null ? config.petLink.enabled : undefined }).mode,
        recordOnlyMode: resolveFeatureMode({ name: 'recordOnly', modeValue: config.featureModes?.['recordOnly'], legacyValue: config.recordOnly }).mode,
        autoReviseMode: resolveFeatureMode({ name: 'autoRevise', modeValue: config.featureModes?.['autoRevise'] }).mode,
        learnLevelMode: resolveFeatureMode({ name: 'learnLevel', modeValue: config.featureModes?.['learnLevel'] }).mode,
        rsiSourceEvolveEnabled: config.rsiSourceEvolveEnabled === true,
        criticProvider: typeof config.criticProvider === 'string' && config.criticProvider.trim().length > 0
            ? config.criticProvider.trim()
            : undefined,
        criticModel: typeof config.criticModel === 'string' && config.criticModel.trim().length > 0
            ? config.criticModel.trim()
            : undefined,
        maxInjectChars: Math.max(200, Math.round(numberOr(config.maxInjectChars, 6_000))),
        // 三态：on（显式开）/ off（显式关）/ auto（达到阈值才开）
        entityAggregationMode: config.entityAggregation === true
            ? 'on'
            : config.entityAggregation === false
                ? 'off'
                : 'auto',
        conditionalTools: config.conditionalTools !== false,
        // FEED-05：默认开（显式 false 才关）。原来叫 reflectWaitAb，A/B 已删
        waitPromptEnabled: config.waitPromptEnabled !== false,
        styleEnabled: config.styleEnabled !== false,
        styleMinTurns: Math.max(5, Math.round(numberOr(config.styleMinTurns, 60))),
        styleMinChars: Math.max(200, Math.round(numberOr(config.styleMinChars, 6000))),
        styleCatchphrases: Array.isArray(config.styleCatchphrases)
            ? config.styleCatchphrases.filter((item) => typeof item === 'string' && item.length > 0).slice(0, 5)
            : [],
        lockToken: typeof config.lockToken === 'string' && config.lockToken.trim().length > 0
            ? config.lockToken
            : undefined,
        llmProvider: typeof config.llmProvider === 'string' && config.llmProvider.trim().length > 0
            ? config.llmProvider
            : undefined,
        llmModel: typeof config.llmModel === 'string' && config.llmModel.trim().length > 0
            ? config.llmModel
            : undefined,
        reflectionMode: normalizeReflectionMode(config.reflectionMode),
        superagentBaseUrl: typeof config.superagentBaseUrl === 'string' && config.superagentBaseUrl.trim().length > 0
            ? config.superagentBaseUrl.trim().replace(/\/+$/, '')
            : 'http://127.0.0.1:3082',
        superagentTimeoutMs: Math.max(500, Math.round(numberOr(config.superagentTimeoutMs, 3000))),
        superagentRepo: typeof config.superagentRepo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(config.superagentRepo.trim())
            ? config.superagentRepo.trim()
            : '',
        injectionOnly: config.injectionOnly === true,
        agentsFileSync: config.agentsFileSync === true,
        reflectionFailClosed: config.reflectionFailClosed !== false,
        cpeStrictGate: config.cpeStrictGate !== false,
        conflictHintThreshold: Math.min(0.99, Math.max(0.05, numberOr(config.conflictHintThreshold, 0.55))),
        injectMaxInstances: Math.min(20, Math.max(1, Math.round(numberOr(config.injectMaxInstances, 8)))),
        injectBoundaryNotice: config.injectBoundaryNotice !== false,
        injectTopicScoped: config.injectTopicScoped !== false,
        // 默认索引模式：注入只给 id + 标题，省 60-70% 注入 token；细节走 recall（零模型成本）
        injectIndexOnly: config.injectIndexOnly !== false,
        sedimentFile: typeof config.sedimentFile === 'string' && config.sedimentFile.trim().length > 0
            ? expandHome(config.sedimentFile.trim())
            : join(dataDir(), 'cognition-sediment.jsonl'),
        sedimentEta: Math.min(0.1, Math.max(0.001, numberOr(config.sedimentEta, 0.02))),
        episodesEnabled: config.episodesEnabled === true,
        episodesInject: config.episodesInject === true,
        autoArchive: config.autoArchive !== false,
        episodeFile: typeof config.episodeFile === 'string' && config.episodeFile.trim().length > 0
            ? expandHome(config.episodeFile.trim())
            : join(dataDir(), 'cognition-episodes.jsonl'),
        wikiIncremental: config.wikiIncremental === true,
        wikiIncrementalMinChanges: Math.max(1, numberOr(config.wikiIncrementalMinChanges, 3)),
        pricePerMTokens: numberOr(config.pricePerMTokens, 2),
        fetchTimeoutMs: Math.max(1000, numberOr(config.fetchTimeoutMs, DEFAULT_POLICY.timeoutMs)),
        fetchMaxBytes: Math.max(64 * 1024, numberOr(config.fetchMaxBytes, DEFAULT_POLICY.maxBytes)),
        probeMaxTurns: Math.max(10, Math.round(numberOr(config.probeMaxTurns, 60))),
        probeMinOverlap: Math.min(0.9, Math.max(0.1, numberOr(config.probeMinOverlap, 0.3))),
        probeMaxCounter: Math.max(1, Math.round(numberOr(config.probeMaxCounter, 2))),
        anchorStrictCoverage: Math.min(1, Math.max(0.6, numberOr(config.anchorStrictCoverage, 0.9))),
        anchorLooseCoverage: Math.min(0.95, Math.max(0.3, numberOr(config.anchorLooseCoverage, 0.6))),
        briefMinRelevance: Math.min(0.9, Math.max(0, numberOr(config.briefMinRelevance, 0.15))),
        reviseCooldownHours: Math.max(0, numberOr(config.reviseCooldownHours, 24)),
        reviseMaxPerDay: Math.max(1, Math.round(numberOr(config.reviseMaxPerDay, 5))),
        conflictRatio: Math.max(1, numberOr(config.conflictRatio, 1.2)),
        // 语感预算：默认 120 字，上限 240（再多就会挤掉事实）
        voiceMaxChars: Math.min(240, Math.max(0, numberOr(config.voiceMaxChars, 120))),
        inboxFile: typeof config.inboxFile === 'string' && config.inboxFile.trim().length > 0
            ? expandHome(config.inboxFile.trim())
            : join(dataDir(), 'cognition-inbox.json'),
        wikiDir: typeof config.wikiDir === 'string' && config.wikiDir.trim().length > 0
            ? expandHome(config.wikiDir.trim())
            : join(dataDir(), 'wiki'),
        sedimentShadow: config.sedimentShadow !== false,
        // 沉积层默认关（弱支撑 + 观察期大概率不达标，见 docs/audit-evidence.md）
        sedimentEnabled: config.sedimentEnabled === true,
        // 默认走 LLM 五分类（只在真实取代时触发，成本极低）；不可用时 fail-closed
        sedimentJudge: config.sedimentJudge === 'rules' ? 'rules' : 'llm',
        agentsFilePath: typeof config.agentsFilePath === 'string' && config.agentsFilePath.trim().length > 0
            ? expandHome(config.agentsFilePath.trim())
            : defaultAgentsFilePath(),
    };
}
/**
 * 反思回写记忆（Generative Agents 的闭环）：把 synthesis 存成一条可召回的记忆，
 * 并让结论也进图式网络，这样以后 expand 能把相关结论带出来。
 */
export function persistReflection(memory, result) {
    const subject = `结论:${result.query}`.slice(0, 60);
    const fact = memory.ingest({
        content: result.synthesis,
        subject,
        tags: ['reflection'],
        // 用独立来源标记，便于一次性清理：cognition_forget({ source: 'reflection' })
        source: 'reflection',
        importance: 0.6,
    });
    return fact;
}
/* ------------------------------------------------------------------ */
/* 插件入口                                                            */
/* ------------------------------------------------------------------ */
/**
 * `injectionOnly` 模式：只把「准则本 + 人格」注册成提示段。
 *
 * 用途：dsh-superagent 的 preset 会话不继承 host 级 section，要在 preset 里再挂一份。
 * 挂完整插件会在同一数据目录上多一个实例、两份内存快照互相覆盖，所以这里**只读**：
 * 不注册工具、不注册 HTTP 路由、不启动巡视、不写任何文件。
 */
export function installInjectionOnlySections(ctx, deps) {
    const systemPrompt = ctx.get?.('systemPrompt');
    if (systemPrompt === undefined || typeof systemPrompt.section !== 'function') {
        ctx.logger?.warn?.('cognition-engine: injectionOnly 模式需要 systemPrompt 服务，未找到，跳过');
        return () => { };
    }
    const disposers = [];
    try {
        disposers.push(systemPrompt.section({
            name: 'cognition-engine-memory',
            order: 900,
            // text() 必须纯：只读文件、不改状态。每次装配都会被调用。
            text: () => {
                try {
                    deps.playbook.loadSync();
                    return deps.playbook.renderSection();
                }
                catch {
                    // OPS-03：读失败要说。这里只能放固定文本——带时间戳会每轮毁掉 prompt cache。
                    return `【准则本】${UNAVAILABLE_MARK}`;
                }
            },
        }));
    }
    catch (error) {
        ctx.logger?.warn?.(`cognition-engine: injectionOnly 记忆段注册失败: ${messageOf(error)}`);
    }
    try {
        disposers.push(systemPrompt.section({
            name: 'cognition-engine-persona',
            order: 100,
            text: () => {
                try {
                    return deps.persona.render();
                }
                catch {
                    // OPS-03：人格读不出来不能静默消失——否则模型会用默认风格，
                    // 而用户以为人格还在生效。固定文本，不毁 cache。
                    return `【人格】${UNAVAILABLE_MARK}`;
                }
            },
        }));
    }
    catch (error) {
        ctx.logger?.warn?.(`cognition-engine: injectionOnly 人格段注册失败: ${messageOf(error)}`);
    }
    // 临时诊断：注册完成后回报实际注册了几段（正常应为 2）。
    ctx.logger?.info?.(`cognition-engine: injectionOnly 已注册 ${disposers.length} 段提示`);
    return () => {
        for (const dispose of disposers) {
            try {
                dispose();
            }
            catch {
                /* 忽略 */
            }
        }
    };
}
