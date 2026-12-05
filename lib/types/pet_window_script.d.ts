/**
 * WPF 桌面对话窗的脚本正文（内联）
 *
 * ## 为什么不放 assets/ 里读
 *
 * `package.json` 的 `files` 只打包 `lib/*.js`，`assets/` 不进 npm 包；
 * 项目是 ESM 也没有 `__dirname`。所以内联，运行时写到 dataDir。
 *
 * ## 窗口写法照 FakeToast（MIT，https://github.com/pdxcmug/FakeToast）
 *
 * 两个关键写法：
 *   ① 先 `[xml]$xaml`，再 `XamlReader::Load(New-Object XmlNodeReader $xaml)`
 *      **不能用 `XmlReader::Create(StringReader)`**——本机上会永久挂起，
 *      窗口不显示也不报错（2026-11-30 实测，卡了一小时）。
 *   ② `ShowDialog()` 包在 `Dispatcher.InvokeAsync(...)` 里再 `.Wait()`。
 *
 * ## 其他实测坑
 *
 * - `TextBlock` 没有 `MouseDoubleClick`（那是 `Control` 的）。
 * - `$input` 是 PowerShell 自动变量，当控件名会冲突，已改 `$inputBox`。
 * - 必须 `powershell -Sta`，WPF 需要 STA 线程。
 * - 插件进程 spawn 起窗口时拿不到正常窗口站，窗口不显示，所以用 .cmd 启动器。
 */
export declare const PET_WINDOW_PS1: string;
