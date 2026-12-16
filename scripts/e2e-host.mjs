#!/usr/bin/env node
/**
 * scripts/e2e-host.mjs — 真宿主多轮端到端验证（不碰真实用户数据/真实模型）
 *
 * 目的：把 2026-12-14/15 手工做过的「真 DSH 加载插件 → 模型请求契约 → 面板数据」验证
 * 固化成一条可重复执行的命令。单测/仿真再多，也替代不了真宿主。
 *
 * 做法：
 *   1. 建一个临时 DSH_HOME（系统临时目录），`dsh --profile headless --help` 让它生成
 *      shipped headless profile；再往 package.json 加 dsh-cognition-engine 依赖 + bundles 项，
 *      node_modules 里放 junction 指向本仓库（不改真实 profile）。
 *   2. 起一个**本机** mock Anthropic Messages（SSE）服务（127.0.0.1 随机端口，不出网）：
 *      第一轮第一次主请求返回 tool_use(cognition_state)，执行完的工具结果回来后再回文本；
 *      其它主请求直接回文本；标题生成等辅助请求回纯文本。
 *   3. 用真实 CLI 跑两轮（第二轮 `--session-id` 续上同一会话）。模型端点用
 *      DEEPSEEK_BASE_URL/DEEPSEEK_API_KEY 指到本机 mock（dummy key，不碰真 key）。
 *   4. 断言（全部来自宿主真实落盘的请求与会话日志，不读插件自报）：
 *      · CLI 两轮都 exit 0；工具真的被宿主执行（请求里出现 cognition_state 的 tool_result）
 *      · 每个主请求 tools 38?（以实际为准）里 11 个插件工具齐全
 *      · 准则正文在模型实际收到的动态段里；同一消息块内只出现一次；第二轮请求仍带着它
 *      · 会话日志里 user/message 的 message id 全部唯一（P0 克隆消息 bug 的回归）
 *      · runtime-context 快照由宿主物化（source.kind==='runtime-context'），不是插件伪造
 *
 * 用法：
 *   node scripts/e2e-host.mjs           # 跑完清理临时目录；失败时保留并打印路径
 *   node scripts/e2e-host.mjs --keep    # 保留临时目录（含全部抓到的请求）便于排查
 *
 * 依赖：本机 DSH 安装（DSH_NODE_EXECUTABLE + DSH_INSTALL_DIR 环境变量，通常由 DSH 提供）；
 * 也可手动指定 DSH_E2E_NODE / DSH_E2E_BIN（指向 bin.js）。
 * 不进入 npm test（它需要真 DSH 安装）；在 CI 里作为可选 job。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEEP = process.argv.includes('--keep');
const RULE = '发版前必须跑完整测试再打包发布';
const TASK1 = '发版前要做什么检查？';
const TASK2 = '那打包之前还要再确认一次吗？';

const nodeExe = process.env.DSH_E2E_NODE || process.env.DSH_NODE_EXECUTABLE || process.execPath;
const binJs = process.env.DSH_E2E_BIN || (process.env.DSH_INSTALL_DIR ? join(process.env.DSH_INSTALL_DIR, 'lib', 'bin.js') : '');
// 注意：DSH_INSTALL_DIR 通常在 app.asar 里——普通 node 的 fs.existsSync 看不见它
// （Electron-as-node 补丁过 asar 读取，所以子进程能跑）。这里只检查环境变量是否给了路径；
// 路径真不对的话，第一次 spawn 会立即报错。
if (!binJs) {
  console.error('E2E 需要本机 DSH 安装：设 DSH_INSTALL_DIR（含 lib/bin.js）或 DSH_E2E_BIN 后重试');
  process.exit(2);
}

let failures = 0;
const ok = (msg) => console.log(`  ✅ ${msg}`);
const bad = (msg) => {
  failures += 1;
  console.log(`  ❌ ${msg}`);
};
const check = (cond, msg) => {
  if (cond) ok(msg);
  else bad(msg);
};

const home = mkdtempSync(join(tmpdir(), 'dsh-cognition-e2e-'));
const cogdata = join(home, 'cogdata');
const workdir = join(home, 'work');
const reqDir = join(home, 'requests');
mkdirSync(cogdata, { recursive: true });
mkdirSync(workdir, { recursive: true });
mkdirSync(reqDir, { recursive: true });
console.log(`临时 DSH_HOME: ${home}`);

const childEnv = {
  ...process.env,
  DSH_HOME: home,
  DSH_COGNITION_DATA_DIR: cogdata,
  ELECTRON_RUN_AS_NODE: '1',
};
// 必须异步 spawn：本进程同时跑着 mock 模型 HTTP 服务，execFileSync 会卡死事件循环、请求永远等不到响应
const execFileAsync = promisify(execFile);
const cli = async (args, extraEnv = {}) => {
  const { stdout } = await execFileAsync(nodeExe, [binJs, ...args], {
    cwd: workdir,
    env: { ...childEnv, ...extraEnv },
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
};

/* ---------------- 1. 临时 headless profile ---------------- */
console.log('\n[1/5] 生成临时 headless profile 并挂上本仓库插件（junction）');
await cli(['--profile', 'headless', '--help']);
const profileDir = join(home, 'profiles', 'headless');
const pkgPath = join(profileDir, 'package.json');
const profilePkg = JSON.parse(readFileSync(pkgPath, 'utf8').replace(/^\uFEFF/, ''));
profilePkg.dependencies = { ...(profilePkg.dependencies ?? {}), 'dsh-cognition-engine': `file:${ROOT.replace(/\\/g, '/')}` };
const bundles = Array.isArray(profilePkg.dsh?.profile?.bundles) ? profilePkg.dsh.profile.bundles : [];
if (!bundles.includes('dsh-cognition-engine')) profilePkg.dsh.profile.bundles = [...bundles, 'dsh-cognition-engine'];
writeFileSync(pkgPath, `${JSON.stringify(profilePkg, null, 2)}\n`, 'utf8');
mkdirSync(join(profileDir, 'node_modules'), { recursive: true });
symlinkSync(ROOT, join(profileDir, 'node_modules', 'dsh-cognition-engine'), 'junction');
ok(`profile 依赖 dsh-cognition-engine → ${ROOT}`);

