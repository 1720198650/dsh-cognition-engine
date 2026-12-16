// 由 src/index.ts 的 apply() 拆出（petWindowOnce → petWindowOnceImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function petWindowOnceImpl(api) {
    {
        if (api.petWindowBusy)
            return;
        api.petWindowBusy = true;
        try {
            const texts = api.drainPetInbox();
            if (texts.length === 0)
                return;
            const last = texts[texts.length - 1] ?? '';
            if (last.length === 0)
                return;
            // 用户这几句也记进消息历史（面板里要成对显示问和答）
            try {
                const file = api.petWindowDataPath();
                if (api.existsSync(file)) {
                    // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
                    // 直接 JSON.parse 会报 Unexpected token。
                    const raw = api.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
                    if (raw.trim().length > 0) {
                        const parsed = JSON.parse(raw);
                        if (parsed !== null && typeof parsed === 'object') {
                            const st = parsed;
                            for (const t of texts)
                                api.appendPetMessage(st, 'user', t, Date.now());
                            const tmp = `${file}.tmp`;
                            api.writeFileSync(tmp, JSON.stringify(st), 'utf8');
                            api.renameSync(tmp, file);
                        }
                    }
                }
            }
            catch {
                /* 记历史失败不影响回复 */
            }
            // 用户自己的话是最好的语料，先收
            if (api.petLink.captureEnabled) {
                try {
                    api.voice.add({ text: last, from: 'window-chat', likes: 0, trusted: true });
                }
                catch {
                    /* 收不到不影响回复 */
                }
            }
            const reply = await api.petReply(last);
            if (reply.length > 0) {
                api.writePetSay(reply);
                api.audit.append({
                    op: 'pet-window.reply',
                    subject: last.slice(0, 60),
                    detail: reply.slice(0, 120),
                    origin: 'pet_window',
                });
            }
            else {
                api.writePetSay('（我这边没接通，稍等一下再跟我说？）');
            }
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 桌面对话窗处理失败 ${api.messageOf(error)}`);
        }
        finally {
            api.petWindowBusy = false;
        }
    }
}
