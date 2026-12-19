#!/usr/bin/env node
/**
 * scripts/check-docs.mjs — README 防漂移检查（单测之外，CI 与发版门禁都可单独跑）
 *
 * 检查两类漂移：
 *   1. 规模数字：TypeScript 模块数、index.ts 行数、HTTP 路由数（routes.ts 里以 route( 开头的调用数）、
 *      内置工具数（dsh-package.json 的 plugin.tools）、测试数（src/test.ts 里 await test( 的次数）
 *      必须和 README 的「规模」表 / 已知限制 / 兼容性段一致。
 *   2. 本地链接：README 里指向仓库内文件的 Markdown 链接，目标必须存在。
 *
 * 用法：node scripts/check-docs.mjs   （失败 exit 1）
 * 注：路由数是静态数 route( 调用（当前结构：每条路由一行、一条 route( 调用）；
 *     实测注册数 191 由 npm test 的 [153] 用真注册再验一遍。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readme = read('README.md');
const failures = [];
const ok = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.log(`  ✗ ${msg}`);
};

// ---- 1. 规模数字 ----
const tsFiles = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.ts')).length;
const runtimeModules = tsFiles - 2; // test.ts / eval.ts 不算运行时模块
const m = /TypeScript 模块 \| \*\*(\d+) 个\*\*（(\d+) 个运行时/.exec(readme);
if (!m) fail('README 规模表缺「TypeScript 模块 | **N 个**（M 个运行时」行');
else {
  if (Number(m[1]) !== tsFiles) fail(`模块数：README ${m[1]}，实际 src/*.ts = ${tsFiles}`);
  else ok(`模块数 ${tsFiles}（${runtimeModules} 个运行时）`);
  if (Number(m[2]) !== runtimeModules) fail(`运行时模块数：README ${m[2]}，实际 ${runtimeModules}`);
}

const indexLines = read('src/index.ts').split('\n').length;
const lm = /单文件 ([\d,]+) 行（2026-12-19/.exec(readme);
if (!lm) fail('README 已知限制缺「单文件 N 行（2026-12-19」');
else if (Number(lm[1].replace(/,/g, '')) !== indexLines) fail(`index.ts 行数：README ${lm[1]}，实际 ${indexLines.toLocaleString('en-US')}`);
else ok(`index.ts 行数 ${indexLines.toLocaleString('en-US')}`);

const routes = (read('src/routes.ts').match(/^\s*route\(/gm) ?? []).length;
const rm = /HTTP 路由 \| \*\*(\d+) 个\*\*/.exec(readme);
if (!rm) fail('README 规模表缺「HTTP 路由 | **N 个**」');
else if (Number(rm[1]) !== routes) fail(`路由数：README ${rm[1]}，routes.ts 里 route( 调用 ${routes}`);
else ok(`HTTP 路由 ${routes}（静态调用数）`);

const manifest = JSON.parse(read('dsh-package.json'));
const toolCount = manifest.plugin?.tools?.length ?? 0;
const tm = /内置工具 \| \*\*(\d+) 个\*\*/.exec(readme);
if (!tm) fail('README 规模表缺「内置工具 | **N 个**」');
else if (Number(tm[1]) !== toolCount) fail(`工具数：README ${tm[1]}，manifest ${toolCount}`);
else ok(`内置工具 ${toolCount} 个`);

const testCount = (read('src/test.ts').match(/await test\(/g) ?? []).length;
const testMentions = [...readme.matchAll(/npm test\*\* \*\*(\d+)\*\*|# (\d+) 项单元测试|\*\*(\d+) \/ \d+\*\*/g)].map((x) => Number(x[1] ?? x[2] ?? x[3]));
const testMismatch = [...new Set(testMentions)].filter((n) => n !== testCount);
if (testMismatch.length > 0) fail(`测试数：README 出现 ${testMismatch.join('/')}，src/test.ts 里 await test( = ${testCount}`);
else ok(`测试数 ${testCount}（README 各处提及一致）`);

// ---- 2. 本地链接存在性 ----
const linkRe = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const missing = [];
let linkCount = 0;
for (const hit of readme.matchAll(linkRe)) {
  const raw = hit[1];
  if (/^(https?:|mailto:|#)/.test(raw)) continue;
  const target = decodeURIComponent(raw.split('#')[0]);
  if (!target) continue;
  linkCount += 1;
  if (!fs.existsSync(path.join(ROOT, target))) missing.push(raw);
}
if (missing.length) fail(`README 本地链接目标不存在（${missing.length}）：${missing.slice(0, 8).join(', ')}`);
else ok(`README 本地链接 ${linkCount} 条目标都存在`);

// ---- 3. 关键能力必须出现在 README（防功能做了没写）----
const required = [
  ['POST 只走 JSON 请求体', /POST 协议/],
  ['/injected 已提交快照', /本轮注入（面板）/],
  ['DNS 钉 IP', /DNS 校验过的 IP/],
  ['真宿主 E2E', /npm run e2e:host/],
  ['deploy 自检 bundles', /dsh\.profile\.bundles/],
  ['卸载脚本 UTF-8 BOM 提示', /uninstall-cleanup\.ps1/],
];
for (const [name, re] of required) {
  if (re.test(readme)) ok(`README 覆盖：${name}`);
  else fail(`README 未提及：${name}`);
}

console.log(failures.length === 0 ? `\n✅ check-docs 通过（${failures.length} 项失败）` : `\n❌ check-docs 失败 ${failures.length} 项`);
process.exit(failures.length === 0 ? 0 : 1);
