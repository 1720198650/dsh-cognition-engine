#!/usr/bin/env node
/**
 * scripts/deploy.mjs — 一键部署（DEPLOY-01）
 *
 * ## 为什么要有这个脚本
 *
 * 2026-11-28 发 0.15.0 那天，同一个「改了但没生效」的问题发生了**两次**：
 *
 * 1. 改了源码没 build/pack/install → 用户说「这不还是在吗」
 * 2. 重装了但页面还是旧的 → 用户说「依然还在」
 *
 * 两次都是**手工五步**（build → pack → 清 store → install → 重启）里
 * 某一步漏了，或者「做了但没验证」。
 *
 * ## 这个脚本的核心不是「做完五步」，是**第 6 步：哈希自检**
 *
 * 文件时间对、包版本对，**都不能证明内容对**——pnpm store 会按
 * 「包名+版本」复用缓存，同版本号不重新解包（实测踩过）。
 *
 * 所以最后必须逐个比对：**repo 里的 lib/*.js 和 client.js
 * 与 node_modules 里的同名文件，sha256 是否完全一致**。
 * 有一个不一致就非零退出，并列出是哪些。
 *
 * ## 用法
 *
 *   node scripts/deploy.mjs            # 完整部署
 *   node scripts/deploy.mjs --check    # 只做自检，不部署
 *   node scripts/deploy.mjs --no-install  # build+pack+自检，不动 profile
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = process.env.DSH_PROFILE_DIR ?? join(process.env.USERPROFILE ?? '', '.dsh', 'profiles', 'desktop');
const PKG_NAME = 'dsh-cognition-engine';
const INSTALLED = join(PROFILE, 'node_modules', PKG_NAME);

const args = new Set(process.argv.slice(2));
const CHECK_ONLY = args.has('--check');
const NO_INSTALL = args.has('--no-install');

let step = 0;
const ok = (msg) => console.log(`  ✅ ${msg}`);
const bad = (msg) => console.log(`  ❌ ${msg}`);
const info = (msg) => console.log(`     ${msg}`);

function fail(msg) {
  console.error(`\n❌ 部署失败：${msg}\n`);
  process.exit(1);
}

function run(cmd, argv, opts = {}) {
  try {
    return execFileSync(cmd, argv, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: opts.quiet ? 'pipe' : 'inherit',
      shell: process.platform === 'win32',
    });
  } catch (e) {
    if (opts.tolerate) return '';
    fail(`${cmd} ${argv.join(' ')} 失败：${String(e.message).slice(0, 200)}`);
  }
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * 需要参与自检的文件清单（相对包根目录）。
 *
 * **必须跟 package.json 的 `files` 白名单一致**——打包时排除了
 * `lib/test.js` / `lib/eval.js` / `lib/types/*.d.ts`，如果这里不排除，
 * 自检会误报「缺失 2 个文件」（实测第一次跑就踩到了）。
 */
function manifest(repoRoot) {
  /** 打包时被 `files` 里的 `!` 规则排除的。 */
  const EXCLUDED = new Set(['lib/test.js', 'lib/eval.js']);
  const files = ['package.json', 'dsh-package.json', 'client.js', 'cordis.patch.yml'];
  const libDir = join(repoRoot, 'lib');
  if (existsSync(libDir)) {
    for (const f of readdirSync(libDir)) {
      if (!f.endsWith('.js')) continue;
      const rel = `lib/${f}`;
      if (EXCLUDED.has(rel)) continue;
      files.push(rel);
    }
  }
  return files.filter((f) => existsSync(join(repoRoot, f)));
}

/** 检查一个文本文件前 3 字节是否 BOM。 */
function hasBom(file) {
  const b = readFileSync(file);
  return b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;
}

/* ---------------------------------------------------------------- */
console.log(`\n=== DEPLOY-01 一键部署 ===`);
console.log(`  仓库: ${ROOT}`);
console.log(`  profile: ${PROFILE}\n`);

// ===== 1. build =====
if (!CHECK_ONLY && !NO_INSTALL) {
  step += 1;
  console.log(`[${step}/6] npm run build`);
  run('npm', ['run', 'build']);
  ok('构建完成');
}

// ===== 2. pack + BOM 校验 =====
let tgzPath = '';
if (!CHECK_ONLY) {
  step += 1;
  console.log(`[${step}/6] npm pack`);
  // 清旧 tgz，避免拿错
  for (const f of readdirSync(ROOT)) {
    if (f.startsWith(PKG_NAME) && f.endsWith('.tgz')) {
      rmSync(join(ROOT, f), { force: true });
    }
  }
  const out = run('npm', ['pack'], { quiet: true });
  const name = out.trim().split('\n').filter((l) => l.endsWith('.tgz')).pop();
  if (!name) fail('npm pack 没产出 tgz 文件名');
  tgzPath = join(ROOT, name.trim());
  if (!existsSync(tgzPath)) fail(`tgz 不存在：${tgzPath}`);
  ok(`打包: ${name.trim()} (${(statSync(tgzPath).size / 1024).toFixed(0)} KB)`);

  // BOM 校验（发版踩过的坑：Set-Content -Encoding UTF8 会加 BOM）
  const bomFiles = manifest(ROOT).filter((f) => f.endsWith('.json') && hasBom(join(ROOT, f)));
  if (bomFiles.length > 0) {
    bad(`这些 JSON 带 BOM（DSH 会解析失败）：${bomFiles.join(', ')}`);
    fail('先去 BOM 再部署（用 node 重写，别用 PowerShell Set-Content）');
  }
  ok('JSON 无 BOM');
}

