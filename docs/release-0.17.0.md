# v0.17.0 发版记录（2026-12-29 01:44 CST）

## 版本口径

用户提出「版本可以是 0.2.0 了」。实际未采用 0.2.0，采用 **0.17.0**，原因：

- npm 上 `dsh-cognition-engine` 的 `latest` 已是 **0.16.70**；发布 0.2.0 会让 `latest` 回退到低于现有版本，已安装 0.16.70 的用户不会收到升级提示（dshmarket 的更新判断是 `latest` 必须语义化高于已安装版本）。
- 仓库已存在旧 tag `v0.2.0` / `v0.2.1`（对应 2026-11-01/02 的历史版本），不能复用。
- 因此按语义化版本使用下一 minor：**0.17.0**（发布前已按用户授权继续执行，在最终回复中说明该取舍）。

## 本版内容

**版本特色：双时态记忆 × 受限 RRSI 自演化**（README 文首、dsh-package/package/locale 描述、CHANGELOG 同步改写）：

- 双时态记忆分清「现在为真」与「曾经为真」，旧事实留痕可查；它同时给自演化提供可信的历史与反馈依据。
- 受限 RRSI 自演化闭环：反馈/失败信号 → 候选（准则 retire/revive、技能 add/archive、路径规则、立场规则、人格小改）→ 本地留出回放/校准/门控 → 账本 + 快照 → anytime-valid 监控负信号自动回滚。
- 源码级演化（B）只产 `ready_for_review` 候选补丁；B 开关 `rsiSourceEvolveEnabled` 默认 false；不自动合并/发布。真实数据校准不足时如实 `insufficient`，不宣称收益。
- 11 个新增运行时模块（`feature_mode`、`rsi_ledger`、`rsi_profile`、`rsi_measure`、`rsi_gate`、`auto_gate`、`path_rules`、`stance_guard`、`rsi_evolve`、`rsi_persona`、`rsi_pruner`）+ `rsi_tests.ts`；S13 外部运行器与计划任务脚本。
- S15 前端「升级」观察页（观察组，10 组 / 14 页）；「学习候选」页修复为全量统计/筛选/历史（`pending=0` 有历史时不再显示误报空态）；新增 3 条 POST+JSON body 路由（共 194 条）；`postJson`/`readJsonResponse` 与 `postAction` 显式 JSON body；playbook 回滚后补异步 flush 落盘。
- **1214 贡献**：README 文首、「特别说明 · 作者是 AI」、「Written by an AI」三处写明 **DeepSeek V4.1-Flash（1214）** 完成 S0–S15 受限 RRSI 升级（1017 完成此前主体）。
- **引用**：README 新增「自演化与个人化（RRSI 升级）」表，`docs/references.md` 追加同批引用——RRSI（arXiv:2609.24972v3；google-research/rrsi，Apache-2.0，只借机制未复制代码）、LongMemEval（arXiv:2410.10813）、Hyperband（arXiv:1603.06560）、OpenFeature 规范、HAI Guidelines（CHI 2019，DOI 10.1145/3290605.3300233）；论文/项目数字不作为本插件收益证据。
- **隐私脱敏**：提交前扫描全部待提交文件；把新测试夹具里的 `C:\Users\tce` 改为 `C:\Users\someone`，计划里的真实 home 路径改为 `%USERPROFILE%`，研究笔记里的工作区路径改为 `<workspace>`，旧发版记录里的 `D:/dshgz` 改为 `<workspace>`/`<DSH安装目录>`，`src/user_text.ts` 注释里的工作区路径同样脱敏；工作区真实数据未入库。
- **计数**：TypeScript 模块 152（150 运行时）、HTTP 路由 194、内置工具 11、面板 10 组 / 14 页、测试 874、`index.ts` 4,002 行；零运行时依赖。

## ctxt-00001 六步门禁（按顺序）

### ① 卸载验证 ✅

