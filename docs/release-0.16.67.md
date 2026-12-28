# v0.16.67 发版记录（2026-12-17）

基线：`c95f8e6`（v0.16.66 修复批之后）。本版把 12-14 的 P0/P1/P2 修复与第 1 批可靠性尾巴一起发出。

## 本版提交（main）

- `421c3ed` fix(#10)：POST 参数统一走 JSON 请求体（query → 400 QUERY_NOT_ALLOWED），错误语义 400/405/413/500，500 不回内部细节；client.js `fetchT` 自动把 `postAction('/x?a=1')` 转 JSON body
- `5920e04` fix(第1批)：deploy.mjs 自检 profile `dsh.profile.bundles`；web_fetch 连接钉死已校验 IP（`makePinnedLookup`）；`/injected` 只读已提交快照（`committed/turn/at/systemText/noteText`）；补 4 组测试
- `e55d8c9` test(第1批)：`scripts/e2e-host.mjs` 真宿主多轮 E2E（`npm run e2e:host`）
- 发版提交：版本 0.16.67（package.json / dsh-package.json / package-lock.json 根）、CHANGELOG、README 数字与说明、client.js `CLIENT_BUILD = 2026-12-17 00:45`、lib 重编译

## ctxt-00001 六步门禁（按顺序）

### ① 卸载验证 ✅（发现并修了一个真 bug）

沙箱：`_work/uninstall-check`（临时脚本目录 + 临时 workspace + 临时 `DSH_COGNITION_DATA_DIR`，不碰真实数据）。

- **首次失败**：`scripts/uninstall-cleanup.ps1` 是 UTF-8 **无 BOM**，Windows PowerShell 5.1 按 ANSI 读中文 → 语法错误（`Unexpected token '}'` / `The string is missing the terminator`）。清理没执行。
- **修复**：脚本存为 UTF-8 with BOM（首字节 239,187,191）；顺手把提示里过时的 `@local/cognition-engine` 改成 `dsh-cognition-engine`。
- **复测**：`[removed] .../data`（含 .snapshots）、`[removed] cognition section from .../AGENTS.md`；数据目录已不存在；AGENTS.md 剩 `# Test Workspace\n\nkeep me`（分隔线一并摘掉，其余内容不动）；真实数据目录 `C:\Users\<user>\.dsh\cognition-engine` 文件数 105 → 105（未被碰）。

### ② 兼容性检查 ✅

`npm run eval` → exit 0；功能 16/16；打包检查（bundle patch / client 半区 / exports / 模块 id / patch name）全过；
兼容性 7 项（工具重名、缺 webServer、缺事件/effect、落盘文件损坏、提示段/动态上下文注册失败、准则非空注入、准则本空回退）全过。

### ③ 代码优化（构建/单测/类型/语法） ✅

- `npm run build` → exit 0（clean-lib + tsc，lib 已重编译并入库）
- `npx tsc -p tsconfig.json --noEmit` → exit 0；`--noUnusedLocals --noUnusedParameters` 亦 exit 0
- `node --check client.js` → exit 0
- `npm test` → **All tests passed! (817 passed)**（原 810 + 7：POST 3 / deploy bundles 1 / DNS 钉 IP 2 / 已提交快照 1）
- `npm ci --ignore-scripts` → exit 0（added 8 packages），随后 `tsc --noEmit` / `node src/eval.ts` / `npm test` 再次全过
- 工具 schema 1334 / 预算 1400（未放宽；详见 `npm run eval` 输出）

### ④ README 覆盖检查 ✅

README 已包含本批每项用户可见变化的关键词/表格行（脚本核对）：

| 能力 | README 位置 |
|---|---|
| POST 只走 JSON 体、400/405/413/500 语义 | 运行表「POST 协议」行 |
| `/injected` 已提交快照、未提交 `committed:false` | 运行表「本轮注入（面板）」行 + 「注入段为什么必须同源」段 |
| DNS 钉 IP（连接不再二次解析） | 模块表 `web_fetch` 行 |
| `npm run e2e:host` 真宿主多轮 | 「已验证环境」+「开发」+「质量门禁」 |
| deploy 自检 bundles | 「开发」段安装说明 |
| 测试数 817、index.ts 11,525 行 | 规模/已知限制/质量门禁（测试里也有防漂移断言） |

CHANGELOG 顶部新增 v0.16.67 条目（同时列出 0.16.66 之后未发的内容）。

### ⑤ 一键安装验证 ✅（真实 desktop profile，装完需重启才加载）

`node scripts/deploy.mjs` → exit 0（完整输出见 `_work/deploy-0.16.67.log`）：

- `npm pack` → `dsh-cognition-engine-0.16.67.tgz`（851 KB），JSON 无 BOM
- 清 pnpm store 缓存 1 项；删旧包 → pnpm install；profile 依赖指向 `file:<workspace>/cognition-engine/dsh-cognition-engine-0.16.67.tgz`
- 哈希自检：比对 99 个文件，一致 99 / 不一致 0 / 缺失 0；`CLIENT_BUILD = 2026-12-17 00:45`；版本 0.16.67
- `[7/7] profile bundles 自检`：`dsh.profile.bundles` 已包含 `dsh-cognition-engine`
- `node scripts/deploy.mjs --check` → exit 0
- 安装后 `node_modules/dsh-cognition-engine/package.json` 版本 = 0.16.67

真实宿主契约另由 `npm run e2e:host` 实测（临时 DSH_HOME + 本机 mock，见下）；正在运行的 desktop 进程仍是旧代码，需要重启 DSH 才加载 0.16.67（`client.js` 面板改动也需重启/硬刷新）。

#### 真宿主多轮 E2E（`npm run e2e:host`，2026-12-17 实跑）✅

- 两轮真实 headless CLI 均 exit 0，第二轮 `--session-id` 续同一会话
- mock 模型共收到 3 个主请求（第 1 轮工具步 / 工具结果回填后 / 第 2 轮），每个都带齐 11 个插件工具（tools 总数 35）
- 宿主真执行 `cognition_state`：`tool_result.tool_use_id=toolu_mock_e2e_1`，内容 `{"memory":{"total":0,"current":0,…}}`（非 error）
- 准则正文在模型看到的消息里：每个主请求出现 1 次，单块内 ≤1；第 2 轮请求仍带着它（历史快照没丢）
- 会话落盘（zstd 多帧）：4 条 `user/message`，message id 4 条全唯一；1 条 `runtime-context` 快照（宿主物化），其中准则正文恰好 1 次；3 条 `assistant/message`

### ⑥ 发布结果（2026-12-17 复核）

- `npm publish --registry=https://registry.npmjs.org` → `+ dsh-cognition-engine@0.16.67`，exit 0；package 871.1 kB / unpacked 2.5 MB / 200 files；shasum `eb6c8a3c0f6a8968acb0e068cc3b6eb1c9cc8faf`
- registry 复核（发布后头几十秒查还是 404/latest 0.16.66，等传播完成后才写入）：`npm view dsh-cognition-engine@0.16.67 version` → `0.16.67`；`dist-tags` → `{ latest: '0.16.67' }`；registry JSON `time['0.16.67'] = 2026-12-16T16:29:36.254Z`（上海时间 12-17 00:29）
- `git push origin main`（发布提交）→ `b53058e..4fd4338 main -> main` 成功
- 发布提交之后 main 上还有第 2/3/4 批的 9 个提交（见 `docs/review-2026-12-17.md`）：2026-12-17 21:57 用户重新登录 GitHub 后 `git push origin main` 成功（`4fd4338..c35bee7 main -> main`）；同一次推送触发的 GitHub Actions run `50069545952` 结论 `success`。这些提交不在 0.16.67 的 npm 包里。

## 未做 / 边界

- 第 2 批（拆 `index.ts`）、第 3 批（CI/check-docs/评测集）、第 4 批（复评）不在本版 npm 包范围内，已在发布提交之后的本地提交里推进（详见 `docs/review-2026-12-17.md`；其中评测集≥5 期因数据只有 1 期未做）。
- Linux/macOS 与旧宿主未验证；Windows + Node 22.23.2 + DSH 0.3.0-rc.2 实测。
- desktop 正在运行的进程未重启验证（无法从会话内安全重启自身）；重启后按上一份 `review-fixes-2026-12-14.md` 的方法可复核面板「已提交快照」显示。