// ===== 3+4+5. 清缓存 → 删旧包 → install =====
if (!CHECK_ONLY && !NO_INSTALL) {
  step += 1;
  console.log(`[${step}/6] 清 pnpm store 缓存`);
  // 同版本号不重新解包（实测坑）
  const storeRoots = [
    join(process.env.USERPROFILE ?? '', 'AppData', 'Local', 'pnpm', 'store'),
    'D:/pnpm-store/v11',
    'C:/pnpm-store/v11',
  ];
  let cleared = 0;
  for (const root of storeRoots) {
    const vDir = existsSync(root) ? root : join(root, '..');
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root)) {
      if (entry.includes('cognition-eng')) {
        rmSync(join(root, entry), { recursive: true, force: true });
        cleared += 1;
      }
    }
    void vDir;
  }
  ok(cleared > 0 ? `清了 ${cleared} 个缓存目录` : '没有需要清的缓存');

  step += 1;
  console.log(`[${step}/6] 删旧包 → pnpm install`);
  if (existsSync(INSTALLED)) {
    rmSync(INSTALLED, { recursive: true, force: true });
  }

  // 把 profile/package.json 里对 $PKG_NAME 的 file: 依赖改指向本次打出来的 tgz。
  //
  // 为什么必须有这一步（2026-12-04 踩到）：升版本号后旧 tgz 被清，但 profile 里
  // 还写着 `file:.../dsh-cognition-engine-0.15.0.tgz`，pnpm install 直接 ENOENT，
  // 整个部署卡在最后一步，而且报错只说「找不到文件」，不看脚本根本不知道是版本没跟着改。
  // 这里统一改写，版本号就只维护 package.json 一处。
  try {
    const profilePkgPath = join(PROFILE, 'package.json');
    if (existsSync(profilePkgPath) && tgzPath.length > 0) {
      const profilePkg = JSON.parse(readFileSync(profilePkgPath, 'utf8'));
      const deps = {
        ...(profilePkg.dependencies ?? {}),
      };
      // 相对仓库根的正斜杠路径（pnpm 在 Windows 上认这个写法）
      const repoRel = relative(PROFILE, tgzPath).split(sep).join('/');
      const want = `file:${repoRel}`;
      if (deps[PKG_NAME] !== want) {
        deps[PKG_NAME] = want;
        profilePkg.dependencies = deps;
        writeFileSync(profilePkgPath, `${JSON.stringify(profilePkg, null, 2)}\n`, 'utf8');
        ok(`profile 依赖已指向 ${want}`);
      }
    }
  } catch (e) {
    bad(`改 profile 依赖失败：${e instanceof Error ? e.message : String(e)}`);
    fail('profile/package.json 改不动，pnpm install 会装到旧版本');
  }

  // 找 pnpm：DSH 自带一份，位置在 <resources>/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs
  //
  // 第一次写这个脚本时踩过：我按 DSH_INSTALL_DIR（.../app.asar/dsh/node_modules/@deepseek-ai/dsh）
  // 往上三级再拼 runtime，结果拼到了 app.asar 里面的虚拟路径，永远不存在。
  // 正确做法是从路径里的 `app.asar` 截断，拿到 resources 目录。
  const findPnpm = () => {
    const installDir = process.env.DSH_INSTALL_DIR ?? '';
    const candidates = [];
    if (installDir.includes('app.asar')) {
      const resources = installDir.split('app.asar')[0];
      candidates.push(join(resources, 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'dist', 'pnpm.mjs'));
    }
    candidates.push(
      'D:/dsh-data/dsh/resources/runtime/primary-runtime/dependencies/pnpm/dist/pnpm.mjs',
      join(process.env.USERPROFILE ?? '', 'AppData', 'Local', 'pnpm', 'pnpm.cjs'),
    );
    for (const c of candidates) {
      if (c.length > 0 && existsSync(c)) return c;
    }
    return '';
  };

  const pnpm = findPnpm();
  if (pnpm.length > 0) {
    info(`用 pnpm: ${pnpm}`);
    try {
      execFileSync(process.execPath, [pnpm, 'install'], { cwd: PROFILE, stdio: 'pipe', encoding: 'utf8' });
    } catch (e) {
      const out = String(e.stdout ?? '') + String(e.stderr ?? '') + String(e.message ?? '');
      fail(`pnpm install 失败：${out.slice(0, 400)}`);
    }
  } else {
    info('没找到 DSH 自带的 pnpm，退回 npm install');
    try {
      execFileSync('npm', ['install'], { cwd: PROFILE, stdio: 'pipe', encoding: 'utf8', shell: true });
    } catch (e) {
      const out = String(e.stdout ?? '') + String(e.stderr ?? '') + String(e.message ?? '');
      fail(`npm install 失败：${out.slice(0, 400)}`);
    }
  }
  ok('安装完成');
}