沙箱 `D:\dshgz\_work\release-0.17.0\uninstall-check`（临时 workspace + 临时数据目录 `DSH_COGNITION_DATA_DIR`；Windows PowerShell 5.1 跑 `scripts/uninstall-cleanup.ps1`，日志 `uninstall-check.log`）→ exit 0：

- 临时数据目录（含 `cognition-state.json`、`cognition-audit.jsonl`、`cognition-learning.json`、`cognition-rsi-ledger.jsonl`、`cognition-rsi-profile.json`、`cognition-source-evolve-latest.json`、`cognition-source-tasks.jsonl`、`cognition-last-injection.json` 等）被整体移除；
- 插件根旁旧文件 `cognition-state.json` / `tasks.json` 被移除；
- 临时 `AGENTS.md` 的「## 九、认知引擎」段被摘掉，剩 `# Test Workspace\n\nkeep me\n`；
- 真实 `C:\Users\tce\.dsh\cognition-engine\cognition-state.json` 的 sha256/大小/mtime 前后一致（未动真实台账）。

### ② 兼容性检查 ✅

- `npm run eval` → exit 0（日志 `_work/release-0.17.0/eval.log`）：功能 **16/16** 通过；打包检查 4 项、兼容性 **7 项**全过（单工具重名、缺 webServer、缺事件/effect、落盘文件损坏、系统提示段/动态上下文注册失败、准则非空注入准则本、准则为空不注入空占位）；判分器自检正常。
- 环境：Node **v22.23.2**；DSH CLI **0.4.0-rc.1**；`package.json` engines `node >=22`、`dsh >=0.2.1-rc.2 <0.5.0-0`；`dependencies: {}` 零运行时依赖。

### ③ 代码优化（构建 / 类型 / 语法 / 测试） ✅

日志 `_work/release-0.17.0/code-check.log`：

- `node --check client.js` → exit 0
- `npm run typecheck` → exit 0
- `tsc -p tsconfig.json --noEmit --noUnusedLocals --noUnusedParameters` → exit 0
- `npm run build` → exit 0
- `npm test` → **All tests passed! (874 passed)**
- `npm run check:docs` → 0 项失败

### ④ README 覆盖检查 ✅

- 文首改为 **「双时态记忆 × 受限 RRSI 自演化」**，两件事作为同一条闭环讲；特性表新增对应行；英文段同步改为 six things / 152 modules / 194 routes / 14 pages；
- 界面表：观察组补「升级」页，学习候选页补 S15 统计/筛选/历史修复说明；
- 已知限制更新为真实情况：真实启动校准 `sampleCount=0 / calibrated=false`（insufficient），此前离线回放 44 holdout ΔS≈0.045、δ≈0.979、区间含 0；S15 已随 0.17.0 发布；
- 参考与致谢新增「自演化与个人化（RRSI 升级，0.17.0）」表；`docs/references.md` 追加 RRSI 升级批次 5 条；README 中旧的 67 篇/10 项目与英文旧计数已清掉，改为指向 `docs/references.md` 的现行说明；
- CHANGELOG 增 `v0.17.0` 条目（含主要参考支撑引用）；
- `npm run check:docs` → exit 0（152 模块 / 194 路由 / 11 工具 / 874 测试 / README 链接 82 条全部存在）。

### ⑤ 一键安装 + 真实入口验收 ✅（附实际边界）

`node scripts/deploy.mjs` → exit 0（日志 `_work/release-0.17.0/deploy.log`）：

- `[1/6]` build → `[2/6]` pack `dsh-cognition-engine-0.17.0.tgz`（1019 KB，JSON 无 BOM）；`[4/6]` profile 依赖指向 `file:D:/dshgz/cognition-engine/dsh-cognition-engine-0.17.0.tgz`，pnpm install 完成；
- `[5/6]` 哈希自检：**154 个文件一致 154 / 不一致 0 / 缺失 0**；`CLIENT_BUILD = 2026-12-29 01:28`；版本 0.17.0；`[7/7]` profile bundles 已包含 `dsh-cognition-engine`。