/* ---------------- 2. 种子数据（临时数据目录，不是真实目录） ---------------- */
writeFileSync(
  join(cogdata, 'cognition-playbook.json'),
  JSON.stringify(
    {
      version: 1,
      revision: 1,
      updatedAt: Date.now(),
      entries: [
        {
          id: 'ctxt-00001',
          section: '约定',
          content: RULE,
          helpful: 0,
          harmful: 0,
          sourceIds: [],
          validFrom: null,
          validTo: null,
          status: 'active',
          createdAt: 1,
          updatedAt: 1,
          note: '',
          history: [],
          origin: 'human',
        },
      ],
    },
    null,
    2,
  ),
  'utf8',
);
ok('临时数据目录写入 1 条 active 准则（ctxt-00001）');

/* ---------------- 3. 本机 mock 模型（Anthropic Messages SSE） ---------------- */
const captured = []; // {n, kind, tools, body}
let primaryCount = 0;
let toolCallUsed = false;
const mock = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      /* 保留 raw */
    }
    const n = captured.length + 1;
    const tools = Array.isArray(body.tools) ? body.tools : [];
    const sys = typeof body.system === 'string' ? body.system : JSON.stringify(body.system ?? '');
    const kind = tools.length === 0 || sys.includes('Create a concise title') ? 'aux' : 'primary';
    captured.push({ n, kind, tools: tools.map((t) => t.name), body });
    try {
      writeFileSync(join(reqDir, `request-${n}.json`), raw, 'utf8');
    } catch {
      /* 落盘失败不影响响应 */
    }
    const hasToolResult = JSON.stringify(body.messages ?? []).includes('tool_result');
    let plan;
    if (kind === 'aux') plan = { text: 'E2E 测试会话' };
    else {
      primaryCount += 1;
      if (!toolCallUsed && !hasToolResult) plan = { tool: { id: 'toolu_mock_e2e_1', name: 'cognition_state', input: {} } };
      else if (!toolCallUsed && hasToolResult) {
        toolCallUsed = true;
        plan = { text: '状态已查。' };
      } else plan = { text: '收到，已核对。' };
    }
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
    send('message_start', {
      message: { id: `msg_mock_${n}`, type: 'message', role: 'assistant', model: body.model ?? 'deepseek-flash', content: [], usage: { input_tokens: 50, output_tokens: 0 } },
    });
    if (plan.tool) {
      send('content_block_start', { index: 0, content_block: { type: 'tool_use', id: plan.tool.id, name: plan.tool.name, input: {} } });
      send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{}' } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } });
    } else {
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: plan.text } });
      send('content_block_stop', { index: 0 });
      send('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } });
    }
    send('message_stop', {});
    res.end();
  });
});
await new Promise((resolveListen) => mock.listen(0, '127.0.0.1', () => resolveListen()));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;
console.log(`\n[2/5] 本机 mock 模型已启动：${mockUrl}`);

