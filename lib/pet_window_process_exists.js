// 由 src/index.ts 的 apply() 拆出（petWindowProcessExists → petWindowProcessExistsImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function petWindowProcessExistsImpl(_api) {
    {
        try {
            // 同步查：调用点都在 async 上下文里且不频繁
            const { execFileSync } = require('node:child_process');
            const script = 'Get-CimInstance Win32_Process -Filter "Name=\'electron.exe\'" | ' +
                'Where-Object { $_.CommandLine -like \'*cognition-engine*main.js*\' } | ' +
                'Select-Object -ExpandProperty ProcessId';
            const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
                timeout: 6_000,
                windowsHide: true,
                encoding: 'utf8',
            });
            return String(out ?? '').trim().length > 0;
        }
        catch {
            // 查不到就当「没有」：宁可多起一个，也不要该起的时候不起
            // （多起的那个会被下一次 petWindowRunning 的第一级挡住）
            return false;
        }
    }
}
