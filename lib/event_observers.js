// 由 src/index.ts 的 apply() 拆出（顶层语句，起始行 1555 → installEventObservers）。行为不变：
// 模块加载后由 index.ts 在原位置立即调用；外层绑定都走 api。
export function installEventObservers(api) {
    if (typeof api.onEvent !== 'function') {
        api.ctx.logger?.warn?.('cognition-engine: 宿主没有事件订阅能力，观察/归档监听未挂载');
    }
    else {
        // 桌宠观察只看「启用 + broadcast + source=session」；它自己的 session/event 过滤保留。
        // tools/result 的 autoArchive / episodesEnabled 监听在下面，**不再**套进这个 if。
        if (api.petLink.enabled && api.petLink.broadcastEnabled && api.petLink.source === 'session') {
            const watchHandler = (session, event) => {
                try {
                    // 子代理会话不算：它们的轮次是父代理派下来的活，不是人在干
                    const header = session
                        ?.header;
                    if (header?.origin === 'subagent')
                        return;
                    if (typeof header?.delegationDepth === 'number' && header.delegationDepth > 0)
                        return;
                    const type = event?.type;
                    const data = event?.data;
                    const at = Date.now();
                    if (type === 'turn/start') {
                        api.sessionWatcher.record({ at, kind: 'turn-start' });
                    }
                    else if (type === 'tool/call') {
                        api.sessionWatcher.record({
                            at,
                            kind: 'tool-call',
                            detail: typeof data?.name === 'string' ? data.name : undefined,
                        });
                    }
                    else if (type === 'turn/end') {
                        const reason = typeof data?.reason === 'string' ? data.reason : '';
                        api.sessionWatcher.record({
                            at,
                            kind: 'turn-end',
                            detail: reason,
                            // 结束原因不是 ok/normal 就算异常：abort、error、timeout 都值得提一句
                            failed: reason.length > 0 && !/^(ok|normal|done|complete)/i.test(reason),
                        });
                    }
                    else if (type === 'user/message') {
                        const text = typeof data?.text === 'string' ? data.text : '';
                        // 运行时注入的块不是人说的话，别当「用户说」
                        if (text.trim().length > 0 && !api.isRuntimeContext(text)) {
                            api.sessionWatcher.record({ at, kind: 'user-message', detail: text });
                        }
                    }
                }
                catch {
                    // 监听器抛错会打到会话上：就地吞掉
                }
            };
            const disposeWatch = api.onEvent('session/event', watchHandler);
            if (typeof disposeWatch === 'function')
                api.disposers.push(disposeWatch);
            api.ctx.logger?.info?.('cognition-engine: 会话观察已挂载（session/event）');
        }
        // E2：订阅工具结果事件。Host 有 `tools/result`（Observe the frozen, lossless-JSON final outcome）。
        // 只在 episodesEnabled 时挂，避免默认开销。花在这上面的成本极低（只记内存，不调模型）。
        if ((api.config.episodesEnabledMode ?? (api.config.episodesEnabled ? 'on' : 'off')) !== 'off') {
            const disposeEpisodes = api.onEvent('tools/result', ((exec, result) => {
                try {
                    const e = exec;
                    const sid = typeof e?.agent?.id === 'string' ? e.agent.id : '';
                    if (sid.length === 0)
                        return;
                    const name = typeof e?.name === 'string' ? e.name : '';
                    if (name.length === 0)
                        return;
                    const r = result;
                    const isErr = r?.isError === true;
                    const args = e?.arguments ?? {};
                    const pathHint = typeof args['path'] === 'string' ? args['path'] : typeof args['file_path'] === 'string' ? args['file_path'] : undefined;
                    api.toolSignals.record(api.signalFromToolResult(sid, name, isErr, r?.value, Date.now(), pathHint));
                }
                catch {
                    /* 记工具信号失败绝不能影响工具本身 */
                }
            }));
            if (typeof disposeEpisodes === 'function')
                api.disposers.push(disposeEpisodes);
        }
        // ── 自动落库：web_fetch 的原文直接进来源账本 ─────────────────────
        //
        // 用户 2026-12-06 要求：这是插件功能，不是「人喊一次落一次」。
        // 实测教训：之前一轮搜了 10 份资料、读了、没落库，全靠对话上下文，换会话就没了。
        //
        // 只挂 web_fetch 的理由：web_search 返回的是摘要片段（不是原文），
        // 存进去会毁掉资料库「每条结论可回原文核对」的承诺。
        //
        // 门槛（防垃圾）：
        //   - 只收 http(s)，且不收本机地址
        //   - 正文 ≥ 400 字（低于这个多半是导航页/空壳/错误页）
        //   - contentHash 去重：同一篇反复抓只落一次
        if (api.config.autoArchive) {
            // 诊断：把每次 web 抓取相关的工具结果都记一行，便于定位「事件没来 / 名字不对 / 字段不对」。
            // 只写一行 JSON，成本可忽略；确认链路通了之后可以删掉或降级为 debug。
            const diagFile = api.join(api.dataDir(), 'cognition-autoarchive.log');
            /**
             * 诊断写盘（用户 2026-12-06 选择保留：结构一变能立刻发现）。
             *
             * 防膨胀：文件超过 2MB 时只保留最近 500 行再继续追加。
             * 不清理的话，每次 web 抓取都写一行，长期会变成几百 MB 的垃圾。
             */
            const DIAG_MAX_BYTES = 2 * 1024 * 1024;
            const DIAG_KEEP_LINES = 500;
            const diag = (obj) => {
                try {
                    api.mkdirSync(api.dirname(diagFile), { recursive: true });
                    if (api.existsSync(diagFile) && api.statSync(diagFile).size > DIAG_MAX_BYTES) {
                        const kept = api.readFileSync(diagFile, 'utf8')
                            .split('\n')
                            .filter((line) => line.trim().length > 0)
                            .slice(-DIAG_KEEP_LINES);
                        api.writeFileSync(diagFile, kept.join('\n') + '\n', 'utf8');
                    }
                    api.appendFileSync(diagFile, JSON.stringify({ at: Date.now(), ...obj }) + '\n', 'utf8');
                }
                catch {
                    /* 诊断失败不影响功能 */
                }
            };
            diag({ op: 'hook-mounted', autoArchive: true });
            const AUTO_MIN_CHARS = 400;
            /**
             * 从工具结果里取正文。
             *
             * 实测教训（0.16.39）：web_fetch 的 result.value 是**对象**，既不是裸字符串，
             * 也不是 {text} / {content:[{text}]} 这两种常见形状 —— 之前按那两种猜，chars 恒为 0。
             *
             * 所以改成结构无关的做法：递归遍历到 4 层，取**最长的那个字符串**。
             * 正文一定是结果里最长的字符串（其余是 url/标题/状态这类短字段），
             * 这比继续猜字段名可靠。
             */
            const textOfToolResult = (value) => {
                if (typeof value === 'string')
                    return value;
                if (value === null || typeof value !== 'object')
                    return '';
                let best = '';
                const walk = (node, depth) => {
                    if (depth > 4)
                        return;
                    if (typeof node === 'string') {
                        if (node.length > best.length)
                            best = node;
                        return;
                    }
                    if (Array.isArray(node)) {
                        for (const item of node)
                            walk(item, depth + 1);
                        return;
                    }
                    if (node !== null && typeof node === 'object') {
                        for (const item of Object.values(node))
                            walk(item, depth + 1);
                    }
                };
                walk(value, 0);
                return best;
            };
            const disposeAutoArchive = api.onEvent('tools/result', ((exec, result) => {
                try {
                    const e = exec;
                    const name = typeof e?.name === 'string' ? e.name : '';
                    // 允许带命名空间前缀的写法（如 mcp__x__web_fetch）
                    if (!(name === 'web_fetch' || name.endsWith('__web_fetch'))) {
                        // 诊断：把含 fetch 的真实工具名记下来（可能是别的命名），便于修正判断
                        if (name.toLowerCase().includes('fetch') || name.toLowerCase().includes('browse')) {
                            diag({ op: 'unmatched-tool', tool: name });
                        }
                        return;
                    }
                    const r = result;
                    if (r?.isError === true)
                        return;
                    const rawUrl = e?.arguments?.['url'];
                    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
                    if (!/^https?:\/\/\S+$/i.test(url))
                        return;
                    if (/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(url))
                        return;
                    const text = textOfToolResult(r?.value);
                    const valueKind = r?.value === null ? 'null' : Array.isArray(r?.value) ? 'array' : typeof r?.value;
                    const valueKeys = r?.value !== null && typeof r?.value === 'object' ? Object.keys(r.value).slice(0, 12) : [];
                    diag({ op: 'matched', url: url.slice(0, 120), chars: text.trim().length, valueKind, valueKeys });
                    if (text.trim().length < AUTO_MIN_CHARS) {
                        diag({ op: 'skip-short', chars: text.trim().length, valueKind });
                        return;
                    }
                    // 去重：同内容只落一次
                    const incomingHash = api.createHash('sha256').update(text).digest('hex');
                    if (api.sources.list(5000).some((rec) => rec.contentHash === incomingHash))
                        return;
                    const record = api.sources.append({
                        kind: 'web',
                        title: url.replace(/^https?:\/\//, '').slice(0, 80),
                        content: text,
                        url,
                        locator: url,
                    });
                    diag({ op: 'archived', id: record.id, chars: record.content.length });
                    api.indexSourceNow(record);
                    // 提炼是模型调用，异步跑，失败不影响抓取本身
                    void api.distillSourceNote(record).catch(() => undefined);
                }
                catch {
                    /* 自动落库失败绝不能影响工具结果本身 */
                }
            }));
            if (typeof disposeAutoArchive === 'function')
                api.disposers.push(disposeAutoArchive);
        }
        // ── CMP-02 战略监察（COMPASS 的 Meta-Thinker 规则版）──────────────
        //
        // 读 tools/result：记「工具名 + 参数指纹 + 是否报错」；user/message 时该会话清零。
        // 判 loop / 连续失败 的纯函数在 src/strategic_monitor.ts；这里只做接线。
        try {
            const disposeStrategic = api.onEvent('tools/result', ((exec, result) => {
                try {
                    const e = exec;
                    const sid = typeof e?.agent?.id === 'string' ? e.agent.id : '';
                    const name = typeof e?.name === 'string' ? e.name : '';
                    if (sid.length === 0 || name.length === 0)
                        return;
                    const isError = result?.isError === true;
                    api.recordStrategic(sid, name, e?.arguments, isError);
                }
                catch {
                    /* 战略监察失败不影响工具结果 */
                }
            }));
            if (typeof disposeStrategic === 'function')
                api.disposers.push(disposeStrategic);
            const disposeStrategicReset = api.onEvent('session/event', ((session, event) => {
                try {
                    const type = event?.type;
                    if (type !== 'user/message')
                        return;
                    const sid = session?.id;
                    if (typeof sid === 'string' && sid.length > 0)
                        api.resetStrategic(sid);
                }
                catch {
                    /* ignore */
                }
            }));
            if (typeof disposeStrategicReset === 'function')
                api.disposers.push(disposeStrategicReset);
        }
        catch {
            /* 没有 onEvent 能力时已在上面的分支处理过 */
        }
    }
}
