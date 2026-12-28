# v0.16.70 发版记录（2026-12-25 22:xx CST）

基线：v0.16.69（2026-12-24 发布）。本版内容：

- **漫游页 = 认知引擎群聊**：7 个模块（反思 / 学到 / 成功 / 梦 / 未解 / 规则史 / 想起）各一个头像，按时间倒序混排；顶部各模块计数；只读 UI，不注入模型、不调模型、不写记忆。
- **漫游页「群主 · 置顶」**：读 7 个模块已取回的数据做确定性统计（已载入条数、各模块计数、按数据点名异常），不调模型、不发消息、不写回任何模块。
- **`/cognition-engine/events` 加 `limit` / `omitUsage`**：可看采纳 / 停用等变更事件，不再被 800+ 条 `RuleUsageRecorded` 淹没。
- **注入快照跨重启保留 + 主题过滤兜底**：已提交快照落盘到 `cognition-last-injection.json`，重启后恢复并标 `restored:true`，面板显示「最近一次注入（重启前）」；pre-step 捕获用户文本时同步更新 `lastUserText`；主题过滤把正式准则全筛掉时回退为不过滤准则本；摘要回退写 `inject.digest-fallback` 审计。`/injected` 增加只读 `restored` 字段。
- **悬浮窗隐藏/关闭时停止主动吐槽**：`petObserveOnce` 读 `pet-window.json` 的 `config.windowVisible`；显式 `false` 时直接返回，不调模型、不消耗 `SessionWatcher` 配额、不写消息；窗口重新显示后恢复。
- 版本：`package.json` / `package-lock.json` / `dsh-package.json` = **0.16.70**；`CLIENT_BUILD = 2026-12-25 22:12`；README `已验证环境` 改 v0.16.70。
- 计数：模块 140（138 运行时）、HTTP 路由 191、内置工具 11、测试 **847**、`index.ts` **2,918** 行。

## ctxt-00001 六步门禁（按顺序）

### ① 卸载验证 ✅

沙箱 `<workspace>\_work\release-0.16.70\uninstall-check`（临时 workspace + 临时数据目录 `DSH_COGNITION_DATA_DIR`，Windows PowerShell 5.1 跑 `scripts/uninstall-cleanup.ps1`）→ exit 0：

- 临时数据目录（含 `cognition-state.json`、`cognition-audit.jsonl`、`cognition-playbook.json`、`tasks.json`、新增的 `cognition-last-injection.json`、`.snapshots/`）被整体移除；
- 临时 `AGENTS.md` 的「## 九、认知引擎」段被摘掉，剩 `# Test Workspace\n\nkeep me\n`；
- 真实 `C:\Users\<user>\.dsh\cognition-engine\cognition-state.json` 与 `cognition-last-injection.json` 仍在，未动真实台账。

### ② 兼容性检查 ✅

`npm run eval` → exit 0：功能 16/16 通过；兼容性 7 项全过（单个工具重名、缺 webServer、缺事件/effect、落盘文件损坏、系统提示段/动态上下文注册失败、准则非空注入准则本、准则为空不注入空占位）。`engines.dsh` 为 `>=0.2.1-rc.2 <0.5.0-0`，覆盖当前 DSH 0.4.0-alpha.1。

### ③ 代码优化（构建 / 类型 / 语法 / 测试） ✅

- `npm run build` → exit 0
- `node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters` → exit 0（无未使用项）
- `node --check client.js` → exit 0
- `npm test` → **All tests passed! (847 passed)**（新增 3 条：隐藏窗口不吐槽、主题过滤兜底、注入快照落盘/重启恢复）

### ④ README 覆盖检查 ✅

