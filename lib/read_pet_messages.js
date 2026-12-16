// 由 src/index.ts 的 apply() 拆出（readPetMessages → readPetMessagesImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function readPetMessagesImpl(api) {
    {
        try {
            const file = api.petWindowDataPath();
            if (!api.existsSync(file))
                return [];
            // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
            // 直接 JSON.parse 会报 Unexpected token。
            const raw = api.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
            if (raw.trim().length === 0)
                return [];
            const parsed = JSON.parse(raw);
            if (parsed === null || typeof parsed !== 'object')
                return [];
            const list = parsed['messages'];
            if (!Array.isArray(list))
                return [];
            return list.filter((m) => m !== null &&
                typeof m === 'object' &&
                typeof m.text === 'string' &&
                typeof m.at === 'number');
        }
        catch {
            return [];
        }
    }
}
