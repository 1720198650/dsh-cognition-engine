// preload：只暴露两个动作，渲染端拿不到 Node。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cog', {
  /** 订阅状态推送（主进程每 500ms 发一次）。 */
  onState(callback) {
    ipcRenderer.on('cog-state', (_event, state) => {
      try {
        callback(state);
      } catch {
        /* 渲染端出错不影响主进程 */
      }
    });
  },
  /** 发送一句话。 */
  send(text) {
    ipcRenderer.send('cog-send', text);
  },
  /** 切换置顶，返回没意义，状态从 onTopState 来。 */
  toggleTop() {
    ipcRenderer.send('cog-toggle-top');
  },
  /** 订阅置顶状态变化。 */
  onTopState(callback) {
    ipcRenderer.on('cog-top-state', (_event, pinned) => {
      try {
        callback(pinned === true);
      } catch {
        /* 渲染端出错不影响主进程 */
      }
    });
  },
  /** 最小化（收进任务栏，不退出）。 */
  minimize() {
    ipcRenderer.send('cog-minimize');
  },
  /** 关窗。 */
  close() {
    ipcRenderer.send('cog-close');
  },
});
