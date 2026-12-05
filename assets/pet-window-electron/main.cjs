// 认知引擎 · 桌面对话悬浮窗
//
// ## 启动方式（必须照这个来）
//
//   electron.exe main.js
//
// **不带任何参数**。2026-11-30 实测：同一个 electron.exe，
// 用 `electron.exe --no-sandbox <目录>` 启动会稳定段错误（0xC0000005），
// 而 `electron.exe main.js` 正常出窗口。dsh-pet 的主进程也是这么启的。
//
// ## 数据来源
//
// 读 `../pet-window.json`（和认知引擎面板、桌面对话共用同一份）：
//   messages  按时间排的消息（user / assistant）
//   inbox     窗口回写的用户输入，Node 侧轮询处理后清空
//
// 轮询而不是 watch：文件很小（几 KB），400ms 一次的开销可以忽略，
// 而且避开 Windows 上 fs.watch 的重复触发问题。

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

/** 与 Node 侧共用的数据文件。 */
const DATA_FILE = path.join(__dirname, '..', 'pet-window.json');

let win = null;

/** 读状态；坏文件当空，绝不让窗口崩。 */
function readState() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8').replace(/^\uFEFF/, '');
    if (!raw.trim()) return { messages: [], inbox: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { messages: [], inbox: [] };
    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      inbox: Array.isArray(parsed.inbox) ? parsed.inbox : [],
      say: parsed.say,
      // 外观配置：bgAlpha / bubbleAlpha，由认知引擎设置写入
      config: parsed.config && typeof parsed.config === 'object' ? parsed.config : {},
    };
  } catch {
    return { messages: [], inbox: [] };
  }
}

/** 原子写：先写 .tmp 再 rename，避免读到半截 JSON。 */
function writeState(state) {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
    return true;
  } catch {
    return false;
  }
}

/** 把用户打的一句话塞进 inbox（Node 侧会轮询取走）。 */
function appendInbox(text) {
  const state = readState();
  const list = Array.isArray(state.inbox) ? state.inbox : [];
  list.push({ text, at: Date.now() });
  state.inbox = list;
  if (!Array.isArray(state.messages)) state.messages = [];
  return writeState(state);
}

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 392,
    height: 480,
    transparent: true,
    frame: false,
    // 不常驻最顶层（2026-12-01 用户要求）：以前 alwaysOnTop 会一直压在别的窗口上面，
    // 现在普通窗口，被盖住就被盖住，需要时点任务栏。
    alwaysOnTop: false,
    hasShadow: false,
    resizable: false,
    // 显示在任务栏（2026-12-01 用户要求）：以前 skipTaskbar:true 让最小化后
    // 任务栏没有图标，收起来就找不回来了。现在有图标，点一下就能还原。
    skipTaskbar: false,
    // 贴右下角；具体位置由渲染端按屏幕工作区算会不准（多显示器），
    // 这里交给系统默认，再靠用户拖动调整。
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'index.html'));

  // 定位：贴工作区右下角，留 40px 边距。
  // 之前没设位置，Electron 默认放屏幕正中偏上，实测 125% DPI 下会贴到右边缘被裁。
  try {
    const wa = screen.getPrimaryDisplay().workArea;
    const b = win.getBounds();
    win.setPosition(
      Math.max(wa.x + 20, wa.x + wa.width - b.width - 40),
      Math.max(wa.y + 20, wa.y + wa.height - b.height - 60),
    );
  } catch {
    /* 定位失败就用默认位置，不影响窗口本身 */
  }

  // 开关：config.windowVisible 为 false 时把窗口藏起来（进程留着，恢复时秒出）。
  // 默认 true——窗口能启动就是要看的，不该默认藏。
  let visibleNow = true;
  const applyVisibility = (state) => {
    const cfg = (state && state.config) || {};
    const want = cfg.windowVisible !== false;
    if (want === visibleNow) return;
    visibleNow = want;
    if (!win || win.isDestroyed()) return;
    if (want) win.show();
    else win.hide();
  };

  // 轮询推送状态给渲染端
  const timer = setInterval(() => {
    if (win && !win.isDestroyed()) {
      const st = readState();
      applyVisibility(st);
      win.webContents.send('cog-state', st);
    }
  }, 500);

  win.on('closed', () => {
    clearInterval(timer);
    win = null;
  });
});

// 渲染端发送
ipcMain.on('cog-send', (_event, text) => {
  if (typeof text === 'string' && text.trim().length > 0) {
    appendInbox(text.trim());
  }
});

// 切换置顶（图钉）。默认不置顶——以前 alwaysOnTop: true 会一直压在别的窗口上。
// 想钉住时点图钉，再点取消；状态只活在这个进程里，不改配置文件。
ipcMain.on('cog-toggle-top', () => {
  if (!win || win.isDestroyed()) return;
  const next = !win.isAlwaysOnTop();
  win.setAlwaysOnTop(next);
  win.webContents.send('cog-top-state', next);
});

// 最小化。跟关闭不同：窗口收进任务栏，进程和内容都不动。
ipcMain.on('cog-minimize', () => {
  if (win && !win.isDestroyed()) win.minimize();
});

// 关窗
//
// **不退出进程**：写 config.windowVisible=false，让 applyVisibility 统一 hide。
// 这样窗口右上角的 × 和面板里的「关闭窗口」走同一条路，
// 之后在漫游页点「显示窗口」就能恢复——之前这里调 win.close()，
// 触发 window-all-closed → app.quit()，进程没了就只能重启 DSH。
ipcMain.on('cog-close', () => {
  const state = readState();
  const cfg = state.config && typeof state.config === 'object' ? state.config : {};
  state.config = { ...cfg, windowVisible: false };
  writeState(state);
});

// 窗口全关时**不退出**：hide() 也会走到这里，退出就没法从面板恢复了。
// 进程常驻，要真正结束请结束进程（或在任务管理器里结束 electron.exe）。
app.on('window-all-closed', () => {
  /* 刻意不 quit */
});