/* ---------------- 4. 真 CLI 跑两轮（同一会话） ---------------- */
console.log('\n[3/5] 真宿主 headless 第 1 轮（含 1 次工具调用）');
let sessionId = '';
const events1 = [];
let run1 = '';
try {
  run1 = await cli(['--profile', 'headless', '--json', TASK1], { DEEPSEEK_BASE_URL: mockUrl, DEEPSEEK_API_KEY: 'dummy-e2e-local-key' });
  for (const line of run1.split('\n')) {
    if (!line.trim()) continue;
    try {
      events1.push(JSON.parse(line));
    } catch {
      /* 非 JSON 行（诊断输出）忽略 */
    }
  }
  sessionId = events1.find((e) => e.type === 'session')?.sessionId ?? '';
  const final1 = events1.find((e) => e.type === 'final');
  check(!!sessionId && !!final1 && final1.reason?.kind === 'completed', `第 1 轮完成：session=${sessionId} final.reason=${JSON.stringify(final1?.reason)}`);
} catch (e) {
  bad(`第 1 轮 CLI 失败：${String(e.message).slice(0, 300)}`);
  console.log(String(e.stdout ?? '').slice(-1500));
  console.log(String(e.stderr ?? '').slice(-1500));
}

let run2 = '';
if (sessionId) {
  console.log('\n[4/5] 真宿主 headless 第 2 轮（--session-id 续同一会话）');
  try {
    run2 = await cli(['--profile', 'headless', '--session-id', sessionId, '--json', TASK2], {
      DEEPSEEK_BASE_URL: mockUrl,
      DEEPSEEK_API_KEY: 'dummy-e2e-local-key',
    });
    const final2 = run2
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return {};
        }
      })
      .find((e) => e.type === 'final');
    check(!!final2 && final2.reason?.kind === 'completed' && final2.sessionId === sessionId, `第 2 轮完成且仍是同一会话：${sessionId}`);
  } catch (e) {
    bad(`第 2 轮 CLI 失败：${String(e.message).slice(0, 300)}`);
    console.log(String(e.stdout ?? '').slice(-1500));
    console.log(String(e.stderr ?? '').slice(-1500));
  }
}

