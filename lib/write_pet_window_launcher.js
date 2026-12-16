// 由 src/index.ts 的 apply() 拆出（writePetWindowLauncher → writePetWindowLauncherImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function writePetWindowLauncherImpl(api) {
    {
        try {
            // 先确保 pet-window.ps1 存在（启动器指向它）
            api.ensurePetWindowScript();
            const dir = api.dataDir();
            const launcher = api.join(dir, '启动对话窗.cmd');
            const content = [
                '@echo off',
                'chcp 65001 >nul',
                'rem cognition-engine 桌面对话窗启动器',
                'rem',
                'rem 为什么不能由插件自动启动：插件进程 spawn 出来的 powershell',
                'rem 没有正常窗口站，WPF 窗口创建后不显示（2026-11-30 实测）。',
                'rem 用 Start-Process 从交互式会话启动就正常。',
                'rem',
                'rem -Sta 是必须的：WPF 需要 STA 线程。',
                'start "" powershell -Sta -NoProfile -ExecutionPolicy Bypass -File "%~dp0pet-window.ps1" -DataFile "%~dp0pet-window.json"',
            ].join('\r\n');
            if (!api.existsSync(launcher) || api.readFileSync(launcher, 'utf8') !== content) {
                // .cmd 用 CRLF + 无 BOM（cmd.exe 对 BOM 敏感）
                api.writeFileSync(launcher, content, 'utf8');
            }
            api.ctx.logger?.info?.(`cognition-engine: 桌面对话窗启动器在 ${launcher}，双击即开`);
        }
        catch (error) {
            api.ctx.logger?.warn?.(`cognition-engine: 写桌面对话窗启动器失败 ${api.messageOf(error)}`);
        }
    }
}
