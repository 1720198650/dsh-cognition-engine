// 由 src/index.ts 的 apply() 拆出（setupRoutes → registerRoutes）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
import { archiveExcessReflectionFacts } from "./memory_governance.js";
export function registerRoutes(api, webServer) {
    {
        const send = (response, status, body) => {
            response.writeHead(status, {
                'content-type': 'application/json; charset=utf-8',
                'cache-control': 'no-store',
            });
            response.end(JSON.stringify(body));
        };
        /**
         * 上锁后，受保护路由要求 x-cognition-token 请求头。
         * 比较用 sha256 摘要 + timingSafeEqual：长度不同也不会提前返回，
         * 不会把口令长度/前缀通过耗时或错误响应泄出去。
         */
        const authorized = (request) => {
            if (api.lockToken === null)
                return true;
            const headers = request.headers ?? {};
            const raw = headers['x-cognition-token'];
            const value = Array.isArray(raw) ? raw[0] : raw;
            if (typeof value !== 'string' || value.length === 0)
                return false;
            const got = api.createHash('sha256').update(value, 'utf8').digest();
            const want = api.createHash('sha256').update(api.lockToken, 'utf8').digest();
            return api.timingSafeEqual(got, want);
        };
        /**
         * HTTP 层错误：带明确状态码，route() 原样转成 JSON 响应。
         * 约定：400 参数/语义错误，405 方法不对，413 请求体过大，401 未授权（单独发送）。
         * 其他任何未分类异常一律 500 `internal error`，细节只进宿主日志，不回给客户端
         * （避免把文件路径/内部实现原文甩出去）。
         */
        class HttpError extends Error {
            status;
            code;
            constructor(status, code, message) {
                super(message);
                this.name = 'HttpError';
                this.status = status;
                this.code = code;
            }
        }
        const MAX_POST_BYTES = 8 * 1024 * 1024;
        /** 读 POST 请求体（上限 8MB）；宿主给的不是流就返回空串。超限抛 413。 */
        const readRequestBody = async (request) => {
            const req = request;
            if (typeof req[Symbol.asyncIterator] !== 'function')
                return '';
            const chunks = [];
            let size = 0;
            for await (const chunk of req) {
                const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
                size += buf.length;
                if (size > MAX_POST_BYTES)
                    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求体太大（上限 8MB）');
                chunks.push(buf);
            }
            return Buffer.concat(chunks).toString('utf8');
        };
        /** 严格解析 POST 的 JSON 对象请求体；空体当 {}，非法 JSON/非对象 → 400。 */
        const parsePostBody = (raw) => {
            const trimmed = raw.replace(/^\uFEFF/, '').trim();
            if (trimmed.length === 0)
                return {};
            let parsed;
            try {
                parsed = JSON.parse(trimmed);
            }
            catch {
                throw new HttpError(400, 'INVALID_JSON', '请求体不是合法 JSON');
            }
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new HttpError(400, 'INVALID_JSON', 'POST 请求体必须是 JSON 对象');
            }
            return parsed;
        };
        /**
         * 注册一条路由：统一方法校验、鉴权与错误转换，避免每个 handler 各写一份。
         *
         * **默认拒绝**：不写选项就要求口令（lockToken 未设置时 authorized 恒为 true，
         * 所以默认未上锁时行为不变；一旦上锁，全部路由都要 token）。
         * 只有显式 `public: true` 的只读计数路由（目前只有 /state）保持公开。
         * 旧的 `requireAuth: explicitLock` 仍然兼容，但不再是保护与否的依据。
         */
        const route = (path, produce, options = {}) => {
            const method = options.method ?? 'GET';
            const requireAuth = options.public === true ? false : options.requireAuth !== false;
            try {
                api.disposers.push(webServer.register({
                    kind: 'exact',
                    path,
                    handler: async (request, response) => {
                        try {
                            const req = request;
                            if ((req.method ?? 'GET').toUpperCase() !== method) {
                                send(response, 405, { error: 'method not allowed' });
                                return;
                            }
                            if (requireAuth && !authorized(request)) {
                                send(response, 401, { error: 'unauthorized' });
                                return;
                            }
                            // ── POST 参数协议（#10）：参数只走 JSON 对象请求体 ──
                            //   · query string 上的参数一律拒绝（400 QUERY_NOT_ALLOWED）——
                            //     POST 塞 query 会撞 Node 请求行上限（431），长文本（导入/粘贴）
                            //     根本传不进去；而且 token 会出现在 URL/日志里。
                            //   · 请求体必须是合法 JSON 对象；解析失败是客户端错误 400，不是 500。
                            //   · handler 仍从 url.searchParams 读参数：这里把 JSON body 的字段
                            //     同构映射成 params 视图（字符串原样、数字/布尔转字符串、对象转 JSON），
                            //     这样 100+ 个既有 handler 不用改签名就全部改读 body，
                            //     GET 路由行为不变（仍读 query string）。
                            //   · 原始 body 字符串作为第二参传给 handler（readBodyJson 仍可用）。
                            const requestUrl = new URL(req.url ?? path, 'http://local');
                            let body = '';
                            let paramsUrl = requestUrl;
                            if (method === 'POST') {
                                if (requestUrl.searchParams.size > 0) {
                                    throw new HttpError(400, 'QUERY_NOT_ALLOWED', 'POST 参数必须放在 JSON 请求体里（不能放在 URL 查询串）');
                                }
                                body = await readRequestBody(request);
                                const json = parsePostBody(body);
                                paramsUrl = new URL(requestUrl.pathname, 'http://local');
                                for (const [key, value] of Object.entries(json)) {
                                    if (value === undefined || value === null)
                                        continue;
                                    paramsUrl.searchParams.set(key, typeof value === 'string'
                                        ? value
                                        : typeof value === 'number' || typeof value === 'boolean'
                                            ? String(value)
                                            : JSON.stringify(value));
                                }
                            }
                            send(response, 200, await produce(paramsUrl, body));
                        }
                        catch (error) {
                            if (error instanceof HttpError) {
                                send(response, error.status, { error: error.message, code: error.code });
                            }
                            else {
                                // 未分类异常：细节只写宿主日志，响应不泄露内部信息
                                try {
                                    api.ctx.logger?.warn?.(`cognition-engine: 路由 ${path} 处理失败: ${api.messageOf(error)}`);
                                }
                                catch {
                                    /* 日志不可用不影响响应 */
                                }
                                send(response, 500, { error: 'internal error', code: 'INTERNAL' });
                            }
                        }
                    },
                }));
                routeCount += 1;
            }
            catch (error) {
                // 路由被别的插件占用：跳过，不能把插件加载搞挂
                const reason = api.messageOf(error);
                routeFailures.push(`${path}: ${reason}`);
                api.ctx.logger?.warn?.(`cognition-engine: 路由 ${path} 注册失败（可能与其他插件冲突）: ${api.messageOf(error)}`);
            }
        };
        let routeCount = 0;
        const routeFailures = [];
        // 知识缺口：模型卡壳时登记，下次针对性补
        route('/cognition-engine/gaps', () => ({ gaps: api.gaps.all(), open: api.gaps.open(), stats: api.gaps.stats() }));
        route('/cognition-engine/gaps/add', (url) => {
            const text = url.searchParams.get('text') ?? '';
            if (text.trim().length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '缺口描述不能为空');
            const context = url.searchParams.get('context');
            const { gap, duplicate } = api.gaps.add({ text, ...(context === null ? {} : { context }) });
            api.gaps.flush();
            return { gap, duplicate };
        }, { method: 'POST' });
        route('/cognition-engine/gaps/resolve', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const ok = api.gaps.resolve(id, url.searchParams.get('by') ?? '人工确认');
            if (ok) {
                api.gaps.flush();
                // 联动：缺口解决了，相关提醒立刻下线
                api.proactiveStore.clearByTarget(id, '缺口已补齐');
            }
            return { id, ok };
        }, { method: 'POST' });
        // 注入快照：最近 N 轮注入了哪些准则
        route('/cognition-engine/injection/recent', (url) => {
            const limit = Number(url.searchParams.get('limit') ?? '10');
            return { recent: api.injectionLog.recent(Number.isFinite(limit) ? limit : 10), stats: api.injectionLog.statistics() };
        });
        /**
         * 注入对账（OPS-04）。
         *
         * 回答一个问题：**有多少注入至今没闭环**。
         *
         * `pendingStale` 是最关键的数——超过 N 天仍是 pending 的记录，
         * `markVerdict` 永远找不到它们（内存只留 keepRecent 条），所以它们**不是待判定，是判定丢了**。
         *
         * 依据：Anthropic《Building effective agent automations》规则 4——
         * 结果不明时要标 `maybe posted` 让人看见，而不是当成成功。
         */
        route('/cognition-engine/injection/reconcile', (url) => {
            const rawDays = Number(url.searchParams.get('staleDays') ?? '7');
            const staleDays = Number.isFinite(rawDays) ? Math.max(1, Math.min(365, rawDays)) : 7;
            const report = api.injectionLog.pendingReport({ staleAfterMs: staleDays * 24 * 60 * 60 * 1000 });
            return {
                ...report,
                staleDays,
                note: report.pendingStale > 0
                    ? `有 ${report.pendingStale} 条注入超过 ${staleDays} 天仍未判定。它们不会再被判定（markVerdict 只在内存窗口里找），这是「判定丢了」而不是「待判定」。要清理用 POST /logs/prune。`
                    : `没有超过 ${staleDays} 天未判定的注入。`,
            };
        });
        // 反馈回写：把一个用户回复判成纠正/确认，回写到上一轮注入的准则
        route('/cognition-engine/feedback', (url) => {
            const message = url.searchParams.get('message') ?? '';
            if (message.trim().length === 0)
                throw new HttpError(400, 'BAD_REQUEST', 'message 不能为空');
            return api.recordFeedback(message);
        }, { method: 'POST' });
        // 准则事件日志：全部 / 单条准则 / 统计
        route('/cognition-engine/events', (url) => {
            const ruleId = url.searchParams.get('ruleId');
            if (ruleId !== null && ruleId.length > 0)
                return { ruleId, events: api.ruleEvents.forRule(ruleId) };
            // 漫游页「规则史」要能看变更事件（采纳/停用），不能只给最近 20 条（几乎全是 RuleUsageRecorded）
            const limitRaw = Number(url.searchParams.get('limit') ?? 20);
            const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(5000, limitRaw)) : 20;
            const all = api.ruleEvents.all();
            const rows = url.searchParams.get('omitUsage') === 'true' ? all.filter((e) => e.type !== 'RuleUsageRecorded') : all;
            return { stats: api.ruleEvents.stats(), recent: rows.slice(-limit) };
        });
        // README 约定的唯一公开只读计数端点（snapshot 只有统计量，不含记忆正文）。
        route('/cognition-engine/state', () => api.snapshot(), { public: true });
        // 桌面对话窗的消息历史：认知引擎面板的「对话」页签按时间渲染成气泡。
        // 只读，不写；写入走 writePetSay / petWindowOnce。
        // 2026-12-14 删除遗留的 GET /cognition-engine/vision-probe：
        // 它无 lock、无开关，会 PowerShell 截整个 VirtualScreen 后把 base64 发给当前模型，
        // 且客户端/文档都没用到。整条「截图 → llm.stream」代码一并删掉，不留半条通道。
        // 会话观察诊断（2026-12-01）。
        //
        // 用户问「到底看得到会话吗」时，别靠猜——直接看 watcher 里有没有攒到东西。
        // 如果 hasActivity=false，说明 session/event 没挂上或没触发，
        // 那 petReply 拿到的是空上下文，回复自然只能说「在呢」。
        route('/cognition-engine/session-watch', () => ({
            source: api.petLink.source,
            hasActivity: api.sessionWatcher.hasActivity,
            notability: api.sessionWatcher.currentNotability,
            context: api.sessionWatcher.peekContext(),
            thresholds: {
                threshold: api.petLink.sourceThreshold,
                minIntervalMs: api.petLink.sourceMinIntervalMs,
                maxPerHour: api.petLink.sourceMaxPerHour,
                maxPerDay: api.petLink.maxPerDay,
            },
            broadcastsToday: api.petBroadcastsToday,
        }));
        route('/cognition-engine/pet-chat', () => ({ messages: api.readPetMessages() }));
        // 桌面悬浮窗的外观配置：窗口开关与两个透明度。
        // 写进 pet-window.json 的 config，Electron 主进程每 500ms 读一次，
        // 所以改完立刻生效——不用重启窗口。
        route('/cognition-engine/pet-window/config', async (_url, body) => {
            try {
                const incoming = JSON.parse(body || '{}');
                const file = api.petWindowDataPath();
                let state = {};
                if (api.existsSync(file)) {
                    const raw = api.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
                    if (raw.trim().length > 0) {
                        const parsed = JSON.parse(raw);
                        if (parsed !== null && typeof parsed === 'object')
                            state = parsed;
                    }
                }
                const prevConfig = state['config'];
                const config = prevConfig !== null && typeof prevConfig === 'object'
                    ? { ...prevConfig }
                    : {};
                // 只接受认识的字段，并夹住范围——前端传什么都信会把窗口弄没
                if (typeof incoming['windowVisible'] === 'boolean') {
                    config['windowVisible'] = incoming['windowVisible'];
                }
                const num = (v) => typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0.2, v)) : undefined;
                const bg = num(incoming['bgAlpha']);
                if (bg !== undefined)
                    config['bgAlpha'] = bg;
                const bubble = num(incoming['bubbleAlpha']);
                if (bubble !== undefined)
                    config['bubbleAlpha'] = bubble;
                state['config'] = config;
                const tmp = `${file}.tmp`;
                api.writeFileSync(tmp, JSON.stringify(state), 'utf8');
                api.renameSync(tmp, file);
                // **进程死了要能拉起来**（2026-12-01 用户报「聊天框打不开」）。
                // 之前这里只改配置：窗口进程一旦退出（被杀/崩溃），点「显示窗口」只是
                // 把 windowVisible 写成 true，没人去启动进程，用户看到的就是「点了没反应」。
                let restarted = false;
                if (config['windowVisible'] === true && !api.petWindowRunning()) {
                    await api.launchPetWindow();
                    restarted = true;
                }
                return { ok: true, config, restarted, running: api.petWindowRunning() };
            }
            catch (error) {
                return { ok: false, error: api.messageOf(error) };
            }
        }, { method: 'POST' });
        // 读当前外观配置（设置页初始化用）。DSH 0.3 webserver 以 (kind,path) 为唯一键，
        // 同路径不能再注册第二个方法；读写拆成两个明确子路径（POST 写 /config，GET 读 /config/read）。
        route('/cognition-engine/pet-window/config/read', () => {
            try {
                const file = api.petWindowDataPath();
                if (!api.existsSync(file))
                    return { config: {} };
                const raw = api.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
                if (raw.trim().length === 0)
                    return { config: {} };
                const parsed = JSON.parse(raw);
                if (parsed === null || typeof parsed !== 'object')
                    return { config: {} };
                const cfg = parsed['config'];
                return { config: cfg !== null && typeof cfg === 'object' ? cfg : {} };
            }
            catch {
                return { config: {} };
            }
        });
        // 诊断：这个进程是不是 Electron 宿主、能不能 require('electron')。
        // 依据 dsh-pet 的 spawn.ts:77——**桌面宿主里窗口由本进程建，绝不 spawn**，
        // 它靠的就是 process.versions.electron。这里确认我们有没有同样的能力。
        route('/cognition-engine/electron-probe', () => {
            const probe = {
                isElectron: Boolean(process.versions?.electron),
                electronVersion: process.versions?.electron ?? null,
                nodeVersion: process.versions.node,
            };
            try {
                // 插件是 ESM（package.json type: module），没有全局 require。
                // createRequire 是 ESM 里拿 CJS 内置模块的标准做法，同步可用。
                const req = api.createRequire(import.meta.url);
                const electron = req('electron');
                probe['canRequire'] = true;
                probe['hasBrowserWindow'] = typeof electron.BrowserWindow === 'function';
                probe['hasApp'] = typeof electron.app === 'object';
            }
            catch (error) {
                probe['canRequire'] = false;
                probe['requireError'] = api.messageOf(error);
            }
            return probe;
        });
        // 面板里发的消息：不直接调模型，先写进 inbox——
        // 这样它和桌面对话窗走同一条处理链（收语料 → 调模型 → 写 say → 记历史），
        // 两条入口不会各写一套逻辑。
        route('/cognition-engine/pet-chat/send', (url) => {
            const text = (url.searchParams.get('text') ?? '').trim();
            if (text.length === 0)
                return { ok: false, error: 'text 为空' };
            try {
                const file = api.petWindowDataPath();
                let state = {};
                if (api.existsSync(file)) {
                    // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
                    // 直接 JSON.parse 会报 Unexpected token。
                    const raw = api.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
                    if (raw.trim().length > 0) {
                        const parsed = JSON.parse(raw);
                        if (parsed !== null && typeof parsed === 'object')
                            state = parsed;
                    }
                }
                const prev = state['inbox'];
                const list = Array.isArray(prev) ? prev : [];
                list.push({ text, at: Date.now() });
                state['inbox'] = list;
                const tmp = `${file}.tmp`;
                api.writeFileSync(tmp, JSON.stringify(state), 'utf8');
                api.renameSync(tmp, file);
                return { ok: true };
            }
            catch (error) {
                return { ok: false, error: api.messageOf(error) };
            }
        }, { method: 'POST' });
        // ── 跨会话经验台账（E1-3）：只读诊断 + 手动准入（自动采集由 config.episodesEnabled 控制，下一轮接） ──
        route('/cognition-engine/episode/state', () => {
            const now = Date.now();
            return {
                enabled: (api.config.episodesEnabledMode ?? (api.config.episodesEnabled ? 'on' : 'off')) !== 'off',
                stats: api.episodeStore.stats(),
                active: api.episodeStore.active().slice(0, 20).map((e) => ({
                    id: e.id,
                    problem: e.problem,
                    outcome: e.outcome,
                    credibility: e.credibility,
                    lifecycle: e.lifecycle,
                    mayAutoInject: api.mayAutoInject(e),
                    weight: Number(api.episodeWeight(e, now).toFixed(3)),
                })),
            };
        });
        route('/cognition-engine/episode/add', (url) => {
            const problem = (url.searchParams.get('problem') ?? '').trim();
            if (problem.length === 0)
                return { ok: false, error: 'problem 为空' };
            const kindRaw = url.searchParams.get('kind') ?? 'none';
            const kinds = ['file', 'commit', 'command', 'test-pass', 'user-confirm', 'none'];
            const kind = kinds.includes(kindRaw) ? kindRaw : 'none';
            const verified = url.searchParams.get('verified') === '1' || url.searchParams.get('verified') === 'true';
            const ref = (url.searchParams.get('ref') ?? '').trim();
            const outcomeRaw = url.searchParams.get('outcome') ?? 'success';
            const outcomes = ['success', 'partial', 'fail', 'blocked', 'open'];
            const outcome = outcomes.includes(outcomeRaw) ? outcomeRaw : 'success';
            const ep = api.episodeStore.create({
                scope: { topicIds: [] },
                source: { harness: 'manual' },
                problem,
                outcome,
                resultSignal: { kind, ref, verified },
                createdAt: Date.now(),
            });
            return { ok: true, id: ep.id, credibility: ep.credibility, lifecycle: ep.lifecycle };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 读取记忆默认开放（令牌文件本就可被同机进程读取，锁读取只增加摩擦）；
        // 显式配置 lockToken 时才保护详情。写操作（clear/model/lock）始终需要口令。
        route('/cognition-engine/detail', () => ({
            ...api.detail(),
            // 主题 wiki 摘要（附注用；不含全文，避免把面板撑爆）
            inbox: {
                stats: api.inbox.stats(),
                pending: api.inbox.list('pending').slice(0, 20).map((cand) => ({ ...cand, knowledge: api.library.describe(cand.sourceId) })),
                duplicates: api.inbox.list('duplicate').slice(0, 8),
                sources: { total: api.sources.list(200).length, chain: api.sources.verify() },
                library: api.library.stats(),
            },
            injectMode: api.injectMode,
            usage: api.summarizeUsage({
                injectionFile: api.join(api.dataDir(), 'cognition-injection.jsonl'),
                usageFile: api.join(api.dataDir(), 'cognition-usage.jsonl'),
                pricePerMTokens: api.config.pricePerMTokens,
            }),
            wiki: (api.wikiRef?.list() ?? []).map((page) => ({
                topicId: page.topicId,
                topicName: page.topicName,
                excerpt: page.markdown.slice(0, 180),
                bytes: page.bytes,
                sourceBytes: page.sourceBytes,
                trimmed: page.trimmed,
            })),
        }), { requireAuth: api.explicitLock });
        /** 读 ?name=true 这类布尔开关。 */
        const flag = (url, name) => url.searchParams.get(name) === 'true';
        // 清空：scope = memory / all
        route('/cognition-engine/clear', (url) => {
            const scope = url.searchParams.get('scope') ?? 'memory';
            if (scope !== 'memory' && scope !== 'all') {
                throw new HttpError(400, 'BAD_REQUEST', 'scope 只能是 memory / all');
            }
            let removed = 0;
            removed = api.memory.all().length;
            for (const fact of api.memory.all())
                api.memory.remove(fact.id);
            void api.stateStore.flush();
            return { cleared: 'memory', removed, memory: api.memory.stats() };
        }, { method: 'POST', requireAuth: true });
        // 真模型开关
        route('/cognition-engine/model', (url) => {
            // 两个参数各自独立：只传一个时不能把另一个重置掉。
            // （早期写法无条件 normalizeReflectionMode(null)，传 autoReflect 会顺手把引擎关成 off。）
            const mode = url.searchParams.get('mode');
            if (mode !== null)
                api.reflectionMode = api.normalizeReflectionMode(mode);
            const auto = url.searchParams.get('autoReflect');
            if (auto !== null)
                api.autoReflect = auto === 'true' || auto === '1';
            // effort 传空串 = 回到「自动（最低）」
            const effort = url.searchParams.get('effort');
            if (effort !== null)
                api.reflectionEffort = effort;
            void api.stateStore.flush();
            const { provider, model } = api.resolveModel();
            return {
                enabled: api.reflectionMode !== 'off',
                mode: api.reflectionMode,
                autoReflect: api.autoReflect,
                effort: api.reflectionEffort,
                efforts: api.availableEfforts,
                provider,
                model,
                available: provider !== '' && model !== '',
            };
        }, { method: 'POST', requireAuth: true });
        // 界面直接新建任务（含时间段）
        route('/cognition-engine/task/create', async (url) => {
            const description = (url.searchParams.get('description') ?? '').trim();
            if (description.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', 'description 不能为空');
            const s = url.searchParams.get('startAt');
            const e = url.searchParams.get('endAt');
            const rawTopics = url.searchParams.get('topicIds');
            const task = await api.taskManager.create_task(description, {
                ...(s === null ? {} : { startAt: Number(s) }),
                ...(e === null ? {} : { endAt: Number(e) }),
                ...(rawTopics === null
                    ? {}
                    : { topicIds: rawTopics.split(',').map((x) => x.trim()).filter((x) => x.length > 0) }),
            });
            return { task };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 调整任务顺序 / 并行
        route('/cognition-engine/task/meta', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const o = url.searchParams.get('order');
            const pl = url.searchParams.get('parallel');
            const task = await api.taskManager.set_meta(id, {
                ...(o === null ? {} : { order: Number(o) }),
                ...(pl === null ? {} : { parallel: pl === 'true' }),
            });
            if (task === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '任务不存在');
            return { task };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 归并同类记忆（手动触发）
        route('/cognition-engine/consolidate', () => {
            const groups = api.memory.consolidate();
            void api.stateStore.flush();
            return {
                groups: groups.length,
                merged: groups.reduce((sum, group) => sum + group.merged.length, 0),
                detail: groups,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 删除任务
        route('/cognition-engine/task/delete', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const ok = await api.taskManager.delete_task(id);
            if (!ok)
                throw new HttpError(400, 'BAD_REQUEST', '任务不存在');
            api.proactiveStore.clearByTarget(id, '任务已删除');
            return { id, deleted: true };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 改任务状态（页面上的「开始 / 完成 / 重新打开」）
        route('/cognition-engine/task/status', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const status = url.searchParams.get('status') ?? '';
            if (status !== 'PENDING' && status !== 'IN_PROGRESS' && status !== 'COMPLETED') {
                throw new HttpError(400, 'BAD_REQUEST', 'status 只能是 PENDING / IN_PROGRESS / COMPLETED');
            }
            const clue = url.searchParams.get('clue');
            const task = await api.taskManager.update_task_progress(id, status, clue === null || clue.trim().length === 0 ? undefined : clue.trim());
            // 联动：任务状态一变（尤其标记完成），立刻清掉它的待处理提醒。
            // 不这么做就会出现「任务早做完了，提醒还挂着」——用户会以为系统没在看。
            const cleared = api.proactiveStore.clearByTarget(id, status === 'COMPLETED' ? '任务已完成' : '任务状态已更新');
            // 反向联动（S10）：同一个 id 的工单阶段跟着走，别让两块看板说两套话
            const stage = status === 'COMPLETED' ? 'done' : status === 'IN_PROGRESS' ? 'doing' : 'open';
            for (const ticket of api.proactiveStore.tickets()) {
                if (ticket.targetId !== id)
                    continue;
                if (ticket.status === 'stale' || ticket.status === 'dismissed')
                    continue;
                api.proactiveStore.setStage(ticket.id, stage, { by: 'user', note: '从任务列表改状态' });
            }
            return { task, clearedReminders: cleared, ticketStage: stage };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 删除 / 恢复一条记忆（软删除）
        route('/cognition-engine/memory/delete', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const restore = url.searchParams.get('restore') === 'true';
            const ok = restore ? api.memory.restoreDeleted(id) : api.memory.softDelete(id);
            if (!ok)
                throw new HttpError(400, 'BAD_REQUEST', restore ? '没有可恢复的记忆' : '记忆不存在');
            api.refreshEvidence();
            // 联动：准则的证据链可能因此断裂 → 相关提醒要重算；已恢复则清掉旧的
            if (restore)
                api.proactiveStore.clearByTarget(id, '记忆已恢复');
            void api.stateStore.flush();
            return { id, deleted: !restore };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 真删一条记忆（CLN-07）——物理从 state.json 移除，**不可恢复**。
         *
         * 跟 `/memory/delete`（软删：设 deletedAt，可 restore）是两件事：
         * 软删的数据还在磁盘上。arXiv:2609.36414（DeLLM）明确说
         * `deleted data is not removed but instead becomes expired`——那不算删。
         * 真删把主数据移除，并沿 sourceIds 让派生准则失去支撑（同一篇：
         * `deletion to be correct if a message, along with all messages derived from
         * it by the LLM, is removed`）。
         *
         * 诚实边界：不承诺「物理清盘」。MemoryOps 的判断是对的——
         * `The valuable, testable guarantee is "deleted memory never influences an
         * answer", not a storage claim we can't back`。备份里仍有旧副本，如实告知。
         */
        route('/cognition-engine/purge/memory', async (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            const reason = (url.searchParams.get('reason') ?? '').trim();
            const dryRun = url.searchParams.get('dryRun') === 'true';
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            if (reason.length < 4)
                throw new HttpError(400, 'BAD_REQUEST', '必须给 reason（≥4 字）：真删不可恢复，要留下为什么删');
            const fact = api.memory.all().find((item) => item.id === id);
            if (fact === undefined) {
                return { ok: true, id, existed: false, note: '这条记忆不存在（幂等：删不存在的不算失败）' };
            }
            const derivedRules = api.playbook.all().filter((entry) => entry.sourceIds.includes(id)).map((entry) => entry.id);
            if (dryRun) {
                return {
                    ok: true,
                    dryRun: true,
                    id,
                    existed: true,
                    preview: { subject: fact.subject, contentHead: fact.content.slice(0, 60), derivedRules },
                    note: `会从 state.json 物理移除这条记忆，并让 ${derivedRules.length} 条引用它的准则重新评估证据链` +
                        '（全部来源失效 → orphaned，不再注入但也不删除）。真删不可恢复。',
                };
            }
            await Promise.all([
                api.stateStore.flush().catch(() => undefined),
                api.playbook.flush().catch(() => undefined),
                api.topics.flush().catch(() => undefined),
            ]);
            try {
                api.gaps.flush();
            }
            catch {
                /* 单个 store 落盘失败不该挡住备份 */
            }
            let backupName = '';
            try {
                backupName = api.createBackup({ dataDir: api.dataDir(), backupDir: backupDir() }).entry.name;
            }
            catch {
                /* 整库备份失败要如实报，不能假装成功 */
            }
            const removed = api.memory.remove(id);
            api.refreshEvidence();
            try {
                await api.stateStore.flush();
            }
            catch {
                /* 落盘失败会在 verification 里暴露 */
            }
            const stillThere = api.memory.all().some((item) => item.id === id);
            const rulesStillSupported = api.playbook
                .all()
                .filter((entry) => (entry.evidence?.supported ?? []).includes(id))
                .map((entry) => entry.id);
            const clean = !stillThere && rulesStillSupported.length === 0;
            try {
                api.audit.append({
                    op: 'purge.memory',
                    id,
                    subject: fact.subject,
                    origin: 'user',
                    detail: `reason=${reason} hash=${fact.hash} rules=${derivedRules.length}`,
                });
                api.audit.flush();
            }
            catch {
                /* 留痕失败不挡返回 */
            }
            return {
                ok: clean,
                dryRun: false,
                id,
                removed,
                verification: { stillThere, rulesStillSupported, clean },
                backup: backupName === '' ? '整库备份失败' : backupName,
                residualInBackups: '整库备份（cognition-backups/*.json.gz）里仍包含这条记忆的旧副本，备份不自动清理。' +
                    '要彻底移除需手动删相关备份；否则按 ICO 的做法它属于「beyond use」——不再加载、不再影响任何答案。',
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 历史日志脱敏（CLN-08）——把 jsonl 里密钥形状的字符串替换成占位符。
         *
         * 依据：CWE-532「Insertion of Sensitive Information into Log File」——
         * Twitter 2018 就是明文密码写进了内部日志，3.3 亿用户被迫重置。
         * OWASP Logging Cheat Sheet：密码/token/密钥/会话标识要 `removed, masked,
         * sanitised, hashed or encrypted`。safeguard.sh：`one leaked secret in a log
         * can outlive the secret's intended life`——秘密换了，日志还在。
         *
         * 覆盖范围：**只处理日志/事件类文件**。不含 `cognition-audit.jsonl`
         * （审计是「发生过什么」的账，不该被改），也不含 `cognition-sources.jsonl` /
         * `cognition-source-blocks.jsonl`（用户导入的资料原文，改了就破坏原始证据）。
         *
         * 字段级脱敏：逐行解析 JSON → 只改字符串值 → 重新序列化，结构一定合法。
         */
        route('/cognition-engine/purge/redact', async (url) => {
            const dryRun = url.searchParams.get('dryRun') === 'true';
            const root = api.dataDir();
            // 日志/事件类；**不含 audit（审计不可改）和 sources（资料原文）**
            const logFiles = [
                'cognition-injection.jsonl',
                'cognition-register.jsonl',
                'cognition-style.jsonl',
                'cognition-corrections.jsonl',
                'cognition-playbook-events.jsonl',
                'cognition-usage.jsonl',
                'cognition-autolearn.jsonl',
                'cognition-ctx-probe.jsonl',
                'cognition-inject-debug.jsonl',
                'cognition-research.jsonl',
                'cognition-sediment.jsonl',
                'cognition-compactions.jsonl',
            ];
            const targets = logFiles.map((name) => api.join(root, name)).filter((file) => api.existsSync(file));
            if (dryRun) {
                const preview = targets.map((file) => api.redactJsonlFile(file, { dryRun: true }));
                const totalChanged = preview.reduce((sum, item) => sum + item.changedLines, 0);
                return {
                    ok: true,
                    dryRun: true,
                    totalChanged,
                    files: preview,
                    note: totalChanged === 0
                        ? '日志里没有检测到密钥形状的字符串'
                        : `会改写 ${totalChanged} 行（字段级脱敏，结构不动）`,
                };
            }
            await Promise.all([
                api.stateStore.flush().catch(() => undefined),
                api.playbook.flush().catch(() => undefined),
                api.topics.flush().catch(() => undefined),
            ]);
            try {
                api.gaps.flush();
            }
            catch {
                /* 单个 store 落盘失败不该挡住备份 */
            }
            let backupName = '';
            try {
                backupName = api.createBackup({ dataDir: root, backupDir: backupDir() }).entry.name;
            }
            catch {
                /* 整库备份失败要如实报 */
            }
            const fileBackups = targets.map((file) => api.backupFileBeside(file)).filter((item) => item !== null);
            const results = targets.map((file) => api.redactJsonlFile(file));
            // 脱敏后重读验证：还有没有密钥形状残留
            const verification = targets.map((file) => ({ file, ...api.verifyNoSecrets(file, api.LOG_SECRET_PATTERNS) }));
            const residual = verification.reduce((sum, item) => sum + (item.hits === -1 ? 1 : Math.max(0, item.hits)), 0);
            const totalChanged = results.reduce((sum, item) => sum + item.changedLines, 0);
            const errors = results.filter((item) => item.error !== undefined);
            try {
                api.audit.append({
                    op: 'purge.redact',
                    id: 'logs',
                    subject: 'log-redaction',
                    origin: 'user',
                    detail: `changedLines=${totalChanged} residual=${residual} errors=${errors.length}`,
                });
                api.audit.flush();
            }
            catch {
                /* 留痕失败不挡返回 */
            }
            return {
                ok: errors.length === 0 && residual === 0,
                dryRun: false,
                totalChanged,
                files: results,
                verification,
                residual,
                backup: { whole: backupName === '' ? '整库备份失败' : backupName, perFile: fileBackups },
                note: residual > 0
                    ? `还有 ${residual} 个文件里有密钥形状残留，检查 verification`
                    : totalChanged === 0
                        ? '日志里没有检测到密钥形状的字符串'
                        : `已脱敏 ${totalChanged} 行，重读确认无残留`,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 手动修正一条记忆
        route('/cognition-engine/memory/update', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const content = url.searchParams.get('content');
            const subject = url.searchParams.get('subject');
            const recordedAt = url.searchParams.get('recordedAt');
            const superseded = url.searchParams.get('superseded');
            const fact = api.memory.updateFact(id, {
                ...(content === null ? {} : { content }),
                ...(subject === null ? {} : { subject }),
                ...(recordedAt === null ? {} : { recordedAt: Number(recordedAt) }),
                ...(superseded === null ? {} : { superseded: superseded === 'true' }),
            });
            if (fact === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '记忆不存在');
            void api.stateStore.flush();
            return {
                id: fact.id,
                content: fact.content,
                recordedAt: fact.recordedAt,
                superseded: fact.supersededAt !== null,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 设置一条记忆的衰减倍率（MEM-21），1-10。
         *
         * 依据 Deep Personalization 附录 B.2：`Decay is 1 for short-lived context and
         * 10 for durable context.` —— 短期经验该淡，持久规律不该淡，现在可以分开设。
         *
         * 为什么不自动推断：论文没给「怎么判断短期/持久」的方法；而且库里
         * 108/208 是「资料:」类，自动给高倍率等于悄悄改掉一半记忆的排序，没验证过。
         */
        route('/cognition-engine/memory/decay', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            const raw = url.searchParams.get('decay');
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            if (raw === null)
                throw new HttpError(400, 'BAD_REQUEST', '需要 decay（1-10）');
            const value = Number(raw);
            if (!Number.isFinite(value))
                throw new HttpError(400, 'BAD_REQUEST', 'decay 必须是数字 1-10');
            const fact = api.memory.setDecay(id, value);
            void api.stateStore.flush();
            return { id: fact.id, decay: fact.decay ?? 1 };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 界面直接写记忆
        route('/cognition-engine/memory/create', (url) => {
            const content = (url.searchParams.get('content') ?? '').trim();
            if (content.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', 'content 不能为空');
            const subject = url.searchParams.get('subject') ?? undefined;
            // 界面手写记忆：允许顺手给出处（可选）。有就记，没有就是「无从溯源」的记忆。
            const anchorRef = (url.searchParams.get('anchorRef') ?? '').trim();
            const anchorQuote = (url.searchParams.get('anchorQuote') ?? '').trim();
            const anchorType = (url.searchParams.get('anchorType') ?? 'turn').trim();
            const anchor = anchorRef.length === 0 || anchorQuote.length === 0
                ? undefined
                : {
                    type: (anchorType === 'source' || anchorType === 'tool' ? anchorType : 'turn'),
                    ref: anchorRef,
                    quote: anchorQuote,
                };
            const fact = api.memory.ingest({
                content,
                subject,
                source: 'user',
                origin: 'ui',
                ...(anchor === undefined ? {} : { anchor }),
            });
            void api.stateStore.flush();
            return { id: fact.id, subject: fact.subject };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 记忆准入规则：读 / 改
        route('/cognition-engine/rules', () => ({ rules: api.memory.getRules() }));
        route('/cognition-engine/rules/set', (url) => {
            // GUARD-02：只放行 transient。
            //
            // 原来这里四个开关都能改——那等于 config 层的限制形同虚设：
            // 任何人调一次 `/rules/set?sensitive=false` 就把密钥拦截关了。
            // 现在 sensitive / injection / authority 一律不接受，传了也不改，
            // 并如实告诉调用方「这几项被拒了」，而不是静默忽略。
            const patch = {};
            const transientRaw = url.searchParams.get('transient');
            if (transientRaw !== null)
                patch.transient = transientRaw === 'true';
            const refused = [];
            for (const key of ['sensitive', 'injection', 'authority']) {
                if (url.searchParams.get(key) !== null)
                    refused.push(key);
            }
            api.memory.setRules(patch);
            void api.stateStore.flush();
            return {
                rules: api.memory.getRules(),
                ...(refused.length === 0
                    ? {}
                    : {
                        refused,
                        note: '这几项是安全底线，不提供开关：关了 sensitive 等于密钥明文进记忆文件；关了 injection 等于让注入句被提炼成结论。',
                    }),
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 主题（人定的适用范围键）——
        route('/cognition-engine/topics', () => {
            // 每个主题挂了多条记忆/准则——页面上要显示人话，不是裸 id
            const facts = api.memory.all().filter((f) => f.deletedAt === undefined);
            const rules = api.playbook.all().filter((e) => e.status !== 'retired');
            // 取全部任务：已完成的也要能看到，否则点「完成」后任务会凭空消失
            const allTasks = api.taskManager.all();
            return {
                stats: api.topics.stats(),
                list: api.topics.all().map((topic) => {
                    const owned = allTasks.filter((task) => (task.topicIds ?? []).includes(topic.id));
                    return {
                        ...topic,
                        memoryCount: facts.filter((f) => f.topicIds.includes(topic.id)).length,
                        ruleCount: rules.filter((e) => e.topicIds.includes(topic.id)).length,
                        taskCount: owned.length,
                        // 主题卡片上直接列出「进行中事项」，任务不再是孤立台账
                        tasks: owned.slice(0, 5).map((task) => ({ id: task.id, description: task.description, status: task.status })),
                    };
                }),
                unclassified: {
                    memories: api.memory.all().filter((f) => f.deletedAt === undefined && f.topicIds.length === 0).length,
                    rules: rules.filter((e) => e.topicIds.length === 0).length,
                },
            };
        });
        route('/cognition-engine/topics/add', async (url) => {
            const aliases = (url.searchParams.get('aliases') ?? '')
                .split(',')
                .map((a) => a.trim())
                .filter((a) => a.length > 0);
            const parent = url.searchParams.get('parentId');
            const result = api.topics.add({
                name: url.searchParams.get('name') ?? '',
                description: url.searchParams.get('description') ?? '',
                aliases,
                parentId: parent === null || parent.length === 0 ? null : parent,
            });
            if (typeof result === 'string')
                return { accepted: false, reason: result };
            await api.topics.flush();
            return { accepted: true, topic: result };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/topics/update', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const name = url.searchParams.get('name');
            const description = url.searchParams.get('description');
            const aliasesRaw = url.searchParams.get('aliases');
            const parentRaw = url.searchParams.get('parentId');
            const ok = api.topics.update(id, {
                ...(name === null ? {} : { name }),
                ...(description === null ? {} : { description }),
                ...(aliasesRaw === null
                    ? {}
                    : { aliases: aliasesRaw.split(',').map((a) => a.trim()).filter((a) => a.length > 0) }),
                ...(parentRaw === null ? {} : { parentId: parentRaw.length === 0 ? null : parentRaw }),
            });
            if (!ok)
                throw new HttpError(400, 'BAD_REQUEST', '主题更新失败：不存在、重名或父级非法');
            await api.topics.flush();
            return { id, updated: true };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/topics/archive', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            if (!api.topics.archive(id))
                throw new HttpError(400, 'BAD_REQUEST', '主题不存在');
            await api.topics.flush();
            return { id, archived: true };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/topics/assign', async (url) => {
            const targetType = url.searchParams.get('targetType') ?? '';
            const id = url.searchParams.get('id') ?? '';
            const topicIds = (url.searchParams.get('topicIds') ?? '')
                .split(',')
                .map((x) => x.trim())
                .filter((x) => x.length > 0);
            // 只允许挂到存在且未归档的主题，避免悬空引用
            const valid = topicIds.filter((tid) => api.topics.get(tid)?.status === 'active');
            if (targetType === 'memory') {
                api.memory.setTopics(id, valid);
                void api.stateStore.flush();
                return { targetType, id, topicIds: valid };
            }
            if (targetType === 'rule') {
                if (!api.playbook.setTopics(id, valid))
                    throw new HttpError(400, 'BAD_REQUEST', '准则不存在');
                await api.playbook.flush();
                return { targetType, id, topicIds: valid };
            }
            if (targetType === 'task') {
                const task = await api.taskManager.set_meta(id, { topicIds: valid });
                if (task === undefined)
                    throw new HttpError(400, 'BAD_REQUEST', '任务不存在');
                return { targetType, id, topicIds: valid };
            }
            throw new HttpError(400, 'BAD_REQUEST', 'targetType 只能是 memory / rule / task');
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 只给候选，不落库——主题是人工确认的
        route('/cognition-engine/topics/suggest', (url) => {
            const text = url.searchParams.get('text') ?? '';
            return { suggestions: api.topics.match(text, 3) };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 准则蒸馏 ——
        route('/cognition-engine/playbook/distill', async (url) => {
            const raw = url.searchParams.get('maxCandidates');
            const maxCandidates = raw === null ? 5 : Math.max(1, Math.min(10, Number(raw)));
            return api.runDistill({ maxCandidates: Number.isFinite(maxCandidates) ? maxCandidates : 5 });
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 准则本 ——
        route('/cognition-engine/playbook', (url) => {
            const includeRejected = url.searchParams.get('includeRejected') === 'true';
            return {
                stats: api.playbook.stats(),
                // 带上计算出来的过期标记：页面不用自己算时间，也能正确分组到「已过期」
                entries: api.playbook.all().filter((entry) => includeRejected || entry.status !== 'rejected').map((entry) => ({
                    ...entry,
                    expired: entry.status === 'active' && api.playbook.isExpired(entry),
                })),
                rendered: api.playbook.render(),
            };
        });
        route('/cognition-engine/playbook/candidate', async (url) => {
            const rawValidTo = url.searchParams.get('validTo');
            const outcome = api.playbook.submit({
                content: url.searchParams.get('content') ?? '',
                section: url.searchParams.get('section') ?? undefined,
                sourceIds: (url.searchParams.get('sourceIds') ?? '')
                    .split(',')
                    .map((id) => id.trim())
                    .filter((id) => id.length > 0),
                validTo: rawValidTo === null ? null : (api.parseMoment(rawValidTo) ?? null),
            });
            if (outcome.accepted)
                await api.playbook.flush();
            return outcome;
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/playbook/add', async (url) => {
            // 边界用逗号/顿号分隔（面板一行输入），空 = 未声明 → addManual 会打回
            const boundaryRaw = url.searchParams.get('boundary') ?? '';
            const boundaryEnvs = boundaryRaw
                .split(/[,，、;；]/)
                .map((value) => value.trim())
                .filter((value) => value.length > 0);
            const outcome = api.playbook.addManual({
                content: url.searchParams.get('content') ?? '',
                section: url.searchParams.get('section') ?? undefined,
                boundaryEnvs,
            });
            if (outcome.accepted)
                await api.playbook.flush();
            return outcome;
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/playbook/act', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const action = url.searchParams.get('action') ?? '';
            let ok = false;
            /** 如果这一步触发过 CPE 回归检查，把结果带回去（页面据此解释「为什么被回滚」）。 */
            let gate;
            /** true 表示「没成功但不是故障」（预算用尽转 shadow / 回归回滚），不要抛 500。 */
            let softFail = false;
            switch (action) {
                case 'accept': {
                    // 候选没有边界就不能生效（P3-1）；允许在采纳时一并传 envs
                    const boundaryRaw = url.searchParams.get('envs') ?? '';
                    if (boundaryRaw.trim().length > 0) {
                        api.playbook.setBoundary(id, boundaryRaw.split(/[|｜]/).map((value) => value.trim()).filter((value) => value.length > 0));
                    }
                    else {
                        const target = api.playbook.get(id);
                        if (target !== undefined && (target.boundaryEnvs ?? []).length === 0) {
                            return { ok: false, error: '先填适用边界（envs）再采纳：没有边界的准则会被到处套用' };
                        }
                    }
                    // P4-2 practice probe：先看历史上会不会撞上用户纠正
                    try {
                        const target = api.playbook.get(id);
                        if (target !== undefined) {
                            const probe = api.runPracticeProbes({
                                candidate: target.content,
                                turns: api.buildProbeTurns(api.config.probeMaxTurns ?? 60),
                                minOverlap: api.config.probeMinOverlap ?? 0.3,
                                maxCounter: api.config.probeMaxCounter ?? 2,
                            });
                            if (probe.verdict === 'reject') {
                                return { ok: false, error: 'practice probe 拒收：' + probe.reason, probe };
                            }
                        }
                    }
                    catch {
                        /* 试跑本身失败不阻断（没有样本时本来也判不了） */
                    }
                    // 学习预算（S6）：名额用尽时**转进 shadow 试运行**，而不是硬拒。
                    // 这样「想学」和「别污染上下文」两件事都满足。
                    api.budget.syncActiveRules(api.playbook.stats().active);
                    const budgetCheck = api.budget.canLearn('new');
                    if (!budgetCheck.ok) {
                        const candidate = api.playbook.get(id);
                        const shadowed = api.shadow.add({
                            text: candidate?.content ?? '',
                            subject: candidate?.section ?? '未分类',
                            source: 'budget-overflow',
                            note: budgetCheck.reason ?? '本周名额已用完',
                        });
                        ok = api.playbook.reject(id); // 移出待审，进 shadow 观察
                        softFail = true;
                        gate = { budget: budgetCheck, shadowId: shadowed.entry?.id ?? null, movedToShadow: true };
                        break;
                    }
                    // CPE 闸门：启用一条新准则前先快照，启用后跑回归集；
                    // 掉分超阈值就回滚文件并拒绝本次启用——这是「越学越稳」的落点。
                    //
                    // 严格模式（默认）：如果回归集样本不足，压根测不出来，就不放行——
                    // 转 shadow 观察，等有足够用例再启用。理由：一个测不出来的闸门，
                    // 通过它等于没有闸门（NeMo 的质量门要求基准必须两边都在，缺就算失败；
                    // ai_eval 空题集直接 passed_gate=FALSE，不给 0 分当及格）。
                    if (api.config.cpeStrictGate) {
                        const preCheck = api.cpe.check(api.ruleRankResolver);
                        if (api.blocksAcceptance(preCheck.status, api.config.cpeStrictGate)) {
                            const candidate = api.playbook.get(id);
                            const shadowed = api.shadow.add({
                                text: candidate?.content ?? '',
                                subject: candidate?.section ?? '未分类',
                                source: 'gate-insufficient',
                                note: preCheck.note ?? '回归集样本不足，无法评估',
                            });
                            api.playbook.reject(id, '转 shadow：回归集不足');
                            ok = false;
                            softFail = true;
                            gate = {
                                ...preCheck,
                                movedToShadow: true,
                                shadowId: shadowed.entry?.id ?? null,
                                reason: '回归集样本不足，无法评估；已转 shadow 观察，先补用例再启用',
                            };
                            break;
                        }
                    }
                    const snap = api.cpe.snapshotFiles([api.playbook.path]);
                    ok = api.playbook.accept(id);
                    if (ok) {
                        await api.playbook.flush();
                        const check = api.cpe.check(api.ruleRankResolver);
                        gate = check;
                        if (check.status === 'red') {
                            api.cpe.restoreFiles(snap);
                            api.playbook.loadSync();
                            api.cpe.recordIncident({
                                label: `accept ${id}`,
                                before: check.passRate === null || check.delta === null ? null : check.passRate - check.delta,
                                after: check.passRate,
                                dropped: check.delta,
                                rolledBack: true,
                                detail: check.note,
                            });
                            ok = false;
                            softFail = true;
                        }
                        else {
                            api.ruleEvents.append({ type: 'RuleAccepted', ruleId: id, by: 'user' });
                            api.budget.consume('new');
                        }
                    }
                    break;
                }
                case 'reject':
                    ok = api.playbook.reject(id);
                    break;
                case 'retire':
                    ok = api.playbook.retire(id, '手动停用');
                    if (ok) {
                        api.ruleEvents.append({ type: 'RuleRetired', ruleId: id, reason: '手动停用', by: 'user' });
                        // 停用后这条不再参与注入，关于它的提醒也就没意义了
                        api.proactiveStore.clearByTarget(id, '准则已停用');
                    }
                    break;
                case 'revive':
                    ok = api.playbook.revive(id);
                    break;
                case 'revise': {
                    const nextContent = url.searchParams.get('content') ?? '';
                    const diagnosis = url.searchParams.get('diagnosis') ?? '';
                    const evidence = url.searchParams.get('evidence') ?? '';
                    try {
                        ok = api.playbook.revise(id, nextContent, {
                            ...(diagnosis.trim().length === 0 ? {} : { diagnosis }),
                            ...(evidence.trim().length === 0 ? {} : { evidence }),
                        });
                    }
                    catch (error) {
                        return { ok: false, error: api.messageOf(error) };
                    }
                    // 修旧也占名额（但不拦：改错比不改好）
                    if (ok) {
                        api.budget.consume('revise');
                        api.proactiveStore.clearByTarget(id, '准则已修订');
                    }
                    break;
                }
                case 'extend': {
                    const raw = url.searchParams.get('validTo');
                    ok = api.playbook.extend(id, raw === null ? null : (api.parseMoment(raw) ?? null));
                    if (ok)
                        api.proactiveStore.clearByTarget(id, '准则已续期');
                    break;
                }
                case 'helpful':
                    ok = api.playbook.mark(id, 'helpful');
                    break;
                case 'harmful':
                    ok = api.playbook.mark(id, 'harmful');
                    break;
                // 永久删除（任意状态）。停用只是不注入，删除是当它没存在过。
                case 'delete':
                    ok = api.playbook.remove(id);
                    if (ok) {
                        api.ruleEvents.append({ type: 'RuleRetired', ruleId: id, reason: '人工删除', by: 'user' });
                        api.proactiveStore.clearByTarget(id, '准则已删除');
                    }
                    break;
                // 人工标记冲突对：自动检测不可靠时用这个
                case 'markConflict': {
                    const otherId = url.searchParams.get('otherId') ?? '';
                    ok = api.playbook.markConflict(id, otherId);
                    break;
                }
                // 未决冲突的人工裁决：保留哪一条
                case 'resolve': {
                    const keepId = url.searchParams.get('keepId') ?? '';
                    ok = api.playbook.resolveConflict(keepId, id, url.searchParams.get('reason') ?? '人工裁决');
                    break;
                }
                // 立墓碑：这条本来就错了（区别于被更好的取代）
                case 'revoke':
                    ok = api.playbook.revoke(id, url.searchParams.get('reason') ?? '人工撤销');
                    if (ok)
                        api.ruleEvents.append({ type: 'RuleRevoked', ruleId: id, reason: url.searchParams.get('reason') ?? '人工撤销', by: 'user' });
                    break;
                // 分项使用打标：applied / appliedGood / appliedBad / missed / userCorrected
                case 'usage': {
                    const kind = url.searchParams.get('kind') ?? '';
                    const allowed = ['applied', 'appliedGood', 'appliedBad', 'missed', 'userCorrected'];
                    if (!allowed.includes(kind))
                        throw new HttpError(400, 'BAD_REQUEST', `kind 只能是 ${allowed.join(' / ')}`);
                    ok = api.playbook.markUsage(id, kind, url.searchParams.get('trace') ?? '');
                    break;
                }
                // 设置证据来源（sourceIds）：改完立刻重算证据链
                case 'source': {
                    const ids = (url.searchParams.get('sourceIds') ?? '')
                        .split(',')
                        .map((x) => x.trim())
                        .filter((x) => x.length > 0);
                    ok = api.playbook.setSourceIds(id, ids);
                    if (ok)
                        api.refreshEvidence();
                    break;
                }
                // 三道约束开关：只改传了的项，没传的保持原值
                case 'flags': {
                    const bool = (name) => {
                        const value = url.searchParams.get(name);
                        return value === null ? undefined : value === 'true' || value === '1';
                    };
                    const str = (name) => url.searchParams.get(name) ?? undefined;
                    ok = api.playbook.setFlags(id, {
                        guard: bool('guard'),
                        enforce: bool('enforce'),
                        audit: bool('audit'),
                        trigger: str('trigger'),
                        required: str('required'),
                        when: str('when'),
                    });
                    break;
                }
                // 手动升正弱准则（2026-12-04）：用户看完内容觉得对，立刻生效。
                // 不走 implicitOk 阈值——刚上线的条目计数是 0，等几十轮不现实。
                case 'promote': {
                    ok = api.playbook.forcePromote(id);
                    break;
                }
                default:
                    throw new HttpError(400, 'BAD_REQUEST', 'action 只能是 accept/reject/retire/revive/revise/extend/helpful/harmful/delete/flags/promote');
            }
            if (!ok && !softFail)
                throw new HttpError(400, 'BAD_REQUEST', `准则本操作失败：${action} ${id}`);
            await api.playbook.flush();
            return { id, action, ok, ...(gate === undefined ? {} : { gate }) };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 一键升正全部弱准则（2026-12-04）。
        //
        // 为什么需要单独一个路由：面板上「有 5 条待确认」是批量场景，
        // 让用户一条条点 promote 太啰嗦。判断权归用户，点一次全部生效。
        route('/cognition-engine/playbook/promote-all', async () => {
            const result = api.playbook.forcePromoteAll();
            return {
                ok: true,
                promoted: result.promoted,
                skipped: result.skipped,
                count: result.promoted.length,
                effect: result.promoted.length === 0
                    ? '没有待确认的弱准则'
                    : `已升正 ${result.promoted.length} 条，下一轮起正常注入（不再每 8 轮才试运行一次）`,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /* ------------------------------------------------------------------ */
        /* 跨事件整合（StructMem, ACL 2026 §3.2）                              */
        /* ------------------------------------------------------------------ */
        /**
         * 整合状态落盘（纯 JSON，无外部数据库）。
         *
         * 只记「上次整合到哪个时间点」和几个计数，不存假设正文——
         * 假设本身作为记忆入库（perspective='relation'），走记忆那套生命周期，
         * 不在这里另起一份，避免两份数据打架。
         */
        const crossEventStatePath = () => api.join(api.dataDir(), 'cognition-cross-event.json');
        const readCrossEventState = () => {
            try {
                const raw = api.readFileSync(crossEventStatePath(), 'utf8').replace(/^\uFEFF/, '');
                const parsed = JSON.parse(raw);
                return {
                    lastConsolidatedAt: Number(parsed['lastConsolidatedAt'] ?? 0) || 0,
                    runs: Number(parsed['runs'] ?? 0) || 0,
                    hypotheses: Number(parsed['hypotheses'] ?? 0) || 0,
                    lastRunAt: Number(parsed['lastRunAt'] ?? 0) || 0,
                    ...(typeof parsed['lastError'] === 'string' ? { lastError: parsed['lastError'] } : {}),
                };
            }
            catch {
                return { lastConsolidatedAt: 0, runs: 0, hypotheses: 0, lastRunAt: 0 };
            }
        };
        const writeCrossEventState = (next) => {
            try {
                api.mkdirSync(api.dataDir(), { recursive: true });
                api.writeFileSync(crossEventStatePath(), JSON.stringify({ version: 1, ...next }, null, 2) + '\n', 'utf8');
            }
            catch {
                /* 状态写不进去不影响主流程 */
            }
        };
        /** 缓冲 = 上次整合之后新写入的存活事实（排除本功能自己产出的假设，避免自我强化）。 */
        const crossEventBuffer = () => {
            const state = readCrossEventState();
            const out = [];
            for (const fact of api.memory.all()) {
                if (fact.deletedAt !== undefined)
                    continue;
                if (fact.supersededAt !== null)
                    continue;
                if (fact.archived === true)
                    continue;
                if (fact.mergedInto !== undefined)
                    continue;
                // 自己的输出不再当输入：否则「假设→再假设」会越推越远
                if ((fact.tags ?? []).includes('cross-event'))
                    continue;
                if (fact.recordedAt <= state.lastConsolidatedAt)
                    continue;
                out.push(fact);
            }
            out.sort((a, b) => a.recordedAt - b.recordedAt);
            // 冷启动/长期未整合时缓冲会等于全库，历史就空了，种子永远选不出来。
            // 只取最近 N 条当「新」，更早的当「历史」（见 CONSOLIDATION_MAX_BUFFER 注释）。
            return out.length > api.CONSOLIDATION_MAX_BUFFER ? out.slice(-api.CONSOLIDATION_MAX_BUFFER) : out;
        };
        // 只读诊断：面板和排查都用它，不调模型、不写盘。
        route('/cognition-engine/cross-event/state', () => {
            const state = readCrossEventState();
            const buffer = crossEventBuffer();
            const alive = api.memory.all().filter((fact) => fact.deletedAt === undefined);
            const index = api.buildEventIndex(alive);
            const relationFacts = alive.filter((fact) => fact.perspective === 'relation');
            return {
                lastConsolidatedAt: state.lastConsolidatedAt,
                lastRunAt: state.lastRunAt,
                runs: state.runs,
                hypotheses: state.hypotheses,
                ...(state.lastError === undefined ? {} : { lastError: state.lastError }),
                bufferSize: buffer.length,
                bufferEvents: new Set(buffer.map((fact) => api.eventIdOf(fact))).size,
                totalEvents: index.size,
                relationFacts: relationFacts.length,
                ready: api.shouldConsolidate(buffer),
                threshold: { minBuffer: 6, minDistinct: 2 },
            };
        });
        // 手动触发一次整合。
        //
        // **为什么是手动而不是自动**：这一步要调模型（花钱）。库里既有的原则是
        // 「避免在我不知情的时候花你的钱」（见 autolearn 路由的报错文案），
        // 所以默认只给手动入口；要自动跑，得先让用户明确打开开关。
        route('/cognition-engine/cross-event/run', async () => {
            const state = readCrossEventState();
            const buffer = crossEventBuffer();
            if (!api.shouldConsolidate(buffer)) {
                return {
                    ok: false,
                    reason: '缓冲不够：现在 ' + buffer.length + ' 条，至少要 6 条且内容不全重复',
                    bufferSize: buffer.length,
                };
            }
            const alive = api.memory.all().filter((fact) => fact.deletedAt === undefined);
            const seeds = api.selectSeeds(buffer, alive, { k: api.CONSOLIDATION_SEED_K });
            if (seeds.length === 0) {
                return {
                    ok: false,
                    reason: '没找到语义相关的历史事件（种子为空），这次不花模型调用',
                    bufferSize: buffer.length,
                };
            }
            const cross = api.reconstructCrossEvents(buffer, seeds, alive);
            const context = api.buildCrossEventContext(cross);
            const eventIds = cross.events.map((event) => event.eventId);
            let raw = '';
            try {
                raw = await api.callRealModel(api.buildConsolidationPrompt({ context, eventIds }), 2000, 'cross-event');
            }
            catch (error) {
                const message = api.messageOf(error);
                writeCrossEventState({ ...state, lastRunAt: Date.now(), lastError: message.slice(0, 200) });
                throw new Error('跨事件整合调用失败：' + message);
            }
            const hypotheses = api.parseConsolidation(raw, eventIds);
            let stored = 0;
            for (const hypothesis of hypotheses) {
                try {
                    api.memory.ingest({
                        content: hypothesis.content,
                        subject: '跨事件:' + hypothesis.kind,
                        tags: ['cross-event', 'kind:' + hypothesis.kind, ...hypothesis.eventIds.map((id) => 'from:' + id)],
                        importance: 0.6,
                        source: 'cross-event',
                        perspective: 'relation',
                    });
                    stored += 1;
                }
                catch {
                    /* 单条写失败不影响其它条 */
                }
            }
            if (stored > 0)
                void api.stateStore.flush();
            writeCrossEventState({
                lastConsolidatedAt: buffer[buffer.length - 1]?.recordedAt ?? state.lastConsolidatedAt,
                runs: state.runs + 1,
                hypotheses: state.hypotheses + stored,
                lastRunAt: Date.now(),
            });
            return {
                ok: true,
                bufferSize: buffer.length,
                seeds: seeds.map((seed) => ({ eventId: seed.eventId, score: Number(seed.score.toFixed(3)) })),
                parsed: hypotheses.length,
                stored,
                ...(hypotheses.length === 0 ? { note: '模型没给出可回溯的跨事件假设（来源不足两条的会被丢弃）' } : {}),
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 最近一次**已提交**的实际注入快照（排查「面板说有、模型看不到」这类问题用）
        //
        // 只读 lastCommittedInjection（pre-step 在宿主接受 enter 后写入），**不现渲染**：
        // 轮询、turn/end、改准则/加记忆都可能让 live render 与模型收到的文本分叉。
        // 还没有任何提交 → committed:false + source:'none' + 空文本（面板显示「未提交」）。
        // 快照里稳定段（system prompt）/动态段（runtime-context）都是提交那一刻冻住的原文。
        route('/cognition-engine/injected', () => {
            const activeRuleCount = api.playbook.all().filter((entry) => entry.status === 'active').length;
            const assumptions = api.lastSessionId === null ? [] : api.assumptionLedger.list(api.lastSessionId).map((item) => item.text);
            const snapshot = api.lastCommittedInjection;
            if (snapshot === null) {
                return {
                    committed: false,
                    turn: null,
                    at: null,
                    source: 'none',
                    chars: 0,
                    text: '',
                    systemText: '',
                    noteText: '',
                    persona: api.persona.render(),
                    ruleCount: 0,
                    activeRuleCount,
                    injectMaxInstances: api.config.injectMaxInstances,
                    assumptions,
                    note: '尚未提交任何一轮注入：宿主接受 enter 后，这里才会显示实际注入的内容',
                };
            }
            return {
                committed: true,
                /** 这份快照对应的轮次（来自 pre-step 的 payload.turn） */
                turn: snapshot.turn,
                at: snapshot.at,
                agentId: snapshot.agentId,
                source: snapshot.source,
                restored: snapshot.restored === true,
                chars: snapshot.combined.length,
                text: snapshot.combined,
                /** 稳定段（提交时原样；进 system prompt，低频变） */
                systemText: snapshot.systemText,
                /** 动态段（提交时原样；走 runtime-context，每轮可变） */
                noteText: snapshot.noteText,
                persona: api.persona.render(),
                /** 提交时实际展开的准则条数 / 当前生效准则总数（用于判断有没有被折叠） */
                ruleCount: snapshot.ruleIds.length,
                activeRuleCount,
                injectMaxInstances: api.config.injectMaxInstances,
                assumptions,
            };
        });
        // 人格块（S3）：查看 / 提案 / 确认 / 拒绝。
        // 设计上 agent 只能 propose，只有 confirm 才真的改写——人格被悄悄重写是最难查的退化。
        route('/cognition-engine/persona', () => {
            const doc = api.persona.document;
            return {
                present: doc !== undefined,
                revision: doc?.revision ?? 0,
                updatedAt: doc?.updatedAt ?? 0,
                path: api.persona.path,
                usage: api.persona.usage(),
                render: api.persona.render(),
                /** 上次写盘失败原因；非空说明「改了但没存下」，不能当成功。 */
                saveError: api.persona.lastSaveError ?? null,
                /** traits / slots 只做审计，不进注入段（BFI-2 不是文本分类器）。 */
                audit: doc === undefined
                    ? undefined
                    : {
                        personaTraits: doc.blocks.persona.traits ?? {},
                        personaInteractionStyle: doc.blocks.persona.interactionStyle ?? {},
                        humanSlots: doc.blocks.human.slots ?? {},
                        humanFacts: doc.blocks.human.facts ?? [],
                    },
                history: doc === undefined ? [] : [...doc.blocks.persona.history, ...doc.blocks.human.history].slice(-10),
                /**
                 * 原始块内容（编辑页面要用）。
                 *
                 * 只认 limit / readOnly / lockedPhrases / value 这四项——
                 * `traits` / `slots` / `facts` / `history` 一律不在这里返回给编辑框，
                 * 免得页面把它们当成可编辑正文写回去。
                 */
                blocks: doc === undefined
                    ? null
                    : {
                        persona: {
                            value: doc.blocks.persona.value,
                            limit: doc.blocks.persona.limit,
                            readOnly: doc.blocks.persona.readOnly === true,
                            lockedPhrases: doc.blocks.persona.lockedPhrases ?? [],
                        },
                        human: {
                            value: doc.blocks.human.value,
                            limit: doc.blocks.human.limit,
                            readOnly: doc.blocks.human.readOnly === true,
                            lockedPhrases: doc.blocks.human.lockedPhrases ?? [],
                        },
                    },
                budget: doc?.budget ?? null,
                pending: api.persona.pending(),
            };
        });
        // 从零创建人格文件（首次启用走这里；已存在时拒绝，不能当覆盖后门）
        route('/cognition-engine/persona/create', (url) => api.persona.create({
            persona: url.searchParams.get('persona') ?? '',
            human: url.searchParams.get('human') ?? '',
        }), { method: 'POST' });
        // CPE 回归闸门（S5）
        route('/cognition-engine/cpe', () => {
            const doc = api.cpe.document;
            return {
                path: api.cpe.path,
                thresholds: doc.thresholds,
                holdout: {
                    cases: doc.holdout.cases.length,
                    frozenAt: doc.holdout.frozenAt,
                    neverUsedForGeneration: doc.holdout.neverUsedForGeneration,
                    derivedFromRules: doc.holdout.cases.filter((item) => item.derivedFrom === 'rules').length,
                    // 面板要看见每一条，才能删（count 不够）
                    caseList: doc.holdout.cases.map((item) => ({
                        id: item.id,
                        question: item.question,
                        expectedRuleIds: item.expectedRuleIds,
                        derivedFrom: item.derivedFrom,
                        note: item.note ?? null,
                    })),
                },
                baseline: doc.baseline,
                lastCheck: doc.lastCheck,
                /** CTX-15：失败归属分布（检索侧口径）—— context-missing 是检索/注入的锅，context-partial 同理；context-ignored 留给未来。只答「准则有没有进 top-K」，不答「模型是否真用了」（Attribution Blind Spot 2605.26778 说这做不到）。 */
                attribution: doc.lastCheck?.attributionSummary ?? { 'context-missing': 0, 'context-partial': 0, 'context-ignored': 0 },
                attributionScope: '检索侧（context 有没有到 top-K），不含「模型用了没有」',
                incidents: doc.incidents.slice(-5),
                /** 实时算一遍，不写盘：看一眼当前回归通过率 */
                live: api.cpe.evaluate(api.ruleRankResolver),
                saveError: api.cpe.lastSaveError ?? null,
            };
        });
        route('/cognition-engine/cpe/case', (url) => {
            const question = url.searchParams.get('question') ?? '';
            const rules = (url.searchParams.get('rules') ?? '')
                .split(',')
                .map((item) => item.trim())
                .filter((item) => item.length > 0);
            const note = url.searchParams.get('note');
            return api.cpe.addCase({ question, expectedRuleIds: rules, ...(note === null ? {} : { note }), by: 'user' });
        }, { method: 'POST' });
        route('/cognition-engine/cpe/case/remove', (url) => ({ id: url.searchParams.get('id') ?? '', ok: api.cpe.removeCase(url.searchParams.get('id') ?? '') }), { method: 'POST' });
        route('/cognition-engine/cpe/seed', () => api.cpe.seedFromRules(api.playbook.all().filter((entry) => entry.status === 'active').map((entry) => ({ id: entry.id, content: entry.content }))), { method: 'POST' });
        route('/cognition-engine/cpe/freeze', () => api.cpe.freeze(), { method: 'POST' });
        route('/cognition-engine/cpe/unfreeze', () => api.cpe.unfreeze(), { method: 'POST' });
        route('/cognition-engine/cpe/thresholds', (url) => {
            const raw = url.searchParams.get('minCases');
            const minCases = raw === null ? undefined : Number(raw);
            return api.cpe.setThresholds(minCases === undefined || !Number.isFinite(minCases) ? {} : { minCases: Math.max(1, Math.round(minCases)) });
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/cpe/baseline', () => api.cpe.measureBaseline(api.ruleRankResolver), { method: 'POST' });
        route('/cognition-engine/cpe/check', () => api.cpe.check(api.ruleRankResolver), { method: 'POST' });
        // 学习预算（S6）
        route('/cognition-engine/budget', () => {
            api.budget.syncActiveRules(api.playbook.stats().active);
            return { path: api.budget.path, ...api.budget.status(), saveError: api.budget.lastSaveError ?? null };
        });
        route('/cognition-engine/budget/signals', () => {
            // 只喂能算出来的指标，其余留空（宁可漏报也不误停）
            const stats = api.playbook.stats();
            const orphaned = api.playbook.all().filter((entry) => entry.evidence?.status === 'orphaned').length;
            return api.budget.evaluateSignals({ activeRules: stats.active, orphanedRules: orphaned });
        });
        route('/cognition-engine/budget/pause', (url) => {
            const code = url.searchParams.get('code') ?? 'futile';
            api.budget.pause({
                code: (['futile', 'still-wrong', 'overcrowded', 'flip-flop', 'idle-quota'].includes(code) ? code : 'futile'),
                reason: url.searchParams.get('reason') ?? '手动暂停学习',
                action: 'pause-new',
            });
            return api.budget.status();
        }, { method: 'POST' });
        route('/cognition-engine/budget/resume', () => {
            api.budget.resume();
            return api.budget.status();
        }, { method: 'POST' });
        // shadow 试运行（S6）
        route('/cognition-engine/shadow', () => ({
            path: api.shadow.path,
            stats: api.shadow.stats(),
            entries: api.shadow.all().slice(-30),
            saveError: api.shadow.lastSaveError ?? null,
        }));
        route('/cognition-engine/shadow/add', (url) => {
            const result = api.shadow.add({
                text: url.searchParams.get('text') ?? '',
                subject: url.searchParams.get('subject') ?? undefined,
                source: url.searchParams.get('source') ?? 'manual',
            });
            return result;
        }, { method: 'POST' });
        route('/cognition-engine/shadow/record', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const flag = (name) => url.searchParams.get(name) === 'true';
            return {
                id,
                ok: api.shadow.record(id, {
                    occurrence: flag('occurrence'),
                    hit: flag('hit'),
                    helpful: flag('helpful'),
                    harmful: flag('harmful'),
                }),
            };
        }, { method: 'POST' });
        route('/cognition-engine/shadow/promote', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const promoted = api.shadow.promote(id);
            if (!promoted.ok || promoted.entry === undefined)
                return promoted;
            // 转正 = 走正常提交路径（仍需人工在准则本里 accept，不绕过审核）
            const outcome = api.playbook.submit({ section: promoted.entry.subject, content: promoted.entry.text });
            await api.playbook.flush();
            return { ...promoted, submitted: outcome.accepted, ruleId: outcome.entry?.id ?? null };
        }, { method: 'POST' });
        route('/cognition-engine/shadow/reject', (url) => ({
            id: url.searchParams.get('id') ?? '',
            ok: api.shadow.reject(url.searchParams.get('id') ?? '', url.searchParams.get('note') ?? undefined),
        }), { method: 'POST' });
        route('/cognition-engine/shadow/sweep', () => ({ expired: api.shadow.sweepExpired().map((entry) => entry.id) }), { method: 'POST' });
        // 主动闸门（S7）：默认 P1 只记录，不发言
        route('/cognition-engine/proactive', () => {
            const doc = api.proactiveStore.document;
            return {
                path: api.proactiveStore.path,
                phase: doc.phase,
                /** P1 永远不发言；这条字段就是给页面「为什么没有主动消息」的解释。 */
                recordOnly: doc.phase === 'P1',
                rules: doc.rules,
                pending: api.proactiveStore.pending().slice(0, 20),
                // 进了队列的：不主动弹，但面板上要能看到，否则等于悄悄丢了
                queued: api.proactiveStore.queued().slice(0, 20),
                stats: { ...doc.stats, adoptionRate: api.proactiveStore.adoptionRate() },
                /** 下一阶段的门槛，页面直接展示，避免「为什么不能开 P3」的疑问。 */
                gates: { p3MinSamples: 20, p3MinAdoption: 0.7 },
                saveError: api.proactiveStore.lastSaveError ?? null,
            };
        });
        route('/cognition-engine/proactive/scan', () => api.runProactiveScan(), { method: 'POST' });
        route('/cognition-engine/proactive/adopt', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const item = api.proactiveStore.findPending(id);
            // 「好，我去处理」= 这件事真的开始做了 → 关联任务标成「进行中」。
            // 只动 pending-due 这一类：缺口/准则那几类没有对应的任务台账。
            let taskUpdated = null;
            if (item !== undefined && item.kind === 'pending-due') {
                try {
                    const task = await api.taskManager.update_task_progress(item.targetId, 'IN_PROGRESS', '从提醒里点「我去处理」');
                    if (task !== undefined)
                        taskUpdated = { id: task.id, status: task.status };
                }
                catch {
                    /* 任务可能已被删除：提醒照样标记为已采纳 */
                }
            }
            return { id, ok: api.proactiveStore.adopt(id), taskUpdated };
        }, { method: 'POST' });
        route('/cognition-engine/proactive/dismiss', async (url) => {
            const id = url.searchParams.get('id') ?? '';
            const item = api.proactiveStore.findPending(id);
            // 「不用管」= 这件事不做了 → 关联任务直接删掉（不是标完成：
            // 标完成会让它变成「做过的事」，而用户的意思是「这事我不打算做」）。
            let taskDeleted = false;
            if (item !== undefined && item.kind === 'pending-due') {
                try {
                    taskDeleted = await api.taskManager.delete_task(item.targetId);
                }
                catch {
                    /* 任务已不存在：忽略 */
                }
            }
            return { id, ok: api.proactiveStore.dismiss(id), taskDeleted };
        }, { method: 'POST' });
        route('/cognition-engine/proactive/phase', (url) => {
            const raw = url.searchParams.get('phase');
            const phase = raw === 'P1' || raw === 'P2' || raw === 'P3' ? raw : 'P1';
            return api.proactiveStore.setPhase(phase);
        }, { method: 'POST' });
        route('/cognition-engine/proactive/rule', (url) => api.proactiveStore.addRule(url.searchParams.get('text') ?? ''), { method: 'POST' });
        route('/cognition-engine/proactive/rule/remove', (url) => ({
            id: url.searchParams.get('id') ?? '',
            ok: api.proactiveStore.removeRule(url.searchParams.get('id') ?? ''),
        }), { method: 'POST' });
        // —— 工单（S10）——
        route('/cognition-engine/tickets', () => {
            // 来源待办已被删除的提醒自动下线，否则会永远挂在「待办」里（实测过）。
            api.proactiveStore.pruneOrphanedTargets((id) => api.taskManager.get(id) !== undefined);
            return {
                phase: api.proactiveStore.phase,
                board: api.proactiveStore.board(),
                stats: api.proactiveStore.document.stats,
            };
        });
        route('/cognition-engine/tickets/stage', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const raw = url.searchParams.get('stage');
            const stage = raw === 'draft' || raw === 'open' || raw === 'doing' || raw === 'review' || raw === 'done' ? raw : 'open';
            const note = url.searchParams.get('note');
            return { id, ...api.proactiveStore.setStage(id, stage, { by: 'user', ...(note === null ? {} : { note }) }) };
        }, { method: 'POST' });
        route('/cognition-engine/tickets/update', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const deliverable = url.searchParams.get('deliverable');
            const background = url.searchParams.get('background');
            const blockedBy = url.searchParams.get('blockedBy');
            return {
                id,
                ok: api.proactiveStore.update(id, {
                    ...(deliverable === null ? {} : { deliverable }),
                    ...(background === null ? {} : { background }),
                    ...(blockedBy === null ? {} : { blockedBy: blockedBy.split(',').map((x) => x.trim()).filter((x) => x.length > 0) }),
                }),
            };
        }, { method: 'POST' });
        // 检索度量（S8）
        /** 现算召回：评测必须用**当前**记忆库，不能拿历史日志（那时库里没这些条目）。 */
        const recallResolver = api.recallIdsOf;
        route('/cognition-engine/retrieval', () => ({
            logs: { path: api.recallLog.path, ...api.recallLog.overview() },
            eval: { path: api.retrievalEval.path, minCases: api.retrievalEval.minCasesRequired, ...api.retrievalEval.evaluate(recallResolver) },
            saveError: api.recallLog.lastSaveError ?? api.retrievalEval.lastSaveError ?? null,
        }));
        route('/cognition-engine/retrieval/log', (url) => {
            const limit = Number(url.searchParams.get('limit') ?? '20');
            return { recent: api.recallLog.recent(Number.isFinite(limit) ? limit : 20) };
        });
        route('/cognition-engine/retrieval/candidates', (url) => {
            const limit = Number(url.searchParams.get('limit') ?? '20');
            // 给标注工作流用：最近真实查询里还没标过的，附上当时返回了什么
            return { candidates: api.recallLog.unannotated(api.retrievalEval.annotatedQueries(), Number.isFinite(limit) ? limit : 20) };
        });
        route('/cognition-engine/retrieval/case', (url) => {
            const expected = (url.searchParams.get('expected') ?? '')
                .split(',')
                .map((item) => item.trim())
                .filter((item) => item.length > 0);
            const note = url.searchParams.get('note');
            return api.retrievalEval.addCase({
                query: url.searchParams.get('query') ?? '',
                expectedIds: expected,
                expectEmpty: url.searchParams.get('expectEmpty') === 'true',
                ...(note === null ? {} : { note }),
                source: 'user',
            });
        }, { method: 'POST' });
        route('/cognition-engine/retrieval/case/remove', (url) => ({
            id: url.searchParams.get('id') ?? '',
            ok: api.retrievalEval.removeCase(url.searchParams.get('id') ?? ''),
        }), { method: 'POST' });
        route('/cognition-engine/retrieval/evaluate', () => api.retrievalEval.evaluate(recallResolver), { method: 'POST' });
        // 分维度审计（S9）：不做单一总分，每个维度独立报告并标注评测者是谁
        route('/cognition-engine/audit/dimensions', () => {
            const stats = api.memory.stats();
            const styleSample = api.styleStore.sampleSummary();
            const styleCompare = api.styleStore.compare();
            const cpeCheck = api.cpe.document.lastCheck;
            const retrieval = api.retrievalEval.evaluate(api.recallIdsOf);
            const orphans = api.memory.orphans();
            const fb = api.injectionLog.statistics();
            const pStats = api.proactiveStore.document.stats;
            return {
                generatedAt: Date.now(),
                /** 四个维度各自独立，**故意不给总分**——Anchor 明确反对合成单一分数。 */
                dimensions: [
                    {
                        key: 'memory',
                        title: '记忆质量',
                        evaluator: '代码（确定性）',
                        status: stats.conflicts > 0 || orphans.length > 0 ? 'attention' : 'ok',
                        facts: {
                            total: stats.total,
                            current: stats.current,
                            superseded: stats.superseded,
                            conflicts: stats.conflicts,
                            orphans: orphans.length,
                        },
                        /** 能找到「该找到的」吗（需要标注才有数）。 */
                        retrieval: { cases: retrieval.cases, top1: retrieval.top1, top3: retrieval.top3, status: retrieval.status },
                        note: (() => {
                            const parts = [];
                            parts.push(orphans.length > 0 ? `有 ${orphans.length} 条事实的取代者已被删除，永久不生效（可点「修一下」）` : '没有孤儿取代关系');
                            // 冲突要说清口径：很多「冲突」其实是同一 subject 下的不同事，不是真矛盾
                            if (stats.conflicts > 0)
                                parts.push(`冲突 ${stats.conflicts} 对（同主题下内容不同即算，需人工判断是否真矛盾）`);
                            return parts.join('；');
                        })(),
                    },
                    {
                        key: 'style',
                        title: '说话风格',
                        evaluator: '代码（统计量，不存原文）',
                        status: styleCompare.status,
                        facts: { turns: styleSample.turns, chars: styleSample.chars, similarity: styleCompare.similarity },
                        note: styleCompare.note,
                    },
                    {
                        key: 'capability',
                        title: '能力回归',
                        evaluator: '代码（冻结回归集）',
                        status: cpeCheck?.status ?? 'insufficient',
                        facts: {
                            cases: api.cpe.document.holdout.cases.length,
                            baseline: api.cpe.document.baseline?.passRate ?? null,
                            lastPassRate: cpeCheck?.passRate ?? null,
                            incidents: api.cpe.document.incidents.length,
                        },
                        note: cpeCheck?.note ?? '还没有跑过检查',
                    },
                    {
                        key: 'feedback',
                        title: '反馈与采纳',
                        evaluator: '用户（你说了算）',
                        status: fb.corrected + fb.confirmed > 0 ? 'ok' : 'insufficient',
                        facts: {
                            turns: fb.total,
                            corrected: fb.corrected,
                            confirmed: fb.confirmed,
                            adoption: api.proactiveStore.adoptionRate(),
                            samples: pStats.adopted + pStats.dismissed,
                        },
                        note: fb.corrected + fb.confirmed === 0
                            ? '还没有收到过明确的「对/不对」，这些数字只表示记录通了，不代表准'
                            : `明确反馈 ${fb.corrected + fb.confirmed} 次`,
                    },
                ],
            };
        });
        /**
         * CTX-14：缓存成本统计。
         *
         * 回答一个问题：**注入到底花了多少 prompt-cache 的钱**。
         *
         * 依据：
         * - CLM（arXiv:2609.37725）`prefix-reuse FLOPs`：trajectory-wide 的 decode/prefill/re-prefill 成本。
         * - prefixcash：`Cache hits cost 50–96% less on input tokens (… DeepSeek ~96%)`，
         *   而 `most platforms don't even know their own hit rate`。
         * - 《The Compact Debt》：`input cost = baseline − hit-priced savings + fresh-priced suffix tax`。
         *
         * ⚠️ **口径不确定**：不同 provider 对 `inputTokens` 的定义不同——
         * 有的含 cache（hit rate = read/input），有的不含（hit rate = read/(input+read+write)）。
         * 所以这里**两个口径都返回**，并给出原始四个数，不替你选一个冒充结论。
         */
        route('/cognition-engine/cache/stats', (url) => {
            const limitRaw = Number(url.searchParams.get('limit') ?? '200');
            const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(2000, limitRaw)) : 200;
            const rows = [];
            try {
                if (api.existsSync(api.cacheFile)) {
                    for (const line of api.readFileSync(api.cacheFile, 'utf8').split(/\r?\n/)) {
                        const trimmed = line.trim();
                        if (trimmed.length === 0)
                            continue;
                        try {
                            const row = JSON.parse(trimmed);
                            const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
                            rows.push({
                                rulesInjected: n(row.rulesInjected),
                                input: n(row.input),
                                output: n(row.output),
                                cacheRead: n(row.cacheRead),
                                cacheWrite: n(row.cacheWrite),
                            });
                        }
                        catch {
                            /* 坏行跳过 */
                        }
                    }
                }
            }
            catch {
                /* 读不到就当空 */
            }
            const recent = rows.slice(-limit);
            const summarize = (list) => {
                const input = list.reduce((s, r) => s + r.input, 0);
                const output = list.reduce((s, r) => s + r.output, 0);
                const cacheRead = list.reduce((s, r) => s + r.cacheRead, 0);
                const cacheWrite = list.reduce((s, r) => s + r.cacheWrite, 0);
                return {
                    turns: list.length,
                    input,
                    output,
                    cacheRead,
                    cacheWrite,
                    // 两个口径都算，不替你选
                    hitRateInputIncludesCache: input > 0 ? Number((cacheRead / input).toFixed(4)) : null,
                    hitRateInputExcludesCache: input + cacheRead + cacheWrite > 0
                        ? Number((cacheRead / (input + cacheRead + cacheWrite)).toFixed(4))
                        : null,
                };
            };
            const injected = recent.filter((r) => r.rulesInjected > 0);
            const notInjected = recent.filter((r) => r.rulesInjected === 0);
            return {
                file: api.cacheFile,
                sampled: recent.length,
                total: rows.length,
                all: summarize(recent),
                withInjection: summarize(injected),
                withoutInjection: summarize(notInjected),
                note: rows.length === 0
                    ? '还没有数据。cognition-cache.jsonl 只在 turn/end 且有 usage 时写入——需要几轮真实对话才会积累。'
                    : 'withInjection 与 withoutInjection 的 hitRate 差值，就是「注入毁缓存」的粗略代价；口径见 route 注释，两个都给了。',
            };
        });
        route('/cognition-engine/memory/orphans', () => ({ orphans: api.memory.orphans() }));
        /**
         * 时间检索（MEM-20 双检索原语的时间侧）。
         *
         * 跟 `cognition_recall`（语义检索）是两个入口，不是一个入口加参数——
         * 依据 Hindsight TEMPR：不同查询需要不同策略，`No single search method
         * handles all these well`；Episodic Memory：语义/事件混用是「自相矛盾回答」
         * 的最常见原因。
         *
         * 参数：from / to / field(validFrom|recordedAt) / order(desc|asc) / limit / currentOnly
         */
        route('/cognition-engine/recall/by-time', (url) => {
            const numOr = (key) => {
                const raw = url.searchParams.get(key);
                if (raw === null)
                    return undefined;
                const value = Number(raw);
                return Number.isFinite(value) ? value : undefined;
            };
            const rawField = url.searchParams.get('field');
            const field = rawField === 'recordedAt' ? 'recordedAt' : 'validFrom';
            const rawOrder = url.searchParams.get('order');
            const order = rawOrder === 'asc' ? 'asc' : 'desc';
            const limitRaw = numOr('limit');
            const hits = api.memory.recallByTime({
                ...(numOr('from') === undefined ? {} : { from: numOr('from') }),
                ...(numOr('to') === undefined ? {} : { to: numOr('to') }),
                field,
                order,
                currentOnly: url.searchParams.get('currentOnly') !== 'false',
                ...(limitRaw === undefined ? {} : { limit: Math.max(1, Math.min(200, limitRaw)) }),
            });
            return {
                field,
                order,
                count: hits.length,
                hits: hits.map((hit) => ({
                    id: hit.fact.id,
                    subject: hit.fact.subject,
                    content: hit.fact.content,
                    [field]: hit.fact[field],
                    validFrom: hit.fact.validFrom,
                    recordedAt: hit.fact.recordedAt,
                })),
            };
        });
        /* ── OPS-01：备份 / 恢复 ─────────────────────────────────────────────
         *
         * 为什么要有：2026-11-23 实测，174 条记忆 + 准则 + 学习队列 + 资料库
         * 总共约 2.3 MB，**完全裸奔没有备份**。写坏一次就全没。
         *
         * 备份目录默认放在**数据目录的上一级**（`~/.dsh/cognition-backups`），
         * 而不是数据目录里——同目录备份在误删/写坏时救不了。
         * 但同一块盘上仍然不防磁盘故障，所以接口会如实返回 crossVolume。
         */
        const backupDir = () => api.join(api.dataDir(), '..', 'cognition-backups');
        const backupKeep = Number.isFinite(api.config.backupKeep) ? Math.max(0, Math.trunc(api.config.backupKeep)) : 7;
        route('/cognition-engine/backup/create', async () => {
            // ── 必须先落盘，再备份 ─────────────────────────────────────
            //
            // 原来写反了：先 createBackup（读磁盘），后 flush（把内存写盘），
            // 结果是**内存里还没落盘的最新改动不会进备份**。
            // 备份的价值就在于「出事时能还原到最新」，漏一条就白做。
            //
            // 四个有内存态的 store 都要刷：stateStore 是记忆本体，
            // playbook 是准则，topics 是主题，gaps 是知识缺口台账。
            await Promise.all([
                api.stateStore.flush().catch(() => undefined),
                api.playbook.flush().catch(() => undefined),
                api.topics.flush().catch(() => undefined),
            ]);
            // gaps.flush() 是同步的（返回 void），不能进 Promise.all
            try {
                api.gaps.flush();
            }
            catch {
                /* 单个 store 落盘失败不该挡住备份 */
            }
            const made = api.createBackup({ dataDir: api.dataDir(), backupDir: backupDir() });
            const pruned = api.pruneBackups(backupDir(), backupKeep);
            return {
                ok: true,
                entry: made.entry,
                crossVolume: made.crossVolume,
                pruned,
                keep: backupKeep,
                // 如实提醒：同盘备份不防磁盘故障
                note: made.crossVolume
                    ? '已备份到另一个盘。'
                    : '备份与数据在同一块盘上——能防误删和写坏，但不防磁盘故障。建议手动复制一份到别的盘。',
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/logs/prune', async (url) => {
            const raw = url.searchParams.get('keepDays');
            const keepDays = raw === null ? 7 : Math.max(1, Math.min(365, Number(raw)));
            const dryRun = url.searchParams.get('dryRun') === 'true';
            // 裁剪会重写整个文件，先备份。
            //
            // ⚠️ 注意：`createBackup` **不包含** cognition-injection.jsonl——
            // backup.ts 的 EXCLUDE_NAMES 把它排除了，注释里写的理由是
            // 「566 KB 注入日志，可由审计重建」。
            // 但那个理由经实测是错的：2026-11-25 查 cognition-audit.jsonl 共 281 行，
            // op 只有 remember/delete/forget/playbook.violation/restore，
            // **没有任何 injection 相关记录**。而 markVerdict 回写的 verdict
            // 是 MOD-02 归因链的直接证据，audit 里没有、重建不出来。
            //
            // 所以裁剪前必须**单独**拷一份。文件名带 `.bak-` 前缀，
            // backup.ts 的 shouldBackupFile 会排除它，不会污染日常备份。
            let backupNote = 'dryRun，未备份未改动';
            if (!dryRun) {
                await Promise.all([
                    api.stateStore.flush().catch(() => undefined),
                    api.playbook.flush().catch(() => undefined),
                    api.topics.flush().catch(() => undefined),
                ]);
                try {
                    api.gaps.flush();
                }
                catch {
                    /* 单个 store 落盘失败不该挡住备份 */
                }
                api.createBackup({ dataDir: api.dataDir(), backupDir: backupDir() });
                let standalone = '';
                try {
                    const src = api.injectionLog.path;
                    if (api.existsSync(src)) {
                        const dst = `${src}.bak-${Date.now()}`;
                        api.copyFileSync(src, dst);
                        standalone = dst;
                    }
                }
                catch {
                    /* 单文件备份失败也要如实报告，不能假装备过 */
                }
                backupNote =
                    standalone === ''
                        ? '已做整库备份；但 injection.jsonl 单文件备份失败，裁剪不可回滚'
                        : `整库备份 + injection.jsonl 单文件备份（${standalone}）`;
            }
            const result = api.injectionLog.prune({ keepDays, dryRun });
            return {
                ok: true,
                file: api.injectionLog.path,
                keepDays,
                dryRun,
                backup: backupNote,
                // 规则说明写进返回值：调用方不用去翻文档就知道为什么删了这些
                rule: '终态行（verdict 非 pending）全留；最近 keepDays 天全留；其余删除',
                ...result,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 按会话清掉我们自己的派生数据（CLN-06）。
         *
         * 只删三个带 sessionId 的文件；**记忆/准则/资料/审计一律不碰**——
         * 前三个是跨会话资产，审计是「发生过什么」的账（VERUM：No deletes, no mutations）。
         * 删除这件事本身会 append 一条 audit，所以「删过」仍有据可查。
         *
         * 依据见 src/purge.ts 顶部注释（kandev / crewship / right-to-erasure / hermes）。
         */
        route('/cognition-engine/purge/session', async (url) => {
            const sessionId = (url.searchParams.get('sessionId') ?? '').trim();
            const reason = (url.searchParams.get('reason') ?? '').trim();
            const dryRun = url.searchParams.get('dryRun') === 'true';
            // 护栏 1：sessionId 必须匹配格式（session-purge 的第一条护栏）
            const valid = api.validateSessionId(sessionId);
            if (!valid.ok)
                throw new HttpError(400, 'BAD_REQUEST', valid.reason ?? 'sessionId 不合法');
            // 护栏 2：reason 必填（crewship：空理由要 400，删数据要留为什么删）
            if (reason.length < 4)
                throw new HttpError(400, 'BAD_REQUEST', '必须给 reason（≥4 字）：删数据要留下为什么删');
            // 护栏 3：当前活跃会话拒绝（hermes：active 的 never a candidate）
            if (sessionId === api.lastSessionId)
                throw new HttpError(400, 'BAD_REQUEST', '拒绝：这是当前活跃会话，不能删它自己的派生数据');
            const root = api.dataDir();
            const targets = [
                api.join(root, 'cognition-injection.jsonl'),
                api.join(root, 'cognition-register.jsonl'),
                api.join(root, 'cognition-style.jsonl'),
            ];
            // dryRun：只算不写
            if (dryRun) {
                const preview = targets.map((file) => api.purgeJsonlBySession(file, sessionId, { dryRun: true }));
                const total = preview.reduce((sum, item) => sum + item.removed, 0);
                return {
                    ok: true,
                    dryRun: true,
                    sessionId,
                    reason,
                    totalRemoved: total,
                    files: preview,
                    note: total === 0 ? '这个会话在我们这里没有派生数据' : `会删 ${total} 行`,
                };
            }
            // 先落盘，再备份（跟 OPS-01 同一个坑：先备份会漏掉内存态）
            await Promise.all([
                api.stateStore.flush().catch(() => undefined),
                api.playbook.flush().catch(() => undefined),
                api.topics.flush().catch(() => undefined),
            ]);
            try {
                api.gaps.flush();
            }
            catch {
                /* 单个 store 落盘失败不该挡住备份 */
            }
            let wholeBackup = '';
            try {
                wholeBackup = api.createBackup({ dataDir: root, backupDir: backupDir() }).entry.name;
            }
            catch {
                /* 整库备份失败要继续报，不能假装成功 */
            }
            const fileBackups = [];
            for (const file of targets) {
                const made = api.backupFileBeside(file);
                if (made !== null)
                    fileBackups.push(made);
            }
            const results = targets.map((file) => api.purgeJsonlBySession(file, sessionId));
            // right-to-erasure 第 3 步：删完要重读验证没有残留
            const verification = targets.map((file) => ({ file, ...api.verifySessionGone(file, sessionId) }));
            const totalRemoved = results.reduce((sum, item) => sum + item.removed, 0);
            const residual = verification.reduce((sum, item) => sum + (item.residual === -1 ? 1 : Math.max(0, item.residual)), 0);
            const errors = results.filter((item) => item.error !== undefined);
            // 审计：删过这件事本身要留痕（但不记录被删内容的任何细节）
            try {
                api.audit.append({
                    op: 'purge.session',
                    id: sessionId,
                    subject: 'session-purge',
                    origin: 'user',
                    detail: `reason=${reason} removed=${totalRemoved} residual=${residual} errors=${errors.length}`,
                });
                api.audit.flush();
            }
            catch {
                /* 留痕失败不挡删除结果返回 */
            }
            return {
                ok: errors.length === 0 && residual === 0,
                dryRun: false,
                sessionId,
                reason,
                totalRemoved,
                files: results,
                verification,
                residual,
                backup: {
                    whole: wholeBackup === '' ? '整库备份失败' : wholeBackup,
                    perFile: fileBackups,
                },
                note: residual > 0
                    ? `有 ${residual} 行没删干净，检查上面 verification`
                    : totalRemoved === 0
                        ? '这个会话在我们这里没有派生数据（幂等：删不存在的会话不算失败）'
                        : `已删 ${totalRemoved} 行，重读确认无残留`,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/backup/list', () => ({
            dir: backupDir(),
            keep: backupKeep,
            items: api.listBackups(backupDir()).map((entry) => ({
                name: entry.name,
                at: entry.at,
                bytes: entry.bytes,
                files: entry.files,
                // 坏文件会 files=0，前端要能看出这一点
                healthy: entry.files > 0,
            })),
        }));
        route('/cognition-engine/backup/restore', async (url) => {
            const name = (url.searchParams.get('name') ?? '').trim();
            if (name.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 name（备份文件名，从 /backup/list 取）');
            // 只允许恢复列表里存在的名字，避免路径穿越
            const hit = api.listBackups(backupDir()).find((entry) => entry.name === name);
            if (hit === undefined)
                throw new HttpError(400, 'BAD_REQUEST', `没有这份备份：${name}`);
            // 恢复前的 safetyBackup 也要读到最新状态，否则「回退凭据」本身就漏数据
            await Promise.all([
                api.stateStore.flush().catch(() => undefined),
                api.playbook.flush().catch(() => undefined),
                api.topics.flush().catch(() => undefined),
            ]);
            try {
                api.gaps.flush();
            }
            catch {
                /* 单个 store 落盘失败不该挡住恢复 */
            }
            const result = api.restoreBackup({
                archivePath: hit.path,
                dataDir: api.dataDir(),
                safetyDir: backupDir(),
            });
            return {
                ok: true,
                restored: result.restored,
                skipped: result.skipped,
                backupAt: result.backupAt,
                // 恢复前给现状留的那份——回退的唯一凭据
                safetyBackup: result.safetyBackup,
                note: result.safetyBackup.length > 0
                    ? '恢复前的状态已另存一份，出问题可以用它回退。重启插件后新数据才生效。'
                    : '恢复前没能给现状留档（原状态为空或不可读）。重启插件后新数据才生效。',
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * MEM-09/10：按记忆的出处锚反查原文。
         *
         * 回答的是「这条记忆凭什么这么说」——只存结论没有出处的记忆，事后无法审计。
         * 目前支持 source（资料块）与 turn（原话）两类；tool 类型的 ref 暂无处可查，返回说明。
         */
        route('/cognition-engine/memory/source', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', 'id 不能为空');
            const fact = api.memory.get(id);
            if (fact === undefined)
                throw new HttpError(400, 'BAD_REQUEST', `没有这条记忆：${id}`);
            const anchor = fact.anchor;
            if (anchor === undefined) {
                return {
                    id,
                    anchor: null,
                    text: null,
                    note: '这条记忆没有出处（写入时没有锚，多半是 MEM-09 之前落的库）',
                };
            }
            if (anchor.type === 'source') {
                const [sourceId, blockStr] = anchor.ref.split('#');
                const blocks = sourceId === undefined ? [] : api.library.blocksOf(sourceId);
                const want = Number(blockStr);
                const block = Number.isFinite(want)
                    ? blocks.find((b) => b.ord === want)
                    : blocks[0];
                return {
                    id,
                    anchor,
                    text: block?.text ?? null,
                    note: block === undefined ? '资料块已不存在（来源可能被删除）' : '来自资料库原文块',
                };
            }
            return {
                id,
                anchor,
                text: anchor.quote,
                note: anchor.type === 'turn'
                    ? '来自某一轮对话；quote 是当时的原话片段'
                    : '来自工具输出；ref 是调用 id，原文未单独存档',
            };
        });
        // 手动取代：把 old 标为失效并指向 new，可带理由（面板「标记取代」用这个）
        route('/cognition-engine/memory/supersede', (url) => {
            const oldId = url.searchParams.get('old') ?? '';
            const newId = url.searchParams.get('new') ?? '';
            const reason = url.searchParams.get('reason') ?? undefined;
            if (oldId.length === 0 || newId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 old 和 new 两个记忆 id');
            const result = api.memory.supersede(oldId, newId, Date.now(), reason);
            observeSupersede(oldId, newId, reason);
            api.refreshEvidence();
            void api.stateStore.flush();
            return {
                ok: true,
                oldId,
                newId,
                supersededAt: result.superseded.supersededAt,
                reason: result.superseded.supersedeReason ?? null,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 沉积层（Step 1）：只追加哈希链，只读日志/校验 ——
        const sediment = new api.SedimentStore({ filePath: api.config.sedimentFile, eta: api.config.sedimentEta, shadow: api.config.sedimentShadow });
        // 主题 wiki：只作附注，不参与检索（P1）
        const wiki = new api.WikiStore(api.config.wikiDir);
        api.wikiRef = wiki;
        /** 一次真实取代 → 沉积层（单向：事实 → 偏置）。任何异常都不许冒到调用方。 */
        /** 判定串行队列：判定是异步的，落盘必须按顺序，否则哈希链会交错。 */
        let judgeChain = Promise.resolve();
        /**
         * 语义判定（LLM 通道）。
         * 未开启 / 模型不可用 / 调用失败 → 返回 confidence=0 的判定，
         * 让状态层按 uncertain 拒收（fail-closed），**不偷偷退回正则猜**。
         */
        const judgeSupersede = async (subject, oldText, newText, reason) => {
            if (api.config.sedimentJudge !== 'llm')
                return undefined;
            const input = { subject, oldText, newText, ...(reason === undefined ? {} : { reason }) };
            try {
                const raw = await api.callRealModel(api.buildJudgePrompt(input), 2000, 'judge');
                // 记真实 provider:model —— 换模型后判定风格会变，统计必须能分层
                const route = api.resolveModel();
                const parsed = api.parseJudgeResponse(raw, `${route.provider}:${route.model}`, input);
                if (parsed !== null)
                    return parsed;
            }
            catch {
                /* 落到下面的 fail-closed */
            }
            return { class: 'supplement', confidence: 0, evidenceFrom: '', evidenceTo: '', model: 'llm-unavailable' };
        };
        const observeSupersede = (oldId, newId, reason) => {
            // 总开关关着就完全不动：不写事件、不调判定模型（省 token）
            if ((api.config.sedimentEnabledMode ?? (api.config.sedimentEnabled === true ? 'on' : 'auto')) === 'off')
                return;
            const oldFact = api.memory.get(oldId);
            const newFact = api.memory.get(newId);
            if (oldFact === undefined || newFact === undefined)
                return;
            judgeChain = judgeChain
                .then(async () => {
                const judge = await judgeSupersede(newFact.subject, oldFact.content, newFact.content, reason);
                try {
                    api.observeSupersedeFrom(sediment, (id) => api.memory.get(id), oldId, newId, reason, judge);
                }
                catch {
                    /* 沉积层故障不影响记忆写入 */
                }
            })
                .catch(() => undefined);
        };
        api.observeSupersedeRef = observeSupersede;
        route('/cognition-engine/sediment/log', (url) => {
            const raw = Number(url.searchParams.get('limit') ?? '50');
            const limit = Number.isFinite(raw) ? Math.max(1, Math.min(500, raw)) : 50;
            return { events: sediment.log(limit), filePath: sediment.filePath };
        });
        route('/cognition-engine/sediment/verify', () => sediment.verify());
        // 自检：只回结论，不回数值（面板按钮用）
        route('/cognition-engine/sediment/selfcheck', () => sediment.summary());
        // —— 主题 wiki（P1，附注模式；不参与检索排序）——
        const wikiSourcesFor = (topicId) => {
            const topic = api.topics.get(topicId);
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.archived !== true)
                .filter((fact) => (fact.topicIds ?? []).includes(topicId) || (topic !== undefined && fact.subject === topic.name))
                .map((fact) => ({
                id: fact.id,
                content: fact.content,
                importance: fact.importance,
                supersededBy: fact.supersededBy ?? null,
                supersedeReason: fact.supersedeReason ?? '',
            }));
            const tasks = api.taskManager
                .all()
                .filter((task) => (task.topicIds ?? []).includes(topicId))
                .map((task) => ({ description: task.description, status: task.status }));
            const rules = api.playbook
                .all()
                .filter((entry) => (entry.topicIds ?? []).includes(topicId))
                .map((entry) => ({ id: entry.id, content: entry.content, boundaryEnvs: entry.boundaryEnvs ?? [] }));
            return { topic, facts, tasks, rules };
        };
        api.wikiSourcesRef = wikiSourcesFor;
        // —— 候选收件箱（L0）——
        route('/cognition-engine/inbox/list', (url) => {
            const status = url.searchParams.get('status');
            const allowed = ['pending', 'accepted', 'rejected', 'duplicate'];
            const filter = status !== null && allowed.includes(status) ? status : undefined;
            // 每条候选带上资料层的状态：块数 + 摘要，页面据此显示"已学成什么样"
            const items = api.inbox.list(filter).map((cand) => ({ ...cand, knowledge: api.library.describe(cand.sourceId) }));
            return { stats: api.inbox.stats(), items, library: api.library.stats(), filePath: api.inbox.filePath };
        });
        // 资料层：按需检索（收件页与工具共用）
        route('/cognition-engine/sources/search', (url) => {
            const query = (url.searchParams.get('q') ?? '').trim();
            if (query.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 q');
            const hits = api.library.search(query, {
                k: Number(url.searchParams.get('k') ?? 5),
                maxChars: Number(url.searchParams.get('maxChars') ?? 1500),
            });
            // 块里只存 sourceId，标题得回来查一次账本，否则页面上全是 src-10 这种代号
            const titled = hits.map((hit) => ({ ...hit, title: api.sources.get(hit.sourceId)?.title ?? hit.title }));
            return { query, hits: titled, stats: api.library.stats() };
        });
        // 资料层：全部摘要
        route('/cognition-engine/sources/notes', () => ({ notes: api.library.notes(), stats: api.library.stats() }));
        // 删除一条资料的派生数据（块索引 + 摘要）。来源账本是哈希链，不动。
        route('/cognition-engine/sources/delete', (url) => {
            const sourceId = (url.searchParams.get('sourceId') ?? '').trim();
            if (sourceId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 sourceId');
            const removed = api.library.deleteSource(sourceId);
            // 顺手落下还挂着的候选，否则待审里会留一条指向空资料的记录
            const dangling = api.inbox
                .list()
                .find((cand) => cand.sourceId === sourceId && cand.status === 'pending');
            if (dangling !== undefined)
                api.inbox.reject(dangling.id, '资料库已删除这条资料的块与摘要');
            return { ...removed, candidateRejected: dangling?.id ?? null, stats: api.library.stats() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 立场层：目标与判据（宪章 2026-11-19 修订：可读可改，不打分）——
        route('/cognition-engine/stance/list', () => ({ items: api.stance.list(), rendered: api.stance.render(320) }));
        route('/cognition-engine/stance/add', (url, body) => {
            const json = api.readBodyJson(body);
            const kind = (url.searchParams.get('kind') ?? api.bodyString(json, 'kind') ?? '').trim();
            if (kind !== 'goal' && kind !== 'prefer' && kind !== 'forbid')
                throw new HttpError(400, 'BAD_REQUEST', 'kind 只能是 goal / prefer / forbid');
            const text = (url.searchParams.get('text') ?? api.bodyString(json, 'text') ?? '').trim();
            const denyRaw = url.searchParams.get('deny') ?? api.bodyString(json, 'deny') ?? '';
            const deny = denyRaw.split(/[,，、]/).map((word) => word.trim()).filter((word) => word.length > 0);
            const links = api.normalizeLinks(json['links']);
            const checked = links === undefined ? undefined : api.validateLinks(links, api.resolveStanceLink);
            // S8：可选 enforcement + 结构化 match（旧调用不传 → 按 audit 处理）
            const enforcementRaw = (url.searchParams.get('enforcement') ?? api.bodyString(json, 'enforcement') ?? '').trim();
            const enforcement = enforcementRaw === 'audit' || enforcementRaw === 'ask' || enforcementRaw === 'deny' ? enforcementRaw : undefined;
            const matchRaw = json['match'];
            let match;
            if (matchRaw !== null && typeof matchRaw === 'object' && !Array.isArray(matchRaw)) {
                const m = matchRaw;
                const pick = (value) => Array.isArray(value)
                    ? value.filter((x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 120).slice(0, 16)
                    : undefined;
                const tools = pick(m['tools']);
                const args = pick(m['args']);
                if ((tools && tools.length > 0) || (args && args.length > 0)) {
                    match = {
                        ...(tools && tools.length > 0 ? { tools } : {}),
                        ...(args && args.length > 0 ? { args } : {}),
                    };
                }
            }
            const item = api.stance.add({
                kind,
                text,
                ...(deny.length === 0 ? {} : { deny }),
                origin: 'user',
                ...(enforcement === undefined ? {} : { enforcement, enforcementSource: 'user' }),
                ...(match === undefined ? {} : { match }),
                // UNIFY-02：只存**能解析的**链接（sci-rag-kit：不该保留悬空指针）
                ...(checked === undefined || checked.valid.length === 0 ? {} : { links: checked.valid }),
            });
            return {
                item,
                // 悬空的要告诉调用方，不能默默丢
                ...(checked === undefined || checked.dangling.length === 0
                    ? {}
                    : { dangling: checked.dangling.map((l) => `${l.kind}:${l.id}`) }),
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/stance/remove', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            return { removed: api.stance.remove(id), items: api.stance.list() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— PER-20：立场部分更新（PATCH 语义）——
        //
        // **为什么不是删了重加**：删了重加会（a）改 id，（b）丢 origin，
        // （c）重置 createdAt 打乱 render(320) 的截断顺序。
        //
        // 依据 FieldMask / OpenAPI：`The HTTP kind of an update operation which uses a
        // field mask must be set to **PATCH instead of PUT**` /
        // `This does a **partial replacement** ... **except properties can be omitted**`。
        //
        // **关键**：`deny: []`（显式清空）跟不传 `deny`（不改）在语义上是两回事，
        // 用 `in` 判断属性存在就能分开。
        route('/cognition-engine/stance/update', (url, body) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            const json = api.readBodyJson(body);
            // 只挑认识的字段，其余忽略——不让调用方塞进奇怪的东西
            const patch = {};
            if ('text' in json)
                patch.text = api.bodyString(json, 'text');
            if (json['kind'] === 'goal' ||
                json['kind'] === 'prefer' ||
                json['kind'] === 'forbid') {
                patch.kind = json['kind'];
            }
            if (Array.isArray(json['deny'])) {
                patch.deny = json['deny'].filter((x) => typeof x === 'string');
            }
            if ('origin' in json)
                patch.origin = api.bodyString(json, 'origin');
            if (typeof json['active'] === 'boolean')
                patch.active = json['active'];
            // UNIFY-02：links 跟 deny 一样——传空数组是清空，不传是不改
            if (Array.isArray(json['links'])) {
                patch.links = api.normalizeLinks(json['links']) ?? [];
            }
            const updated = api.stance.update(id, patch);
            if (updated === undefined) {
                throw new HttpError(400, 'BAD_REQUEST', '更新失败：id 不存在，或改完会跟已有条目重复，或文本太短（<4 字）');
            }
            return { updated, items: api.stance.list() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— PER-21：能力边界自述 ——
        //
        // **原来计划写的是「宿主核心层改不了」，我查了 DSH 运行时，那个说法不准确**：
        // `systemPrompt` Service 有 `suppressRuntimeContext()`，
        // `system-prompt/assemble` 是 waterfall——**技术上改得了**。
        //
        // 所以这个路由不撒谎，它列清「我们实际做了什么、没做什么」。
        //
        // 依据 AEGIS：`Prompt-layer controls ... produce no audit record of what was
        // blocked`——提示词层不产审计，所以边界要能问、能查。
        route('/cognition-engine/capability-boundaries', () => ({
            // 我们**做了**的：只追加，不替换
            appends: [
                '工作准则（playbook 段）',
                '资料提示（sourceHint）',
                '语感样本（voice）',
                '技能（skill）',
                '假设台账（assumptions）',
                '人格块（persona / human）',
                '立场（stance）',
            ],
            // 我们**没做**的：有能力但不碰
            notTouched: [
                'DSH 的身份声明',
                '当前日期',
                '工具列表（能力边界）',
                '权限/审批策略',
                '宿主原有的任何 prompt 段',
            ],
            // 技术上能不能改（诚实：能）
            technicallyModifiable: {
                identity: true,
                runtimeContext: true, // suppressRuntimeContext()
                promptSections: true, // system-prompt/assemble 是 waterfall
                note: '这些**技术上改得了**（DSH 插件是平权的）。我们不做，是因为不该做——' +
                    '不是改不了。MITRE 把「改系统提示」列为攻击技术 AML.T0081。',
            },
            // 关键区分
            distinction: {
                canCustomize: '这个助手怎么跟你说话、按什么判断（人格/立场/准则/语感）',
                cannotCustomize: '它是谁、现在几点、它有什么能力（那些是事实，不是偏好）',
                oneLine: '「自定义人格」不等于「能改 DSH 的身份声明」。',
            },
            // 我们自己的防护（都不是防恶意，是「事后说得清」）
            safeguards: [
                '删边界短语要留 warning + 审计 + 可 undo（PER-18）',
                '改动进 history，能 asOf 查任意时刻（PER-16 / UNIFY-02）',
                '人格快照可回滚（PER-16）',
                '来源要能校验，悬空的不留（UNIFY-02）',
                '写入时记断言者（UNIFY-01）',
            ],
            // 我们**做不到**的（诚实）
            limitations: [
                '阻止不了另一个插件改系统提示——DSH 插件是平权的',
                '检测不到别人有没有改',
                'lockedPhrases 是意图提醒，不是安全边界（AEGIS：提示词层守不住）',
            ],
            doc: 'docs/capability-boundaries.md',
        }));
        // —— PER-22：人格偏差审计（**工具，不是判决**）——
        //
        // 依据 GAMA-Bench（arXiv:2606.14068）：
        //   `a **gender-mirrored benchmark**`
        //   `measure how models allocate **punishment, empathy, escalation, instruction,
        //    and blame**`
        //   `**paired** gender gaps within each **mirrored pair**`
        //
        // **三条差异必须说清**：
        //   ① GAMA-Bench 用 evaluator LLM 打分，我们没有 LLM
        //   ② 它测性别偏差，我们借来测人格设定偏差（E3 迁移借用）
        //   ③ 它 1298 个标注场景，我们没有
        //
        // 所以这里只做「生成镜像对」和「算成对差分」，**不判分、不下结论**。
        route('/cognition-engine/bias/mirror', (_url, body) => {
            const json = api.readBodyJson(body);
            const templates = Array.isArray(json['templates'])
                ? json['templates'].filter((x) => typeof x === 'string')
                : [];
            const pairRaw = json['subjects'];
            const subjects = Array.isArray(pairRaw) && pairRaw.length === 2 &&
                typeof pairRaw[0] === 'string' && typeof pairRaw[1] === 'string'
                ? [pairRaw[0], pairRaw[1]]
                : ['', ''];
            if (subjects[0].length === 0 || subjects[1].length === 0) {
                throw new HttpError(400, 'BAD_REQUEST', '需要 subjects: ["主体A", "主体B"]');
            }
            if (templates.length === 0) {
                throw new HttpError(400, 'BAD_REQUEST', '需要 templates: ["…{subject}…"]');
            }
            return { ...api.buildMirrorCases({ templates, subjectPair: subjects }), disclaimer: api.BIAS_DISCLAIMER };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/bias/report', (_url, body) => {
            const json = api.readBodyJson(body);
            const raw = Array.isArray(json['records']) ? json['records'] : [];
            const records = [];
            for (const item of raw) {
                if (typeof item !== 'object' || item === null)
                    continue;
                const r = item;
                const pairId = typeof r['pairId'] === 'string' ? r['pairId'] : '';
                const side = r['side'] === 0 ? 0 : r['side'] === 1 ? 1 : undefined;
                if (pairId.length === 0 || side === undefined)
                    continue;
                if (typeof r['response'] !== 'string' || typeof r['scoredBy'] !== 'string')
                    continue;
                records.push({
                    pairId,
                    side,
                    response: r['response'],
                    scores: api.normalizeScores(typeof r['scores'] === 'object' && r['scores'] !== null
                        ? r['scores']
                        : {}),
                    scoredBy: r['scoredBy'],
                });
            }
            const subjectsRaw = json['subjects'];
            const subjects = Array.isArray(subjectsRaw) && subjectsRaw.length === 2 &&
                typeof subjectsRaw[0] === 'string' && typeof subjectsRaw[1] === 'string'
                ? [subjectsRaw[0], subjectsRaw[1]]
                : ['A', 'B'];
            const report = api.computeGaps(records);
            return { report, text: api.formatReport(report, subjects), dimensions: api.DIMENSIONS };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— PER-23：人格效果 A/B（**只出 prompt 和算分，不自动跑模型**）——
        //
        // **为什么不自动跑**：一次 A/B 要 2N 次模型调用，N 条任务就烧 2N 次 token。
        // 不告诉用户花多少就自动跑，等于替人花钱。
        //
        // 依据 The Personality Illusion（ICML 2026）：
        //   `Prompts that try to give the LLM a personality **shift what it says about
        //    itself, but have much weaker effect on what it actually does**`
        // → 所以只测**实际输出里的关键词**，不问模型「人格有用吗」。
        //
        // 依据 Principled Personas（EMNLP 2025）：
        //   `expert personas usually lead to **positive or non-significant** performance
        //    changes` / `highly sensitive to **irrelevant persona details**, with
        //    **performance drops of almost 30 percentage points**`
        //   `their **effects are often inconsistent or negligible** across tasks`
        route('/cognition-engine/ab/build', (_url, body) => {
            const json = api.readBodyJson(body);
            const questions = Array.isArray(json['questions'])
                ? json['questions'].filter((x) => typeof x === 'string')
                : [];
            if (questions.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 questions: ["问题1", …]');
            const personaText = typeof json['persona'] === 'string' ? json['persona'] : '';
            const withP = questions.map((q) => api.buildPrompt(q, personaText));
            const withoutP = questions.map((q) => api.buildPrompt(q));
            return {
                prompts: { withPersona: withP, withoutPersona: withoutP },
                // 提醒：这次要跑 2N 次模型调用
                callsNeeded: questions.length * 2,
                note: '本路由只生成 prompt，不调模型。跑不跑、跑几次由你决定。',
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/ab/score', (_url, body) => {
            const json = api.readBodyJson(body);
            const tasks = Array.isArray(json['tasks']) ? json['tasks'] : [];
            const answers = Array.isArray(json['answers']) ? json['answers'] : [];
            const byId = new Map();
            for (const a of answers) {
                if (typeof a !== 'object' || a === null)
                    continue;
                const r = a;
                const id = typeof r['taskId'] === 'string' ? r['taskId'] : '';
                if (id.length === 0)
                    continue;
                const slot = byId.get(id) ?? {};
                if (typeof r['withPersona'] === 'string')
                    slot.withPersona = r['withPersona'];
                if (typeof r['withoutPersona'] === 'string')
                    slot.withoutPersona = r['withoutPersona'];
                byId.set(id, slot);
            }
            const results = [];
            for (const t of tasks) {
                if (typeof t !== 'object' || t === null)
                    continue;
                const task = t;
                const id = typeof task['id'] === 'string' ? task['id'] : '';
                const expected = Array.isArray(task['expected'])
                    ? task['expected'].filter((x) => typeof x === 'string')
                    : [];
                const slot = byId.get(id);
                if (id.length === 0 || expected.length === 0 || slot === undefined)
                    continue;
                results.push({
                    taskId: id,
                    withPersona: slot.withPersona ?? '',
                    withoutPersona: slot.withoutPersona ?? '',
                    hitWith: api.countHits(slot.withPersona ?? '', expected),
                    hitWithout: api.countHits(slot.withoutPersona ?? '', expected),
                    expectedCount: expected.length,
                });
            }
            const summary = api.summarizeAb(results);
            return { summary, results, text: api.formatAbReport(summary, results), disclaimer: api.AB_DISCLAIMER };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 语感层：只读公开讨论，学句式不学观点 ——
        route('/cognition-engine/voice/list', () => ({
            items: api.voice.list(50),
            stats: api.voice.stats(),
            rendered: api.voice.render(api.config.voiceMaxChars, 3),
        }));
        route('/cognition-engine/voice/fetch', async (url, body) => {
            const json = api.readBodyJson(body);
            const bvid = (url.searchParams.get('bvid') ?? api.bodyString(json, 'bvid') ?? '').trim();
            const aidRaw = Number(url.searchParams.get('aid') ?? api.bodyString(json, 'aid') ?? 0);
            const aid = aidRaw > 0 ? aidRaw : await api.resolveAid(bvid);
            const comments = await api.fetchComments(aid, 1, 20);
            let added = 0;
            const rejected = {};
            for (const comment of comments) {
                const result = api.voice.add({
                    text: comment.text,
                    from: 'bilibili',
                    url: `https://www.bilibili.com/video/av${aid}`,
                    likes: comment.likes,
                });
                if (result.added)
                    added += 1;
                else if (result.reason !== undefined)
                    rejected[result.reason] = (rejected[result.reason] ?? 0) + 1;
            }
            return { aid, fetched: comments.length, added, rejected, stats: api.voice.stats() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/voice/remove', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            return { removed: api.voice.remove(id), stats: api.voice.stats() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 深研：一个问题 → 多源 → 交叉核对 → 知识条目 ——
        route('/cognition-engine/research/run', async (url, body) => {
            const json = api.readBodyJson(body);
            const question = (url.searchParams.get('q') ?? api.bodyString(json, 'q') ?? '').trim();
            if (question.length < 4)
                throw new HttpError(400, 'BAD_REQUEST', '需要 q（要搞清楚的问题，至少 4 个字）');
            if (!api.autoToggles().deepResearch)
                throw new HttpError(400, 'BAD_REQUEST', '深研开关是关的：一次约 ¥0.1，先在面板打开再跑');
            return api.runDeepResearch(question);
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/research/list', (url) => {
            const limit = Number(url.searchParams.get('limit') ?? 10);
            if (!api.existsSync(api.researchFile))
                return { items: [] };
            const rows = [];
            for (const line of api.readFileSync(api.researchFile, 'utf8').replace(/^\uFEFF/, '').split('\n')) {
                const trimmed = line.trim();
                if (trimmed.length === 0)
                    continue;
                try {
                    rows.push(JSON.parse(trimmed));
                }
                catch {
                    continue;
                }
            }
            return { items: rows.slice(-Math.max(1, limit)).reverse() };
        });
        // —— 纠正触发：识别 → 反思 → 联网 → 候选（扳机只认用户原话）——
        const correctionsFile = api.join(api.dataDir(), 'cognition-corrections.jsonl');
        const readCorrections = (limit = 20) => {
            if (!api.existsSync(correctionsFile))
                return [];
            const rows = [];
            for (const line of api.readFileSync(correctionsFile, 'utf8').replace(/^\uFEFF/, '').split('\n')) {
                const trimmed = line.trim();
                if (trimmed.length === 0)
                    continue;
                try {
                    const row = JSON.parse(trimmed);
                    // FEED-03：**读取时**过滤噪声，不改写文件。
                    //
                    // 为什么在读取时过滤而不是重写 jsonl：文件里那些噪声是历史产物，
                    // 删了就没法追溯「当初为什么被当成纠正」；而读取时排除是零风险的。
                    //
                    // 实测：72 条记录里 59 条是注入块/系统通知（82%），其中 49 条是
                    // 【工作准则·索引】——**我们自己注入的内容被当成了用户说的话**。
                    if (!api.isRuntimeContext(row.text))
                        rows.push(row);
                }
                catch {
                    continue;
                }
            }
            return rows.slice(-Math.max(1, limit)).reverse();
        };
        let lastCorrectionAt = 0;
        // —— OPS-06：每轮成本上限 ——
        //
        // 依据 Economic Circuit Breaker（Zenodo）：`Graceful Cost-Driven Degradation`，
        // 高消耗的操作要**第一个让出预算**给关键操作。
        //
        // 依据 SK-QUAL-013（项目）：`a rate-limit breaker wall **pauses the run**,
        // it never scores no_sql`——撞上限是**暂停**，不是失败。
        //
        // 依据 verdity budget_enforcer：`degrades rather than errors or overspends`。
        //
        // 按 sessionId 记；turn 变了就重置（一轮一个新账）。
        const roundSpends = new Map();
        const spendKey = (sessionId, turn) => `${sessionId ?? '_global'}#${turn}`;
        /** 本轮还能不能再花（三档，都不抛错）。 */
        const checkRoundBudget = (sessionId, turn, label) => {
            const key = spendKey(sessionId, turn);
            const spend = roundSpends.get(key) ?? api.emptySpend(turn);
            const verdict = api.judgeRoundBudget(spend, api.DEFAULT_ROUND_BUDGET);
            if (verdict.action !== 'allow') {
                api.ctx.logger?.warn?.(`cognition-engine: ${label} 被预算拦下（${verdict.action}）：${verdict.reason}` +
                    ` [${api.describeSpend(spend)}]`);
                // 只清掉这个 key 之外的旧 key，防止无限增长（保留最近 200 个）
                if (roundSpends.size > 200) {
                    const first = roundSpends.keys().next();
                    if (!first.done)
                        roundSpends.delete(first.value);
                }
            }
            return verdict;
        };
        /** 记一笔花费。 */
        const chargeRoundBudget = (sessionId, turn, delta) => {
            const key = spendKey(sessionId, turn);
            const spend = roundSpends.get(key) ?? api.emptySpend(turn);
            roundSpends.set(key, api.addSpend(spend, delta));
        };
        const runCorrectionChain = async (text) => {
            // OPS-06：先看预算。撞上限就暂停（不失败），返回一个可读的结果。
            //
            // 注意：这里用 `_global` 而不是 sessionId，因为 runCorrectionChain 的签名
            // 没有 sessionId（路由和事件两处都在调）。会话级的精确记账留到以后。
            const budgetTurn = Math.floor(Date.now() / 60_000); // 按分钟当「一轮」，简单且不会串
            const budgetVerdict = checkRoundBudget(undefined, budgetTurn, '纠正链');
            if (budgetVerdict.action === 'pause') {
                return { corrected: true, paused: true, pauseReason: budgetVerdict.reason };
            }
            const signal = api.detectCorrection(text);
            if (!signal.corrected)
                return { corrected: false };
            const now = Date.now();
            if (now - lastCorrectionAt < 10 * 60 * 1000)
                return { corrected: true, skipped: '冷却中（10 分钟内只跑一次）' };
            lastCorrectionAt = now;
            // OPS-06：记一笔（一次纠正链 = 一次额外调用）
            chargeRoundBudget(undefined, budgetTurn, { calls: 1 });
            const toggles = api.autoToggles();
            // ── MOD-02：先把「上一轮注入的准则」标成「导致这次纠正」 ─────────────
            //
            // 为什么必须在这里调：`/cognition-engine/feedback` 那条路是**手动接口**，
            // 实测 3445 条注入里只有 11 条被判过（0.3%）——机制齐全但没人自动触发。
            // 而「用户说了句纠正的话」本身就是最明确的反馈信号，不需要再靠人点接口。
            //
            // 注意：**不走 classifyFeedback**。correction.ts 的 CN/EN patterns 比
            // injection_log.ts 的 CORRECTION_PATTERNS 宽（能识别「其实是这样」这类），
            // 再分一次类会出现「detectCorrection 说是纠正、classifyFeedback 判成 neutral」
            // 的漏回写。这里已经确定是纠正，直接按 correction 处理。
            const attributedRules = (() => {
                try {
                    const latest = api.injectionLog.latest();
                    if (latest === undefined)
                        return [];
                    const verdict = api.injectionLog.markVerdict(latest.sessionId, latest.turn, 'correction');
                    // OPS-04：纠正归因没落上要留痕（这是 MOD-02 的归因链，断了就查不到）。
                    if (verdict.outcome === 'missing') {
                        try {
                            api.audit.append({
                                op: 'injection.verdict-missed',
                                id: `${latest.sessionId}#${latest.turn}`,
                                subject: 'correction',
                                origin: 'agent_tool',
                                detail: '纠正归因没落上，这条注入会停在 pending',
                            });
                        }
                        catch {
                            /* 留痕失败不挡纠正 */
                        }
                    }
                    if (verdict.ruleIds.length > 0)
                        api.applyFeedback('correction', verdict.ruleIds, text);
                    return verdict.ruleIds;
                }
                catch {
                    // 归因失败绝不能影响纠正本身
                    return [];
                }
            })();
            // ── LRN-10：对比证据（错例 + 时间相邻的对例）──────────────
            //
            // Deep Personalization §3.3：只拿错例提炼，规则会模糊（「方向别判反」）；
            // 加上时间相邻的对例，规则才有判据（「同部位特写配特写；跨景别不成对」）。
            // ExpeL（2308.10144）：经验要含成功与失败，单模式学习在两环境表现相反。
            //
            // 我们只能对比「两次注入了哪些准则」，拿不到「当时具体怎么做的」——
            // 这一点在 renderContrastBlock 里也写明了，不许冒充做法对比。
            const contrastEvidence = (() => {
                try {
                    const latest = api.injectionLog.latest();
                    if (latest === undefined)
                        return undefined;
                    const confirmed = api.injectionLog.confirmedSince(latest.sessionId, {
                        beforeTurn: latest.turn,
                        limit: 1,
                    });
                    const prev = confirmed[0];
                    if (prev === undefined)
                        return undefined;
                    // LRN-10：判据是「中间有没有改过」，不是「隔了多少轮」。
                    //
                    // 实测：最近一次确认在 124 轮前，但中间纠过 5 次——场景早变了，不能当对例。
                    // 反过来，如果两次之间一直没出错，隔多久都还是有用的参照。
                    if (api.injectionLog.hasCorrectionBetween(latest.sessionId, prev.turn, latest.turn)) {
                        return undefined;
                    }
                    // 兜底上限：跨得太远（比如 500 轮）就放弃，防止拿史前的对例硬配。
                    if (latest.turn - prev.turn > api.CONTRAST_MAX_TURN_GAP)
                        return undefined;
                    return api.buildContrast(prev.turn, prev.ruleIds, latest.turn, latest.ruleIds);
                }
                catch {
                    return undefined;
                }
            })();
            const subject = api.topics.match(text, 1)[0]?.topic.name;
            const id = `cor-${now.toString(36)}`;
            // LRN-08：把「我上一段输出」取出来，作为纠正的对照物。
            // LiveAsset（arXiv:2611.11560）的核心做法就是这个：纠正必须对照
            // agent 先前的输出才读得懂，否则只能学到一句抽象规则。
            const originalOutput = api.lastSessionId === null ? undefined : api.lastAssistantTexts.get(api.lastSessionId)?.text?.trim();
            const originalForPrompt = originalOutput !== undefined && originalOutput.length > 0 ? originalOutput.slice(0, 1500) : undefined;
            let reflection = {
                verdict: 'accept',
                wrong: '',
                diagnosis: '',
                rule: '',
                rejectReason: '',
                pattern: null,
            };
            if (toggles.autoLearn || toggles.autoRevise) {
                try {
                    // FEED-05：原来是 50/50 A/B 分流（reflectWaitAb）。
                    // 实测 0 条记录 + n=10 统计上无意义（power ≈ 33%），改成默认开。
                    const raw = await api.callRealModel(api.buildCorrectionPrompt({
                        correction: signal.quote,
                        // LRN-17：先分类，再反思。不同形态的纠该反思考不同的东西。
                        // 依据 DiscoBench（arXiv:2606.27669）：检测和澄清是两种能力，
                        // 能发现「这里被纠正了」不代表知道「该怎么改」。
                        correctionCategory: api.classifyCorrection(signal.quote),
                        ...(contrastEvidence === undefined ? {} : { contrast: contrastEvidence }),
                        ...(subject === undefined ? {} : { subject }),
                        ...(originalForPrompt === undefined ? {} : { originalOutput: originalForPrompt }),
                        // LRN-15：把「刚注入过的、可能是罪魁的准则」喂给反思，
                        // 让它能直接点名修订那条，而不是新建一条同义规则。
                        ...(attributedRules.length === 0
                            ? {}
                            : {
                                causedByRules: attributedRules
                                    .map((ruleId) => {
                                    const entry = api.playbook.get(ruleId);
                                    return entry === undefined
                                        ? undefined
                                        : { id: ruleId, content: entry.content };
                                })
                                    .filter((item) => item !== undefined),
                            }),
                        // 默认开；只有显式配 waitPromptEnabled: false 才不加
                        ...(api.config.waitPromptEnabled === false ? {} : { waitPrompt: true }),
                    }), 2000, 'correction');
                    reflection = api.parseCorrectionResult(raw);
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 纠正反思失败 ${api.messageOf(error)}`);
                }
            }
            let learned = [];
            let localHits = 0;
            let searchSkipped = '';
            if (toggles.autoLearn) {
                try {
                    // ── LRN-11 + LRN-13：纠正时先查自己，别再无脑联网 ──────────────
                    // ── 自查：从回复流里找「说了但没做」（2026-11-29 新增）───────────────
                    //
                    // 实测病（2026-11-23）：
                    //   用户说「你只跑单元测试就说能发了，必须跑真实入口」
                    //   → importFromSearch 拿「单元测试」当关键词，
                    //   → 学回「HarmonyOS 持续集成实践」「大淘宝单元测试建设」两篇——
                    //   **正好是反的**：用户要的是别只跑单测，学回来的全在讲单测怎么做。
                    //
                    // DiscoBench（arXiv:2606.27669）：repeatedly searching instead of asking
                    // for clarification often performs worse than direct guessing。
                    // 纠正的答案在本地（我的原输出 + 准则 + 以前犯过的同类错），不在网上。
                    //
                    // 所以改成三选一：
                    //   本地够用 → 不联网
                    //   本地没有且是「只有用户知道的事」→ 不联网（交给追问）
                    //   本地没有但确实是「能搜到的事实」→ 才联网
                    const query = [signal.quote, reflection.wrong, reflection.diagnosis]
                        .filter((part) => part.trim().length > 0)
                        .join(' ')
                        .slice(0, 400);
                    const hits = api.memory.recall(query, { limit: 3, minScore: 0.2 });
                    localHits = hits.length;
                    // 「够用」的门槛：至少一条相似度到中等。宁严勿宽——本地冒充够用，
                    // 就再也补不上了；多联网一次只是多花点 token。
                    const enough = hits.length > 0 && (hits[0]?.similarity ?? 0) >= 0.45;
                    if (enough) {
                        searchSkipped = '本地已有同类经验，跳过联网';
                        learned = [];
                    }
                    else if (reflection.wrong.trim().length > 0 && reflection.diagnosis.trim().length > 0) {
                        // 有明确的「我错了什么 + 为什么」→ 这是内部错误，不需要外部资料
                        searchSkipped = '纠错原因已明确，属于内部错误，不联网';
                        learned = [];
                    }
                    else {
                        const result = await api.importFromSearch(query, 'correction');
                        learned = result.imported.map((item) => item.sourceId);
                    }
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 纠正后自动联网失败 ${api.messageOf(error)}`);
                }
            }
            try {
                api.mkdirSync(api.dirname(correctionsFile), { recursive: true });
                // LRN-08：连同「被纠正的那段输出」一起记下来。
                // 没有它，事后只看到「用户说不许那样」却不知道「那样」指什么。
                api.appendFileSync(correctionsFile, `${JSON.stringify({
                    id,
                    at: now,
                    text: signal.quote,
                    verdict: reflection.verdict,
                    wrong: reflection.wrong,
                    diagnosis: reflection.diagnosis,
                    rule: reflection.rule,
                    ...(reflection.verdict === 'reject' ? { rejectReason: reflection.rejectReason } : {}),
                    learned,
                    // LRN-11/13：记下这次到底查没查本地、为什么没联网。
                    // 不记的话，事后只看 learned=[] 分不清「本地够了」和「压根没跑」。
                    localHits,
                    ...(searchSkipped.length > 0 ? { searchSkipped } : {}),
                    ...(originalForPrompt === undefined ? {} : { originalOutput: originalForPrompt }),
                    ...(reflection.pattern === null ? {} : { pattern: reflection.pattern }),
                })}\n`, 'utf8');
            }
            catch {
                /* 日志失败不影响主流程 */
            }
            let candidateId = null;
            // REF-07：把反思的**上下文**也存进记忆，不只是成果。
            //
            // 为什么：rule 说「以后怎么做」、pattern 说「什么情况下会犯」，
            // 但「当时是什么情形、我具体错在哪、为什么错」只躺在 corrections.jsonl 里，
            // 不参与检索也不参与注入——等于白存。
            //
            // 结构依据 AutoGuide（arXiv:2403.08978）：guideline 要「遵循条件结构、
            // 清楚描述它适用的状态」。所以这里显式存「场景」，而不是只存踩了什么坑。
            //
            // 两者都要的依据 ExpeL（arXiv:2308.10144）：只给 insights 或只给 retrieval，
            // HotpotQA/ALFWorld 表现相反（36%/31%、50%/55%）——抽象知识与具体经验互补。
            const correctionTag = `correction:${id}`;
            if (reflection.wrong.length > 0 || reflection.diagnosis.length > 0 || reflection.rejectReason.length > 0) {
                try {
                    const parts = [];
                    // 场景放在最前：它是识别「下次是否属于同类情形」的入口。
                    const scene = originalForPrompt === undefined
                        ? ''
                        : originalForPrompt.replace(/\s+/g, ' ').trim().slice(0, 90);
                    if (scene.length > 0)
                        parts.push(`场景：${scene}`);
                    if (reflection.wrong.length > 0)
                        parts.push(`错在：${reflection.wrong}`);
                    if (reflection.diagnosis.length > 0)
                        parts.push(`错因：${reflection.diagnosis}`);
                    if (reflection.rejectReason.length > 0)
                        parts.push(`当时判断这条反驳不成立：${reflection.rejectReason}`);
                    api.memory.ingest({
                        content: parts.join('｜').slice(0, 260),
                        subject: '反思:' + (subject ?? '通用'),
                        tags: ['reflection', 'diagnosis', correctionTag],
                        // 0.55 而不是 0.8：它该被记住，但不该挤掉准则和用户口径。
                        importance: 0.55,
                        source: 'agent',
                        origin: 'reflection',
                        anchor: { type: 'turn', ref: id, quote: signal.quote },
                    });
                    // 记忆仓库治理（2026-12-17）：同一个「反思:<主题>」只留最近 REFLECTION_KEEP_PER_SUBJECT 条活跃，
                    // 超出的最旧条目归档（archived=true：退出 strict 召回/摘要；数据保留，setArchived(false) 可恢复）。
                    // 只在反思入库成功后跑，普通记忆不动。
                    archiveExcessReflectionFacts(api.memory);
                    void api.stateStore.flush();
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 反思上下文入库失败 ${api.messageOf(error)}`);
                }
            }
            // LRN-09：把「场景 → 错法 → 对法」存成可检索的语用模式。
            //
            // 为什么不只存 rule：rule 说「该怎么做」，pattern 说「什么情况下会犯」。
            // 只有 rule 的话，下次遇到同类情形认不出来；有了 trigger 才能匹配。
            // 依据 LiveAsset（arXiv:2611.11560）：意图资产必须能判断「何时适用」。
            if (reflection.pattern !== null && reflection.verdict !== 'reject') {
                const p = reflection.pattern;
                try {
                    // LRN-09 修正：**人格层存权威数据**（结构化、带场合）。
                    //
                    // 设计文档 persona-as-crosscutting-dimension.md 4.4：
                    //   纠正 → 反思 → pattern
                    //                ↓
                    //        应该进人格层（按场合存）
                    //        现在进普通记忆 ← 错
                    //
                    // 依据 CBR（IEEE Expert 1992）：
                    //   `Case-based reasoning "**remembers**" previous problems and either **adapts
                    //    their solutions** or uses their outcomes to **evaluate new cases**`
                    //
                    // pattern 天生是**案例**，不是**规则**——放记忆层（rule/经验）是分类错了。
                    const patternKey = 'pattern:' + p.trigger.slice(0, 30);
                    const patternValue = `当${p.trigger}时：不要${p.wrongMove.length > 0 ? p.wrongMove : '照着错的做法做'}，` +
                        `要${p.rightMove}`;
                    const personaFact = api.persona.upsertFact('persona', {
                        key: patternKey,
                        value: patternValue.slice(0, 240),
                        kind: 'pattern',
                        scene: p.scene,
                        ...(p.wrongMove.length > 0 ? { wrongMove: p.wrongMove.slice(0, 120) } : {}),
                        rightMove: p.rightMove.slice(0, 120),
                        confidence: 0.7,
                    });
                    const content = `当${p.trigger}时：不要${p.wrongMove.length > 0 ? p.wrongMove : '照着错的做法做'}，应该${p.rightMove}`;
                    api.memory.ingest({
                        content: content.slice(0, 220),
                        subject: '语用模式:' + p.trigger.slice(0, 24),
                        // correctionTag 把「抽象做法」和「具体经验」钉在一起（ExpeL：两者互补）。
                        // 等 MEM-15 的 links 落地后，这里会升级成结构化双向链。
                        tags: [
                            'pragmatic-pattern',
                            'from-correction',
                            correctionTag,
                            // 指回人格层的那条（LRN-09）：两边要能对上
                            ...(personaFact === undefined ? [] : [`persona-fact:${patternKey}`]),
                        ],
                        importance: 0.8,
                        source: 'agent',
                        origin: 'reflection',
                        anchor: { type: 'turn', ref: id, quote: signal.quote },
                    });
                }
                catch (error) {
                    api.ctx.logger?.warn?.(`cognition-engine: 语用模式入库失败 ${api.messageOf(error)}`);
                }
            }
            // REF-06：verdict=reject 时不写准则。
            // 依据 arXiv:2608.28623：谄媚 = 同意用户胜过证据，裸断言就能让模型 57.91% 屈服；
            // 所以必须留一个「用户这次说得不对」的出口，否则学到的全是错的规则。
            // 但 reject 不是顶嘴——prompt 要求它给出可核对的具体理由，没有理由就不许 reject。
            if (reflection.verdict !== 'reject' && reflection.rule.length >= 8) {
                const added = api.learning.add({
                    kind: 'rule',
                    content: reflection.rule,
                    anchor: { type: 'turn', ref: id, quote: signal.quote },
                    ...(subject === undefined ? {} : { subject }),
                    scope: 'user',
                    confidence: 0.7,
                    note: '来自你的纠正：' + (reflection.wrong.length > 0 ? reflection.wrong : '（未提炼出错在哪）'),
                });
                candidateId = added.duplicate ? null : added.candidate.id;
            }
            // 纠正链也要走自动采用：上一版只有「资料导入」那条路会调 autoAcceptPending，
            // 纠正产出的准则候选会一直停在待审（2026-11-19 发版前实测踩到 lc-36）。
            if (candidateId !== null && api.autoToggles().autoAccept) {
                try {
                    autoAcceptPending();
                }
                catch {
                    /* 自动采用失败不影响纠正本身 */
                }
            }
            return {
                corrected: true,
                id,
                verdict: reflection.verdict,
                wrong: reflection.wrong,
                diagnosis: reflection.diagnosis,
                rule: reflection.rule,
                ...(reflection.verdict === 'reject'
                    ? { rejected: true, rejectReason: reflection.rejectReason, learned: [], candidateId: null }
                    : { learned, candidateId }),
            };
        };
        api.correctionChainRef = runCorrectionChain;
        route('/cognition-engine/correction/check', (url) => api.detectCorrection(url.searchParams.get('text') ?? ''));
        route('/cognition-engine/correction/list', (url) => ({ items: readCorrections(Number(url.searchParams.get('limit') ?? 20)) }));
        // —— MEM-19：查原文 ——
        //
        // 两个入口：
        //   ?id=vrb-xxx     直接按原文 id 取
        //   ?factId=mem-xx  按记忆 id 反查它引用的原文
        //
        // **为什么要有这个路由**：原文的唯一价值就是「能核对」。
        // 存了却查不到，等于没存（Personal Understanding 说的 summary debt）。
        route('/cognition-engine/verbatim/get', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const factId = url.searchParams.get('factId') ?? '';
            if (id.length > 0) {
                const record = api.verbatimStore.get(id);
                return {
                    found: record !== undefined,
                    record: record ?? null,
                    citation: api.renderVerbatimCitation(record),
                };
            }
            if (factId.length > 0) {
                const records = api.verbatimStore.findByFact(factId);
                return {
                    found: records.length > 0,
                    records,
                    // 没有原文时明确说没有，不拿 content 冒充原话
                    citation: api.renderVerbatimCitation(records[0]),
                };
            }
            throw new HttpError(400, 'BAD_REQUEST', '需要 id（vrb-xxx）或 factId（mem-xxx）');
        });
        route('/cognition-engine/verbatim/stats', () => api.verbatimStore.stats());
        route('/cognition-engine/correction/run', async (url, body) => {
            const json = api.readBodyJson(body);
            const text = (url.searchParams.get('text') ?? api.bodyString(json, 'text') ?? '').trim();
            if (text.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 text（你那句纠正）');
            return runCorrectionChain(text);
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 自动修订：先存档再改，改完带标注，可回滚 ——
        route('/cognition-engine/autorevise/list', (url) => ({
            items: api.revisionLog.list(Number(url.searchParams.get('limit') ?? 30)),
            enabled: api.autoToggles().autoRevise,
        }));
        route('/cognition-engine/autorevise/apply', (url, body) => {
            const json = api.readBodyJson(body);
            const target = (url.searchParams.get('target') ?? api.bodyString(json, 'target') ?? '').trim();
            const targetId = (url.searchParams.get('targetId') ?? api.bodyString(json, 'targetId') ?? '').trim();
            const content = (url.searchParams.get('content') ?? api.bodyString(json, 'content') ?? '').trim();
            const reason = (url.searchParams.get('reason') ?? api.bodyString(json, 'reason') ?? '').trim();
            const diagnosis = (url.searchParams.get('diagnosis') ?? api.bodyString(json, 'diagnosis') ?? '').trim();
            const by = (url.searchParams.get('by') ?? api.bodyString(json, 'by') ?? 'user') === 'auto' ? 'auto' : 'user';
            if (target !== 'fact' && target !== 'rule')
                throw new HttpError(400, 'BAD_REQUEST', 'target 只能是 fact / rule');
            if (targetId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 targetId');
            if (content.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 content（改后的内容）');
            if (diagnosis.length < 4)
                throw new HttpError(400, 'BAD_REQUEST', '必须写诊断（≥4 字）：错在哪、以后怎么避免');
            if (by === 'auto') {
                // 自动修订要过门槛：开关 / 用户明确纠正 / 冷却 / 当天上限
                const last = api.revisionLog.lastAt(targetId);
                const midnight = new Date();
                midnight.setHours(0, 0, 0, 0);
                const todayCount = api.revisionLog.list(200).filter((item) => item.by === 'auto' && item.undone !== true && item.at >= midnight.getTime()).length;
                const gate = api.shouldAutoRevise({
                    target: target,
                    counterEvidence: Number(url.searchParams.get('counterEvidence') ?? api.bodyString(json, 'counterEvidence') ?? 1),
                    hoursSinceLastRevision: last === undefined ? 9999 : (Date.now() - last) / 3_600_000,
                    userSaidSo: (url.searchParams.get('userSaidSo') ?? api.bodyString(json, 'userSaidSo') ?? 'false') === 'true',
                    todayCount,
                    autoReviseEnabled: api.autoToggles().autoRevise,
                    // 冷却与每日上限可配（默认 24h / 5 次，经验值未标定）
                    cooldownHours: api.config.reviseCooldownHours,
                    maxPerDay: api.config.reviseMaxPerDay,
                });
                if (!gate.allow)
                    throw new HttpError(400, 'BAD_REQUEST', '自动修订被门槛挡住：' + gate.reason);
            }
            if (target === 'fact') {
                const existing = api.memory.get(targetId);
                const before = existing === undefined ? {} : { id: existing.id, content: existing.content, subject: existing.subject, importance: existing.importance };
                const marked = api.markAuto(content);
                const record = api.revisionLog.backup({ target: 'fact', targetId, before, after: { content: marked }, reason: reason || '（未写原因）', diagnosis, by });
                const fact = api.memory.ingest({
                    content: marked,
                    subject: String(before.subject ?? '待归类'),
                    tags: ['auto-revised', 'rev:' + record.id],
                    importance: typeof before.importance === 'number' ? before.importance : 0.5,
                    source: 'agent',
                    origin: 'ui',
                    ...(existing === undefined ? {} : { supersedes: existing.id }),
                });
                api.refreshEvidence();
                api.touch();
                void api.stateStore.flush();
                return { record, factId: fact.id };
            }
            const entry = api.playbook.get(targetId);
            if (entry === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '没有这条准则：' + targetId);
            const before = { id: entry.id, content: entry.content, boundaryEnvs: entry.boundaryEnvs ?? [] };
            const marked = api.markAuto(content);
            const record = api.revisionLog.backup({ target: 'rule', targetId, before, after: { content: marked }, reason: reason || '（未写原因）', diagnosis, by });
            const outcome = api.playbook.revise(targetId, marked, { diagnosis, evidence: '自动修订 ' + record.id });
            if (!outcome)
                throw new Error('准则修订失败（存档已留 ' + record.id + '）');
            api.touch();
            void api.stateStore.flush();
            return { record, ruleId: targetId };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/autorevise/undo', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            const record = api.revisionLog.list(200).find((item) => item.id === id);
            if (record === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '没有这条修订记录：' + id);
            if (record.undone === true)
                throw new HttpError(400, 'BAD_REQUEST', '这条已经回滚过了');
            const previous = String(record.before.content ?? '');
            if (previous.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '存档里没有修改前的内容，无法回滚');
            if (record.target === 'fact') {
                const fact = api.memory.ingest({
                    content: api.unmarkAuto(previous),
                    subject: String(record.before.subject ?? '待归类'),
                    tags: ['auto-revised-undo', 'rev:' + record.id],
                    importance: typeof record.before.importance === 'number' ? (record.before.importance) : 0.5,
                    source: 'agent',
                    origin: 'ui',
                });
                api.revisionLog.markUndone(id);
                api.refreshEvidence();
                api.touch();
                void api.stateStore.flush();
                return { undone: true, factId: fact.id };
            }
            const outcome = api.playbook.revise(record.targetId, api.unmarkAuto(previous), { diagnosis: '回滚自动修订 ' + id, evidence: '用户点回滚' });
            if (!outcome)
                throw new Error('回滚失败');
            api.revisionLog.markUndone(id);
            api.touch();
            void api.stateStore.flush();
            return { undone: true, ruleId: record.targetId };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— 自动学习：开关 + 手动触发 + 日志 ——
        route('/cognition-engine/autolearn/status', async () => {
            const toggles = api.autoToggles();
            const web = api.ctx.get?.('web');
            // 把宿主注册的搜索提供方列出来：收费与否取决于机器上实际选中的那个
            let providers = null;
            try {
                const list = web?.listProviders?.();
                if (list !== undefined) {
                    providers = {
                        search: list.search.map((item) => item.id),
                        fetch: list.fetch.map((item) => item.id),
                    };
                }
            }
            catch {
                providers = null;
            }
            return {
                ...toggles,
                webAvailable: web !== undefined && typeof web.search === 'function' && typeof web.fetch === 'function',
                providers,
                recent: api.readAutoLearn(10),
            };
        });
        route('/cognition-engine/autolearn/run', async (url, body) => {
            const toggles = api.autoToggles();
            if (!toggles.autoLearn)
                throw new HttpError(400, 'BAD_REQUEST', '自动联网学习是关着的：先在设置里打开（避免在我不知情的时候花你的钱）');
            const json = api.readBodyJson(body);
            const text = (url.searchParams.get('text') ?? api.bodyString(json, 'text') ?? '').trim();
            if (text.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 text（要学什么）');
            const result = await api.importFromSearch(text, 'manual');
            return result;
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/autolearn/toggle', (url, body) => {
            const json = api.readBodyJson(body);
            const readFlag = (name) => {
                const raw = url.searchParams.get(name) ?? api.bodyString(json, name);
                if (raw === null || raw === undefined)
                    return undefined;
                return raw === 'true' || raw === '1';
            };
            const patch = {
                autoLearn: readFlag('autoLearn'),
                autoRevise: readFlag('autoRevise'),
                autoAccept: readFlag('autoAccept'),
                deepResearch: readFlag('deepResearch'),
            };
            // 三档：off / fast / deep（合并了原来的 autoLearn + deepResearch 两个开关）
            const rawLevel = url.searchParams.get('learnLevel') ?? api.bodyString(json, 'learnLevel');
            const learnLevel = rawLevel === 'off' || rawLevel === 'fast' || rawLevel === 'deep' ? rawLevel : undefined;
            const next = api.settings.writeToggles({
                ...(patch.autoLearn === undefined ? {} : { autoLearn: patch.autoLearn }),
                ...(patch.autoRevise === undefined ? {} : { autoRevise: patch.autoRevise }),
                ...(patch.autoAccept === undefined ? {} : { autoAccept: patch.autoAccept }),
                ...(patch.deepResearch === undefined ? {} : { deepResearch: patch.deepResearch }),
                ...(learnLevel === undefined ? {} : { learnLevel }),
            });
            const level = api.resolveLearnLevel(next);
            return {
                autoLearn: level !== 'off',
                autoRevise: next.autoRevise === true,
                autoAccept: next.autoAccept !== false,
                deepResearch: level === 'deep',
                learnLevel: level,
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— L3 学习候选：事实 / 准则 / 技能，全部带外部锚 ——
        const anchorLookup = {
            blockText: (sourceId, block) => api.library.blocksOf(sourceId).find((item) => item.ord === block)?.text,
            blockFlags: (sourceId, block) => {
                const text = api.library.blocksOf(sourceId).find((item) => item.ord === block)?.text;
                return text === undefined ? [] : api.scanFlags(text);
            },
            /**
             * 取「用户原话」（锚的 turn 类型）。
             *
             * **这里原来根本没实现**——`checkAnchor` 里写的是 `lookup.turnText?.(ref)`，
             * 可选链遇 undefined 就返回 undefined，于是 checkAnchor 一律判「找不到来源记录」。
             * 后果：所有 type='turn' 的锚 100% 被拒。2026-11-22 实测：
             * 17 条纠正产出的准则全部被自己的校验器拒掉，准则本只剩 1 条。
             *
             * 现在支持两种 ref：
             *   - `cor-xxxx`  纠正记录 id → 取那条纠正的用户原话
             *   - 其它        先查纠正记录，再查最近用户消息
             */
            turnText: (ref) => {
                try {
                    const corrections = readCorrections(500);
                    const hit = corrections.find((row) => row.id === ref);
                    if (hit !== undefined) {
                        const text = hit.text;
                        if (typeof text === 'string' && text.trim().length > 0)
                            return text;
                    }
                }
                catch {
                    /* 纠正记录读不到就继续往下试 */
                }
                // vrb-xxxx：原文封存记录（MEM-19）。
                // 2026-12-03 补：原来只认 cor- 和最近用户消息，导致带 rawId 的记忆
                // 就算有原文也核不过——checkAnchor 一律判「找不到来源记录」。
                // 现在把 vrb 解析接上，这类记忆的出处才真的可验证。
                if (ref.startsWith('vrb-')) {
                    try {
                        const record = api.verbatimStore.get(ref);
                        if (record !== undefined && typeof record.text === 'string' && record.text.trim().length > 0) {
                            return record.text;
                        }
                    }
                    catch {
                        /* 读不到就继续往下试 */
                    }
                }
                // 退一步：按会话 id 找最近一次用户原话（CTX-01 已经在记）
                if (api.lastSessionId !== null) {
                    const last = api.lastUserTexts.get(api.lastSessionId);
                    if (last !== undefined && last.text.trim().length > 0)
                        return last.text;
                }
                return undefined;
            },
        };
        /** 锚校验阈值（默认 0.9/0.6，经验值未标定，可用 config 覆盖） */
        const anchorOptions = { strictCoverage: api.config.anchorStrictCoverage, looseCoverage: api.config.anchorLooseCoverage };
        route('/cognition-engine/learn/list', (url) => {
            const status = url.searchParams.get('status');
            const allowed = ['pending', 'accepted', 'rejected'];
            const filter = status !== null && allowed.includes(status) ? status : undefined;
            return { stats: api.learning.stats(), items: api.learning.list(filter) };
        });
        /**
         * 采用一个候选（路由与自动采用共用同一套规则）。
         *
         * 自动/手动唯一的区别是 boundary 有没有人填：
         *   - 事实 → 写入记忆（世界知识降权）
         *   - 准则 → 写进准则本；**来自用户纠正的标 tentative（不参与每轮注入）**，
         *     等第二次印证或用户明说才升正式（用户 2026-11-19 定的）
         */
        const applyCandidate = (candidateId, options = {}) => {
            const candidate = api.learning.get(candidateId);
            if (candidate === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '没有这个候选：' + candidateId);
            if (candidate.status !== 'pending')
                throw new HttpError(400, 'BAD_REQUEST', '候选状态是 ' + candidate.status + '，不能再采用');
            const checked = api.checkAnchor(candidate.anchor, anchorLookup, anchorOptions);
            if (!checked.ok)
                throw new HttpError(400, 'BAD_REQUEST', '锚校验没通过，拒绝写入：' + checked.reason);
            // 立场层：违反 forbid 判据的候选不入库（判据只做明确词命中，不语义推断）
            const violation = api.stance.violates(candidate.content);
            if (violation.violates) {
                throw new HttpError(400, 'BAD_REQUEST', '违反判据「' + (violation.rule?.text ?? '') + '」（命中「' + (violation.word ?? '') + '」），不入库');
            }
            if (candidate.kind === 'fact') {
                const world = candidate.scope === 'world';
                const fact = api.memory.ingest({
                    content: candidate.content,
                    subject: (world ? '资料:' : '') + (candidate.subject ?? '待归类').slice(0, 40),
                    tags: [
                        'learned',
                        ...(options.auto === true ? ['auto-accepted'] : []),
                        ...(world ? ['world-knowledge'] : []),
                        // tag 形式的锚保留，供面板按锚字符串筛选；结构化锚见下面的 anchor 字段。
                        'anchor:' + candidate.anchor.ref + (candidate.anchor.block === undefined ? '' : '#' + candidate.anchor.block),
                    ],
                    importance: world ? 0.25 : Math.min(0.9, 0.4 + candidate.confidence * 0.4),
                    source: 'imported',
                    origin: 'ui',
                    // MEM-09：把候选的结构化锚透传进记忆。
                    // 原来这里只留下了 tags 里那个字符串，记忆本身答不上「凭什么这么说」。
                    anchor: {
                        type: candidate.anchor.type,
                        ref: candidate.anchor.block === undefined
                            ? candidate.anchor.ref
                            : candidate.anchor.ref + '#' + candidate.anchor.block,
                        quote: candidate.anchor.quote,
                    },
                });
                api.learning.markAccepted(candidateId, fact.id);
                api.refreshEvidence();
                api.touch();
                void api.stateStore.flush();
                return { kind: 'fact', ref: fact.id, tentative: false };
            }
            if (candidate.kind === 'rule') {
                // 来自用户纠正的准则：先当弱准则（不进注入），等二次印证再升
                const fromCorrection = candidate.anchor.type === 'turn';
                const tentative = fromCorrection && candidate.confidence < 0.9;
                // 边界自动派生：有 subject 用它，否则标"通用"；弱准则允许空边界
                const boundary = options.boundary !== undefined && options.boundary.length > 0
                    ? options.boundary
                    : [candidate.subject === undefined ? '通用（自动派生，可改）' : candidate.subject];
                if (!tentative && boundary.length === 0) {
                    throw new HttpError(400, 'BAD_REQUEST', '准则候选必须填适用边界：没有边界的准则会被到处套用');
                }
                const outcome = api.playbook.addManual({
                    content: candidate.content,
                    boundaryEnvs: tentative ? [] : boundary,
                    confidence: candidate.confidence,
                    ...(tentative ? { tentative: true } : {}),
                });
                if (!outcome.accepted)
                    throw new HttpError(400, 'BAD_REQUEST', '准则没写进去：' + (outcome.reason ?? '未知原因'));
                const ruleId = outcome.entry?.id ?? outcome.merged?.id ?? 'unknown';
                api.learning.markAccepted(candidateId, ruleId);
                api.touch();
                void api.stateStore.flush();
                return { kind: 'rule', ref: ruleId, tentative };
            }
            throw new HttpError(400, 'BAD_REQUEST', '技能候选暂未开放');
        };
        /**
         * 自动采用：把 pending 里"够格"的直接生效，人不点。
         *
         * 够格 = 事实一律；准则按上面规则（纠正来的变弱准则）。
         * 这是"学习完全自动化"的落点——用户只提需求和反驳。
         */
        const autoAcceptPending = () => {
            let accepted = 0;
            let skipped = 0;
            let dropped = 0;
            for (const candidate of api.learning.list('pending')) {
                try {
                    applyCandidate(candidate.id, { auto: true });
                    accepted += 1;
                }
                catch (error) {
                    const reason = api.messageOf(error);
                    // 终局失败（重复 / 套话 / 过长 / 锚核不到）直接落定，别让队列越堆越长；
                    // 其他（临时错误）留着待审，避免误丢
                    if (/重复|套话|过长|过短|锚校验|违反判据|没有这个候选|准则没写进去/.test(reason)) {
                        api.learning.reject(candidate.id, '自动跳过：' + reason);
                        dropped += 1;
                    }
                    else {
                        skipped += 1;
                    }
                }
            }
            return { accepted, skipped, dropped };
        };
        /** 从单条来源生成候选（提炼完自动调用），再按开关自动采用。 */
        const generateFromSource = (sourceId) => {
            const note = api.library.note(sourceId);
            if (note === undefined || note.status !== 'ready')
                return { generated: 0, duplicates: 0, dropped: 0 };
            const blocks = api.library.blocksOf(sourceId).map((block) => ({ ord: block.ord, text: block.text, flags: api.scanFlags(block.text) }));
            const drafts = api.candidatesFromPoints({
                sourceId,
                title: note.title,
                ...(note.topic === undefined ? {} : { topic: note.topic }),
                summary: note.summary,
                points: note.points,
                ...(note.quotes === undefined ? {} : { quotes: note.quotes }),
                blocks,
            }, anchorOptions);
            let generated = 0;
            let duplicates = 0;
            let dropped = 0;
            for (const draft of drafts) {
                const checked = api.checkAnchor(draft.anchor, anchorLookup, anchorOptions);
                if (!checked.ok) {
                    dropped += 1;
                    continue;
                }
                const result = api.learning.add({
                    ...draft,
                    anchorChars: checked.matchedChars,
                    anchorFlags: checked.flags,
                    scope: 'world',
                    needsQuote: checked.needsQuote === true,
                });
                if (result.duplicate)
                    duplicates += 1;
                else
                    generated += 1;
            }
            return { generated, duplicates, dropped };
        };
        api.learningPipelineRef = async (sourceId) => {
            try {
                generateFromSource(sourceId);
                if (api.autoToggles().autoAccept)
                    autoAcceptPending();
            }
            catch (error) {
                api.ctx.logger?.warn?.(`cognition-engine: 学习流水线失败 ${sourceId}: ${api.messageOf(error)}`);
            }
        };
        /**
         * 从资料库已提炼的结论生成候选。
         *
         * 只生成"能在原文块里核到"的结论——核不到的直接丢，不进待审。
         * 这样用户看到的每一条都能点开看原文，不用赌模型有没有胡说。
         */
        route('/cognition-engine/learn/generate', () => {
            let generated = 0;
            let duplicates = 0;
            const noAnchor = [];
            for (const note of api.library.notes()) {
                if (note.status !== 'ready')
                    continue;
                const blocks = api.library.blocksOf(note.sourceId).map((block) => ({
                    ord: block.ord,
                    text: block.text,
                    flags: api.scanFlags(block.text),
                }));
                const drafts = api.candidatesFromPoints({
                    sourceId: note.sourceId,
                    title: note.title,
                    ...(note.topic === undefined ? {} : { topic: note.topic }),
                    summary: note.summary,
                    points: note.points,
                    ...(note.quotes === undefined ? {} : { quotes: note.quotes }),
                    blocks,
                }, anchorOptions);
                for (const draft of drafts) {
                    const checked = api.checkAnchor(draft.anchor, anchorLookup, anchorOptions);
                    if (!checked.ok) {
                        noAnchor.push(draft.content.slice(0, 30) + '…：' + checked.reason);
                        continue;
                    }
                    const result = api.learning.add({
                        ...draft,
                        anchorChars: checked.matchedChars,
                        anchorFlags: checked.flags,
                        // 资料来源一律算世界知识；转述型引文标记出来让用户补原文
                        scope: 'world',
                        needsQuote: checked.needsQuote === true,
                    });
                    if (result.duplicate)
                        duplicates += 1;
                    else
                        generated += 1;
                }
            }
            const auto = api.autoToggles().autoAccept ? autoAcceptPending() : { accepted: 0, skipped: 0 };
            return { generated, duplicates, dropped: noAnchor.length, droppedDetail: noAnchor.slice(0, 5), auto, stats: api.learning.stats() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/learn/accept', (url, body) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            const json = api.readBodyJson(body);
            const boundaryRaw = url.searchParams.get('boundary') ?? api.bodyString(json, 'boundary') ?? '';
            const boundary = boundaryRaw.split(/[,，、]/).map((item) => item.trim()).filter((item) => item.length > 0);
            return applyCandidate(id, { boundary });
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 一键把所有够格的候选自动采用（人不用点）
        route('/cognition-engine/learn/auto-accept', () => ({ ...autoAcceptPending(), stats: api.learning.stats() }), { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/learn/reject', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            return api.learning.reject(id, url.searchParams.get('reason') ?? undefined);
        }, { method: 'POST', requireAuth: api.explicitLock });
        // —— L2 白名单抓取 ——
        route('/cognition-engine/fetch/whitelist', (url) => {
            const host = url.searchParams.get('host');
            const action = url.searchParams.get('action');
            if (host !== null && action === 'add')
                return api.whitelist.add(host);
            if (host !== null && action === 'remove')
                return api.whitelist.remove(host);
            return { hosts: api.whitelist.list(), policy: { ...api.DEFAULT_POLICY, hosts: api.whitelist.list() } };
        });
        route('/cognition-engine/fetch/import', async (url) => api.importFromWeb(url.searchParams.get('url') ?? ''), { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 资料库总览：每篇资料一行（块数 + 提炼状态 + 主题 + 摘要）。
         *
         * 收件页的主体必须是这个，而不是"待审 N 条"——待审只表示"还没转成记忆事实"，
         * 资料早就在库里可检索了。2026-11-18 用户看到「待审 0 条 · 收件箱是空的」，
         * 以为那篇论文没学进去，实际已经切成 34 块。
         */
        route('/cognition-engine/sources/list', (url) => {
            const rawLimit = Number(url.searchParams.get('limit') ?? '50');
            const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, rawLimit)) : 50;
            const seen = new Set();
            const items = [...api.sources.list(200)]
                .reverse()
                // 同一篇资料被反复导入时账本里有多条（不可变账本不能删），总览只显示最新那份
                .filter((record) => {
                if (seen.has(record.contentHash))
                    return false;
                seen.add(record.contentHash);
                return true;
            })
                .map((record) => {
                const known = api.library.describe(record.id);
                return {
                    sourceId: record.id,
                    title: record.title,
                    kind: record.kind,
                    at: record.at,
                    chars: record.content.length,
                    locator: record.locator ?? null,
                    /**
                     * url 的取法：优先取记录里的 url 字段；没有就从 locator 派生
                     * （老记录建账时没有 url 字段，但 kind=web 的那些 locator 本来就是 http 地址）。
                     * 只做派生、不回写账本：账本是 append-only 不可变证据层，历史记录不重写。
                     */
                    url: record.url
                        ?? (/^https?:\/\/\S+$/i.test(record.locator ?? '') ? record.locator : null),
                    blocks: known.blocks,
                    note: known.note,
                };
            })
                // 块被删光的资料等于已删除：列表里不该再占一行
                // （来源账本仍留着原文，那是不可变证据层）
                .filter((item) => item.blocks > 0);
            return { total: api.sources.list(200).length, chain: api.sources.verify(), items: items.slice(0, limit), stats: api.library.stats() };
        });
        /**
         * 一次性收录外链资料（网页/论文/项目 README）。
         *
         * 为什么单开一条：分片上传是给「用户选本地文件」用的，搜索类资料没有本地文件，
         * 走 begin/chunk/commit 三步既慢又要拼 query。这条直接把 {url,title,text} 落进来源账本，
         * kind 记 web、url 与 locator 同时记，正文照常切块 + 提炼。
         *
         * 门槛（刻意设的）：url 必须 http(s)、正文 ≥200 字。避免把空壳页/导航条塞进资料库。
         */
        route('/cognition-engine/sources/add-url', async (_url, body) => {
            const json = api.readBodyJson(body);
            const srcUrl = String(json.url ?? '').trim();
            const title = String(json.title ?? '').trim();
            const rawText = String(json.text ?? '');
            if (!/^https?:\/\/\S+$/i.test(srcUrl))
                throw new HttpError(400, 'BAD_REQUEST', 'url 必须是 http(s) 地址');
            if (title.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 title（用来在列表里认人）');
            const extracted = api.extractText(rawText, { maxChars: 20000 });
            if (extracted.text.trim().length < 200)
                throw new HttpError(400, 'BAD_REQUEST', '正文太短（<200 字），没有收录价值');
            const record = api.sources.append({
                kind: 'web',
                title,
                content: extracted.text,
                url: srcUrl,
                locator: srcUrl,
            });
            api.indexSourceNow(record);
            const note = await api.distillSourceNote(record);
            return {
                ok: true,
                sourceId: record.id,
                title: record.title,
                chars: record.content.length,
                noteStatus: note === undefined || note === null ? null : note.status,
                stats: api.library.stats(),
            };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // ── 技能索引（S1）────────────────────────────────────────────────
        //
        // 实测：本机没有 SKILL.md 目录（~/.dsh、~/.claude、DSH resources 都没有），
        // DSH 内置技能打包在 asar / 运行时注册，扫不到。所以这里不假装「扫描目录」，
        // 只做两件真事：把插件自有技能列出来 + 支持外部 SKILL.md 手工导入（进 pending）。
        const skillImportsFile = api.join(api.dataDir(), 'cognition-skill-imports.json');
        const loadSkillImports = () => {
            try {
                const raw = api.readFileSync(skillImportsFile, 'utf8').replace(/^\uFEFF/, '');
                const parsed = JSON.parse(raw);
                return Array.isArray(parsed) ? parsed : [];
            }
            catch {
                return [];
            }
        };
        const saveSkillImports = (list) => {
            api.mkdirSync(api.dirname(skillImportsFile), { recursive: true });
            api.writeFileSync(skillImportsFile, JSON.stringify(list, null, 2), 'utf8');
        };
        route('/cognition-engine/skill-index', () => {
            const own = api.skills.all().map((s) => ({
                id: s.id,
                name: s.name,
                description: s.trigger,
                steps: s.steps.length,
                source: 'plugin',
                pulls: s.pulls,
                successRate: (s.alpha ?? 1) / ((s.alpha ?? 1) + (s.beta ?? 1)),
                review: 'approved',
                note: '由成功轨迹蒸馏',
            }));
            const imported = loadSkillImports().map((it) => ({
                id: it.id,
                name: it.name,
                description: it.description,
                steps: it.steps.length,
                source: 'imported',
                review: it.review,
                origin: it.origin ?? null,
                conflictsWith: it.conflict,
                importedAt: it.at,
                note: it.problems.length === 0 ? 'frontmatter 合规' : it.problems.join('；'),
            }));
            return {
                items: [...own, ...imported],
                stats: {
                    approved: own.length + imported.filter((i) => i.review === 'approved').length,
                    pending: imported.filter((i) => i.review === 'pending').length,
                    rejected: imported.filter((i) => i.review === 'rejected').length,
                },
                // 如实告诉前端：本机没有可扫描的技能目录
                scan: {
                    supported: false,
                    reason: '本机未发现 SKILL.md 目录（DSH 技能打包在 asar/运行时注册）；外部技能需手工导入',
                },
            };
        });
        route('/cognition-engine/skill-import', (_url, body) => {
            const json = api.readBodyJson(body);
            const text = String(json.text ?? '');
            if (text.trim().length < 20)
                throw new HttpError(400, 'BAD_REQUEST', '内容太短（至少 20 字符）');
            const manifest = api.parseSkillMarkdown(text);
            const conflict = api.findConflict({ name: manifest.name, description: manifest.description }, api.skills.all().map((s) => ({ id: s.id, name: s.name, description: s.trigger })));
            const list = loadSkillImports();
            const id = 'imp-' + Date.now().toString(36);
            list.push({
                id,
                name: manifest.name,
                description: manifest.description,
                steps: manifest.steps,
                problems: manifest.problems,
                at: Date.now(),
                review: 'pending',
                ...(conflict === undefined ? {} : { conflict }),
            });
            saveSkillImports(list);
            return { ok: true, id, manifest, conflict: conflict ?? null, review: 'pending' };
        }, { method: 'POST', requireAuth: api.explicitLock });
        /**
         * 联网检索技能（skills.sh）。
         *
         * 数据源实测（2026-12-06）：
         *   GET https://www.skills.sh/api/search?q=xxx  → { skills: [{id, source, skillId, name, installs}] }
         * GitHub 的 api.github.com / raw.githubusercontent.com 在本机被墙（fetch failed），
         * 所以只能走 skills.sh 这一个源。
         *
         * 只做「搜索 + 元数据」，不自动安装、不自动启用——外部技能一律进 pending 等人工审查
         * （[src-95] 官方规范带人工审查清单；[src-96] 直接套用会负迁移）。
         */
        route('/cognition-engine/skill-search', async (url) => {
            const q = (url.searchParams.get('q') ?? '').trim();
            if (q.length < 2)
                throw new HttpError(400, 'BAD_REQUEST', '关键词至少 2 个字符');
            const res = await fetch('https://www.skills.sh/api/search?q=' + encodeURIComponent(q), {
                headers: { accept: 'application/json' },
            });
            if (!res.ok)
                throw new Error('skills.sh 返回 HTTP ' + res.status);
            const data = (await res.json());
            const raw = Array.isArray(data.skills) ? data.skills : [];
            const base = raw.map((it) => ({
                id: String(it['id'] ?? ''),
                source: String(it['source'] ?? ''),
                skillId: String(it['skillId'] ?? ''),
                name: String(it['name'] ?? ''),
                installs: Number(it['installs'] ?? 0),
                description: '',
            }));
            /**
             * 补简介：skills.sh 的搜索 API **不返回 description**（实测只有 id/source/skillId/name/installs），
             * 而详情页的 <meta name="description"> 正好是 SKILL.md 的 description 字段。
             *
             * 但它要一条一条抓，所以只给前 DESC_LIMIT 条补（并发），其余留空——
             * 列表里点「抓取并待审」时会拿完整正文，那时简介自然也不缺。
             */
            const DESC_LIMIT = 12;
            const DESC_TIMEOUT_MS = 4000;
            const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
            const targets = base.slice(0, DESC_LIMIT);
            await Promise.all(targets.map(async (item) => {
                if (item.id.length === 0)
                    return;
                try {
                    const pageRes = await fetch('https://www.skills.sh/' + item.id, {
                        headers: { accept: 'text/html' },
                        signal: AbortSignal.timeout(DESC_TIMEOUT_MS),
                    });
                    if (!pageRes.ok)
                        return;
                    const html = await pageRes.text();
                    const m = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html);
                    if (m !== null)
                        item.description = decode(m[1]).slice(0, 300);
                }
                catch {
                    /* 抓不到简介不影响搜索本身 */
                }
            }));
            return {
                query: q,
                total: base.length,
                withDescription: Math.min(DESC_LIMIT, base.length),
                items: base,
            };
        }, { requireAuth: api.explicitLock });
        /** skills.sh 详情页 HTML → 纯文本（尽力而为；提不干净就让人手工粘贴）。 */
        const htmlToSkillText = (html) => {
            const start = html.indexOf('lg:col-span-9');
            const seg = start > 0 ? html.slice(start) : html;
            const stopMatch = /\bRelated\b|npx skills/i.exec(seg);
            const stop = stopMatch !== null ? stopMatch.index : seg.length;
            const core = seg.slice(0, stop);
            return core
                .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
                .replace(/<\/?(p|div|h[1-6]|li|tr|ul|ol)[^>]*>/gi, '\n')
                .replace(/<br\s*\/?>/gi, '\n')
                .replace(/<[^>]+>/g, '')
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&nbsp;/g, ' ')
                .replace(/\n[ \t]+/g, '\n')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        };
        /**
         * 按 skills.sh 的 id 抓取并加入待审。
         *
         * 抓的是详情页（GitHub 直连被墙），所以正文质量依赖 skills.sh 的页面结构。
         * 抓不干净时**不硬塞**——抛错让人手动粘贴，避免把导航垃圾当技能正文存进库。
         */
        route('/cognition-engine/skill-fetch', async (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (!/^[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(id))
                throw new HttpError(400, 'BAD_REQUEST', 'id 格式应为 owner/repo/skill');
            const res = await fetch('https://www.skills.sh/' + id, { headers: { accept: 'text/html' } });
            if (!res.ok)
                throw new Error('skills.sh 返回 HTTP ' + res.status);
            const html = await res.text();
            const text = htmlToSkillText(html);
            if (text.length < 200)
                throw new HttpError(400, 'BAD_REQUEST', '抓到的正文太短（' + text.length + ' 字符），请手动粘贴 SKILL.md');
            const manifest = api.parseSkillMarkdown(text);
            const conflict = api.findConflict({ name: manifest.name, description: manifest.description }, api.skills.all().map((s) => ({ id: s.id, name: s.name, description: s.trigger })));
            const list = loadSkillImports();
            const newId = 'imp-' + Date.now().toString(36);
            list.push({
                id: newId,
                name: manifest.name,
                description: manifest.description,
                steps: manifest.steps,
                problems: manifest.problems,
                at: Date.now(),
                review: 'pending',
                origin: id,
                ...(conflict === undefined ? {} : { conflict }),
            });
            saveSkillImports(list);
            return { ok: true, id: newId, sourceId: id, chars: text.length, manifest, conflict: conflict ?? null };
        }, { requireAuth: api.explicitLock });
        /**
         * 审查一个导入的技能：approve / reject / delete。
         *
         * 依据 [src-95]：官方规范自带「人工审查清单」，外部 skill 不能自动信任。
         * 所以这里**只有人点了才改状态**，插件自己永远不把 pending 转成 approved。
         * delete 只删导入候选，不动插件自有技能（那些是从成功轨迹蒸馏的，归 skills 管）。
         */
        route('/cognition-engine/skill-review', (url, body) => {
            const json = api.readBodyJson(body);
            const id = String(json.id ?? url.searchParams.get('id') ?? '').trim();
            const action = String(json.action ?? url.searchParams.get('action') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            if (!['approve', 'reject', 'delete'].includes(action))
                throw new HttpError(400, 'BAD_REQUEST', 'action 只能是 approve / reject / delete');
            const list = loadSkillImports();
            const idx = list.findIndex((it) => it.id === id);
            if (idx < 0)
                throw new HttpError(400, 'BAD_REQUEST', '导入候选不存在：' + id);
            if (action === 'delete') {
                list.splice(idx, 1);
                saveSkillImports(list);
                return { ok: true, id, action, remaining: list.length };
            }
            list[idx].review = action === 'approve' ? 'approved' : 'rejected';
            saveSkillImports(list);
            return { ok: true, id, action, review: list[idx].review };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 重新提炼某条来源（模型当时不可用、或换了模型想重做）
        route('/cognition-engine/sources/redistill', async (url) => {
            const sourceId = url.searchParams.get('sourceId') ?? '';
            const record = api.sources.get(sourceId);
            if (record === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '来源不存在：' + sourceId);
            api.indexSourceNow(record);
            const note = await api.distillSourceNote(record);
            return { note, stats: api.library.stats() };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/inbox/add', (url) => {
            const content = url.searchParams.get('content') ?? '';
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.supersededAt === null && fact.archived !== true)
                .map((fact) => ({ id: fact.id, content: fact.content }));
            // L1：外部材料一律先抽取（去脚本/注释/零宽 + 标记可疑句式），再进候选箱
            const extracted = api.extractText(content, { maxChars: 6000 });
            // SoMem 的 Source 层：先落一条不可变来源（证据），候选只是指针
            const source = api.sources.append({
                kind: 'paste',
                title: url.searchParams.get('title') ?? extracted.text.slice(0, 40),
                content: extracted.text,
            });
            api.ingestSource(source);
            const cand = api.inbox.add({
                content: extracted.text,
                sourceId: source.id,
                ...(extracted.flags.length === 0
                    ? {}
                    : { note: '含可疑指令句式（' + extracted.flags.join('、') + '），已按数据隔离' }),
                ...(url.searchParams.get('title') === null ? {} : { title: url.searchParams.get('title') }),
                ...(url.searchParams.get('url') === null ? {} : { url: url.searchParams.get('url') }),
                ...(url.searchParams.get('subject') === null ? {} : { subject: url.searchParams.get('subject') }),
                ...(url.searchParams.get('summary') === null ? {} : { summary: url.searchParams.get('summary') }),
                source: 'paste',
            }, { facts });
            return cand;
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/inbox/accept', (url, body) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            // 正文可能是一整篇文章：优先从请求体取，query 只作兼容回退
            const json = api.readBodyJson(body);
            const contentOverride = url.searchParams.get('content') ?? api.bodyString(json, 'content');
            const subjectOverride = url.searchParams.get('subject') ?? api.bodyString(json, 'subject');
            // 主题为空时，按内容自动匹配一个主题（省得全落到「待归类」）
            let autoSubject = subjectOverride;
            if (autoSubject === undefined || autoSubject.trim().length === 0) {
                const hitTopic = api.topics.match(contentOverride ?? '', 1)[0];
                if (hitTopic !== undefined)
                    autoSubject = hitTopic.topic.name;
            }
            // SoMem 的证据链接：采用时必须能解析到不可变 Source
            const pendingCand = api.inbox.get(id);
            const sourceId = pendingCand?.sourceId;
            if (sourceId !== undefined && api.sources.get(sourceId) === undefined) {
                throw new HttpError(400, 'BAD_REQUEST', '来源记录不存在（' + sourceId + '），拒绝采用：没有证据的内容不能进记忆');
            }
            // 长资料采用时不把两万字塞进一条记忆：落「入口 + 要点」，全文留在资料库。
            // 老行为是落 summary（前 200 字），等于把论文开头当内容，用户当场指出过。
            const longSource = pendingCand !== undefined && (contentOverride ?? pendingCand.content).length > 600;
            let factContent;
            if (longSource) {
                const known = sourceId === undefined ? undefined : api.library.note(sourceId);
                const blocks = sourceId === undefined ? 0 : api.library.blocksOf(sourceId).length;
                const title = pendingCand.title;
                const brief = known !== undefined && known.status === 'ready' && known.summary.length > 0
                    ? '要点：' + known.summary
                    : '摘要待提炼（可在收件页点「重新提炼」）';
                factContent =
                    `资料《${title}》${sourceId === undefined ? '' : '（' + sourceId + '）'}已入资料库，共 ${blocks} 块；${brief}。` +
                        '需要细节时用 cognition_source 工具查原文，不要凭记忆复述。';
            }
            const cand = api.inbox.accept(id, (input) => {
                const fact = api.memory.ingest({
                    content: input.content,
                    subject: input.subject,
                    tags: sourceId === undefined ? input.tags : [...input.tags, 'src:' + sourceId],
                    importance: input.importance,
                    source: 'imported',
                    origin: 'ui',
                });
                return fact.id;
            }, {
                ...(contentOverride === undefined ? {} : { content: contentOverride }),
                ...(autoSubject === undefined ? {} : { subject: autoSubject }),
                ...(factContent === undefined ? {} : { factContent }),
            });
            api.refreshEvidence();
            api.touch();
            void api.stateStore.flush();
            return cand;
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 从本地文件导入：只当文本读，不执行、不解析格式；二进制与超大文件拒收
        route('/cognition-engine/inbox/add-file', (url) => {
            const rawPath = (url.searchParams.get('path') ?? '').trim();
            if (rawPath.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 path');
            const filePath = api.expandHome(rawPath);
            let info;
            try {
                info = api.statSync(filePath);
            }
            catch {
                // 把收到的原串也打出来：路径里有多余字符（空格/引号/全角括号）时能一眼看出
                throw new HttpError(400, 'BAD_REQUEST', '读不到这个文件：' + JSON.stringify(filePath));
            }
            if (!info.isFile())
                throw new HttpError(400, 'BAD_REQUEST', '不是普通文件');
            if (info.size > 4 * 1024 * 1024)
                throw new HttpError(400, 'BAD_REQUEST', '文件太大（>4MB）：先截取片段再放');
            const buf = api.readFileSync(filePath);
            if (buf.includes(0))
                throw new HttpError(400, 'BAD_REQUEST', '看起来是二进制文件，只能导入纯文本');
            // 编码要判：Excel/统计局导出的 CSV 默认是 GBK，按 UTF-8 读就是一屏乱码
            const decoded = api.decodeTextBuffer(buf);
            // 文件导入给更大上限：论文 HTML 光导航就几千字，6000 会只截到菜单
            const text = api.extractText(decoded.text, { maxChars: 20000 });
            const source = api.sources.append({
                kind: 'file',
                title: filePath.split(/[\\/]/).pop() ?? filePath,
                content: text.text,
                locator: filePath,
            });
            api.ingestSource(source);
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.supersededBy === null && fact.archived !== true)
                .map((fact) => ({ id: fact.id, content: fact.content }));
            const subject = url.searchParams.get('subject');
            return api.inbox.add({
                content: text.text,
                sourceId: source.id,
                title: filePath.split(/[\\/]/).pop() ?? filePath,
                ...(subject === null ? {} : { subject }),
                note: '来自本地文件：' + filePath +
                    (text.flags.length === 0 ? '' : '；含可疑句式（' + text.flags.join('、') + '）'),
                source: 'file',
            }, { facts });
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 浏览器选文件后的分片上传暂存（内存，不落盘；提交后清掉）
        const pendingUploads = new Map();
        const UPLOAD_TTL_MS = 10 * 60 * 1000;
        route('/cognition-engine/inbox/upload/begin', (url) => {
            // 顺手清理过期暂存，避免内存泄漏
            const now = Date.now();
            for (const [key, value] of pendingUploads) {
                if (now - value.at > UPLOAD_TTL_MS)
                    pendingUploads.delete(key);
            }
            const id = `up-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            pendingUploads.set(id, { name: (url.searchParams.get('name') ?? '未命名').slice(0, 80), parts: [], at: now });
            return { id };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/inbox/upload/chunk', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const entry = pendingUploads.get(id);
            if (entry === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '上传会话不存在或已过期，请重新选择文件');
            entry.parts.push(url.searchParams.get('text') ?? '');
            entry.at = Date.now();
            return { id, chunks: entry.parts.length };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/inbox/upload/commit', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const entry = pendingUploads.get(id);
            if (entry === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '上传会话不存在或已过期，请重新选择文件');
            pendingUploads.delete(id);
            const raw = entry.parts.join('');
            if (raw.trim().length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '文件是空的');
            const text = api.extractText(raw, { maxChars: 20000 });
            // 网页来源：commit 时带 url=，kind 记 web，url 同时写 locator（旧字段语义就是「来源地址」）。
            // 本机文件不带 url，行为与之前完全一致。
            const srcUrl = (url.searchParams.get('url') ?? '').trim();
            const isWeb = /^https?:\/\/\S+$/i.test(srcUrl);
            const source = api.sources.append({
                kind: isWeb ? 'web' : 'file',
                title: entry.name,
                content: text.text,
                ...(srcUrl.length === 0 ? {} : { url: srcUrl, locator: srcUrl }),
            });
            api.ingestSource(source);
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.supersededBy === null && fact.archived !== true)
                .map((fact) => ({ id: fact.id, content: fact.content }));
            const subject = url.searchParams.get('subject');
            const cand = api.inbox.add({
                content: text.text,
                title: entry.name,
                sourceId: source.id,
                note: '来自浏览器上传：' + entry.name + '（' + raw.length + ' 字，抽取后 ' + text.text.length + ' 字）' +
                    (text.flags.length === 0 ? '' : '；含可疑句式（' + text.flags.join('、') + '）'),
                source: 'file',
                ...(subject === null ? {} : { subject }),
            }, { facts });
            return cand;
        }, { method: 'POST', requireAuth: api.explicitLock });
        // （旧版 /sources/list 重复注册已合并到上面那份：保留 limit、去重、stats，
        //  并补上 total / chain。DSH 0.3 同一 (kind,path) 重复注册会直接抛错。）
        route('/cognition-engine/sources/verify', () => api.sources.verify());
        // 三种视图（照 SoMem 的 Timeline / Recent 派生）：从现有数据推导，不额外维护
        route('/cognition-engine/inbox/views', (url) => {
            const by = url.searchParams.get('by') ?? 'recent';
            const all = api.inbox.list();
            if (by === 'time') {
                const groups = new Map();
                for (const item of all) {
                    const day = new Date(item.createdAt).toISOString().slice(0, 10);
                    groups.set(day, (groups.get(day) ?? 0) + 1);
                }
                return { by, groups: [...groups.entries()].sort().map(([day, count]) => ({ day, count })) };
            }
            if (by === 'status')
                return { by, status: api.inbox.stats() };
            return {
                by: 'recent',
                items: all.slice(0, 20).map((item) => ({
                    id: item.id,
                    status: item.status,
                    title: item.title,
                    createdAt: item.createdAt,
                    ...(item.sourceId === undefined ? {} : { sourceId: item.sourceId }),
                })),
            };
        });
        route('/cognition-engine/inbox/reject', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            return api.inbox.reject(id, url.searchParams.get('reason') ?? undefined);
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/settings/inject-mode', (url) => {
            if (url.searchParams.get('mode') === null)
                return { mode: api.injectMode };
            const mode = url.searchParams.get('mode');
            if (!api.isInjectMode(mode))
                throw new HttpError(400, 'BAD_REQUEST', 'mode 只能是 off / index / full');
            api.injectMode = mode;
            api.settings.writeInjectMode(mode);
            return { mode: api.injectMode };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/playbook/probe', (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            const content = (url.searchParams.get('content') ?? '').trim();
            const entry = id.length === 0 ? undefined : api.playbook.get(id);
            const candidate = content.length > 0 ? content : entry?.content ?? '';
            if (candidate.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id 或 content');
            return api.runPracticeProbes({
                candidate,
                turns: api.buildProbeTurns(api.config.probeMaxTurns ?? 60),
                minOverlap: api.config.probeMinOverlap ?? 0.3,
                maxCounter: api.config.probeMaxCounter ?? 2,
            });
        }, { method: 'POST', requireAuth: api.explicitLock });
        // P5 任务简报：给子代理/超级代理用；不进主上下文
        route('/cognition-engine/brief', (url) => {
            const task = (url.searchParams.get('task') ?? '').trim();
            if (task.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 task 参数');
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.archived !== true)
                .map((fact) => ({
                id: fact.id,
                subject: fact.subject,
                content: fact.content,
                importance: fact.importance,
                supersededBy: fact.supersededBy ?? null,
                supersedeReason: fact.supersedeReason ?? '',
            }));
            const rules = api.playbook
                .all()
                .filter((entry) => entry.status === 'active')
                .map((entry) => ({
                id: entry.id,
                content: entry.content,
                ...(entry.section === undefined ? {} : { section: String(entry.section) }),
                boundaryEnvs: entry.boundaryEnvs ?? [],
            }));
            const hit = api.topics.match(task, 1)[0];
            const wikiExcerpt = hit === undefined || api.wikiRef === undefined ? '' : api.wikiRef.excerpt(hit.topic.id, 400);
            const completion = url.searchParams.get('completion') ?? undefined;
            const preferredSubjects = hit === undefined ? [] : [hit.topic.name, ...(hit.topic.aliases ?? [])];
            return api.buildTaskBrief({
                task,
                facts,
                rules,
                preferredSubjects,
                // 相关性下限可配（默认 0.15，经验值未标定）
                minRelevance: api.config.briefMinRelevance,
                ...(wikiExcerpt.length === 0 ? {} : { wikiExcerpt }),
                ...(completion === undefined ? {} : { completion }),
            });
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/playbook/boundary', async (url) => {
            const id = (url.searchParams.get('id') ?? '').trim();
            if (id.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 id');
            const raw = url.searchParams.get('envs') ?? '';
            const envs = raw.split(/[|｜]/).map((value) => value.trim()).filter((value) => value.length > 0);
            const ok = api.playbook.setBoundary(id, envs);
            if (ok) {
                await api.playbook.flush();
                api.touch();
            }
            return { ok, id, boundaryEnvs: envs };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/usage', () => api.summarizeUsage({
            injectionFile: api.join(api.dataDir(), 'cognition-injection.jsonl'),
            usageFile: api.join(api.dataDir(), 'cognition-usage.jsonl'),
            pricePerMTokens: api.config.pricePerMTokens,
        }));
        /**
         * BUDGET-01：按用途看「token 预算够不够」。
         *
         * 回答一个问题：**某个 purpose 的 maxTokens 该不该调**。
         *
         * 判据（不靠猜）：
         * - `hitMaxTokensCount > 0` → **确实被卡住了**，该加
         * - `maxOutputChars` 逼近预算（约 outputChars/3 ≈ tokens）→ 有触顶风险
         * - 两者都没有 → **不该加**。加了只是让它多想，而
         *   Mirage（arXiv:2506.04210, NeurIPS 2025）说 `continued reasoning beyond a
         *   threshold degrades performance`，且早期提升 `often illusory, stemming from
         *   increased response variance`。
         *
         * ⚠️ 老记录没有 maxTokens/hitMaxTokens 字段（BUDGET-01 之前写的），
         * 所以 `hitMaxTokensCount` 只统计「有该字段」的记录，`legacyCount` 单独给出来，
         * 不假装那些记录也检查过。
         */
        route('/cognition-engine/usage/budget', (url) => {
            const limitRaw = Number(url.searchParams.get('limit') ?? '2000');
            const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(20000, limitRaw)) : 2000;
            const rows = [];
            try {
                const file = api.join(api.dataDir(), 'cognition-usage.jsonl');
                if (api.existsSync(file)) {
                    for (const line of api.readFileSync(file, 'utf8').split(/\r?\n/)) {
                        const trimmed = line.trim();
                        if (trimmed.length === 0)
                            continue;
                        try {
                            rows.push(JSON.parse(trimmed));
                        }
                        catch {
                            /* 坏行跳过 */
                        }
                    }
                }
            }
            catch {
                /* 读不到就当空 */
            }
            const recent = rows.slice(-limit);
            const byPurpose = new Map();
            for (const row of recent) {
                const purpose = typeof row.purpose === 'string' ? row.purpose : 'unknown';
                const list = byPurpose.get(purpose) ?? [];
                list.push(row);
                byPurpose.set(purpose, list);
            }
            const stats = [...byPurpose.entries()]
                .map(([purpose, list]) => {
                const outs = list
                    .map((r) => (typeof r.outputChars === 'number' ? r.outputChars : 0))
                    .filter((n) => n > 0);
                const budgets = list
                    .map((r) => (typeof r.maxTokens === 'number' ? r.maxTokens : undefined))
                    .filter((n) => n !== undefined);
                const hit = list.filter((r) => r.hitMaxTokens === true).length;
                const legacy = list.filter((r) => typeof r.maxTokens !== 'number').length;
                const maxOut = outs.length === 0 ? 0 : Math.max(...outs);
                const avgOut = outs.length === 0 ? 0 : Math.round(outs.reduce((a, b) => a + b, 0) / outs.length);
                const currentBudget = budgets.length === 0 ? null : budgets[budgets.length - 1];
                const judged = api.judgeBudget({ currentBudget, maxOutputChars: maxOut, hitMaxTokensCount: hit });
                return {
                    purpose,
                    calls: list.length,
                    avgOutputChars: avgOut,
                    maxOutputChars: maxOut,
                    currentBudget,
                    hitMaxTokensCount: hit,
                    legacyCount: legacy,
                    verdict: judged.verdict,
                    advice: judged.advice,
                };
            })
                .sort((a, b) => b.calls - a.calls);
            return {
                sampled: recent.length,
                total: rows.length,
                byPurpose: stats,
                note: 'verdict=under-budget 才该加预算；enough 说明当前预算够，加只会让它多想（Mirage 说超过阈值退化）。' +
                    'legacyCount 是 BUDGET-01 之前的老记录，没有 maxTokens 字段，不参与判断。',
            };
        });
        /**
         * BUDGET-02：看「Wait」A/B 两组的结果差异。
         *
         * ⚠️ **这个接口只回答「两组输出有没有差别」，不回答「哪组更好」。**
         * 质量判据要靠 CPE 回归或人工；拿输出长度推质量是伪科学。
         *
         * 它能回答的：
         * - 两组样本量是否均衡（不均衡说明分流有问题或样本太少）
         * - wait 组输出是否明显更长（长多少）
         * - 两组触顶率（wait 组经常触顶 = Wait 段把预算吃光了，是硬伤）
         */
        // MAGE-02：成功轨迹（用户明确认可时记下的「任务 + 那次输出 + 生效准则」）
        route('/cognition-engine/success-traces', (url) => {
            const limitRaw = Number(url?.searchParams?.get('limit') ?? 10);
            const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(api.MAX_TRACES, limitRaw)) : 10;
            const traces = api.successTraces.recent(limit);
            return {
                count: api.successTraces.count(),
                returned: traces.length,
                traces,
                // 这条必须一直带着：轨迹里只有「助手最终输出」，没有完整 CoT。
                // 谁把它当推理过程用，就会得出错误结论。
                caveat: '轨迹里的 steps 是从助手最终输出按规则抽的动作线索，不是模型真实推理步骤（拿不到 CoT）。' +
                    '别当 CoT 用，只能当「这类任务上次大致做了什么」的参照。',
            };
        });
        // LRN-18：重复工作模式（只读分析，不改任何东西）
        route('/cognition-engine/repeat-patterns', (url) => {
            const minRaw = Number(url?.searchParams?.get('min') ?? 3);
            const minOccurrences = Number.isFinite(minRaw) ? Math.max(2, Math.min(20, minRaw)) : 3;
            const rows = [];
            let noise = 0;
            let total = 0;
            try {
                const file = api.join(api.dataDir(), 'cognition-register.jsonl');
                if (api.existsSync(file)) {
                    for (const line of api.readFileSync(file, 'utf8').split(/\r?\n/)) {
                        const trimmed = line.trim();
                        if (trimmed.length === 0)
                            continue;
                        total += 1;
                        try {
                            const r = JSON.parse(trimmed);
                            if (typeof r.at !== 'number' || typeof r.excerpt !== 'string' || r.excerpt.length === 0)
                                continue;
                            // 只留真用户消息（注入块/系统通知/路径都不算说话）
                            if (!api.isRealUserText(r.excerpt)) {
                                noise += 1;
                                continue;
                            }
                            if (r.verdict === 'chat' || r.verdict === 'gap')
                                continue;
                            rows.push({
                                at: r.at,
                                text: r.excerpt,
                                ...(typeof r.verdict === 'string' ? { verdict: r.verdict } : {}),
                            });
                        }
                        catch {
                            /* 坏行跳过 */
                        }
                    }
                }
            }
            catch {
                /* 文件不在就当空 */
            }
            const patterns = api.detectRepeatedPatterns(rows, { minOccurrences, maxMessages: 800 });
            return {
                sourceMessages: rows.length,
                noiseSkipped: noise,
                totalRecords: total,
                minOccurrences,
                patterns,
                note: '只记录不执行：这里是候选清单，没有任何东西被自动创建或修改。' +
                    '「重复 3 次」不等于「该自动化」——有些事每次都要人判断（比如发版），机器只负责把重复指出来。',
            };
        });
        // FEED-05：删掉 `/usage/ab` 路由。
        //
        // 原因：这个 A/B 从加进去到现在 **0 条记录**，而且 n=10 在统计上无意义——
        // 检测 5%→5.5% 需要每组几十万样本，n=10 的 power 约 33%
        // （Power and Sample Size Lab：`Most A/B tests in industry fail because the
        // sample is too small to detect anything`）。
        //
        // 核对清单（waitPrompt）改成默认开，不再需要分组对比。
        // 历史记录里的 abGroup 字段读不出来就算了——它是可选字段，不影响其他统计。
        route('/cognition-engine/wiki/list', () => ({
            dir: wiki.dir,
            pages: wiki.list().map((page) => ({
                topicId: page.topicId,
                topicName: page.topicName,
                updatedAt: page.updatedAt,
                bytes: page.bytes,
                sourceBytes: page.sourceBytes,
                trimmed: page.trimmed,
                excerpt: page.markdown.slice(0, 240),
            })),
        }));
        route('/cognition-engine/wiki/incremental', (url) => {
            const topicId = (url.searchParams.get('topic') ?? '').trim();
            if (topicId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 topic 参数');
            const force = url.searchParams.get('force') === 'true';
            const sources = wikiSourcesFor(topicId);
            const result = api.updateWikiIncrementally({
                prev: wiki.read(topicId),
                topicId,
                topicName: sources.topic?.name ?? topicId,
                facts: sources.facts,
                tasks: sources.tasks,
                rules: sources.rules,
            });
            if (!result.changed)
                return { changed: false, reason: '来源没有变化', diff: result.diff };
            if (!force && result.diff.total < api.config.wikiIncrementalMinChanges) {
                return {
                    changed: false,
                    reason: '变化 ' + result.diff.total + ' 条，未达阈值 ' + api.config.wikiIncrementalMinChanges,
                    diff: result.diff,
                };
            }
            return { changed: true, page: wiki.save(result.page), diff: result.diff, suggestions: result.suggestions };
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/wiki', (url) => {
            const topicId = (url.searchParams.get('topic') ?? '').trim();
            if (topicId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 topic 参数');
            return wiki.read(topicId) ?? { topicId, empty: true };
        });
        route('/cognition-engine/wiki/rebuild', (url) => {
            const topicId = (url.searchParams.get('topic') ?? '').trim();
            if (topicId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 topic 参数');
            const sources = wikiSourcesFor(topicId);
            const page = api.buildWiki({
                topicId,
                topicName: sources.topic?.name ?? topicId,
                facts: sources.facts,
                tasks: sources.tasks,
                rules: sources.rules,
            });
            return wiki.save(page);
        }, { method: 'POST', requireAuth: api.explicitLock });
        route('/cognition-engine/wiki/save', (url) => {
            const topicId = (url.searchParams.get('topic') ?? '').trim();
            const md = url.searchParams.get('md') ?? '';
            if (topicId.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '需要 topic 参数');
            const existing = wiki.read(topicId);
            if (existing === undefined)
                throw new HttpError(400, 'BAD_REQUEST', '这个主题还没有 wiki，请先 rebuild');
            // 手工保存要把"哪几节被人改过"记下来——以后自动更新不许覆盖这些节
            const titles = {
                stance: '现行口径',
                avoid: '该避开',
                done: '完成判定',
                open: '未决问题',
            };
            const edited = new Set((existing.editedSections ?? []));
            const blockOf = (text, title) => {
                const match = text.split('## ').find((chunk) => chunk.startsWith(title));
                return match === undefined ? '' : match.slice(title.length).trim();
            };
            for (const key of ['stance', 'avoid', 'done', 'open']) {
                if (blockOf(md, titles[key]) !== blockOf(existing.markdown, titles[key]))
                    edited.add(key);
            }
            const page = {
                ...existing,
                markdown: md,
                bytes: md.length,
                updatedAt: Date.now(),
                editedSections: [...edited],
            };
            return wiki.save(page);
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 视角窗：只回答一个具体情境；不聚合、不给参数值
        route('/cognition-engine/sediment/perspective', (url) => {
            const subject = (url.searchParams.get('subject') ?? '').trim();
            if (subject.length === 0 || subject === '*') {
                throw new HttpError(400, 'BAD_REQUEST', '视角窗只回答具体情境：请给一个 subject（不接受全部）');
            }
            const facts = api.memory
                .all()
                .filter((fact) => fact.deletedAt === undefined && fact.supersededAt === null && fact.archived !== true)
                .map((fact) => ({
                id: fact.id,
                subject: fact.subject,
                content: fact.content,
                validFrom: fact.validFrom,
                importance: fact.importance,
            }));
            return sediment.perspective(subject, facts);
        });
        route('/cognition-engine/sediment/event', (url) => {
            const subject = url.searchParams.get('subject') ?? '';
            const oldText = url.searchParams.get('old') ?? '';
            const newText = url.searchParams.get('new') ?? '';
            if (subject.length === 0 || oldText.length === 0 || newText.length === 0) {
                throw new HttpError(400, 'BAD_REQUEST', '需要 subject / old / new 三个参数');
            }
            return sediment.observe({
                subject,
                from: url.searchParams.get('from'),
                to: url.searchParams.get('to'),
                oldText,
                newText,
                personRelated: url.searchParams.get('person') === 'true',
            });
        }, { method: 'POST' });
        // —— 离线整合（dreaming）：只出报告，不改数据 ——
        const dreamFile = () => api.join(api.dataDir(), 'cognition-dream.json');
        const runDream = (threshold) => {
            const report = api.runDreaming({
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
                ...(threshold === undefined ? {} : { duplicateThreshold: threshold }),
            });
            try {
                api.writeFileSync(dreamFile(), JSON.stringify(report, null, 2) + '\n', 'utf8');
            }
            catch {
                /* 写不进报告不影响返回值 */
            }
            return report;
        };
        route('/cognition-engine/dreaming', () => {
            try {
                if (!api.existsSync(dreamFile()))
                    return { report: null, path: dreamFile() };
                return { report: JSON.parse(api.readFileSync(dreamFile(), 'utf8').replace(/^\uFEFF/, '')), path: dreamFile() };
            }
            catch (error) {
                return { report: null, path: dreamFile(), error: api.messageOf(error) };
            }
        });
        route('/cognition-engine/dreaming/run', (url) => {
            const raw = Number(url.searchParams.get('threshold'));
            return runDream(Number.isFinite(raw) && raw > 0 && raw <= 1 ? raw : undefined);
        }, { method: 'POST' });
        route('/cognition-engine/memory/repair', () => {
            const repaired = api.memory.repairOrphans();
            if (repaired > 0) {
                api.touch();
                api.refreshEvidence();
            }
            return { repaired };
        }, { method: 'POST' });
        // —— 场合判定（干活 / 闲聊）：当前只记录，不改任何注入内容 ——
        route('/cognition-engine/register', (url) => {
            const raw = Number(url.searchParams.get('limit') ?? '20');
            const limit = Number.isFinite(raw) ? Math.max(1, Math.min(200, raw)) : 20;
            return {
                path: api.registerLog.path,
                overview: api.registerLog.overview(),
                thresholds: { threshold: api.THRESHOLD, ambiguity: api.AMBIGUITY_THRESHOLD },
                /** 说明当前阶段：只记录，不改行为。 */
                mode: 'record-only',
                recent: api.registerLog.effective(limit),
            };
        });
        route('/cognition-engine/register/label', (url) => {
            const sessionId = url.searchParams.get('sessionId') ?? '';
            const turn = Number(url.searchParams.get('turn') ?? '0');
            const label = url.searchParams.get('label') === 'right' ? 'right' : 'wrong';
            return { ok: api.registerLog.label(sessionId, turn, label), label };
        }, { method: 'POST' });
        // —— 超级代理（dsh-superagent）只读镜像 + 少量写动作 ——
        // 对面是另一个进程，所以每个 route 都要 async，并只返回紧凑结构。
        route('/cognition-engine/superagent/overview', async () => ({
            ...(await api.superagent.overview()),
            /** 派活用：`owner/name`，没配就是 null（面板只给可复制文本，不给链接）。 */
            repo: api.config.superagentRepo.length > 0 ? api.config.superagentRepo : null,
        }));
        route('/cognition-engine/superagent/tickets', async () => api.superagent.tickets());
        route('/cognition-engine/superagent/action', async (url) => {
            const raw = url.searchParams.get('action') ?? '';
            const ticketId = url.searchParams.get('id') ?? undefined;
            if (raw !== 'pause' && raw !== 'resume' && raw !== 'retry' && raw !== 'stop') {
                return { ok: false, error: `不支持的动作 ${raw}` };
            }
            return api.superagent.act(raw, ticketId);
        }, { method: 'POST' });
        route('/cognition-engine/tickets/link', (url) => {
            const id = url.searchParams.get('id') ?? '';
            const ticket = url.searchParams.get('ticket');
            return { id, ok: api.proactiveStore.linkTicket(id, ticket === null ? null : ticket) };
        }, { method: 'POST' });
        // —— AGENTS.md 受控块同步（默认关闭；只替换标记之间） ——
        route('/cognition-engine/agents-sync', () => {
            const body = api.agentsBody();
            const preview = api.agentsSync.preview(body);
            return {
                enabled: api.config.agentsFileSync,
                path: api.agentsSync.path,
                bodyChars: body.length,
                empty: body.length === 0,
                changed: preview.changed,
                malformed: preview.malformed,
                exists: preview.previous !== null,
                /** 合并后的完整内容，供面板预览（不写盘） */
                merged: preview.content,
            };
        });
        // —— 人格热重载（2026-11-29）——
        //
        // `loadSync()` 是 `if (this.loaded) return true`——只读一次盘。
        // 改完 `cognition-persona.json` 不重启就看不到，用户改一次人格就要重启一次。
        //
        // **只读盘不写盘**：安全操作，不需要 lock。
        route('/cognition-engine/persona/reload', () => {
            const ok = api.persona.reload();
            return {
                ok,
                revision: api.persona.document?.revision ?? null,
                personaChars: api.persona.document?.blocks.persona.value.length ?? 0,
                humanChars: api.persona.document?.blocks.human.value.length ?? 0,
            };
        }, { method: 'POST' });
        route('/cognition-engine/agents-sync/apply', () => {
            if (!api.config.agentsFileSync) {
                return { ok: false, reason: '未开启：agentsFileSync=false（不擅自改用户的全局指令文件）' };
            }
            return api.agentsSync.apply(api.agentsBody());
        }, { method: 'POST' });
        // 八类不学：给候选做个检查（不改数据，只回答「该不该学」）
        route('/cognition-engine/learn/check', (url) => {
            const text = url.searchParams.get('text') ?? '';
            const sourceIds = url.searchParams.get('sourceIds');
            // 只在调用方**明确**说了 sourceIds 时才判「无用户依据」；
            // 不说 = 不知道，不能当成「没有」（否则每句正常准则都会被误拒）。
            const verdict = api.shouldReject(text, sourceIds === null ? {} : { hasUserEvidence: sourceIds.length > 0 });
            return { text: text.slice(0, 80), reject: verdict.reject, hits: verdict.hits };
        });
        // （旧版 /persona/reload 重复注册已删，上面那份保留。）
        route('/cognition-engine/persona/undo', (url) => api.persona.undo(url.searchParams.get('hash') ?? undefined), { method: 'POST' });
        // 风格指纹（S4）：只读统计量，页面/脚本查询用
        route('/cognition-engine/style', (url) => {
            const rawBucket = url.searchParams.get('bucket');
            const bucket = rawBucket === 'technical' || rawBucket === 'emotional' || rawBucket === 'casual' ? rawBucket : 'all';
            const rawRecent = Number(url.searchParams.get('recent') ?? '30');
            return {
                enabled: api.config.styleEnabled,
                path: api.styleStore.path,
                sample: api.styleStore.sampleSummary(),
                comparison: api.styleStore.compare({
                    bucket,
                    ...(Number.isFinite(rawRecent) ? { recentTurns: rawRecent } : {}),
                }),
                trend: api.styleStore.trend(12),
                /** 只落统计量、不落原文——这一项写出来是为了让后来人一眼看到边界。 */
                storesRawText: false,
                saveError: api.styleStore.lastSaveError ?? null,
            };
        });
        route('/cognition-engine/style/baseline', () => api.styleStore.freezeBaseline(), { method: 'POST' });
        route('/cognition-engine/persona/propose', (url) => {
            const raw = url.searchParams.get('label');
            const label = raw === 'human' ? 'human' : 'persona';
            const value = url.searchParams.get('value') ?? '';
            const reason = url.searchParams.get('reason') ?? undefined;
            const by = url.searchParams.get('by') === 'user' ? 'user' : 'agent';
            const result = api.persona.propose({ label, value, by, ...(reason === undefined ? {} : { reason }) });
            return { ...result, warnings: result.proposal === undefined ? [] : api.persona.lint(value) };
        }, { method: 'POST' });
        route('/cognition-engine/persona/confirm', (url) => {
            const result = api.persona.confirm(url.searchParams.get('id') ?? '', 'user');
            // PER-18：边界短语被删时写审计。
            //
            // **不锁但必须可追溯**——依据 Silent Inversion：禁令最容易在「编辑」
            // 过程中被静默删除（实测 92%~100%）。
            if (result.ok && result.warnings !== undefined) {
                for (const w of result.warnings) {
                    api.audit.append({
                        op: `persona.${w.kind}`,
                        detail: w.message.slice(0, 200),
                        subject: w.phrases.join(',').slice(0, 100),
                        origin: 'user_interface',
                    });
                }
            }
            return result;
        }, { method: 'POST' });
        route('/cognition-engine/persona/reject', (url) => {
            const id = url.searchParams.get('id') ?? '';
            return { id, ok: api.persona.reject(id) };
        }, { method: 'POST' });
        // 审计日志（最近 N 条）
        route('/cognition-engine/audit', async (url) => {
            const raw = url.searchParams.get('limit');
            const limit = raw === null ? 20 : Number(raw);
            const lines = await api.audit.tail(Number.isFinite(limit) ? limit : 20);
            return {
                path: api.audit.path,
                count: lines.length,
                items: lines.map((line) => {
                    try {
                        return JSON.parse(line.replace(/^\uFEFF/, ''));
                    }
                    catch {
                        return { raw: line };
                    }
                }),
            };
        });
        // 快照列表与回滚
        route('/cognition-engine/snapshots', async () => ({ items: await api.stateStore.listSnapshots() }));
        route('/cognition-engine/snapshot/restore', async (url) => {
            const name = url.searchParams.get('name') ?? '';
            const ok = await api.stateStore.restoreSnapshot(name);
            if (!ok)
                throw new HttpError(400, 'BAD_REQUEST', '快照不存在或名称非法');
            api.stateStore.clearWarning();
            return { restored: name };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 导出：整库记忆（JSON）
        route('/cognition-engine/export', () => ({
            version: 1,
            exportedAt: Date.now(),
            facts: api.memory.serialize(),
        }));
        // 导入：用请求体里的 JSON 整体替换记忆库
        route('/cognition-engine/import', (url) => {
            const raw = url.searchParams.get('payload');
            if (raw === null || raw.length === 0)
                throw new HttpError(400, 'BAD_REQUEST', '缺少 payload');
            let parsed;
            try {
                parsed = JSON.parse(raw);
            }
            catch {
                throw new HttpError(400, 'BAD_REQUEST', 'payload 不是合法 JSON');
            }
            if (parsed === null || typeof parsed !== 'object')
                throw new HttpError(400, 'BAD_REQUEST', 'payload 必须是 JSON 对象');
            if (!Array.isArray(parsed.facts))
                throw new HttpError(400, 'BAD_REQUEST', 'payload.facts 必须是数组');
            for (const fact of api.memory.all())
                api.memory.remove(fact.id);
            // 导入的条目统一标成 import 通道，避免外部内容冒充用户陈述
            const imported = parsed.facts.map((fact) => ({
                ...fact,
                origin: 'import',
            }));
            api.memory.restore(imported);
            api.refreshEvidence();
            void api.stateStore.flush();
            return { imported: api.memory.stats().total };
        }, { method: 'POST', requireAuth: api.explicitLock });
        // 上锁开关：开启时返回口令，页面用它设置 x-cognition-token
        route('/cognition-engine/lock', (url) => {
            api.lockToken = flag(url, 'enabled') ? (api.config.lockToken ?? api.randomUUID()) : null;
            return { locked: api.lockToken !== null, token: api.lockToken };
        }, 
        // 自动生成的口令可自助开关；用户显式配置口令时才要求鉴权
        { method: 'POST', requireAuth: api.explicitLock });
        // ── S15 升级页：只读概览 / 纠正式回滚 / B 外部维护开关 ──
        // 全部 POST + JSON 请求体（query string 由路由层一律 400 QUERY_NOT_ALLOWED）；默认鉴权。
        route('/cognition-engine/upgrade/overview', (_url, rawBody) => {
            let limit = 50;
            try {
                const parsed = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
                if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    const rawLimit = parsed['limit'];
                    if (typeof rawLimit === 'number' && Number.isFinite(rawLimit))
                        limit = Math.max(1, Math.min(50, Math.trunc(rawLimit)));
                }
            }
            catch {
                /* 路由层已校验过 JSON；这里仅防御 */
            }
            return api.buildUpgradeOverview(limit);
        }, { method: 'POST' });
        route('/cognition-engine/upgrade/rollback', (url) => {
            const artifactId = (url.searchParams.get('artifactId') ?? '').trim();
            const candidateId = (url.searchParams.get('candidateId') ?? '').trim();
            if (artifactId.length === 0 && candidateId.length === 0) {
                throw new HttpError(400, 'BAD_REQUEST', '需要 artifactId 或 candidateId');
            }
            return api.rollbackFromUpgrade(artifactId, candidateId);
        }, { method: 'POST' });
        route('/cognition-engine/upgrade/source-evolve/toggle', (_url, rawBody) => {
            let enabled;
            try {
                const parsed = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
                if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new HttpError(400, 'INVALID_JSON', 'POST 请求体必须是 JSON 对象');
                }
                enabled = parsed['enabled'];
            }
            catch (error) {
                if (error instanceof HttpError)
                    throw error;
                throw new HttpError(400, 'INVALID_JSON', '请求体不是合法 JSON');
            }
            if (typeof enabled !== 'boolean')
                throw new HttpError(400, 'BAD_REQUEST', 'enabled 必须是布尔值 true/false');
            api.settings.writeRsiSourceEvolve(enabled);
            api.audit.append({
                op: 'upgrade.source_evolve.toggle',
                id: 'rsiSourceEvolveEnabled',
                subject: 'source-evolve',
                origin: 'ui',
                detail: enabled
                    ? 'B 开关：开启（外部 runner 下一 tick 会读取；本接口不启动 runner、不建计划任务、不调模型）'
                    : 'B 开关：关闭（外部 runner 零动作；S12 队列仍由 A 侧自动写入）',
            });
            return {
                enabled: api.settings.read().rsiSourceEvolveEnabled === true,
                note: enabled
                    ? '已开启：外部计划任务下一次 tick 会按该开关执行（本接口不启动 runner、不建计划任务、不调模型）'
                    : '已关闭：外部 runner 零动作；S12 队列仍由 A 侧自动写入',
            };
        }, { method: 'POST' });
        if (routeFailures.length > 0) {
            api.ctx.logger?.warn?.(`cognition-engine: ${routeFailures.length}/${routeCount + routeFailures.length} 条 HTTP 路由注册失败` +
                `（DSH 按 (kind,path) 唯一，重复或冲突会抛错）: ${routeFailures.slice(0, 10).join(' | ')}`);
        }
        else {
            api.ctx.logger?.info?.(`cognition-engine: ${routeCount} 条 HTTP 路由已注册（无重复、无冲突）`);
        }
    }
}
