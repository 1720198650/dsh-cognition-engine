/**
 * WPF 桌面对话窗的脚本正文（内联）
 *
 * ## 为什么不放 assets/ 里读
 *
 * `package.json` 的 `files` 只打包 `lib/*.js`，`assets/` 不进 npm 包——
 * 部署后按路径读会 ENOENT。项目是 ESM（`type: module`），也没有 `__dirname` 可用。
 *
 * ## 为什么内联而不是改 files 配置
 *
 * 内联的好处：① 零路径依赖；② 运行时会写到 dataDir，**用户可以直接改那份副本**，
 * 改坏了删掉就会重新生成。
 *
 * ## 为什么要逐行 JSON.stringify 而不是一个模板字符串
 *
 * 脚本里有 PowerShell 的反引号转义（`` `n ``），放进模板字符串必须双重转义，
 * 容易写错且看不出错在哪。逐行 stringify 由 JSON 规则保证正确。
 *
 * ## 实测过的坑（2026-11-29）
 *
 * - `AllowsTransparency = $true` + `WindowStyle = 'None'` 会让 `ShowDialog()` **永久挂起**，
 *   窗口不显示也不报错。所以现在是普通不透明窗口。
 * - `TextBlock` 没有 `MouseDoubleClick`（那是 `Control` 的），绑它会抛错。
 * - `$input` 是 PowerShell 自动变量，拿它当控件名会冲突，已改名 `$inputBox`。
 * - 必须用 `ShowDialog()` 而不是 `Show()`：脚本里没有 Dispatcher 循环，`Show()` 之后窗口不渲染。
 * - 启动时要 `powershell -Sta`，WPF 需要 STA 线程。
 */
export declare const PET_WINDOW_PS1: string;
