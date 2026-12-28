// 由 src/index.ts 的 apply() 拆出（installTurnTracking → installTurnTrackingImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function installTurnTrackingImpl(api) {
    {
        if (api.config.autoFeedback !== true)
            return;
        const on = api.ctx.on;
        if (typeof on !== 'function') {
            api.ctx.logger?.warn?.('cognition-engine: 宿主没有事件订阅能力，自动反馈闭环未挂载');
            return;
        }
        const noteSubagent = (info) => {
            const id = info?.id;
            if (typeof id !== 'string' || id.length === 0)
                return;
            if (api.subagentSessions.size >= 500)
                api.subagentSessions.clear();
            api.subagentSessions.add(id);
        };
        const handler = (session, event) => {
            // 监听器抛错会打到会话上：所有异常就地吞掉。
            try {
                const sessionId = session?.id;
                if (typeof sessionId !== 'string' || sessionId.length === 0)
                    return;
                api.turnTrackingSeen = true;
                const header = session
                    ?.header;
                // 子代理会话不参与打分：它们的「用户消息」是父代理的任务说明，不是人的反馈。
                // 两道判据都用上——origin 是显式标记，delegationDepth 是所有子会话都有的数值。
                if (header?.origin === 'subagent' || api.subagentSessions.has(sessionId))
                    return;
                if (typeof header?.delegationDepth === 'number' && header.delegationDepth > 0)
                    return;
                const type = event?.type;
                const data = event?.data;
                // 注入段拿不到会话参数，只能记住最近活跃的那个会话（单用户桌面场景够用）。
                api.lastSessionId = sessionId;
                if (type === 'turn/start') {
                    // MAGE-01：更新注入轮次（用于新近度加成）
                    api.currentTurnForInject = Number(data?.turn) || api.currentTurnForInject;
                    const turn = Number(data?.turn);
                    if (Number.isFinite(turn))
                        api.turnTracker.beginTurn(sessionId, turn);
                    if (Number.isFinite(turn))
                        api.registerTurns.set(sessionId, turn);
                    api.lastTurnAtMs = Date.now();
                    api.assistantBuffers.delete(sessionId);
                }
                else if (type === 'user/message') {
                    const text = api.extractUserText(data);
                    api.turnTracker.appendUserText(sessionId, text);
                    // ── MOD-11：隐式正信号（implicitOk）──────────────────────────
                    //
                    // 语义必须抠准：它证明的是「上一轮注入**没造成伤害**」，不是「帮上了忙」。
                    // 用户不说话时我们看不到任何东西，所以只能拿「他说了话、且不是纠正」当弱正证据。
                    //
                    // 为什么在这里判：此时 `injectionLog.latest(sessionId)` 拿到的是**上一轮**的注入
                    // （当前轮的注入发生在之后的 assemble 阶段），时序正好。
                    //
                    // 为什么只记弱正、不记弱负：论文的 dismissal（用户忽略）我们**判不出来**——
                    // 「换话题」和「不感兴趣」在文本上分不开。判不准的就不做，免得污染证据。
                    /**
                     * 证据门槛（2026-12-06 用户选 A）。
                     *
                     * 原来只看「这句话 ≥4 字」，但用户的习惯就是短句
                     * （「B」「A+B」「重启了」「正常吗」全部 <4 字）——
                     * 结果一个说话简洁的人永远攒不起经验证据。
                     *
                     * 现在加一条：**上一轮有 ≥2 次工具调用**也算证据。
                     * 理由：工具调用是硬行为，比语气可靠；短句 + 一串工具动作，
                     * 说明上一轮的活确实推进了，不是随口敷衍。
                     */
                    /**
                     * 证据门槛（2026-12-06 第二次放宽）。
                     *
                     * 上一版是「>=4 字 或 上一轮 >=2 次工具调用」，实测仍不触发：
                     * lastTurnToolSeq 是**内存变量**，重启就清空；而用户说「重启了」只有 3 个字，
                     * 两道条件同时不满足 → applyFeedback 一次都没被调用（诊断打点证实）。
                     *
                     * 现在改成：只要是你说的、非运行时注入块，就算证据。
                     * 噪音不会进技能库——轨迹要先攒够 3 条同类、过 30 分钟冷却、再经脱敏才可能固化。
                     */
                    const enoughEvidence = text.trim().length > 0;
                    if (!api.isRuntimeContext(text) && enoughEvidence && api.config.autoFeedback) {
                        try {
                            if (!api.detectCorrection(text).corrected) {
                                const prev = api.injectionLog.latest(sessionId);
                                if (prev !== undefined && (prev.verdict === undefined || prev.verdict === 'pending')) {
                                    const verdict = api.injectionLog.markVerdict(sessionId, prev.turn, 'implicitOk');
                                    if (verdict.ruleIds.length > 0) {
                                        api.applyFeedback('implicitOk', verdict.ruleIds, text, sessionId);
                                        // S3：隐式接受分级也自动进画像（权重低但自动累积，不是永久 off）
                                        api.rsiObserveProfile?.('implicitOk', verdict.ruleIds, sessionId);
                                    }
                                }
                            }
                        }
                        catch {
                            /* 隐式判定失败绝不影响主流程 */
                        }
                    }
                    // ── CTX-06：段落追踪与摘要（带 links + 四字段）──────────────
                    //
                    // 为什么在这里做：压缩一旦发生，前面定过的事就没了，而且用户跟我
                    // 都不知道丢了什么（TierMem 的 write-before-query barrier /
                    // unverifiable omissions，纯摘要方案 UOR 14.7–23.3%）。
                    // 所以要在**段落结束时就摘要**，不是压缩后补。
                    //
                    // 段落边界（E3，我的工程判断）：话题切换 或 累计 20 轮，取先到者。
                    if (!api.isRuntimeContext(text) && text.trim().length > 0) {
                        try {
                            api.trackSegment(sessionId, text);
                        }
                        catch {
                            /* 段落追踪失败绝不影响主流程 */
                        }
                    }
                    if (!api.isRuntimeContext(text) && text.trim().length > 0) {
                        api.lastUserText = text;
                        // 立即持久化：放在这里而不是 turn/end —— turn/end 的嵌套 try 里实测没写成，
                        // 而这里已经有 usertext.assign 打点证明每轮必执行。
                        //
                        // **读-改-写**：turn/end 会把 tools 写进同一个文件，如果这里直接整体覆盖，
                        // tools 就丢了（实测 00:16:28 那条轨迹 steps=0 条就是这么来的）。
                        try {
                            let prevObj = {};
                            try {
                                if (api.existsSync(api.lastUserFile)) {
                                    const parsedPrev = JSON.parse(api.readFileSync(api.lastUserFile, 'utf8').replace(/^\uFEFF/, ''));
                                    if (parsedPrev !== null && typeof parsedPrev === 'object')
                                        prevObj = parsedPrev;
                                }
                            }
                            catch {
                                /* 旧文件坏了就重写 */
                            }
                            api.writeFileSync(api.lastUserFile, JSON.stringify({ ...prevObj, lastUserText: api.lastUserText, at: Date.now() }), 'utf8');
                        }
                        catch {
                            /* 写不进去不影响会话 */
                        }
                        // 自动扳机：这句话像纠正、且开关开着，就跑一次链（内部有 10 分钟冷却）
                        if (api.detectCorrection(text).corrected) {
                            const auto = api.autoToggles();
                            if (auto.autoLearn || auto.autoRevise) {
                                void api.correctionChainRef?.(text).catch((error) => {
                                    api.ctx.logger?.warn?.(`cognition-engine: 纠正链失败 ${api.messageOf(error)}`);
                                });
                            }
                        }
                    }
                    // 用户明确纠正 → 之前那些"模型自作假设"已被否掉，清空台账。
                    // 依据 arXiv:2505.06120：模型走错方向后不会自己回头，得靠外部信号打断。
                    if (!api.isRuntimeContext(text) && api.classifyFeedback(text) === 'correction') {
                        const cleared = api.assumptionLedger.clear(sessionId);
                        if (cleared > 0) {
                            api.ctx.logger?.info?.(`cognition-engine: 用户纠正，清掉 ${cleared} 条未确认假设`);
                        }
                    }
                    // 场合判定：只记一行，不改注入。运行时注入的上下文块和空白不记。
                    if (text.trim().length > 0 && !api.isRuntimeContext(text)) {
                        try {
                            api.registerLog.record({
                                sessionId,
                                turn: api.registerTurns.get(sessionId) ?? 0,
                                text,
                                decision: api.judgeRegister(text),
                            });
                        }
                        catch {
                            /* 记录失败绝不影响会话 */
                        }
                    }
                }
                else if (type === 'assistant/message') {
                    const message = data?.message;
                    const turn = Number(data?.turn);
                    const text = api.extractUserText(message); // 同样的取文本逻辑：只拼 text 块
                    // ── 自查（2026-11-29）：累积本轮 assistant 文本 ──────────────
                    //
                    // 从 `agent/assistant-stream` 换过来——那个事件实测一次都没触发
                    // （契约写的是 `Process-local assistant-stream publication`，
                    //  只在流式渲染启用时才发）。`session/event` 是 post-commit append feed，
                    // 每条已提交的日志都发，可靠。
                    if (text.length > 0) {
                        api.selfCheckTexts.set(sessionId, (api.selfCheckTexts.get(sessionId) ?? '') + text);
                    }
                    // CTX-14：把这一 step 的 token 用量累加到本轮（一个 turn 有多个 step）。
                    const usage = data?.usage;
                    if (usage !== undefined) {
                        const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
                        const prev = api.cacheBuffers.get(sessionId);
                        const fresh = Number.isFinite(turn) ? turn : 0;
                        const base = prev !== undefined && prev.turn === fresh
                            ? prev
                            : { turn: fresh, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
                        api.cacheBuffers.set(sessionId, {
                            turn: base.turn,
                            input: base.input + n(usage.inputTokens),
                            output: base.output + n(usage.outputTokens),
                            cacheRead: base.cacheRead + n(usage.cacheReadTokens),
                            cacheWrite: base.cacheWrite + n(usage.cacheWriteTokens),
                        });
                    }
                    // 假设台账：不受 styleEnabled 影响，永远记（这是防漂移的一环）。
                    // LRN-08：独立记一份「我最后说了什么」，不受 styleEnabled 影响。
                    // 依据 LiveAsset（arXiv:2611.11560）：读懂一次纠正必须把它对照
                    // 「agent 先前的输出」和「修订后的输出」一起看——我们原来只存了用户那句话。
                    if (text.trim().length > 0) {
                        if (api.lastAssistantTexts.size >= api.LAST_ASSISTANT_MAX && !api.lastAssistantTexts.has(sessionId)) {
                            const oldestAssistant = api.lastAssistantTexts.keys().next().value;
                            if (typeof oldestAssistant === 'string')
                                api.lastAssistantTexts.delete(oldestAssistant);
                        }
                        api.lastAssistantTexts.set(sessionId, {
                            turn: Number.isFinite(turn) ? turn : 0,
                            text: text.slice(0, 4000),
                            at: Date.now(),
                        });
                    }
                    if (text.length > 0)
                        api.assumptionLedger.observe(sessionId, text);
                    if (api.config.styleEnabled) {
                        if (text.length > 0) {
                            const current = api.assistantBuffers.get(sessionId);
                            const base = current !== undefined && current.turn === turn ? current.text : '';
                            const merged = base.length >= api.MAX_STYLE_CHARS ? base : (base + '\n' + text).slice(0, api.MAX_STYLE_CHARS);
                            api.assistantBuffers.set(sessionId, { turn: Number.isFinite(turn) ? turn : 0, text: merged });
                        }
                    }
                }
                else if (type === 'tool/call') {
                    // 累积本轮工具序列（给 success_trace 的 steps 用）
                    try {
                        const sid = typeof sessionId === 'string' ? sessionId : '';
                        const rawName = data?.name;
                        const toolName = typeof rawName === 'string' ? rawName : '';
                        if (sid.length > 0 && toolName.length > 0) {
                            const arr = api.turnToolSeq.get(sid) ?? [];
                            if (arr.length < 24)
                                arr.push(toolName);
                            api.turnToolSeq.set(sid, arr);
                        }
                    }
                    catch {
                        /* 记工具序列失败不影响会话 */
                    }
                    // ── 自查（2026-11-29）：记录本轮工具调用 ──────────────────────
                    //
                    // 用来判断「说了完成但没跑验证」「不可逆动作没先问」。
                    // 名字和参数都要看：真实场景里 `npm publish` 是走 `pwsh` 调的，
                    // 只看工具名是 `pwsh`，抓不到 publish。
                    let calls = api.selfCheckCalls.get(sessionId);
                    if (calls === undefined) {
                        calls = new Map();
                        api.selfCheckCalls.set(sessionId, calls);
                    }
                    const callId = data?.callId;
                    const callName = data?.name;
                    const callArgs = data?.arguments;
                    if (typeof callId === 'string' && callId.length > 0) {
                        calls.set(callId, {
                            name: typeof callName === 'string' ? callName : '',
                            args: typeof callArgs === 'string' ? callArgs : '',
                        });
                    }
                }
                else if (type === 'turn/end') {
                    // CTX-14：把本轮 token 用量落盘，并记下该轮注入了多少条准则——
                    // 有了「注入了几条」和「cacheRead/cacheWrite」，才能把「注入毁了多少缓存」
                    // 从直觉变成数（CLM 的 prefix-reuse FLOPs / prefixcash 的 hit rate）。
                    const cache = api.cacheBuffers.get(sessionId);
                    api.cacheBuffers.delete(sessionId);
                    /**
                     * **记录本轮注入快照**（2026-12-06，从 turn/start 挪到这里）。
                     *
                     * 为什么要挪：放在 turn/start 记的是**当前轮**，而下一轮 user/message 时
                     * ``injectionLog.latest()`` 取到的最新一条正是它 —— 等于「拿自己判自己」，
                     * 判完就变成 scored，真正的上一轮再也判不到。
                     * 放在 turn/end，记的是已结束的这一轮，下一轮取 latest 才是真正意义上的「上一轮」。
                     *
                     * 同时保存本轮用户文本：applyFeedback 里 lastUserText 的赋值在同一分支之后，
                     * 直接用它永远拿到「上上轮」的话，重启后还是空串（诊断打点证实 task= 空）。
                     */
                    try {
                        if (typeof sessionId === 'string' && sessionId.length > 0) {
                            const turnFromEvent = Number(data?.turn);
                            const endedTurn = Number.isFinite(turnFromEvent) && turnFromEvent > 0 ? turnFromEvent : cache?.turn;
                            // 只记 pre-step 提交过的**真实注入快照**——不再在 turn/end 重算一次渲染：
                            // 那一来是轮询式副作用的老病根，二来重算的结果未必等于本轮发给模型的文本。
                            const recordedInjection = api.lastInjectedByAgent.get(sessionId);
                            if (typeof endedTurn === 'number' &&
                                Number.isFinite(endedTurn) &&
                                recordedInjection !== undefined &&
                                recordedInjection.turn === endedTurn) {
                                // S6A：commit 成功后已从冻结快照派生写入；turn/end 只做幂等补齐（不再重复追加）
                                api.injectionLog.recordFromCommit(sessionId, endedTurn, recordedInjection.ruleIds, recordedInjection.chars);
                            }
                            if (api.lastUserText.trim().length > 0) {
                                api.lastTurnUserText.set(sessionId, api.lastUserText);
                                // 持久化，供下次启动恢复（否则重启后第一句话拿不到 task）
                                try {
                                    api.writeFileSync(api.lastUserFile, JSON.stringify({ lastUserText: api.lastUserText, at: Date.now() }), 'utf8');
                                }
                                catch {
                                    /* 写不进去不影响会话 */
                                }
                            }
                        }
                    }
                    catch {
                        /* 记注入快照失败不影响会话 */
                    }
                    // 本轮工具序列快照成「上一轮」——下一轮 applyFeedback 记轨迹时取它。
                    // 2026-12-06 修：之前只加了 tool/call 的累积、漏了这里的快照，
                    // 导致 lastTurnToolSeq 永远是空的，轨迹 steps 全是文本抽取的噪音。
                    try {
                        const seq = api.turnToolSeq.get(sessionId);
                        if (seq !== undefined && seq.length > 0) {
                            api.lastTurnToolSeq.set(sessionId, seq);
                            // 与 lastUserText 存同一文件，重启后 steps 才不会丢
                            try {
                                api.writeFileSync(api.lastUserFile, JSON.stringify({ lastUserText: api.lastUserText, tools: seq, at: Date.now() }), 'utf8');
                            }
                            catch {
                                /* 写不进去不影响会话 */
                            }
                        }
                        api.turnToolSeq.delete(sessionId);
                    }
                    catch {
                        /* 快照失败不影响会话 */
                    }
                    // ── 自动调度：链 B（链 A 的轨迹记录在 applyFeedback:4101 已做，不重复）──
                    //
                    // 用户 2026-12-06：「不能有全手动的死模块」。
                    // 已有链路是 applyFeedback → successTraces.record → skills.proposeFromTraces，
                    // 但 proposeFromTraces 只**提议**，要人点接受——于是 5 条技能全是手写的、
                    // sourceTraceIds 全空。这里补的正是「提议 → 自动落库」这一段。
                    try {
                        void api.autoScheduler
                            .maybeDistill()
                            .then((distilled) => {
                            if (distilled.created !== undefined) {
                                api.ctx.logger?.info?.('cognition-engine: 自动蒸馏技能「' + distilled.created + '」— ' + distilled.reason);
                            }
                        })
                            .catch(() => {
                            /* 自动调度失败绝不影响会话 */
                        });
                    }
                    catch {
                        /* 自动调度失败绝不影响会话 */
                    }
                    if (cache !== undefined) {
                        try {
                            const injectedEntries = api.injectionLog
                                .recent(64)
                                .filter((entry) => entry.sessionId === sessionId && entry.turn === cache.turn);
                            const rulesInjected = injectedEntries.reduce((sum, entry) => sum + entry.ruleIds.length, 0);
                            api.appendFileSync(api.cacheFile, `${JSON.stringify({
                                at: Date.now(),
                                sessionId,
                                turn: cache.turn,
                                rulesInjected,
                                input: cache.input,
                                output: cache.output,
                                cacheRead: cache.cacheRead,
                                cacheWrite: cache.cacheWrite,
                            })}\n`, 'utf8');
                        }
                        catch {
                            /* 记不上不影响会话 */
                        }
                    }
                    // 先算风格（用本轮助手输出），再结束轮次跟踪——顺序反了会丢缓冲
                    if (api.config.styleEnabled) {
                        const buffer = api.assistantBuffers.get(sessionId);
                        api.assistantBuffers.delete(sessionId);
                        if (buffer !== undefined && buffer.text.trim().length > 0) {
                            try {
                                api.styleStore.record({
                                    sessionId,
                                    turn: buffer.turn,
                                    text: buffer.text,
                                    catchphrases: api.config.styleCatchphrases,
                                });
                            }
                            catch {
                                /* 统计失败不影响会话 */
                            }
                        }
                    }
                    // S3：被动轮次（无明确反馈）也自动进画像，分级只影响权重，不导致惰性
                    try {
                        const cur = typeof api.turnTracker.currentOf === 'function' ? api.turnTracker.currentOf(sessionId) : undefined;
                        if (cur !== undefined && Array.isArray(cur.ruleIds) && cur.ruleIds.length > 0) {
                            api.rsiObserveProfile?.('passive', cur.ruleIds, sessionId);
                        }
                    }
                    catch {
                        /* 画像被动信号失败不影响轮次 */
                    }
                    api.turnTracker.endTurn(sessionId);
                    // ── 自查（2026-11-29）：回合结束，检查「说了但没做」─────────────
                    //
                    // 依据 Agent Behavioral Contracts（arXiv:2602.22302）：
                    //   `contracted agents detect 5.2–6.8 soft violations per session
                    //    that uncontracted baselines miss entirely`
                    //
                    // 依据 vcsrd：`the model is told what the evaluator can audit`——
                    // 模型知道被查什么就会少违规，所以 hard 违规要注入回下一轮。
                    try {
                        const finalText = api.selfCheckTexts.get(sessionId) ?? '';
                        const calls = api.selfCheckCalls.get(sessionId);
                        api.selfCheckTexts.delete(sessionId);
                        api.selfCheckCalls.delete(sessionId);
                        if (finalText.length > 0) {
                            const turnNum = Number(data?.turn);
                            const violations = api.checkTurn({
                                turn: Number.isFinite(turnNum) ? turnNum : 0,
                                text: finalText,
                                toolCalls: calls === undefined
                                    ? []
                                    : [...calls.values()].map((c) => ({
                                        name: c.name,
                                        ...(c.args.length === 0 ? {} : { arguments: c.args }),
                                    })),
                            });
                            for (const v of violations) {
                                api.audit.append({
                                    op: `self-check.${v.kind}`,
                                    detail: v.message.slice(0, 200),
                                    subject: v.evidence.slice(0, 100),
                                    origin: 'self_check',
                                });
                            }
                            const hard = violations.filter((v) => v.severity === 'hard');
                            if (hard.length > 0) {
                                api.lastHardViolations = hard;
                                api.ctx.logger?.warn?.(`cognition-engine: 自查发现 ${hard.length} 条硬违规（不可逆动作没先问）`);
                            }
                        }
                    }
                    catch {
                        /* 自查失败不影响会话 */
                    }
                }
            }
            catch {
                /* 事件处理失败不能影响会话 */
            }
        };
        // 统一登记反注册：插件被停用/热重载时必须解绑。
        // 宿主的 ctx.on 本身会随上下文销毁自动解绑，但这里显式登记一层——
        // 否则热重载几次就会有多个监听器同时写同一个日志文件（重复行）。
        const listen = (event, listener) => {
            try {
                const disposer = on.call(api.ctx, event, listener);
                if (typeof disposer === 'function')
                    api.disposers.push(disposer);
            }
            catch (error) {
                api.ctx.logger?.warn?.(`cognition-engine: 订阅 ${event} 失败 ${api.messageOf(error)}`);
            }
        };
        listen('subagent/start', noteSubagent);
        listen('subagent/end', noteSubagent);
        listen('session/disposed', (session) => {
            const id = session?.id;
            if (typeof id === 'string') {
                // CTX-06b：会话结束时把还没摘要的那一段收尾（空档边界在 trackSegment 里判）。
                try {
                    api.closeSegment?.(id);
                }
                catch {
                    /* 收尾失败不影响释放 */
                }
                api.turnTracker.forget(id);
                api.assistantBuffers.delete(id);
            }
        });
        listen('session/event', handler);
        api.ctx.logger?.info?.('cognition-engine: 自动反馈闭环已挂载（session/event）');
    }
}
