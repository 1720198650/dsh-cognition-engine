// 由 src/index.ts 的 apply() 拆出（petObserveOnce → petObserveOnceImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function petObserveOnceImpl(api) {
    {
        if (api.petObserveBusy)
            return;
        api.petObserveBusy = true;
        try {
            const now = Date.now();
            // 悬浮窗被隐藏/关闭时，不做主动吐槽：不调模型、不消耗当日配额、不写消息。
            // 用户 2026-12-25：「悬浮窗关闭的时候不要运行吐槽」。
            if (!api.petWindowVisible())
                return;
            // 跨天重置配额（窗口模式用；会话模式的配额在 watcher 里按小时算）
            const today = new Date(now).toDateString();
            if (today !== api.petBroadcastDay) {
                api.petBroadcastDay = today;
                api.petBroadcastsToday = 0;
            }
            // ── 会话模式（默认）────────────────────────────────────────────
            //
            // 不看窗口，看 DSH 会话活动。说话频率由 SessionWatcher 决定：
            // 漏桶累积 + 不应期 + 小时上限，模拟人「有事才说、说完安静一阵」。
            let subject = '';
            if (api.petLink.source === 'session') {
                // **先查日配额再问 watcher**：shouldSpeak() 一旦返回 true 就会清零
                // 可说度并记录发言时刻——如果之后才发现配额用完了直接 return，
                // 那一次攒的量就白吃了，而且还会占掉一个不应期。
                if (api.petBroadcastsToday >= api.petLink.maxPerDay)
                    return;
                const decision = api.sessionWatcher.shouldSpeak();
                if (!decision.speak)
                    return;
                subject = decision.context;
            }
            else {
                // ── 窗口模式（旧行为）──────────────────────────────────────
                const current = api.cleanWindowTitle(await api.readActiveWindow());
                if (current !== api.lastPetWindow) {
                    api.lastPetWindow = current;
                    api.petWindowChangedAt = now;
                }
                const decision = api.shouldBroadcast({
                    now,
                    window: current,
                    lastWindow: api.lastPetWindow,
                    windowChangedAt: api.petWindowChangedAt,
                    lastBroadcastAt: api.lastPetBroadcastAt,
                    broadcastsToday: api.petBroadcastsToday,
                    config: api.petLink,
                });
                if (!decision.ok)
                    return;
                subject = current;
            }
            // **通过了门控才调模型**——这句话是花钱的地方，不能放在门控前
            const text = await api.petChitchat(subject, api.petLink.source === 'session' ? 'session' : 'window');
            if (text.length === 0)
                return;
            if (!api.writePetSay(text))
                return;
            api.lastPetBroadcastAt = now;
            api.petBroadcastsToday += 1;
            api.audit.append({
                op: 'pet-link.broadcast',
                subject: subject.slice(0, 60),
                detail: text.slice(0, 120),
                origin: 'pet_link',
            });
            api.ctx.logger?.info?.(`cognition-engine: 宠物吐槽了「${text.slice(0, 40)}」`);
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 桌面观察失败 ${api.messageOf(error)}`);
        }
        finally {
            api.petObserveBusy = false;
        }
    }
}
