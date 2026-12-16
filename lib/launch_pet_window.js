// 由 src/index.ts 的 apply() 拆出（launchPetWindow → launchPetWindowImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function launchPetWindowImpl(api) {
    {
        if (api.petWindowLaunching)
            return;
        api.petWindowLaunching = true;
        try {
            if (api.petWindowRunning())
                return;
            const mainJs = api.ensureElectronApp();
            if (mainJs === undefined)
                return;
            const exe = api.findElectronExe();
            if (exe === undefined) {
                api.ctx.logger?.warn?.('cognition-engine: 找不到 electron.exe（可设 DSH_ELECTRON_EXE，或放到 ~/.dsh/electron/electron.exe），桌面对话窗未启动');
                return;
            }
            const { spawn } = await import('node:child_process');
            const env = { ...process.env };
            // **必须删**：宿主带着 ELECTRON_RUN_AS_NODE 时 Electron 会用纯 Node 模式跑
            delete env['ELECTRON_RUN_AS_NODE'];
            // 参数只有 main.js 一个，不加 --no-sandbox、不传目录
            const child = spawn(exe, [mainJs], { env, detached: true, stdio: 'ignore' });
            child.unref();
            if (typeof child.pid === 'number') {
                api.writeFileSync(api.petWindowPidPath(), String(child.pid), 'utf8');
            }
            api.ctx.logger?.info?.('cognition-engine: 桌面对话窗已启动');
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 启动桌面对话窗失败 ${api.messageOf(error)}`);
        }
        finally {
            api.petWindowLaunching = false;
        }
    }
}
