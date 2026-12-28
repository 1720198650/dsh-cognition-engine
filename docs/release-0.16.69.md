# v0.16.69 发版记录（2026-12-24 00:xx CST）

基线：v0.16.68（2026-12-18 发布）。本版内容：

- **DSH 0.4.0-alpha.1 兼容**：`engines.dsh` `>=0.2.1-rc.2 <0.4.0-0` → `>=0.2.1-rc.2 <0.5.0-0`（**唯一必需改动**）
- **CMP-01 / CMP-05**：`SegmentDigest` 补 `nextActions` / `constraints` / `toolHints`；`buildSegmentPrompt` 第 8–10 条 + 硬约束（200–300 字、短 bullet、不复述原文）
- **CMP-02**：规则版战略监察（新增 `src/strategic_monitor.ts` + `event_observers.ts` / `index.ts` / `render_injected_context.ts` 接线）
- **CMP-03 / CMP-04**：`docs/compass-metrics.md`、`docs/DESIGN-RATIONALE.md` 加 COMPASS Appendix D、`docs/compass-analysis.md`、backlog §35
- 前批随本版一起发：SCOM-01 段落原文封存 + 回查（`00ef61e`）、相片整理固定评测集 5 期（`9f3c278`）
- 版本 0.16.69（package.json / package-lock.json / dsh-package.json）、`CLIENT_BUILD = 2026-12-24 00:45`、README `已验证环境` 改 DSH 0.4.0-alpha.1

## DSH 0.4.0-alpha.1 升级指南核对

- 运行版本：`Runtime.getVersion` = **0.4.0-alpha.1**（升级前 0.3.0-rc.2）。
- 读了 `docs/upgrade-guide/README.md` 的 **v0.3.0-rc.2 → v0.3.0-rc.3 → v0.3.0-rc.4 → v0.4.0-alpha.1** 四节全部 40 条（含 prerelease 的 v0.4.0-alpha.1 节）。
- 逐条对照本次插件用到的 surface（`ctx.tools` 注册、`systemPrompt`、`ctx.on`/`onEvent` 的 `agent/pre-step` / `session/event` / `tools/result` 等、`ctx.webServer`、client slots）：
  - 未用 `agentCarrier` / `agentEvents`；未用 `ctx.on()` 布尔第三参（全部 2 参数调用）；未用 workspace 存储域、`session.fork`、`agent/request-error`、`ChatSnapshot.legacy`、`compactionRetries`、`minSummaryTokens`、`tool-registry-selector`、`subagent results`、`credentials`、`auxiliary-model`、pi-ai 目录。
  - 结论：**没有触及插件 surface 的 breaking item，只有版本声明过期（stale declaration）**。
- 修复：`engines.dsh` 上界 `<0.4.0-0` → `<0.5.0-0`（DSH 用 `semver.satisfies(v, range, {includePrerelease:true})`，该范围接受 0.4.0-alpha.1，也保留 0.2.1-rc.2 起的旧版本）。
- 安装后 `plugin_manager list_bundles`：`dsh-cognition-engine@0.16.69`，`enabled:true`、`installed:true`、`error` 已消失、`rows: [cognition-engine]`。

## ctxt-00001 六步门禁（按顺序，全部实跑）

### ① 卸载验证 ✅

沙箱 `_work/release-0.16.69/uninstall-check`（临时 workspace + 临时数据目录 `DSH_COGNITION_DATA_DIR`；Windows PowerShell 5.1 跑 `scripts/uninstall-cleanup.ps1`）→ exit 0：移除沙箱 4 个数据文件 + `.snapshots` + `data` 目录；AGENTS.md 的「## 九、认知引擎」段被摘掉，剩 `# Test Workspace\n\nkeep me\n`。真实 `C:\Users\<user>\.dsh\cognition-engine\cognition-state.json` 仍在（未动）。

### ② 兼容性检查 ✅

`npm run eval` → exit 0：功能 16/16；打包检查 + 兼容性 7 项全过（见上方指南核对）。

### ③ 代码优化（构建/类型/语法/测试） ✅

- `npm run build` → exit 0
- `npx tsc -p tsconfig.json --noEmit` → exit 0
- `node --check client.js` → exit 0
- `npm test` → **All tests passed! (843 passed)**

### ④ README 覆盖检查 ✅

- README `已验证环境` 更新为 DSH **0.4.0-alpha.1**、v0.16.69；
- 计数：模块 140（138 运行时）、测试 843、index.ts 2,894 行（上批已改，`npm run check:docs` 0 项失败）；
- CMP 相关变更在 README 已由上一轮 + 本轮改好（结构不变）；`npm run check:docs` → exit 0。

### ⑤ 一键安装验证 ✅（真实 desktop profile）

`node scripts/deploy.mjs` → exit 0（`_work/release-0.16.69/deploy.log`）：

- `[1/6] npm run build` → `[2/6] npm pack` → `dsh-cognition-engine-0.16.69.tgz`（901 KB，JSON 无 BOM）
- `[4/6]` profile 依赖 → `file:<workspace>/cognition-engine/dsh-cognition-engine-0.16.69.tgz`
- `[5/6]` 哈希自检：**142 个文件一致 142 / 不一致 0 / 缺失 0**；`CLIENT_BUILD = 2026-12-24 00:45`；版本 0.16.69
- `[7/7]` profile bundles 已包含 `dsh-cognition-engine`；`list_bundles` 无 error
- ⚠️ 正在运行的 DSH 进程仍加载的是旧内存代码（部署前它因 incompatible-version 根本没加载）——**需重启 DSH 后才真正加载 0.16.69**

### ⑥ 发布结果

- `npm publish --registry=https://registry.npmjs.org` → exit 0：`+ dsh-cognition-engine@0.16.69`；package size 922.3 kB / unpacked 2.6 MB / **287 files**；shasum `fa25245c66ae3896fac11248729e3be1cdc7f89c`
- 发布前 registry latest = 0.16.68；发布命令输出 `Publishing to https://registry.npmjs.org/ with tag latest and public access`

## 未做 / 边界

- **重启前无法确认 0.4.0-alpha.1 上真的跑起来**：deploy 后 `cordis_inspect Tool.listTools` 里还没有 cognition 工具（进程没重启）。需要用户重启后复测（10 工具、面板、`cognition_recall`）。
- 只在 Windows + Node 22.23.2 + DSH 0.4.0-alpha.1 上验证；旧宿主（0.2.x/0.3.x）未重跑。
- 上一版 0.16.68 之前未在 0.4.0-alpha.1 上跑过（当时 0.3.0-rc.2）。

## 传播复核 + git

- 16:32 UTC（00:32 CST）registry `dist-tags.latest` = **0.16.69**；再发一次报 E409 `Cannot publish over previously staged version "0.16.69"`（版本已占据）。
- `git push origin main` → 成功，`origin/main` = `b223ede`（release commit）。