// ===== 6. 哈希自检（核心）=====
step += 1;
console.log(`[${step}/6] 哈希自检（repo vs node_modules）`);

if (!existsSync(INSTALLED)) {
  fail(`装好的包不存在：${INSTALLED}`);
}

const repoFiles = manifest(ROOT);
const mismatches = [];
const missing = [];
let same = 0;

for (const rel of repoFiles) {
  const repoFile = join(ROOT, rel);
  const instFile = join(INSTALLED, rel);
  if (!existsSync(instFile)) {
    missing.push(rel);
    continue;
  }
  if (sha256(repoFile) === sha256(instFile)) {
    same += 1;
  } else {
    mismatches.push(rel);
  }
}

info(`比对 ${repoFiles.length} 个文件：一致 ${same}，不一致 ${mismatches.length}，缺失 ${missing.length}`);

if (missing.length > 0) {
  bad(`装进去的包缺这些文件：${missing.join(', ')}`);
}
if (mismatches.length > 0) {
  bad(`内容不一致（说明装进去的不是我刚改的）：`);
  for (const m of mismatches) info(`  ${relative(ROOT, join(ROOT, m))}`);
  console.log('');
  console.log('  最常见原因：pnpm store 按「包名+版本」复用缓存，同版本号不重新解包。');
  console.log('  脚本已经清过缓存；如果还这样，检查 profile/package.json 的版本号是否指向新 tgz。');
  fail('自检不通过');
}

if (missing.length > 0 || mismatches.length > 0) fail('自检不通过');
ok(`全部 ${same} 个文件哈希一致`);

// 读 CLIENT_BUILD（方便肉眼确认）
const clientPath = join(INSTALLED, 'client.js');
if (existsSync(clientPath)) {
  const m = /const CLIENT_BUILD = "([^"]+)"/.exec(readFileSync(clientPath, 'utf8'));
  if (m) info(`CLIENT_BUILD = ${m[1]}`);
}

const pkgJson = JSON.parse(readFileSync(join(INSTALLED, 'package.json'), 'utf8'));
info(`版本: ${pkgJson.version}`);

// ===== 7. profile bundles 自检（2026-12-15 踩过的坑）=====
//
// 文件都装对了 ≠ DSH 会加载它：desktop profile 的 package.json 里
// `dsh.profile.bundles` 少了 dsh-cognition-engine 时，重启后插件**根本不加载**
// （patch 报 `entry "cognition-engine" not found`，面板/工具全消失）。
// 只比对 node_modules 哈希发现不了这种「装了但没启用」。
console.log(`\n[7/7] profile bundles 自检`);
{
  const profilePkgPath = join(PROFILE, 'package.json');
  let profilePkg;
  try {
    profilePkg = JSON.parse(readFileSync(profilePkgPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    bad(`读不到或解析不了 ${profilePkgPath}：${e instanceof Error ? e.message : String(e)}`);
    fail('profile/package.json 不可用，无法确认插件会被加载');
  }
  const dsh = profilePkg.dsh !== null && typeof profilePkg.dsh === 'object' ? profilePkg.dsh : (profilePkg.dsh = {});
  const prof = dsh.profile !== null && typeof dsh.profile === 'object' ? dsh.profile : (dsh.profile = {});
  const bundles = Array.isArray(prof.bundles) ? prof.bundles : [];
  if (bundles.includes(PKG_NAME)) {
    ok(`dsh.profile.bundles 已包含 ${PKG_NAME}`);
  } else if (CHECK_ONLY) {
    bad(`dsh.profile.bundles 缺少 ${PKG_NAME} → 重启后插件不会加载`);
    fail('profile 未启用本插件（完整部署会自动补上；--check 不改文件）');
  } else {
    prof.bundles = [...bundles, PKG_NAME];
    try {
      writeFileSync(profilePkgPath, `${JSON.stringify(profilePkg, null, 2)}\n`, 'utf8');
    } catch (e) {
      bad(`补 bundles 失败：${e instanceof Error ? e.message : String(e)}`);
      fail('profile/package.json 写不进去，插件不会被加载');
    }
    ok(`dsh.profile.bundles 原本缺少 ${PKG_NAME}，已补上（重启 DSH 后生效）`);
  }
}

/* ---------------------------------------------------------------- */
console.log(`\n✅ 部署完成。`);
if (!NO_INSTALL && !CHECK_ONLY) {
  console.log(`\n⚠️  还需要重启 DSH 应用，前端 client.js 才会重新加载。`);
  console.log(`   如果重启后界面没变，试 Ctrl+Shift+R 硬刷新。\n`);
} else if (NO_INSTALL) {
  console.log(`   （--no-install：只 build+pack+自检，没动 profile）\n`);
} else {
  console.log(`   （--check：只做自检）\n`);
}
