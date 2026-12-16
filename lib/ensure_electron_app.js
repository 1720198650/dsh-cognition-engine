// 由 src/index.ts 的 apply() 拆出（ensureElectronApp → ensureElectronAppImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function ensureElectronAppImpl(api) {
    {
        try {
            const dir = api.electronDir();
            api.mkdirSync(dir, { recursive: true });
            const files = [
                ['main.js', api.PET_WINDOW_MAIN_JS],
                ['preload.js', api.PET_WINDOW_PRELOAD_JS],
                ['index.html', api.PET_WINDOW_HTML],
                [
                    'package.json',
                    JSON.stringify({ name: 'cog-chat-window', version: '1.0.0', main: 'main.js' }, null, 2),
                ],
            ];
            for (const [name, content] of files) {
                const target = api.join(dir, name);
                let same = false;
                try {
                    same = api.existsSync(target) && api.readFileSync(target, 'utf8') === content;
                }
                catch {
                    same = false;
                }
                if (!same)
                    api.writeFileSync(target, content, 'utf8');
            }
            return api.join(dir, 'main.js');
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 写 Electron 窗源码失败 ${api.messageOf(error)}`);
            return undefined;
        }
    }
}
