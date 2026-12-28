#!/usr/bin/env node
/**
 * scripts/source-evolve/run.mjs — B 外部自动维护运行器（S13）
 *
 * 用法：
 *   node scripts/source-evolve/run.mjs --tick     单次扫描（计划任务用）
 *   node scripts/source-evolve/run.mjs --watch    循环扫描（开发用）
 *
 * 开关：只读 dataDir（DSH_COGNITION_DATA_DIR 或 ~/.dsh/cognition-engine）下
 *   cognition-settings.json 的 rsiSourceEvolveEnabled。
 *   - false（或缺失/损坏）：立即退出；不读队列、不调模型、不建候选目录。
 *   - true：按 §3.11 队列自动 claim 一个 pending 任务 → 隔离 worktree → 基线与回归
 *     → 调宿主已配置 coding agent（dsh headless，经环境 DSH_SOURCE_EVOLVE_AGENT_CMD 可覆盖）
 *     → 产出 candidate.patch/report.md/manifest.json → 只有 ready_for_review 写通知 sink。
 * 不提交/推送/合并/发版；不生成新运行时依赖。
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const DATA_DIR = resolve(process.env.DSH_COGNITION_DATA_DIR || join(homedir(), '.dsh', 'cognition-engine'));
const SETTINGS_FILE = join(DATA_DIR, 'cognition-settings.json');
const QUEUE_FILE = join(DATA_DIR, 'cognition-source-tasks.jsonl');
const QUEUE_LOCK = `${QUEUE_FILE}.lock`;
const SINK_FILE = join(DATA_DIR, 'cognition-source-evolve-latest.json');
const WORK_ROOT = resolve(process.env.DSH_SOURCE_EVOLVE_WORK || join(REPO_ROOT, '_work', 'source-evolve'));
const LOG = (...args) => process.stderr.write(`[source-evolve] ${args.join(' ')}\n`);

function nowMs() {
  return Date.now();
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

/* ------------------------- 开关（先于队列读取） ------------------------- */

export function readToggle(settingsFile = SETTINGS_FILE) {
  try {
    if (!existsSync(settingsFile)) return false;
    const raw = JSON.parse(readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, ''));
    if (raw === null || typeof raw !== 'object') return false;
    return raw.rsiSourceEvolveEnabled === true;
  } catch {
    return false;
  }
}

/* ------------------------- 队列（与 TS 运行时同一 JSONL 契约） ------------------------- */

