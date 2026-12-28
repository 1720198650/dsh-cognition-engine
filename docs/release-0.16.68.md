# v0.16.68 发版记录（2026-12-18 00:04 CST 发布）

基线：v0.16.67（2026-12-17 发布）。本版把 12-17 晚到 12-18 凌晨的 4 项改动一起发出：

- `0cf43cf` ACON-01 段落摘要提示词补强（含 `previousSummary` 接力）+ POT-01 自动化交接卡（`src/handover.ts` + `cognition_clarify` 扩展）
- `11c7d85` 记忆仓库治理（`src/memory_governance.ts`、`scripts/memory-governance.mjs`、`views.ts` 摘要过滤、`routes.ts` 反思封顶）
- `334ba4e` CTX-06b 空档即分段（≥30 分钟先收尾上一段）+ `session/disposed` 收尾
- `63d6db4` 发版提交：版本 0.16.68（package.json / package-lock.json / dsh-package.json）、CHANGELOG、README、`CLIENT_BUILD = 2026-12-18 00:05`

## ctxt-00001 六步门禁（按顺序，全部实跑）

### ① 卸载验证 ✅

沙箱：`_work/release-0.16.68/uninstall-check`（临时脚本目录 + 临时 workspace + 临时数据目录 `DSH_COGNITION_DATA_DIR`，不碰真实数据；用 Windows PowerShell 5.1 跑 `scripts/uninstall-cleanup.ps1`，与上次 0.16.67 不同环境）。

- exit 0：移除沙箱 `cognition-state.json` / `cognition-audit.jsonl` / `cognition-playbook.json` / `tasks.json` / `.snapshots`；移除临时数据目录 `data`；从 sandbox `workspace/AGENTS.md` 摘掉 `## 九、认知引擎` 段（含分隔线），剩 `# Test Workspace\n\nkeep me\n`。
- 真实 `~/.dsh/cognition-engine/cognition-state.json` 仍是 facts 300、archived 0。

### ② 兼容性检查 ✅

`npm run eval` → exit 0：功能 16/16；打包检查（bundle patch / client 半区 / exports / 模块 id / patch name）与兼容性 7 项全过；工具 schema 合计 **1397 / 1400 tokens**。

### ③ 代码优化（构建/类型/语法/测试） ✅

- `npm run build` → exit 0（clean-lib + tsc；`lib/track_segment.js` 等已重编译）
- `npx tsc -p tsconfig.json --noEmit` → exit 0
- `node --check client.js` → exit 0
- `npm test` → **All tests passed! (831 passed)**
- `npm ci --ignore-scripts` → exit 0；之后 `tsc --noEmit` / `npm run eval` / `npm test` 再次全过（831 passed）
- `npm run check:docs` → exit 0（0 项失败）
- `npm run e2e:host`（临时 DSH_HOME + 本机 mock，真宿主两轮）→ 通过

### ④ README 覆盖检查 ✅

README 已覆盖本版每项用户可见变化：`cognition_clarify` 行的 `handover` 说明（目标→…→真实例子十字段、一次一问、复述卡等确认）、`handover` 模块行、`memory_governance` 模块行 + 「记忆仓库治理」功能行（反思不进每轮摘要、每主题封顶 8 条归档、`npm run memory:governance`）、`segment` 行的 CTX-06b 说明（≥30 分钟空档、`session/disposed` 收尾）。数字：模块 139（137 运行时）、路由 191、工具 11、测试 831、`index.ts` 2,853 行；`npm run check:docs` 0 项失败。

### ⑤ 一键安装验证 ✅（真实 desktop profile）

`node scripts/deploy.mjs` → exit 0（日志 `_work/release-0.16.68/deploy.log`）：

- `[1/6] npm run build` 完成；`[2/6] npm pack` → `dsh-cognition-engine-0.16.68.tgz`（893 KB，JSON 无 BOM）
- `[3/6]` 清 pnpm store 缓存 1 项；`[4/6]` 删旧包 → pnpm install，profile 依赖指向 `file:<workspace>/cognition-engine/dsh-cognition-engine-0.16.68.tgz`
- `[5/6]` 哈希自检：比对 **141** 个文件，一致 141 / 不一致 0 / 缺失 0；`CLIENT_BUILD = 2026-12-18 00:05`；版本 0.16.68
- `[7/7]` profile bundles 含 `dsh-cognition-engine`；`node scripts/deploy.mjs --check` → exit 0
- 装入后的 `node_modules/dsh-cognition-engine`：package.json 版本 0.16.68，含 `lib/handover.js`、`lib/memory_governance.js`、`lib/track_segment.js`（含 `closeSegment`），`lib/index.js` 2,482 行为拆后版本。
- 正在运行的 DSH 进程仍是旧内存代码，**需要重启 DSH 才加载 0.16.68**（`client.js` 面板改动需重启/硬刷新）。

### ⑥ 发布结果

- `npm publish --registry=https://registry.npmjs.org` → exit 0：`+ dsh-cognition-engine@0.16.68`；package size 914.2 kB / unpacked 2.6 MB / **285 files**；shasum `6bbec514ad8a1dcbe1496df4f1429972ff0a1e71`（发布命令返回 `Publishing to https://registry.npmjs.org/ with tag latest and public access`）。
- 发布时间：2026-12-18 00:04 CST（在 0.16.67 于 12-17 发布之后，满足「每天最多发一次」）。
- `git push origin main` → 成功，`origin/main` = `63d6db4`；`HEAD` 与 `origin/main` 一致。
- registry 传播复核（2026-12-18 00:11 CST）：`https://registry.npmjs.org/dsh-cognition-engine` 的 `dist-tags` = `{ latest: '0.16.68' }`、`versions['0.16.68']` 存在；`time['0.16.68'] = 2026-12-17T16:10:54.964Z`（= 2026-12-18 00:10:54 CST）；tarball `https://registry.npmjs.org/dsh-cognition-engine/-/dsh-cognition-engine-0.16.68.tgz`；shasum `6bbec514ad8a1dcbe1496df4f1429972ff0a1e71` 与发布输出一致。（发布后约 6 分钟内 packument 仍是 0.16.67/404，属 npm 写入延迟，同 0.16.67 当时。）
- `15fbf22`（本发版记录）已推送到 origin/main。

## 未做 / 边界

- **真实记忆归档 31 条（反思上限 8，发布版脚本 unchanged dry-run）仍未执行**：`cognition-state.json` 仍 archived 0；要动需你确认（退出 DSH 后 `node scripts/memory-governance.mjs --apply`，或改用 `cognition_forget` 软删）。
- 运行中的 desktop 进程未重启（不能从会话内安全重启自身），重启后才会加载 0.16.68。
- ACON-01 / CTX-06b 的真实产出效果未实测（只做了单测 + 日志离线统计）；空档阈值 30 分钟是工程默认（E3），上限 8 也是工程默认。
- Linux/macOS 与旧宿主未验证；只在 Windows + Node 22.23.2 + DSH 0.3.0-rc.2 上跑。
