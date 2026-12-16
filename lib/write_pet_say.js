// 由 src/index.ts 的 apply() 拆出（writePetSay → writePetSayImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function writePetSayImpl(api, text) {
    {
        try {
            const file = api.petWindowDataPath();
            let state = {};
            try {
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
            }
            catch {
                /* 坏文件就当空的重建 */
            }
            const at = Date.now();
            state['say'] = { text, at };
            // 同时记进消息历史（认知引擎面板的「对话」页签要按时间显示气泡）
            api.appendPetMessage(state, 'assistant', text, at);
            // 原子写：先写 .tmp 再 rename，避免窗口读到半截 JSON
            const tmp = `${file}.tmp`;
            api.writeFileSync(tmp, JSON.stringify(state), 'utf8');
            api.renameSync(tmp, file);
            return true;
        }
        catch {
            return false;
        }
    }
}
