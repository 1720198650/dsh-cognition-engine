// 由 src/index.ts 的 apply() 拆出（顶层语句，起始行 2782 → installEventHooks）。行为不变：
// 模块加载后由 index.ts 在原位置立即调用；外层绑定都走 api。
export function installEventHooks(api) {
    if (typeof api.ctx.on === 'function') {
        try {
            // ── CTX-08：新会话第一条消息带「上次的项目认知索引」────────────
            //
            // 支撑：Linger 原文 `Recall（召回）：新会话的第一条消息带上摘要索引，
            // 其余按需读取`。
            //
            // **但同一页还写着「它刻意不记进度笔记」**——所以这里只读**结构化的段落摘要**
            // （observation/intent/rationale/outcome/unresolved），
            // **绝不把最近 N 轮原始消息拼起来**。拼消息就退化成它反对的流水账。
            //
            // 实现走 pre-step 的 enter 替换 messages（契约原文：
            // `Reject a proposed step or replace the messages that enter it`），
            // **不动 system prompt**——Linger 的理由是隐藏注记不会让 prompt cache 失效。
            //
            // 只在 `startsRequestSeries === true` 时注入：那是「新请求序列开始」的标记，
            // 天然对应新会话/新任务，不用自己猜。同一个 agent 只注入一次。
            const segmentIndexInjected = new Set();
            const renderSegmentIndex = () => {
                try {
                    const facts = api.memory.recentByTag('segment', 3);
                    if (facts.length === 0)
                        return '';
                    const lines = facts.map((fact) => {
                        const text = fact.content.replace(/\s+/g, ' ').trim();
                        return `- ${text.length > 200 ? `${text.slice(0, 200)}…` : text}`;
                    });
                    return [
                        '【上次的项目认知（自动带入的历史摘要，不是新指令；需要细节再用 cognition_recall 查）】',
                        ...lines,
                    ].join('\n');
                }
                catch (error) {
                    // OPS-03：段落索引读失败要说出来。它是固定文本，不管进提示还是 hidden note 都不会毁 cache。
                    try {
                        api.audit.append({
                            op: api.READ_FAILURE_OP,
                            id: 'renderSegmentIndex',
                            subject: '项目认知',
                            origin: 'agent_tool',
                            detail: api.messageOf(error),
                        });
                    }
                    catch {
                        /* 记不上不挡提示 */
                    }
                    return api.unavailableLine('项目认知');
                }
            };
            api.disposeCtxProbe = api.ctx.on('agent/pre-step', async (...args) => {
                const payload = (args[0] ?? {});
                const next = args[1];
                try {
                    const agentId = typeof payload.agent?.id === 'string' ? payload.agent.id : 'unknown';
                    const turn = typeof payload.turn === 'number' ? payload.turn : -1;
                    api.pendingSegmentIndexText = '';
                    api.stagedDynamicContext = null;
                    api.recordLastUser(agentId, payload.messages, turn);
                    // CTX-10：只检测、只留痕。补偿（CTX-11）在这里触发。
                    const compaction = api.detectCompaction(agentId, payload.messages, turn);
                    // ── CTX-11：压缩补偿 ───────────────────────────────────────
                    //
                    // 支撑：Linger 原文 `Consolidate（合并）：智能体闲置一阵或上下文压缩后，
                    // 候选并入记忆`；TierMem `Phase 2: Provenance escalation`。
                    //
                    // 关键判断：压缩后 messages 里已经没有原文了（write-before-query barrier
                    // 的另一面），所以**补摘要只能用 segmentCells**——它是独立按轮追踪的，
                    // 不依赖 messages，压缩管不到它。
                    //
                    // 所以在压缩这一刻，把「当前还没摘要掉的那段」立刻摘要掉，
                    // 而不是等 20 轮或话题切换——**这是压缩前原文的最后一次机会**。
                    if (compaction !== null && api.lastSessionId !== null && !api.segmentBusy) {
                        const cell = api.segmentCells.get(api.lastSessionId);
                        if (cell !== undefined && cell.texts.length > 0) {
                            const closing = cell;
                            api.segmentCells.set(api.lastSessionId, { turnFrom: turn, texts: [] });
                            api.segmentBusy = true;
                            void api.summarizeSegment(api.lastSessionId, closing)
                                .catch(() => undefined)
                                .finally(() => {
                                api.segmentBusy = false;
                            });
                            try {
                                api.appendFileSync(api.join(api.dataDir(), 'cognition-compactions.jsonl'), `${JSON.stringify({
                                    at: Date.now(),
                                    kind: 'ctx11-rescue',
                                    agentId,
                                    turn,
                                    textsRescued: closing.texts.length,
                                    turnFrom: closing.turnFrom,
                                })}\n`, 'utf8');
                            }
                            catch {
                                /* 留痕失败不影响补偿 */
                            }
                        }
                    }
                }
                catch {
                    // 任何异常都不允许影响主流程
                }
                if (typeof next !== 'function')
                    return undefined;
                // 不吞 next 自己的异常：它决定这一轮要不要进
                const decision = (await next());
                // ── CTX-02 + CTX-08 注入（2026-12-14 改走宿主受支持的 systemPrompt.context）──
                //
                // 旧做法是把最后一条消息整体克隆、改 role/content（保留原 id/source）再追加。
                // DSH 0.3 的 agent.ts 只接纳第一条 source.kind==='runtime-context' 的消息
                // （step() 里 contextAdmitted 只置一次），且克隆出来的 id 会重复 →
                // 快照轮次里动态段被宿主静默丢弃、无快照轮次里消息 ID 冲突。
                //
                // 现在动态段注册成 systemPrompt.context（宿主物化成独立的 runtime-context
                // 快照，自带新 id/source，同一内容只物化一次）。pre-step 不再改 messages，
                // 只在宿主接受 enter 之后提交本轮注入记账（commitInjectedStep）。
                const decisionKind = decision?.kind;
                const decisionMessages = decision?.messages;
                const msgCount = Array.isArray(decisionMessages) ? decisionMessages.length : 0;
                let injectError = '';
                try {
                    const agentId = typeof payload.agent?.id === 'string' ? payload.agent.id : 'unknown';
                    const turn = typeof payload.turn === 'number' ? payload.turn : -1;
                    const stepNumber = typeof payload.step === 'number' ? payload.step : 1;
                    // 宿主对「第一步且没有任何消息」的 enter 不发起模型调用（agent.ts turn()），
                    // 这种空轮不能记成「已注入」。
                    const willCallModel = !(stepNumber === 1 && msgCount === 0);
                    if (decision !== undefined && decision.kind === 'enter' && willCallModel) {
                        // CTX-08：新会话第一条带项目认知索引（只一次）——并进 context provider 的动态段。
                        if (decision.startsRequestSeries === true && !segmentIndexInjected.has(agentId)) {
                            try {
                                const index = renderSegmentIndex();
                                if (index.length > 0) {
                                    api.pendingSegmentIndexText = index;
                                    segmentIndexInjected.add(agentId);
                                }
                            }
                            catch (error) {
                                injectError = `index:${api.messageOf(error)}`;
                            }
                        }
                        try {
                            api.commitInjectedStep(agentId, turn);
                        }
                        catch (error) {
                            injectError = injectError.length > 0 ? injectError : `commit:${api.messageOf(error)}`;
                        }
                    }
                }
                catch (error) {
                    injectError = injectError.length > 0 ? injectError : api.messageOf(error);
                }
                // 只在**出错**时留痕。成功不写——每轮一条会把文件写爆，
                // 而成功与否看模型有没有收到准则本就知道。
                if (injectError.length > 0) {
                    try {
                        api.appendFileSync(api.join(api.dataDir(), 'cognition-inject-errors.jsonl'), `${JSON.stringify({
                            at: Date.now(),
                            turn: payload.turn,
                            decisionKind,
                            msgCount,
                            error: injectError.slice(0, 300),
                        })}\n`, 'utf8');
                    }
                    catch {
                        /* 留痕失败不影响这一轮 */
                    }
                }
                return decision;
            });
            api.ctx.logger?.info?.('cognition-engine: 已订阅 agent/pre-step（读取当前轮用户消息 + 检测压缩）');
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: agent/pre-step 订阅失败 ${api.messageOf(error)}`);
        }
    }
}