运行中的 DSH 通过 `plugin_manager` 对 `include:cognition-engine` 执行 **disable → enable**（约 01:32），后端重载为 0.17.0；真实数据目录随后出现新启动写入的 `cognition-rsi-calibration.jsonl`（01:32:35，`calibrated=false`，`sampleCount=0` 原因：本地真实 holdout 样本不足）。

真实 GUI 入口（CUA 操作 DSH 窗口，非纯单测）：

- 点击侧栏「认知引擎」→ 面板打开，显示 `R4 · 2026-12-29 01:30`；
- 点击「升级」：页面真实加载出 `A · 自动状态与最近决策`（画像证据充分 sufficient、证据 3、显式 0；本地校准 未校准（insufficient）· 样本 0；决策记录 petLink/recordOnly；回滚信号区）、`每用户 S_i 维度与证据`、`最近账本与回滚`、`B · 外部自动维护`（B 开关：关闭（默认））；真实数据下未出现空白/报错；
- 点击「学习候选」：真实加载出 总数 **195** / 待审 **0** / 已采用 **133** / 已丢弃 **62** / 事实 **113** / 准则 **82**，提示“当前无待审（自动采用默认开启：已采用 133 / 已丢弃 62）；下面显示历史候选，不是空白。”，并列出最近 100 条已采用历史（含 `已采用 → mem-345-defa5e` 等）及引文；旧的“没有待审候选…等你点头”空态已不存在；
- 点击筛选「已丢弃 62」→ 显示 `丢弃原因：已丢弃…` 行；点击「已采用 133」→ 显示 `已采用 →` 行；
- **边界如实**：由于运行中的应用进程在部署前已加载 `client.js`，GUI 中仍是 01:30 构建标记（与 0.17.0 的 01:28 是同一份 S15 前端代码，仅 `CLIENT_BUILD` 调试时间戳不同）；CUA 对窗口发送 Ctrl+R / F5 / Ctrl+Shift+R 未使客户端重载（仍显示 01:30）。后端已 reload 为 0.17.0；完整重启 DSH 应用后前端会加载 repo 的 01:28 标记。
- 未在真实 B 开关上执行切换（避免改动用户实际 `rsiSourceEvolveEnabled` 设置）；B 开关/回滚的 POST+JSON body 行为由单测（真实路由）与 `client.js` 沙箱渲染点击验收覆盖。

### ⑥ 发布结果

- 本地 commit：`ad504b3` `release: v0.17.0 — 双时态记忆 × 受限 RRSI 自演化 + 升级页 + 学习候选页修复`（117 files changed, 20,740 insertions, 301 deletions）。
- `git push origin main`（经本机 Clash 代理 `127.0.0.1:7897`，直连 github.com:443 被网络阻断）→ 成功 `8a624c0..ad504b3  main -> main`；远程 `refs/heads/main = ad504b3ad7e4ebb4d282b9366cfeae60f7cd5d49`。
- tag `v0.17.0` → 远程 `refs/tags/v0.17.0 = ad504b3`。
- GitHub Release：`https://github.com/1720198650/dsh-cognition-engine/releases/tag/v0.17.0`（id 501247386，created）。
- `npm publish --registry=https://registry.npmjs.org` → exit 0（日志 `_work/release-0.17.0/publish.log`）：
  - `+ dsh-cognition-engine@0.17.0`
  - package size **1.0 MB** / unpacked **3.1 MB** / **311 files**
  - shasum `9b0b29c37f81d1a2bcdcbccfbcfdb24202583565`
  - integrity `sha512-MfgvcfKWTvk/o...1s+S3OzA/kK0A==`
  - 发布日志：`Publishing to https://registry.npmjs.org/ with tag latest and public access`（约 2026-12-29 01:44 CST）