/* ---------------- 5. 断言（只认宿主真实请求 + 会话落盘） ---------------- */
console.log('\n[5/5] 断言（模型请求契约 + 会话落盘）');
try {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'dsh-package.json'), 'utf8'));
  const pluginTools = Array.isArray(manifest.plugin?.tools) ? manifest.plugin.tools : [];
  const primaries = captured.filter((c) => c.kind === 'primary');
  check(primaries.length >= 3, `模型主请求次数 = ${primaries.length}（期望 ≥3：第1轮工具步 + 工具结果回填后 + 第2轮）`);
  check(
    primaries.every((c) => pluginTools.every((name) => c.tools.includes(name))),
    `每个主请求都带齐 ${pluginTools.length} 个插件工具（实际首个请求 tools=${captured.find((c) => c.kind === 'primary')?.tools.length}）`,
  );
  const toolNames = captured.flatMap((c) => c.tools);
  check(toolNames.includes('cognition_state'), 'cognition_state 工具出现在模型请求 tools 中');

  // 规则正文在模型实际收到的文本里怎么出现
  const ruleInBlocks = (body) => {
    let hits = 0;
    let maxInOneBlock = 0;
    for (const m of body.messages ?? []) {
      if (Array.isArray(m.content)) {
        for (const block of m.content) {
          const text = typeof block.text === 'string' ? block.text : typeof block.content === 'string' ? block.content : '';
          const c = text.split(RULE).length - 1;
          hits += c;
          if (c > maxInOneBlock) maxInOneBlock = c;
        }
      } else if (typeof m.content === 'string') {
        const c = m.content.split(RULE).length - 1;
        hits += c;
        if (c > maxInOneBlock) maxInOneBlock = c;
      }
    }
    return { hits, maxInOneBlock };
  };
  for (const c of primaries) {
    const { hits, maxInOneBlock } = ruleInBlocks(c.body);
    check(hits >= 1, `主请求 #${c.n}：准则正文在模型看到的消息里（出现 ${hits} 次）`);
    check(maxInOneBlock <= 1, `主请求 #${c.n}：单个消息块内准则正文只出现一次（max=${maxInOneBlock}）`);
  }
  const lastPrimary = primaries.at(-1);
  check(!!lastPrimary && ruleInBlocks(lastPrimary.body).hits >= 1, '第 2 轮请求仍带着准则（历史里的宿主快照没有丢）');
  // 工具真的被执行：后续主请求里应有 tool_use_id 对得上的 tool_result，内容是 cognition_state 的返回
  const toolResult = captured
    .flatMap((c) => c.body.messages ?? [])
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .find((b) => b && b.type === 'tool_result' && b.tool_use_id === 'toolu_mock_e2e_1');
  let toolState = null;
  try {
    toolState = JSON.parse(String(toolResult?.content?.[0]?.text ?? ''));
  } catch {
    toolState = null;
  }
  check(
    !!toolResult && toolResult.is_error !== true && toolState?.memory?.total === 0 && toolState?.memory?.current === 0,
    '宿主真执行了 cognition_state 并把结果回填给模型（tool_result 含 memory.total=0）',
  );

  // 会话落盘：zstd 多帧逐帧解码
  const sessionsRoot = join(home, 'sessions');
  const zstdFile = (function find(dir) {
    if (!existsSync(dir)) return null;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        const hit = find(p);
        if (hit) return hit;
      } else if (e.name === 'session.v4.jsonl.zstd' && p.includes(sessionId)) return p;
    }
    return null;
  })(sessionsRoot);
  check(!!zstdFile, `找到会话落盘文件：${zstdFile ? zstdFile.replace(home, '<tmp>') : '(无)'}`);
  if (zstdFile) {
    const buf = readFileSync(zstdFile);
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
    const offsets = [];
    for (let i = 0; i + 3 < buf.length; i += 1) {
      if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) offsets.push(i);
    }
    let text = '';
    for (let k = 0; k < offsets.length; k += 1) {
      const end = k + 1 < offsets.length ? offsets[k + 1] : buf.length;
      try {
        text += zstdDecompressSync(buf.subarray(offsets[k], end)).toString('utf8');
      } catch {
        /* 某帧损坏就跳过 */
      }
    }
    const records = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line));
      } catch {
        /* 忽略半行 */
      }
    }
    const userMsgs = records.filter((r) => r.type === 'user/message');
    const ids = userMsgs.map((r) => r.data?.id).filter((x) => typeof x === 'string');
    check(userMsgs.length >= 2, `会话日志里有 ${userMsgs.length} 条 user/message`);
    check(ids.length === userMsgs.length && new Set(ids).size === ids.length, `user/message 的 message id 全部唯一（${ids.length} 条，去重后 ${new Set(ids).size}）`);
    const snapshots = userMsgs.filter((r) => r.data?.source?.kind === 'runtime-context');
    check(snapshots.length >= 1, `宿主物化了 ${snapshots.length} 条 runtime-context 快照（source.kind=runtime-context）`);
    const ruleSnapshots = snapshots.filter((r) => JSON.stringify(r.data.content ?? '').includes(RULE));
    check(ruleSnapshots.length >= 1, `${ruleSnapshots.length} 条快照含准则正文`);
    const snapshotOk = ruleSnapshots.every((r) => {
      const blocks = (r.data.content ?? []).map((b) => (typeof b.text === 'string' ? b.text : ''));
      const joined = blocks.join('\n');
      return joined.split(RULE).length - 1 === 1;
    });
    check(snapshotOk, '每条含准则的快照里，准则正文恰好出现一次（没有重复注入）');
    const assistantMsgs = records.filter((r) => r.type === 'assistant/message');
    check(assistantMsgs.length >= 2, `会话里 assistant/message = ${assistantMsgs.length} 条（两轮都真的收到了模型回复）`);
  }
} catch (e) {
  bad(`断言阶段异常：${e instanceof Error ? e.stack : String(e)}`);
}

/* ---------------- 收尾 ---------------- */
mock.close();
console.log(failures === 0 ? '\n✅ E2E 全部通过。' : `\n❌ E2E 失败 ${failures} 项。`);
if (failures !== 0 || KEEP) {
  console.log(`   临时目录保留：${home}`);
  console.log(`   抓到的模型请求：${reqDir}`);
} else {
  try {
    rmSync(home, { recursive: true, force: true });
  } catch {
    console.log(`   （清理临时目录失败，可手动删：${home}）`);
  }
}
process.exit(failures === 0 ? 0 : 1);
