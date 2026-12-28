// 由 src/index.ts 的 apply() 拆出（applyFeedback → applyFeedbackImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function applyFeedbackImpl(api, kind, ids, message, sessionId) {
    {
        if (kind === 'neutral' || ids.length === 0)
            return;
        // MOD-11：三档权重。
        //   correction  → appliedBad（强负）
        //   confirmation→ appliedGood（强正）
        //   implicitOk  → implicitOk（弱正，**只防退役，不进降级样本数**）
        const usageKind = kind === 'correction' ? 'appliedBad' : kind === 'implicitOk' ? 'implicitOk' : 'appliedGood';
        const trace = `${kind}: ${message.slice(0, 40)}`;
        for (const id of ids) {
            try {
                api.playbook.markUsage(id, usageKind, trace, 'user');
                api.ruleEvents.append({ type: 'RuleUsageRecorded', ruleId: id, usage: usageKind, trace, by: 'system' });
            }
            catch {
                /* 单条失败不影响其余 */
            }
        }
        // MAGE-02：用户明确认可时，把「这次任务 + 那次输出 + 生效准则」存成一条成功轨迹。
        //
        // 依据 AWM：`only induces workflows from *successful* trajectories`——
        // 只从成功轨迹提炼。MAGE 附录 F：success memory 要带子步骤分解，
        // 否则它跟普通 few-shot 例子没区别。
        //
        // **只对 confirmation 记**：implicitOk 是「用户没纠正」这种弱信号，
        // 拿它当成功样板会把噪声放大成参照（跟 classifyFeedback 当初那个坑同源）。
        // FEED-01：按反馈强弱分级记轨迹。
        //
        // **为什么要分级**（不是洁癖）：
        //   MeRL（Google, ICML 2019）：从未指定（没区分有意义的成功和偶然的成功）
        //   的反馈里学习，代理**会收到虚假的正反馈，导致奖励黑客**。
        //   Noisy-TV（Zenodo 2026）：不可预测的观测也能持续拿高分。
        //   Graft（项目先例）：STRONG 永远赢过 WEAK，且 WEAK 需要更高门槛。
        //
        // **我们自己的教训**：classifyFeedback 早期把「可以/好的/行/嗯」当确认，
        // 把 appliedGood 洗白了。所以「没被纠正」只能当弱证据。
        //
        // 分级规则：
        //   confirmation → strong（用户明确说「对」）
        //   implicitOk   → weak  （用户没纠正、继续说了别的）
        //
        // **weak 的边界**：可以喂「重复工作模式检测」（那只是找重复，不产生奖励），
        // 但**不能**单独驱动技能生成，也**不能**影响准则评分（后者在 applyFeedback 里
        // 已经保证：implicitOk 只防退役，不进 appliedGood）。
        const traceStrength = kind === 'confirmation' ? 'strong' : kind === 'implicitOk' ? 'weak' : undefined;
        if (traceStrength !== undefined) {
            try {
                const lastAssistant = api.lastAssistantTexts.get(sessionId ?? '');
                const trace = api.successTraces.record({
                    sessionId: sessionId ?? '',
                    turn: lastAssistant?.turn ?? 0,
                    // 取「上一轮用户说的话」——lastUserText 在本轮 user/message 里是之后才赋值的，
                    // 直接用会拿到「上上轮」甚至空串（诊断打点证实 task= 空）。
                    task: api.lastTurnUserText.get(sessionId ?? '') ?? api.lastUserText,
                    answer: lastAssistant?.text ?? '',
                    approval: message,
                    ruleIds: ids,
                    strength: traceStrength,
                    // 上一轮实际调用过的工具序列（没有就退回文本抽取）
                    toolSequence: api.lastTurnToolSeq.get(sessionId ?? '') ?? api.lastTurnToolSeq.get('__restored__') ?? [],
                });
                if (trace !== undefined) {
                    api.audit.append({
                        op: 'success-trace.recorded',
                        id: trace.id,
                        subject: trace.ruleIds.join(','),
                        origin: 'agent_tool',
                        detail: `${traceStrength} / 步骤 ${trace.steps.length} 条：` +
                            `${trace.steps.slice(0, 2).join(' / ')}`,
                    });
                }
            }
            catch {
                /* 记轨迹失败绝不能挡住打分 */
            }
        }
        // 跨会话经验台账（E1-3b）：只在「显式确认/纠正」落 episode（事件驱动、高信号）。
        // implicitOk 不落——Nemori 反对每轮被动抽取；CueBank 只让显式批准的记忆进召回。
        if ((api.config.episodesEnabledMode ?? (api.config.episodesEnabled ? 'on' : 'off')) !== 'off' && (kind === 'confirmation' || kind === 'correction')) {
            try {
                const la = api.lastAssistantTexts.get(sessionId ?? '');
                // E2：优先用最近的环境验证信号（测试/文件/命令），没有才退回用户确认。
                const env = api.toolSignals.bestEnvSignal(sessionId ?? '', Date.now());
                api.episodeStore.ingest(api.episodeFromFeedback({
                    kind,
                    task: api.lastTurnUserText.get(sessionId ?? '') ?? api.lastUserText,
                    message,
                    ...(sessionId === undefined ? {} : { sessionId }),
                    turn: la?.turn ?? 0,
                    ruleIds: ids,
                    ...(env === undefined ? {} : { envSignal: env }),
                    now: Date.now(),
                }));
            }
            catch {
                /* 采集失败绝不能挡住打分 */
            }
        }
        void api.playbook.flush();
    }
}