- registry 传播复核（2026-12-29 01:47 CST 左右）：
  - `https://registry.npmjs.org/dsh-cognition-engine` → `dist-tags.latest = 0.17.0`；`time['0.17.0'] = 2026-12-28T17:44:08.463Z`（= 01:44:08 CST）；`versions['0.17.0'].dist.shasum = 9b0b29c37f81d1a2bcdcbccfbcfdb24202583565`（一致）；`npm view dsh-cognition-engine@0.17.0 version` / `dist-tags` 均返回 0.17.0。

## 插件市场核对（发版后）

### DSH Go 插件市场（dsh-go-market）

- 事实：`plugins/dsh-cognition-engine.json` 原 version = **0.16.68**，summary 为旧版“长期记忆”介绍——用户看到的 0.16.68 属实。
- 已做：在 dsh-go-market 主线基础上 fork `1720198650/dsh-go-market`，把该条目更新为 **0.17.0**，summary（中/英）改写为 **双时态记忆 × 受限 RRSI 自演化**，keywords 同步；本地 `npm run check -- plugins/dsh-cognition-engine.json` → **exit 0**（精确 npm tarball 校验，311 files）。
- fork commit：`c32146b4d1c2441b262b94cf6f4cec498b8cba1e`；已向上游提交 PR：**https://github.com/ccch1mneyyy/dsh-go-market/pull/1002**。
- PR 状态（01:47 CST 左右）：`state=open / mergeable=true / mergeable_state=blocked`；检查项 `catalog=success`、`CodeRabbit=success`、`auto-merge=queued`；按仓库说明仍需 **维护者 CODEOWNER 审核 + 合并**，合并后约 10–20 分钟同步到线上/Worker/CDN。**因此当前 dshgo 市场仍是 0.16.68，需等 PR 合并同步后自动变 0.17.0。**

### DSH 插件市场（dsh-market / dshmarket v1.89.1，公开目录 awesome-dsh-plugin）

- 事实：公开目录 `dsh-plugin-catalog` 最新 npm 版本仍为 `2026.1228.42289`（2026-12-28T16:35:27Z，即武汉时间 00:35，早于 01:44 发版）；其中 `dsh-cognition-engine` 的 `versions` 只有 **0.16.70**。
- 真实 GUI 核对：打开「插件市场」→ 搜索 `dsh-cognition-engine`，卡片显示 **v0.16.70**、已安装、旧简介“让 AI 记住你跨会话说过的事，并且分得清哪些已经过期。”——**当前 DSH 插件市场也不是 0.17.0**。
- 原因/后续：dsh-market 每次加载会重新校验公开目录，但目录由 `awesome-dsh-plugin/awesome-dsh-plugin` 的构建工作流（`build-site.yml`：定时 02:23 UTC + 手动 workflow_dispatch；push 触发的构建不重新探测版本）批量探测 npm 后发布；catalog 在发版前最后发布，故尚未包含 0.17.0。**不是本机缓存问题，无法从本仓直接改公开目录；下一次目录构建/探测后会显示 0.17.0**（届时打开『插件市场』重进即会重新拉取）。

## 未做 / 边界（如实）

- 0.2.0 未发布：旧 tag `v0.2.0/v0.2.1` 已存在且 npm `latest` 已是 0.16.70；实际发布 0.17.0（见「版本口径」）。
- 运行中的 DSH 桌面进程未完整重启：后端已重载为 0.17.0，GUI 前端仍是 01:30 调试标记（功能代码与 01:28 相同）；重开应用后加载 01:28 标记与 0.17.0 包。
- 真实数据校准仍未通过：启动记录 `sampleCount=0 / calibrated=false`；此前真实回放 44 holdout 的 ΔS≈0.045、δ≈0.979、区间含 0。无收益宣称。
- 未在真实数据上点 B 开关或执行回滚（避免改用户真实设置/产物）；仅在单测路由与沙箱渲染点击中验证。
- dsh-go-market PR 需第三方维护者审核合并（不能代合并）；dsh-market 公开目录需等其自动构建更新。
- 未重跑 Linux/macOS 与旧宿主；只在 Windows + Node 22.23.2 + DSH 0.4.0-rc.1 上验证。