- README 漫游行：认知引擎群聊、群主置顶、窗口隐藏时停止主动吐槽；
- README 落盘文件：补 `cognition-last-injection.json`（最近一次已提交的注入快照，重启后恢复）；
- README API 区：补「准则事件」`/events` 的 `limit` / `omitUsage` / `ruleId` 用法，以及 `/injected` 的 `restored:true` 与重启前标注；
- README 测试数 844→847、`index.ts` 行数 2,894→2,918、已验证环境日期与版本改 v0.16.70；
- `npm run check:docs` → 0 项失败。

### ⑤ 一键安装验证 ✅（真实 desktop profile）

`node scripts/deploy.mjs` → exit 0（日志 `_work/release-0.16.70/deploy.log`）：

- `[1/6]` build → `[2/6]` pack `dsh-cognition-engine-0.16.70.tgz`（905 KB，JSON 无 BOM）；
- `[4/6]` profile 依赖指向 `file:<workspace>/cognition-engine/dsh-cognition-engine-0.16.70.tgz`，pnpm install 完成；
- `[5/6]` 哈希自检：**142 个文件一致 142 / 不一致 0 / 缺失 0**；`CLIENT_BUILD = 2026-12-25 22:12`；版本 0.16.70；
- `[7/7]` profile bundles 已包含 `dsh-cognition-engine`；
- 运行中 DSH 进程（22:14:59 启动，已加载 22:12 前端）通过插件管理器 disable→enable 于 22:18:50 重载后端 0.16.70（`cognition-ctx-probe.jsonl` 记录 `hasOn:true, subscribed:true`）。
- 真实入口验证：
  - 当前真实请求的已提交快照：`turn 1138 / source playbook / ruleIds ["ctxt-00001"] / noteText 861 字`，含 `【工作准则·索引】` 与 `ctxt-00001`；快照已落盘 `cognition-last-injection.json`（22:19:30）。
  - 重载后 `inject.digest-fallback` 为 0 条，说明本轮没有掉到记忆摘要。
  - `pet-window.json` 的 `windowVisible=false`；重载后 `pet-link.broadcast` 新增 **0** 条；最后一条宠物消息仍是重载前 22:00:07 的历史消息。
  - 本版没有新增工具或新按钮；页面变化为只读展示与文案，未再做页面逐项点击截图（CUA 截取用户正在使用的 DSH 窗口时返回 `WINDOW_CHANGED`，未强打扰窗口）。

### ⑥ 发布结果

- `npm publish --registry=https://registry.npmjs.org` → exit 0（日志 `_work/release-0.16.70/publish.log`）：
  - `+ dsh-cognition-engine@0.16.70`
  - package size **926.8 kB** / unpacked **2.7 MB** / **287 files**
  - shasum `0a9ff43e3903d04689c4fc3eb1a3375127bf094f`
  - integrity `sha512-Nbzmv429fDSXq...v1dEcjZUzHtUQ==`
  - 发布日志显示 `Publishing to https://registry.npmjs.org/ with tag latest and public access`（发布命令执行时间 2026-12-25 22:21:02 CST）
- registry 传播复核（2026-12-25 22:25:09 CST 写入）：
  - `https://registry.npmjs.org/dsh-cognition-engine/0.16.70` → HTTP 200
  - `dist-tags.latest = 0.16.70`
  - `time['0.16.70'] = 2026-12-25T14:25:09.451Z`（= 22:25:09 CST）
  - shasum 与发布输出一致：`0a9ff43e3903d04689c4fc3eb1a3375127bf094f`
- `git push origin main` → 成功：`8efc058..398ef6a  main -> main`；release commit `398ef6a`。

## 未做 / 边界

- Linux/macOS 与旧宿主未重跑；只在 Windows + Node 22.23.2 + DSH 0.4.0-alpha.1 上验证。
- DSH 正在运行的桌面进程未重启加载 0.16.70 前端（前端 client.js 无版本变化，仍是 22:12 构建；后端已重载 0.16.70）。
- CUA 未能对用户当前正在使用的 DSH 窗口完成截图/点击验收；真实入口验证以后端重载后的实时注入快照、准则注入内容与吐槽审计为准。
