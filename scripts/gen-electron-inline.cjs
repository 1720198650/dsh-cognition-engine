const fs = require("node:fs");
const path = require("node:path");

// 把 Electron app 的三个文件内联成 TS 常量。
// 逐行 JSON.stringify，避免模板字符串里反引号/插值的转义坑（PS1 脚本那次踩过）。
const base = "assets/pet-window-electron";
const files = [
  ["PET_WINDOW_MAIN_JS", "main.cjs", "Electron 主进程：建窗、读 pet-window.json、推送状态、写 inbox"],
  ["PET_WINDOW_PRELOAD_JS", "preload.cjs", "preload：只暴露 onState / send / close / minimize / toggleTop"],
  ["PET_WINDOW_HTML", "index.html", "渲染端：聊天气泡 + 时间 + 输入框 + 图钉/最小化，透明度走 CSS 变量"],
];

let out = [
  "/**",
  " * 桌面对话悬浮窗的 Electron 源码（内联）。",
  " *",
  " * ⚠️ **这是生成文件，别手改。**",
  " *",
  " * 改界面/行为请改 `assets/pet-window-electron/{main.cjs,preload.cjs,index.html}`，",
  " * 然后跑 `node scripts/gen-electron-inline.cjs` 重新生成本文件。",
  " *",
  " * ## 为什么必须内联",
  " *",
  " * 1. `package.json` 的 `files` 只打包 `lib/*.js`，`assets/` 不进 npm 包；",
  " * 2. 项目是 ESM，没有 `__dirname`。",
  " * 运行时由 `ensureElectronApp()` 写到 dataDir 下的 `electron/`。",
  " *",
  " * ## 2026-12-01 的教训",
  " *",
  " * 我先改了 assets 里的 html、手工复制到运行目录，验证通过。",
  " * 但 DSH 重启时 `ensureElectronApp()` 用这份**没重新生成**的快照覆盖了运行目录，",
  " * 用户那边的图钉/最小化按钮直接消失，看起来就是「窗口又坏了」。",
  " * 所以：**改完 assets 必须重新生成本文件，否则下次启动就被打回旧版。**",
  " *",
  " * ## 启动方式（**这个不能改**）",
  " *",
  " *   electron.exe main.js",
  " *",
  " * 2026-11-30 实测：同一个二进制，加 `--no-sandbox` 或传目录会让 Electron",
  " * 稳定段错误（0xC0000005）；直接指 main.js 就正常。dsh-pet 的桌宠也是这么启的。",
  " *",
  " * 另外 spawn 前**必须删掉环境变量 ELECTRON_RUN_AS_NODE**——",
  " * 宿主带着它时 Electron 会以纯 Node 模式启动，`require('electron')` 直接失败。",
  " * 这是 dsh-pet/src/host/helper/child.ts 的 helperSpawnEnv 里的做法。",
  " */",
];

for (const [name, file, desc] of files) {
  const abs = path.join(base, file);
  const text = fs.readFileSync(abs, "utf8").replace(/^\uFEFF/, "");
  out.push("");
  out.push(`/** ${desc} */`);
  out.push(`export const ${name}: string = [`);
  for (const line of text.split("\n")) {
    out.push("  " + JSON.stringify(line) + ",");
  }
  out.push("].join('\\n');");
}

out.push("");
fs.writeFileSync("src/pet_window_electron.ts", out.join("\n"), "utf8");
console.log("✓ 已重新生成 src/pet_window_electron.ts");

for (const [name, file] of files) {
  const abs = path.join(base, file);
  const size = fs.readFileSync(abs, "utf8").replace(/^\uFEFF/, "").length;
  console.log(`  ${file}: ${size} 字符`);
}