function withQueueLock(fn) {
  mkdirSync(dirname(QUEUE_LOCK), { recursive: true });
  let fd;
  const start = Date.now();
  while (Date.now() - start < 5000) {
    try {
      fd = openSync(QUEUE_LOCK, 'wx');
      break;
    } catch {
      try {
        if (Date.now() - statSync(QUEUE_LOCK).mtimeMs > 30000) {
          unlinkSync(QUEUE_LOCK);
          continue;
        }
      } catch {
        /* ignore */
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  if (fd === undefined) throw new Error('queue lock busy');
  try {
    return fn();
  } finally {
    try {
      closeSync(fd);
    } catch {
      /* ignore */
    }
    try {
      unlinkSync(QUEUE_LOCK);
    } catch {
      /* ignore */
    }
  }
}

function readTasks() {
  try {
    if (!existsSync(QUEUE_FILE)) return [];
    const map = new Map();
    for (const line of readFileSync(QUEUE_FILE, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const task = JSON.parse(t);
        if (task && typeof task.id === 'string' && task.version === 1 && typeof task.status === 'string') map.set(task.id, task);
      } catch {
        /* 坏行容错 */
      }
    }
    return [...map.values()];
  } catch {
    return [];
  }
}

function appendTaskUnlocked(task) {
  mkdirSync(dirname(QUEUE_FILE), { recursive: true });
  appendFileSync(QUEUE_FILE, `${JSON.stringify(task)}\n`, 'utf8');
}

function claimNext(runnerId) {
  return withQueueLock(() => {
    const now = nowMs();
    const all = readTasks();
    for (const t of all) {
      if (t.status === 'claimed' && t.claimedAt !== undefined && now - t.claimedAt > 60 * 60 * 1000) {
        const updated = {
          ...t,
          status: t.attempts >= (t.limits?.maxAttempts ?? 2) ? 'failed' : 'pending',
          lastError: 'claimed 超时回收',
          updatedAt: now,
        };
        appendTaskUnlocked(updated);
      }
    }
    const fresh = readTasks();
    const pending = fresh
      .filter((t) => t.status === 'pending' && (!t.expiresAt || t.expiresAt > now))
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const pick = pending[0];
    if (!pick) return null;
    if ((pick.attempts ?? 0) >= (pick.limits?.maxAttempts ?? 2)) {
      appendTaskUnlocked({ ...pick, status: 'failed', lastError: 'attempts 达到上限', updatedAt: now });
      return null;
    }
    const claimed = { ...pick, status: 'claimed', claimedBy: runnerId, claimedAt: now, attempts: (pick.attempts ?? 0) + 1, updatedAt: now };
    appendTaskUnlocked(claimed);
    return claimed;
  });
}

function updateTask(id, patch) {
  withQueueLock(() => {
    const cur = readTasks().find((t) => t.id === id);
    if (!cur) return;
    appendTaskUnlocked({ ...cur, ...patch, updatedAt: nowMs() });
  });
}

/* ------------------------- 子进程与命令 ------------------------- */

function runCommand(cmd, args, options = {}) {
  const { cwd, env, timeoutMs = 120000, input } = options;
  return new Promise((resolvePromise) => {
    let child;
    try {
      // Windows 上 .cmd/.bat（npm.cmd）需要经 shell 启动，否则 Node spawn 报 EINVAL
      const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
      child = spawn(cmd, args, {
        cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: useShell,
      });
    } catch (error) {
      resolvePromise({ ok: false, code: -1, signal: null, stdout: '', stderr: String(error?.message ?? error), timedOut: false });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const cap = (buf) => {
      if (buf.length < 200000) return buf;
      return buf.slice(0, 200000) + '\n…[truncated]\n';
    };
    child.stdout.on('data', (d) => {
      stdout = cap(stdout + d.toString());
    });
    child.stderr.on('data', (d) => {
      stderr = cap(stderr + d.toString());
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        } else {
          try {
            process.kill(-child.pid, 'SIGKILL');
          } catch {
            child.kill('SIGKILL');
          }
        }
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolvePromise({ ok: false, code: -1, signal: null, stdout, stderr: stderr + String(error?.message ?? error), timedOut });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolvePromise({ ok: code === 0 && !timedOut, code: code ?? -1, signal, stdout, stderr, timedOut });
    });
    if (input !== undefined) {
      try {
        child.stdin.end(input, 'utf8');
      } catch {
        /* ignore */
      }
    } else {
      try {
        child.stdin.end();
      } catch {
        /* ignore */
      }
    }
  });
}

async function git(args, cwd, timeoutMs = 60000) {
  return runCommand('git', args, { cwd, env: process.env, timeoutMs });
}

function summarize(result) {
  const tail = (s, n = 2000) => (s.length > n ? '…\n' + s.slice(-n) : s);
  return {
    ok: result.ok,
    code: result.code,
    timedOut: result.timedOut,
    stdoutTail: tail(result.stdout || ''),
    stderrTail: tail(result.stderr || ''),
  };
}

const BASELINE_COMMANDS = [
  { name: 'typecheck', cmd: 'npm', args: ['run', 'typecheck'] },
  { name: 'test', cmd: 'npm', args: ['test'] },
  { name: 'build', cmd: 'npm', args: ['run', 'build'] },
  { name: 'check:docs', cmd: 'npm', args: ['run', 'check:docs'] },
];

function npmCommand(name) {
  return process.platform === 'win32' ? `${name}.cmd` : name;
}

function sanitizedAgentEnv(agentDataDir) {
  const allow = [
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'COMSPEC', 'ComSpec', 'windir', 'WINDIR',
    'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramFiles', 'ProgramFiles(x86)',
    'DSH_HOME', 'DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_WEB_URL', 'DSH_SOURCE_EVOLVE_MODEL',
    'ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL', 'OPENAI_BASE_URL',
    'ELECTRON_RUN_AS_NODE',
  ];
  const out = {};
  for (const key of allow) if (process.env[key] !== undefined) out[key] = process.env[key];
  // 隔离 dataDir：agent 不读写用户 dataDir
  out.DSH_COGNITION_DATA_DIR = agentDataDir;
  return out;
}

function splitCommand(value) {
  // 仅支持简单空格/引号分割；默认 dsh headless
  const dshBin = process.platform === 'win32' ? 'dsh.cmd' : 'dsh';
  const raw = value || `${dshBin} --profile headless --permission-mode workspace-write --approval-policy never --json -`;
  const out = [];
  let cur = '';
  let quote = null;
  for (const ch of raw) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const FORBIDDEN_CHANGE = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|npm-shrinkwrap\.json|\.env(\.|$)|.*\.(pem|key|pfx|p12))$/i;
const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{12,}/,
  /gh[pousr]_[A-Za-z0-9]{16,}/,
  /AKIA[0-9A-Z]{12,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:api[_-]?key|secret|token|password|passwd)\s*[:=]\s*['"]?[A-Za-z0-9_\-./+]{12,}/i,
];
const MAX_PATCH_BYTES = 1024 * 1024;

function isTestPath(file) {
  return /(^|\/)(test|tests|__tests__)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$|^src\/test\.ts$/i.test(file);
}

function validatePatch(patchText, changedFiles) {
  const problems = [];
  if (Buffer.byteLength(patchText, 'utf8') > MAX_PATCH_BYTES) problems.push(`补丁超过 ${MAX_PATCH_BYTES} 字节上限`);
  if (patchText.includes('Binary files ') || patchText.includes('GIT binary patch')) problems.push('补丁包含二进制文件变更');
  for (const re of SECRET_PATTERNS) if (re.test(patchText)) problems.push('补丁疑似包含密钥/凭据');
  for (const file of changedFiles) {
    if (file.includes('..') || file.startsWith('/') || /^[A-Za-z]:/.test(file)) problems.push(`非法路径：${file}`);
    if (FORBIDDEN_CHANGE.test(file)) problems.push(`禁止修改锁文件/环境/密钥文件：${file}`);
    if (file === 'package.json' && /^[-+]\s*"version"\s*:/m.test(patchText)) problems.push('禁止修改 package.json 版本');
  }
  // 禁止修改/删除既有测试：测试文件里出现删除行即拒绝
  const sections = patchText.split(/^diff --git /m).slice(1);
  for (const section of sections) {
    const m = section.match(/^a\/(\S+) b\/(\S+)/);
    const file = m ? m[2] : '';
    if (!isTestPath(file)) continue;
    const removed = section.split(/\r?\n/).filter((l) => l.startsWith('-') && !l.startsWith('---'));
    if (removed.length > 0) problems.push(`既有测试被修改/删除（${file} 删除 ${removed.length} 行）`);
  }
  return problems;
}

function writeJsonAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${nowMs()}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  renameSync(tmp, file);
}

function writeFileAtomic(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${nowMs()}`;
  writeFileSync(tmp, content, 'utf8');
  renameSync(tmp, file);
}

function makeReport(task, manifest, commandLog, patchText) {
  const lines = [];
  lines.push(`# 源码候选报告（S13 外部运行器）`);
  lines.push('');
  lines.push(`- 任务：${task.id}`);
  lines.push(`- 目标：${task.goal}`);
  lines.push(`- baseCommit：${manifest.baseCommit}`);
  lines.push(`- 候选状态：${manifest.candidateState}`);
  lines.push(`- 候选包：candidate.patch / manifest.json / report.md`);
  lines.push('');
  lines.push('## 基线命令（隔离 worktree，改动前）');
  for (const c of commandLog.baseline) lines.push(`- ${c.name}: ${c.ok ? '通过' : '失败'}（code=${c.code}）`);
  lines.push('');
  lines.push('## 候选改动后命令');
  for (const c of commandLog.after) lines.push(`- ${c.name}: ${c.ok ? '通过' : '失败'}（code=${c.code}${c.timedOut ? ', timeout' : ''}）`);
  lines.push('');
  lines.push('## 改动文件');
  for (const f of manifest.changedFiles) lines.push(`- ${f}`);
  lines.push('');
  lines.push('## 验证与限制');
  lines.push('- 候选仅产出补丁供人审；运行器不提交、不推送、不合并、不发版。');
  lines.push('- 报告只保留命令尾部摘要与文件清单，不含用户数据原文/密钥。');
  lines.push(`- patchHash：${manifest.patchHash}`);
  if (manifest.failureReason) lines.push(`- 失败原因：${manifest.failureReason}`);
  lines.push('');
  lines.push('## 命令输出摘要（截断）');
  for (const c of [...commandLog.baseline, ...commandLog.after]) {
    lines.push(`### ${c.name}（${c.ok ? 'ok' : 'fail'}）`);
    lines.push('```');
    lines.push((c.stdoutTail || '').slice(-1500));
    lines.push((c.stderrTail || '').slice(-1000));
    lines.push('```');
  }
  if (patchText.length > 0) {
    lines.push('');
    lines.push(`补丁字节数：${Buffer.byteLength(patchText, 'utf8')}（正文见 candidate.patch）`);
  }
  return lines.join('\n') + '\n';
}

async function hashText(text) {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 处理一个已 claim 的任务：产出候选包 / 失败报告并回写队列状态。 */
async function processTask(task, runnerId) {
  const taskId = String(task.id).replace(/[^A-Za-z0-9._-]/g, '_');
  // worktree 与候选包分开：清理 worktree 后候选包仍保留在 _work/source-evolve/<id>/candidate/
  const workDir = join(WORK_ROOT, taskId, 'repo');
  const candidateDir = join(WORK_ROOT, taskId, 'candidate');
  const startedAt = nowMs();
  const manifest = {
    taskId: task.id,
    baseCommit: '',
    changedFiles: [],
    commands: [],
    candidateState: 'draft',
    attempt: task.attempts ?? 1,
    model: process.env.DSH_SOURCE_EVOLVE_MODEL || 'default-headless-profile',
    time: { startedAt, endedAt: null, durationMs: 0 },
    cost: { tokens: null, estimatedCost: null, note: '未采集精确 token/费用；不宣称成本收益' },
    patchHash: '',
    risk: { level: 'unknown', notes: ['候选未经人审，禁止自动合并'] },
    rollback: '放弃 candidate.patch 并删除 _work/source-evolve/<id>/；主仓未改动',
    testsBaseline: { passed: false },
    testsAfter: { passed: false },
    failureReason: '',
  };
  const commandLog = { baseline: [], after: [] };
  let patchText = '';
  let agentResult = null;
  let workAdded = false;
  let keepWork = process.env.DSH_SOURCE_EVOLVE_KEEP === '1';

  const finish = async (state, failureReason = '') => {
    manifest.candidateState = state;
    manifest.failureReason = failureReason;
    manifest.time.endedAt = nowMs();
    manifest.time.durationMs = manifest.time.endedAt - startedAt;
    manifest.patchHash = patchText ? await hashText(patchText) : '';
    mkdirSync(candidateDir, { recursive: true });
    writeFileAtomic(join(candidateDir, 'candidate.patch'), patchText || '');
    writeJsonAtomic(join(candidateDir, 'manifest.json'), manifest);
    writeFileAtomic(join(candidateDir, 'report.md'), makeReport(task, manifest, commandLog, patchText));
    if (state === 'ready_for_review') {
      updateTask(task.id, { status: 'completed', resultRef: relative(REPO_ROOT, join(candidateDir, 'manifest.json')).replace(/\\/g, '/') });
      writeJsonAtomic(SINK_FILE, {
        taskId: task.id,
        at: nowMs(),
        candidateState: 'ready_for_review',
        notification: 'ready_for_review',
        manifestPath: join(candidateDir, 'manifest.json'),
        patchPath: join(candidateDir, 'candidate.patch'),
        reportPath: join(candidateDir, 'report.md'),
        changedFiles: manifest.changedFiles,
        baseCommit: manifest.baseCommit,
        patchHash: manifest.patchHash,
      });
      LOG(`任务 ${task.id} 候选就绪（ready_for_review），已写通知 sink`);
    } else {
      updateTask(task.id, { status: 'failed', lastError: failureReason || `candidate state ${state}`, resultRef: join(candidateDir, 'report.md') });
      LOG(`任务 ${task.id} 失败：${failureReason || state}（不写通知 sink）`);
    }
    if (workAdded && !keepWork) {
      await git(['worktree', 'remove', '--force', workDir], REPO_ROOT, 60000);
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
      await git(['worktree', 'prune'], REPO_ROOT, 30000);
    } else if (!workAdded) {
      // 未建 worktree 前失败：只清理候选外的临时目录由后续保留
    }
    return manifest;
  };

  try {
    mkdirSync(WORK_ROOT, { recursive: true });
    // 清理同 task 旧目录（幂等/崩溃恢复）
    if (existsSync(workDir)) {
      await git(['worktree', 'remove', '--force', workDir], REPO_ROOT, 60000).catch(() => undefined);
      try {
        rmSync(workDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
    const head = await git(['rev-parse', '--short', 'HEAD'], REPO_ROOT, 30000);
    const baseCommit = (task.target && task.target.baseCommit) || (head.ok ? head.stdout.trim() : '');
    if (!baseCommit) return await finish('failed', '无法确定 baseCommit（任务未给且主仓 git rev-parse HEAD 失败）');
    manifest.baseCommit = baseCommit;
    const wt = await git(['worktree', 'add', '--detach', workDir, baseCommit], REPO_ROOT, 120000);
    if (!wt.ok) return await finish('failed', `创建隔离 worktree 失败：${wt.stderr.trim().slice(0, 300)}`);
    workAdded = true;
    // node_modules 只读链接/复制（不联网装依赖）
    const mainNodeModules = join(REPO_ROOT, 'node_modules');
    if (existsSync(mainNodeModules) && !existsSync(join(workDir, 'node_modules'))) {
      try {
        const type = process.platform === 'win32' ? 'junction' : 'dir';
        const { symlinkSync } = await import('node:fs');
        symlinkSync(mainNodeModules, join(workDir, 'node_modules'), type);
      } catch {
        /* 链接失败则基线命令会失败并如实报告 */
      }
    }
    // 先基线
    const baseEnv = { ...process.env, DSH_COGNITION_DATA_DIR: join(WORK_ROOT, taskId, 'agent-data') };
    for (const command of BASELINE_COMMANDS) {
      const result = await runCommand(npmCommand(command.cmd), command.args, { cwd: workDir, env: baseEnv, timeoutMs: 600000 });
      const summary = { name: command.name, ...summarize(result) };
      commandLog.baseline.push(summary);
      manifest.commands.push({ phase: 'baseline', ...summary });
    }
    manifest.testsBaseline = { passed: commandLog.baseline.every((c) => c.ok), commands: commandLog.baseline.map((c) => ({ name: c.name, ok: c.ok, code: c.code })) };
    if (!manifest.testsBaseline.passed) {
      return await finish('failed', '基线命令未通过（环境/基线失败，不算候选失败；未生成补丁）');
    }
    // 基线命令（尤其 build）可能重新生成受版本控制的 lib/ 产物；在调用 agent 前恢复到干净的 baseCommit，
    // 避免把基线环境噪声带进候选补丁。保留 node_modules 只读链接。
    await git(['reset', '--hard', baseCommit], workDir, 60000);
    await git(['clean', '-fd', '-e', 'node_modules'], workDir, 60000);
    manifest.candidateState = 'draft';

    // 调宿主已配置 coding agent（默认 dsh headless；隔离 cwd；stdin 任务；非交互）
    const agentCmd = splitCommand(process.env.DSH_SOURCE_EVOLVE_AGENT_CMD);
    const agentPrompt = [
      `你在隔离的仓库副本（worktree）里工作，cwd=${workDir}。`,
      '只做任务要求的改动；不改既有测试（可新增回归测试）；不改 package.json 版本/锁文件；不提交/推送/合并/发布。',
      '',
      `任务：${task.goal}`,
      `目标组件：${task.target?.component ?? 'unknown'}；failureSignature=${task.failureSignature}`,
      `验收：${(task.acceptanceTests || []).join(' / ')}`,
      '',
      '完成后简述改动与测试结果。',
    ].join('\n');
    const agentDataDir = join(WORK_ROOT, taskId, 'agent-data');
    mkdirSync(agentDataDir, { recursive: true });
    const timeoutMs = Math.min(task.limits?.timeoutMs ?? 20 * 60 * 1000, 30 * 60 * 1000);
    agentResult = await runCommand(agentCmd[0], agentCmd.slice(1), {
      cwd: workDir,
      env: sanitizedAgentEnv(agentDataDir),
      timeoutMs,
      input: agentPrompt,
    });
    manifest.commands.push({ phase: 'agent', name: agentCmd[0], ...summarize(agentResult) });
    if (!agentResult.ok) {
      return await finish('failed', agentResult.timedOut ? 'coding agent 超时（已终止进程树）' : `coding agent 调用失败（code=${agentResult.code}）；如需审批/无可用 headless profile 按失败处理，不挂起`);
    }

    // 采集改动（仅 worktree）
    const status = await git(['status', '--porcelain'], workDir, 30000);
    const changed = status.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => l.replace(/^[A-Z? ]+\s+/, '').replace(/^"|"$/g, ''));
    if (changed.length === 0) {
      return await finish('failed', 'coding agent 未产生任何改动（candidateState=failed）');
    }
    // 构建产物 lib/ 不进入候选补丁（只收真实源码/脚本改动；防止 agent 跑 build 生成噪声）
    await git(['checkout', '--', 'lib'], workDir, 30000);
    await git(['add', '-A'], workDir, 30000);
    const staged = await git(['diff', '--cached', '--name-only'], workDir, 30000);
    manifest.changedFiles = staged.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (manifest.changedFiles.length === 0) {
      return await finish('failed', '扣除构建产物后无源码改动（candidateState=failed）');
    }
    const diff = await git(['diff', '--cached', '--no-color'], workDir, 60000);
    patchText = diff.stdout;
    const problems = validatePatch(patchText, manifest.changedFiles);
    if (problems.length > 0) {
      patchText = '';
      return await finish('failed', `候选补丁未通过安全/范围校验：${problems.join('；')}`);
    }

    // 回归命令
    for (const command of BASELINE_COMMANDS) {
      const result = await runCommand(npmCommand(command.cmd), command.args, { cwd: workDir, env: baseEnv, timeoutMs: 600000 });
      const summary = { name: command.name, ...summarize(result) };
      commandLog.after.push(summary);
      manifest.commands.push({ phase: 'after', ...summary });
    }
    manifest.testsAfter = { passed: commandLog.after.every((c) => c.ok), commands: commandLog.after.map((c) => ({ name: c.name, ok: c.ok, code: c.code })) };
    if (!manifest.testsAfter.passed) {
      return await finish('failed', '候选改动后回归命令未全部通过（candidateState=failed）');
    }
    return await finish('ready_for_review');
  } catch (error) {
    return await finish('failed', `运行器异常：${error?.message ?? error}`);
  }
}

/* ------------------------- 入口 ------------------------- */

export async function tick() {
  // 开关 false：立即退出，不读队列/不调模型/不建候选目录
  if (!readToggle()) {
    LOG('rsiSourceEvolveEnabled=false（或设置缺失/损坏）：立即退出，不读队列/不调模型/不建候选目录');
    return { ran: false, reason: 'toggle-off' };
  }
  const runnerId = `runner-${process.pid}-${nowMs()}`;
  const task = claimNext(runnerId);
  if (!task) {
    LOG('队列无可 claim 的 pending 任务');
    return { ran: true, reason: 'no-task' };
  }
  LOG(`已 claim 任务 ${task.id}（priority=${task.priority} attempts=${task.attempts}）`);
  try {
    const manifest = await processTask(task, runnerId);
    return { ran: true, reason: manifest.candidateState, taskId: task.id };
  } catch (error) {
    updateTask(task.id, { status: 'failed', lastError: `运行器未捕获异常：${error?.message ?? error}` });
    LOG(`任务 ${task.id} 未捕获异常：${error?.message ?? error}`);
    return { ran: true, reason: 'error', taskId: task.id };
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--tick')) {
    const result = await tick();
    // 失败的候选任务不视为运行器失败？runner tick 本身成功退出即可；异常用非零
    process.exitCode = result.reason === 'error' ? 1 : 0;
    return;
  }
  if (args.includes('--watch')) {
    let stopped = false;
    const stop = () => {
      stopped = true;
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    while (!stopped) {
      await tick();
      await sleep(60000);
    }
    return;
  }
  process.stderr.write('用法：node scripts/source-evolve/run.mjs --tick | --watch\n');
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
