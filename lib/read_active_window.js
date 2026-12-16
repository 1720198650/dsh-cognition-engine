// 由 src/index.ts 的 apply() 拆出（readActiveWindow → readActiveWindowImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function readActiveWindowImpl(_api) {
    {
        try {
            const { execFile } = await import('node:child_process');
            const script = [
                'Add-Type -TypeDefinition @"',
                'using System;',
                'using System.Runtime.InteropServices;',
                'using System.Text;',
                'public class CogWin {',
                '  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);',
                '  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);',
                '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
                '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int c);',
                '}',
                '"@',
                // 按 Z 序从最上层往下找第一个「我们自己的窗口」除外的可见有标题窗口。
                // 原来用 GetForegroundWindow()：悬浮窗自己是前台时读到的是它自己（实测回「认知对话」），
                // 而一旦把它过滤掉又什么都读不到——用户看到的就是「我只能看到你窗口标题是啥」。
                '$GW_HWNDNEXT = 2',
                '$h = [CogWin]::GetTopWindow([IntPtr]::Zero)',
                '$sb = New-Object System.Text.StringBuilder 256',
                '$found = ""',
                'while ($h -ne [IntPtr]::Zero) {',
                '  if ([CogWin]::IsWindowVisible($h)) {',
                '    [void]$sb.Clear()',
                '    [void][CogWin]::GetWindowText($h, $sb, 256)',
                '    $t = $sb.ToString().Trim()',
                '    if ($t.Length -gt 0 -and $t -notlike "*认知对话*") { $found = $t; break }',
                '  }',
                '  $h = [CogWin]::GetWindow($h, $GW_HWNDNEXT)',
                '}',
                '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
                '$found',
            ].join('\n');
            return await new Promise((resolve) => {
                try {
                    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 8_000, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
                        if (error) {
                            resolve('');
                            return;
                        }
                        const raw = String(stdout ?? '').trim();
                        // 排除我们自己的窗口：悬浮窗在前台时 GetForegroundWindow() 读到的就是它自己，
                        // 2026-11-30 实测回的是「认知对话」——那不是用户在用的东西，别拿去当桌面观察结果。
                        if (raw.includes('认知对话')) {
                            resolve('');
                            return;
                        }
                        resolve(raw);
                    });
                }
                catch {
                    resolve('');
                }
            });
        }
        catch {
            return '';
        }
    }
}
