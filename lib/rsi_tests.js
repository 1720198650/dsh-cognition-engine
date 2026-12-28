/**
 * src/rsi_tests.ts — S14A 新增模块的确定性夹具/自动触发测试
 * 由 src/test.ts 在 main() 末尾调用 registerRsiTests(test)。
 * 全部使用临时目录与本地夹具，不联网、不调真实模型。
 */
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveFeatureMode } from "./feature_mode.js";
import { decideAutoGate, AutoGate, structureInjection, injectionCharsRecompute, resolveInjectionModes, resolveLearnLevelGate } from "./auto_gate.js";
import { RsiLedger } from "./rsi_ledger.js";
import { RsiProfileStore, RELIABILITY_TIERS, TIER_WEIGHT } from "./rsi_profile.js";
import { RsiMeasure, estimateDelta, anytimeValidInterval, evaluateCandidateGate, planFidelity } from "./rsi_measure.js";
import { RsiGate, validateArtifactCandidate } from "./rsi_gate.js";
import { PathRuleStore, normalizeRelativePath, pathMatches } from "./path_rules.js";
import { evaluateStanceGuard, buildStanceAskCandidate, StanceObservationStore } from "./stance_guard.js";
import { InjectionLog, TurnFeedbackTracker } from "./injection_log.js";
import { SourceTaskQueue, RsiEvolve, normalizeFailureSignature, rollbackAcceptedArtifact } from "./rsi_evolve.js";
import { RsiPruner } from "./rsi_pruner.js";
import { RsiPersona } from "./rsi_persona.js";
import { SettingsStore } from "./settings.js";
/** 收集 RSI 夹具测试定义；由 src/test.ts 逐条以字面 `await test(` 注册（保持 check-docs 计数一致）。 */
export async function buildRsiTests() {
    const defs = [];
    await registerRsiTests(async (name, fn) => {
        defs.push({ name, fn });
    });
    return defs;
}
function tmp(prefix) {
    return mkdtempSync(join(tmpdir(), `dsh-rsi-${prefix}-`));
}
function validSkillCandidate(id = 'cand-1') {
    return {
        id,
        artifactType: 'skill',
        action: 'add',
        component: 'test',
        payload: { name: '整理文档', trigger: '整理文档', steps: ['读源文件', '生成成品'], doneWhen: '成品保存' },
        evidenceRefs: ['ev-1', 'ev-2'],
        cost: 0,
    };
}
export async function registerRsiTests(test) {
    await test('S1 三态：新字段 > 旧布尔 > auto；非法值安全回退 auto', () => {
        assert.equal(resolveFeatureMode({ modeValue: 'on', legacyValue: false }).mode, 'on');
        assert.equal(resolveFeatureMode({ legacyValue: true }).mode, 'on');
        assert.equal(resolveFeatureMode({ legacyValue: false }).mode, 'off');
        assert.equal(resolveFeatureMode({}).mode, 'auto');
        const bad = resolveFeatureMode({ modeValue: 'bogus', legacyValue: true });
        assert.equal(bad.mode, 'auto');
        assert.equal(bad.valid, false);
        const modes = resolveInjectionModes({ featureModes: { contextNotes: 'on' }, skillsEnabled: false });
        assert.equal(modes.contextNotes, 'on');
        assert.equal(modes.skills, 'off');
        assert.equal(modes.episodesInject, 'auto');
    });
    await test('S1/S6 auto 门控：无数据/无需求/超预算只本次不生效并写原因；on 仍受硬前提', () => {
        const noData = decideAutoGate('skills', 'auto', { hasData: false, hasDemand: true, hasCapability: true, budgetOk: true }, 1000);
        assert.equal(noData.active, false);
        assert.ok(noData.reason.includes('暂无可用数据'));
        const onOverBudget = decideAutoGate('skills', 'on', { budgetOk: false }, 1000);
        assert.equal(onOverBudget.active, false);
        assert.ok(onOverBudget.reason.includes('硬前提'));
        const off = decideAutoGate('skills', 'off', { hasData: true, hasDemand: true }, 1000);
        assert.equal(off.active, false);
        assert.ok(off.reason.includes('显式 off'));
        const autoActive = decideAutoGate('skills', 'auto', { hasData: true, hasDemand: true, hasCapability: true, budgetOk: true }, 1000);
        assert.equal(autoActive.active, true);
        const gate = new AutoGate({ now: () => 5 });
        gate.decide('x', 'auto', { hasData: true, hasDemand: true });
        assert.equal(gate.last('x')?.active, true);
        assert.equal(gate.snapshot().length, 1);
    });
    await test('S2 账本：append-only 追加；快照校验/恢复；原本不存在的文件恢复时删除', () => {
        const dir = tmp('ledger');
        try {
            const existing = join(dir, 'a.json');
            const missing = join(dir, 'b.json');
            writeFileSync(existing, 'v1', 'utf8');
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps'), now: () => 10 });
            const e1 = ledger.append({ candidateId: 'c1', artifactType: 'skill', evidence: ['e'], verdict: 'rejected', reasons: ['no'] });
            const e2 = ledger.append({ candidateId: 'c2', artifactType: 'skill', evidence: ['e'], verdict: 'accepted' });
            assert.equal(e1.seq, 1);
            assert.equal(e2.seq, 2);
            assert.equal(ledger.readAll().length, 2);
            const snap = ledger.snapshotFiles('s1', [existing, missing], { candidateId: 'c1' });
            assert.equal(snap.files.length, 2);
            assert.ok(ledger.verifySnapshot('s1').ok);
            writeFileSync(existing, 'v2', 'utf8');
            writeFileSync(missing, 'created-after', 'utf8');
            const restored = ledger.restoreSnapshot('s1');
            assert.equal(readFileSync(existing, 'utf8'), 'v1');
            assert.equal(existsSync(missing), false, '原本不存在的文件要删除而不是写空');
            assert.ok(restored.deleted.includes(missing));
            assert.equal(ledger.latest(1)[0]?.candidateId, 'c2');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S3 画像：所有分级权重>0；自动采集累积，证据不足 insufficient，充分 sufficient', () => {
        for (const tier of RELIABILITY_TIERS)
            assert.ok(TIER_WEIGHT[tier] > 0, `tier ${tier} 权重必须>0`);
        const dir = tmp('profile');
        try {
            const store = new RsiProfileStore({ eventsPath: join(dir, 'events.jsonl'), profilePath: join(dir, 'profile.json'), now: () => 1000 });
            assert.equal(store.summary().gate, 'insufficient');
            store.observe({ kind: 'explicit', signalKind: 'correction', signal: -1, reliabilityTier: 'explicit_reject', source: 'test', evidenceRef: 'x' });
            store.observe({ kind: 'behavior', signalKind: 'no-correction', signal: 1, reliabilityTier: 'implicit_accept', source: 'test' });
            assert.equal(store.readEvents().length, 2);
            assert.equal(store.summary().gate, 'insufficient');
            store.observe({ kind: 'explicit', signalKind: 'confirmation', signal: 1, reliabilityTier: 'explicit_confirm', source: 'test' });
            assert.equal(store.summary().gate, 'sufficient');
            const profile = store.readProfile();
            assert.ok(profile.dimensions.length >= 1);
            assert.ok(profile.dimensions.some((d) => d.weight !== 0));
            assert.ok(profile.dimensions.every((d) => d.confidence >= 0));
            // passive / unknown 等级也自动累积（权重>0；不是永久 off）
            store.observe({ kind: 'behavior', signalKind: 'passive', signal: 0, reliabilityTier: 'passive', source: 'test' });
            store.observe({ kind: 'outcome', signalKind: 'ambiguous', signal: 0, reliabilityTier: 'unknown', source: 'test' });
            const tiers = new Set(store.readEvents().map((e) => e.reliabilityTier));
            assert.equal(tiers.has('passive'), true);
            assert.equal(tiers.has('unknown'), true);
            assert.equal(store.summary().gate, 'sufficient');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S4 评估：δ 估计/anytime-valid 区间/门控/多保真回退/无数据校准 insufficient', () => {
        const delta = estimateDelta([1, 1.01, 0.99, 1.0, 1.02]);
        assert.ok(delta.delta !== null && delta.delta > 0);
        assert.equal(estimateDelta([1]).delta, null);
        const cs = anytimeValidInterval([1, 1.1, 0.9, 1.05]);
        assert.ok(cs !== null && cs.lower < cs.mean && cs.mean < cs.upper);
        assert.equal(anytimeValidInterval([]), null);
        const hardFail = evaluateCandidateGate({ hardPass: false, baselineScore: 0, candidateScore: 1, delta: 0.1, profile: null });
        assert.equal(hardFail.decision, 'rejected');
        const insufficient = evaluateCandidateGate({ hardPass: true, baselineScore: 0, candidateScore: 1, delta: 0.1, profile: null });
        assert.equal(insufficient.decision, 'insufficient');
        const rejected = evaluateCandidateGate({ hardPass: true, baselineScore: 1, candidateScore: 1.01, delta: 0.1, profile: { dimensions: [{ id: 'x', weight: 1, confidence: 1 }] } });
        assert.equal(rejected.decision, 'rejected');
        const accepted = evaluateCandidateGate({ hardPass: true, baselineScore: 1, candidateScore: 1.2, delta: 0.1, profile: { dimensions: [{ id: 'x', weight: 1, confidence: 1 }] } });
        assert.equal(accepted.decision, 'accepted');
        const plan = planFidelity({
            candidateCount: 1,
            l0: () => ({ pass: true }),
            l2: () => ({ pass: true }),
        });
        assert.equal(plan.fallbackToFull, true);
        assert.deepEqual(plan.levels, ['L0', 'L2']);
        const dir = tmp('measure');
        try {
            const measure = new RsiMeasure({ filePath: join(dir, 'evals.jsonl'), calibrationPath: join(dir, 'calib.jsonl'), now: () => 2000 });
            const cal = measure.calibrateFromLocalData();
            assert.equal(cal.calibrated, false);
            assert.ok(cal.insufficientReason?.includes('样本不足'));
            assert.equal(cal.fixtureOnly, false);
            assert.equal(measure.currentDeltaFloor(), null);
            assert.equal(measure.readCalibration().length, 1);
            // 负信号触发回滚信号
            const signal = measure.observeMonitor({ artifactId: 'a1', value: 0.2, at: 2000, negativeSignal: true }, 0.8);
            assert.ok(signal !== null && signal.artifactId === 'a1');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S5 门控：确定性失败→拒绝；未知类型→fail-closed；无独立 critic 仍走统计门', async () => {
        assert.ok(validateArtifactCandidate({ ...validSkillCandidate(), payload: { name: '', trigger: '', steps: [], doneWhen: '' } }).length > 0);
        assert.ok(validateArtifactCandidate({ id: 'x', artifactType: 'unknown_kind', action: 'add', payload: {}, evidenceRefs: ['e'] }).some((p) => p.includes('未注册')));
        const secretCand = validSkillCandidate('secret');
        secretCand.payload = { ...secretCand.payload, trigger: 'use sk-abcdefghijklmnop1234' };
        assert.ok(validateArtifactCandidate(secretCand).some((p) => p.includes('密钥')));
        const dir = tmp('gate');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps') });
            const gate = new RsiGate({ ledger, now: () => 100 });
            const rejected = await gate.evaluate({ ...validSkillCandidate('r1'), payload: { name: 'x', trigger: '', steps: [], doneWhen: '' } });
            assert.equal(rejected.decision, 'rejected');
            const statInsufficient = await gate.evaluate(validSkillCandidate('r2'));
            assert.equal(statInsufficient.decision, 'insufficient');
            assert.ok(statInsufficient.reasons.join('；').includes('insufficient'));
            const accepted = await gate.evaluate(validSkillCandidate('r3'), {
                profileSummary: { gate: 'sufficient' },
                deltaFloor: 0.1,
                deltaS: 0.2,
            });
            assert.equal(accepted.decision, 'accepted');
            assert.ok(accepted.ledgerEntry?.verdict === 'accepted');
            const deltaInsufficient = await gate.evaluate(validSkillCandidate('r4'), { profileSummary: { gate: 'sufficient' }, deltaFloor: null, deltaS: null });
            assert.equal(deltaInsufficient.decision, 'insufficient');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S5 critic：独立 critic 拒绝需可核对证据；调用失败 fail-closed；弃权只记风险', async () => {
        const dir = tmp('critic');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps') });
            const base = { provider: 'other', model: 'critic-x', review: async () => ({ decision: 'reject', reason: 'bad' }) };
            const goodEv = { ...validSkillCandidate('c1'), after: 'read file and write report' };
            const gate1 = new RsiGate({ ledger, critic: base, mainModel: { provider: 'main', model: 'main-x' }, now: () => 1 });
            const noEvidence = await gate1.evaluate({ ...goodEv, id: 'c1' }, { profileSummary: { gate: 'sufficient' }, deltaFloor: 0, deltaS: 1 });
            assert.equal(noEvidence.decision, 'accepted', '不可核对证据的拒绝不否决，只记风险');
            assert.ok(noEvidence.critic.risk !== undefined);
            const withEvidence = { ...base, review: async () => ({ decision: 'reject', reason: 'found', evidence: ['read file'] }) };
            const gate2 = new RsiGate({ ledger, critic: withEvidence, mainModel: { provider: 'main', model: 'main-x' }, now: () => 2 });
            const rejected = await gate2.evaluate({ ...goodEv, id: 'c2' }, { profileSummary: { gate: 'sufficient' }, deltaFloor: 0, deltaS: 1 });
            assert.equal(rejected.decision, 'rejected');
            const throwing = { ...base, review: async () => { throw new Error('timeout'); } };
            const gate3 = new RsiGate({ ledger, critic: throwing, mainModel: { provider: 'main', model: 'main-x' }, now: () => 3 });
            const failed = await gate3.evaluate({ ...goodEv, id: 'c3' }, { profileSummary: { gate: 'sufficient' }, deltaFloor: 0, deltaS: 1 });
            assert.equal(failed.decision, 'rejected', 'critic 失败/超时 fail-closed');
            const sameModel = new RsiGate({ ledger, critic: base, mainModel: { provider: 'other', model: 'critic-x' }, now: () => 4 });
            const skipped = await sameModel.evaluate({ ...goodEv, id: 'c4' }, { profileSummary: { gate: 'sufficient' }, deltaFloor: 0, deltaS: 1 });
            assert.equal(skipped.critic.used, false, '同模型自评不作为独立 critic');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S6A 注入块/预算：blocks 字数可复算；超预算裁剪并记录 dropped（不含原文）', () => {
        const s = structureInjection({ text: '稳定段', dynamicText: '动态段内容', pendingChars: 2, limit: 200 });
        assert.equal(injectionCharsRecompute(s).consistent, true);
        assert.equal(s.blocks.reduce((n, b) => n + b.chars, 0), s.text.length + s.dynamicText.length);
        const big = structureInjection({ text: 'S'.repeat(150), dynamicText: 'D'.repeat(500), limit: 200, dropped: [] });
        assert.equal(big.text.length + big.dynamicText.length <= 200, true);
        assert.ok(big.dropped.some((d) => d.id === 'dynamic_tail'));
        assert.ok(big.dropped.every((d) => !JSON.stringify(d).includes('DDDD')));
        const tiny = structureInjection({ text: 'S'.repeat(120), dynamicText: 'D'.repeat(120), limit: 200 });
        assert.equal(tiny.budget.used <= 200, true);
    });
    await test('S6A 注入账本：commit-only 记录 + 幂等；未提交步骤不记账；结构化明细写入', () => {
        const dir = tmp('inj');
        try {
            const log = new InjectionLog({ filePath: join(dir, 'inj.jsonl'), now: () => 1000 });
            const tracker = new TurnFeedbackTracker(log, { injection: () => ({ ruleIds: ['ctxt-1'], chars: 10 }), onFeedback: () => undefined }, { commitOnly: true });
            tracker.beginTurn('s1', 1);
            tracker.endTurn('s1');
            assert.equal(log.statistics().total, 0, 'commitOnly：未提交步骤不记账');
            const details = { blocks: [{ id: 'stable', kind: 'stable', label: 'stable', chars: 5, included: true, reason: 't' }], budget: { limit: 6000, used: 5, remaining: 5995 }, dropped: [] };
            const rec1 = log.recordFromCommit('s1', 2, ['ctxt-1'], 5, details);
            assert.equal(rec1.appended, true);
            const rec2 = log.recordFromCommit('s1', 2, ['ctxt-1'], 5, details);
            assert.equal(rec2.outcome, 'duplicate', '同 turn 重复 commit 幂等');
            assert.equal(log.statistics().total, 1);
            const row = log.findByTurn('s1', 2);
            assert.ok(row?.blocks?.[0]?.id === 'stable' && row?.budget?.limit === 6000);
            assert.equal(log.markVerdict('s1', 2, 'confirmation').outcome, 'applied');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S7 路径规则：只收结构化路径；无基准不猜；重复证据生成候选；首触后下一渲染才注入', () => {
        assert.equal(normalizeRelativePath('src\\a.ts'), 'src/a.ts');
        assert.equal(normalizeRelativePath('../secret'), null);
        assert.equal(normalizeRelativePath('/abs/path'), null);
        assert.equal(pathMatches('src/**/*.ts', 'src/a/b.ts'), true);
        assert.equal(pathMatches('src/*.ts', 'src/a/b.ts'), false);
        const dir = tmp('path');
        try {
            const store = new PathRuleStore({ filePath: join(dir, 'rules.json'), observationsPath: join(dir, 'obs.jsonl'), now: () => 10_000, windowMs: 100_000, minCount: 2 });
            assert.equal(store.observe({ toolName: 'read', pathValue: 'src/a.ts', sessionId: 's' }).status, 'path-unresolved');
            assert.equal(store.observe({ toolName: 'read', pathValue: 'x', cwd: 'relative-root', sessionId: 's' }).status, 'path-unresolved');
            assert.equal(store.observe({ toolName: 'read', pathValue: undefined, cwd: dir, sessionId: 's' }).status, 'path-unsupported');
            assert.equal(store.observe({ toolName: 'read', pathValue: '/etc/passwd', cwd: dir, sessionId: 's' }).status, 'path-unresolved');
            const first = store.observe({ toolName: 'read', pathValue: 'src/a.ts', cwd: dir, sessionId: 's1', turn: 1 });
            assert.equal(first.status, 'observed');
            assert.equal(store.list().length, 0, '首触不预注入/不建规则');
            assert.equal(store.render({ scope: first.scope, relPaths: ['src/a.ts'] }).text, '');
            store.observe({ toolName: 'write', pathValue: 'src/a.ts', cwd: dir, sessionId: 's1', turn: 1, kind: 'correction', evidenceRef: 'ev' });
            store.observe({ toolName: 'read', pathValue: 'src/a.ts', cwd: dir, sessionId: 's2', turn: 2 });
            store.observe({ toolName: 'write', pathValue: 'src/a.ts', cwd: dir, sessionId: 's4', turn: 3, kind: 'correction', evidenceRef: 'ev4' });
            store.observe({ toolName: 'write', pathValue: 'src/a.ts', cwd: dir, sessionId: 's5', turn: 4, kind: 'correction', evidenceRef: 'ev5' });
            const pathReplay = store.replayCandidate({ scope: first.scope, pattern: 'src/a.ts', evidenceRefs: [] });
            assert.ok(pathReplay !== null && pathReplay.baseline.length === 2);
            assert.ok(pathReplay.baseline.every((v) => v === 0) && pathReplay.candidate.every((v) => v === 1), '路径候选本地留出回放：基线未覆盖纠正→候选覆盖');
            const candidates = store.generateCandidates();
            assert.equal(candidates.length, 1);
            const rule = store.addAutoRule({ scope: candidates[0].scope, pattern: candidates[0].pattern, text: candidates[0].text, evidenceRefs: candidates[0].evidenceRefs, origin: 'auto' });
            assert.ok(rule !== null);
            const rendered = store.render({ scope: candidates[0].scope, relPaths: ['src/a.ts'] });
            assert.ok(rendered.text.includes('src/a.ts'));
            assert.equal(store.render({ scope: candidates[0].scope, relPaths: ['other/b.ts'] }).text, '');
            assert.equal(store.archive(rule.id), true);
            assert.equal(store.render({ scope: candidates[0].scope, relPaths: ['src/a.ts'] }).text, '', '归档后不注入');
            assert.equal(store.revive(rule.id), true);
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S8 立场护栏：旧无 enforcement→audit；deny>ask>audit；精确命中；不设 remind；不崩', () => {
        const legacy = { id: 'st-1', kind: 'forbid', text: '引入外部数据库依赖', deny: ['sqlite'], active: true, origin: 'user', createdAt: 1, updatedAt: 1 };
        const outLegacy = evaluateStanceGuard([legacy], { name: 'run_sql', arguments: { sql: 'sqlite3 db' } }, { now: 10 });
        assert.equal(outLegacy.action, 'audit');
        assert.equal(outLegacy.audit.length, 1);
        assert.ok(outLegacy.audit[0]?.argsHash !== undefined);
        assert.ok(!JSON.stringify(outLegacy.audit).includes('sqlite3 db'), '审计不含原始参数');
        const askItem = { id: 'st-2', kind: 'forbid', text: '删除前先问', active: true, origin: 'user', enforcement: 'ask', match: { tools: ['delete_file'], args: ['important'] }, createdAt: 1, updatedAt: 1 };
        assert.equal(evaluateStanceGuard([askItem], { name: 'delete_file', arguments: { path: '/tmp/Important.txt' } }).action, 'ask');
        assert.equal(evaluateStanceGuard([askItem], { name: 'delete_file', arguments: { path: '/tmp/other.txt' } }).action, 'allow');
        assert.equal(evaluateStanceGuard([askItem], { name: 'other_tool', arguments: { target: 'important' } }).action, 'allow');
        const denyItem = { id: 'st-3', kind: 'forbid', text: '禁止危险删除', active: true, origin: 'user', enforcement: 'deny', match: { args: ['important'] }, createdAt: 1, updatedAt: 1 };
        const conflict = evaluateStanceGuard([askItem, denyItem], { name: 'delete_file', arguments: { path: 'important' } });
        assert.equal(conflict.action, 'deny', '冲突按 deny>ask>audit');
        const invalid = evaluateStanceGuard([{ ...askItem, id: 'st-4', enforcement: 'remind' }], { name: 'delete_file', arguments: { t: 'important' } });
        assert.equal(invalid.action, 'audit', '未知 enforcement 按 audit');
        assert.equal(evaluateStanceGuard([askItem], { name: 'delete_file', arguments: null }).action, 'allow');
        assert.equal(evaluateStanceGuard([askItem], { name: '', arguments: {} }).action, 'allow');
        const legacyDestructive = evaluateStanceGuard([legacy], { name: 'shell', arguments: { command: 'rm -rf sqlite' } });
        assert.equal(legacyDestructive.action, 'audit');
        assert.ok(legacyDestructive.autoAskCandidates.includes('st-1'));
        const safeTool = evaluateStanceGuard([legacy], { name: 'read', arguments: { query: 'sqlite' } });
        assert.equal(safeTool.autoAskCandidates.length, 0);
        const candidate = buildStanceAskCandidate(legacy, { candidateId: 'ask-1', evidenceRefs: ['h'], toolName: 'shell', argsHash: 'h' });
        assert.ok(candidate !== null && candidate.payload['enforcement'] === 'ask');
        assert.equal(buildStanceAskCandidate(legacy, { candidateId: 'ask-2', evidenceRefs: ['h'], toolName: 'read', argsHash: 'h' }), null);
        assert.equal(candidate?.payload['sourceRuleId'], 'st-1', '候选绑定来源规则供留出回放');
        const sdir = tmp('stance-obs');
        try {
            const obsStore = new StanceObservationStore({ filePath: join(sdir, 'obs.jsonl') });
            obsStore.append({ at: 1, toolName: 'shell', risk: 'destructive', argsHash: 'h0', ruleIds: ['st-1'], action: 'audit' });
            obsStore.append({ at: 2, toolName: 'shell', risk: 'destructive', argsHash: 'h1', ruleIds: ['st-1'], action: 'audit' });
            obsStore.append({ at: 3, toolName: 'shell', risk: 'unknown', argsHash: 'h2', ruleIds: ['st-1'], action: 'audit' });
            const rep = obsStore.replayCandidate('st-1', ['h0']);
            assert.ok(rep !== null && rep.baseline.length === 2);
            assert.ok(rep.baseline.every((v) => v === 0) && rep.candidate.every((v) => v === 1), 'stance ask 候选本地留出回放：legacy audit 基线→ask 候选');
            assert.equal(obsStore.replayCandidate('st-none', []), null);
        }
        finally {
            rmSync(sdir, { recursive: true, force: true });
        }
    });
    await test('S12 队列：证据不足不入队；有 artifact 拒绝证据达到阈值后自动入队；去重/claim 单写/坏行容错', () => {
        const dir = tmp('queue');
        try {
            const file = join(dir, 'tasks.jsonl');
            let now = 10_000;
            const queue = new SourceTaskQueue({ filePath: file, now: () => now, minOccurrences: 2, windowMs: 100_000, ttlMs: 1_000_000 });
            const sig = normalizeFailureSignature({ component: 'playbook', failureCode: 'skill:add' });
            assert.ok(sig.length === 16);
            const first = queue.reportArtifactFailure({ component: 'playbook', failureCode: 'skill:add', artifactType: 'skill', candidateId: 'c1', verdict: 'rejected', reason: 'test', sessionId: 's1', turn: 1 });
            assert.equal(first.enqueued, false, '仅一次证据不足不入队');
            const second = queue.reportArtifactFailure({ component: 'playbook', failureCode: 'skill:add', artifactType: 'skill', candidateId: 'c2', verdict: 'insufficient', reason: 'test', sessionId: 's2', turn: 2 });
            assert.equal(second.enqueued, true, '达到阈值且有 artifact 拒绝/insufficient 证据 → 入队');
            assert.equal(queue.list().length, 1);
            const third = queue.reportArtifactFailure({ component: 'playbook', failureCode: 'skill:add', artifactType: 'skill', candidateId: 'c3', verdict: 'rejected', reason: 'again', sessionId: 's3', turn: 3 });
            assert.equal(third.enqueued, true);
            assert.equal(queue.list().length, 1, '同 dedupKey pending 只更新 occurrence，不新建重复任务');
            assert.ok(queue.list()[0].origin === 'auto');
            // 坏行容错
            writeFileSync(file, readFileSync(file, 'utf8') + '{bad json}\n', 'utf8');
            assert.equal(queue.list().length, 1);
            const runnerA = queue.claimNext('runner-a');
            const runnerB = queue.claimNext('runner-b');
            assert.ok(runnerA.task !== undefined && runnerA.task.status === 'claimed');
            assert.equal(runnerB.task, undefined, '同一任务只能一个 runner claim');
            assert.equal(queue.list()[0].attempts, 1);
            const done = queue.updateStatus(runnerA.task.id, 'completed', { resultRef: 'candidate/manifest.json' });
            assert.equal(done?.status, 'completed');
            // 过期回收
            now += 10_000_000;
            const task2 = queue.reportArtifactFailure({ component: 'tool', failureCode: 'tool:exec', artifactType: 'source_fix', candidateId: 'c9', verdict: 'rejected', reason: 'not coverable', sessionId: 's9' });
            assert.equal(task2.enqueued, true, '不在 artifact 覆盖类型 → 入队');
            const claimed = queue.claimNext('runner-c');
            assert.ok(claimed.task !== undefined);
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S9 演化：反馈累积生成 pre-gate 候选；门控 accepted 后才 apply；AutoScheduler 候选路径经 gate', async () => {
        const dir = tmp('evolve');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps') });
            const profile = new RsiProfileStore({ eventsPath: join(dir, 'ev.jsonl'), profilePath: join(dir, 'pr.json'), now: () => 5000 });
            const measure = new RsiMeasure({ filePath: join(dir, 'evals.jsonl'), calibrationPath: join(dir, 'cal.jsonl'), now: () => 5000 });
            const gate = new RsiGate({ ledger, now: () => 5000 });
            const queue = new SourceTaskQueue({ filePath: join(dir, 'tasks.jsonl'), now: () => 5000 });
            let applied = 0;
            const evolve = new RsiEvolve({
                ledger, gate, profile, measure, queue, now: () => 5000,
                apply: async () => {
                    applied += 1;
                    return { applied: true };
                },
                snapshotPaths: () => [],
            });
            const r1 = evolve.handleFeedback({ kind: 'correction', ruleIds: ['ctxt-1'], sessionId: 's1', turn: 1 });
            assert.equal(r1.candidate, undefined);
            const r2 = evolve.handleFeedback({ kind: 'correction', ruleIds: ['ctxt-1'], sessionId: 's2', turn: 2 });
            assert.ok(r2.candidate !== undefined && r2.candidate.action === 'retire');
            assert.equal(r2.candidate.artifactType, 'playbook');
            const skillResult = await evolve.proposeSkill({ name: '整理', trigger: '整理文档', steps: ['a', 'b'], doneWhen: '完成', evidenceRefs: ['trace:1'] });
            assert.equal(skillResult.decision, 'insufficient', '无 profile/校准证据时 insufficient，不写 store');
            assert.ok(ledger.readAll().some((e) => e.candidateId.startsWith('evolve-skill-') && (e.reasons ?? []).join('；').includes('holdout')), '多保真评估调度自动执行：无真实 holdout → insufficient 并写账本原因');
            assert.equal(applied, 0);
            // S12 自动入队：运行时自动候选无 session/turn 时，两次不同候选/证据的 insufficient 也达到最小次数并入队
            const dupA = await evolve.proposeCandidate({ id: 'queue-dup-a', artifactType: 'skill', action: 'add', component: 'queue_test', payload: validSkillCandidate().payload, evidenceRefs: ['ev-a'] });
            const dupB = await evolve.proposeCandidate({ id: 'queue-dup-b', artifactType: 'skill', action: 'add', component: 'queue_test', payload: validSkillCandidate().payload, evidenceRefs: ['ev-b'] });
            assert.equal(dupA.decision, 'insufficient');
            assert.equal(dupB.decision, 'insufficient');
            assert.equal(queue.list('pending').length, 1, '两次带 artifact insufficient 证据的尝试自动入队（无 session/turn 时以不同 evidenceRef 计跨上下文）');
            assert.ok(queue.list('pending')[0].artifactAttempts.length >= 2);
            // 用假 profile/measure 提供 sufficient/δ 以验证 accepted 路径
            const fakeProfile = { summary: () => ({ gate: 'sufficient' }) };
            const fakeMeasure = { currentDeltaFloor: () => 0 };
            const evolveAccepted = new RsiEvolve({ ledger, gate, profile: fakeProfile, measure: fakeMeasure, now: () => 5000, apply: async () => { applied += 1; return { applied: true }; }, snapshotPaths: () => [] });
            const accepted = await evolveAccepted.proposeSkill({ name: '整理', trigger: '整理文档', steps: ['a', 'b'], doneWhen: '完成', evidenceRefs: ['trace:1'], cost: 0 });
            assert.equal(accepted.decision, 'insufficient', 'deltaS 缺失仍 insufficient');
            const accepted2 = await evolveAccepted.proposeCandidate(validSkillCandidate('ok-1'), { deltaS: 1 });
            assert.equal(accepted2.decision, 'accepted');
            assert.equal(applied, 1, 'accepted 后才 apply');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S11 修剪：只归档显式 auto 来源；非 auto 永不归档；证据不足 insufficient；账本记 pruned', () => {
        const dir = tmp('prune');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps') });
            const fakeProfile = { summary: () => ({ gate: 'sufficient' }) };
            const archived = [];
            const pruner = new RsiPruner({
                ledger,
                profile: fakeProfile,
                now: () => 100_000_000,
                stateDir: dir,
                cooldownMs: 1000,
                minSamples: 5,
                minAgeMs: 1000,
                adapters: {
                    listPlaybook: () => [
                        { id: 'p-auto', auto: true, active: true, helpful: 0, harmful: 6, updatedAt: 1 },
                        { id: 'p-human', auto: false, active: true, helpful: 0, harmful: 9, updatedAt: 1 },
                    ],
                    retirePlaybook: (id) => { archived.push(id); return true; },
                    revivePlaybook: () => true,
                    listSkills: () => [],
                    archiveSkill: () => true,
                    reviveSkill: () => true,
                    listNotes: () => [],
                    archiveNote: () => true,
                    reviveNote: () => true,
                    listPathRules: () => [],
                    archivePathRule: () => true,
                    revivePathRule: () => true,
                    snapshotPaths: () => [join(dir, 'nonexistent-store.json')],
                },
            });
            const run = pruner.run({ force: true });
            assert.equal(run.ran, true);
            assert.equal(run.pruned, 1);
            assert.deepEqual(archived, ['p-auto']);
            assert.ok(run.decisions.some((d) => d.id === 'p-human' && d.action === 'kept'));
            assert.ok(run.decisions.some((d) => d.id === 'p-auto' && d.action === 'archived'));
            assert.ok(ledger.readAll().some((e) => e.verdict === 'pruned' && e.targetId === 'p-auto'));
            const insufficientProfile = { summary: () => ({ gate: 'insufficient' }) };
            const pruner2 = new RsiPruner({
                profile: insufficientProfile,
                now: () => 100_000_000,
                stateDir: join(dir, 's2'),
                adapters: {
                    listPlaybook: () => [{ id: 'x', auto: true, active: true, helpful: 0, harmful: 99, updatedAt: 1 }],
                    listSkills: () => [],
                    listNotes: () => [],
                    listPathRules: () => [],
                    retirePlaybook: () => false,
                    revivePlaybook: () => false,
                    archiveSkill: () => false,
                    reviveSkill: () => false,
                    archiveNote: () => false,
                    reviveNote: () => false,
                    archivePathRule: () => false,
                    revivePathRule: () => false,
                    snapshotPaths: () => [],
                },
            });
            const run2 = pruner2.run({ force: true });
            assert.equal(run2.pruned, 0);
            assert.ok(run2.reason.includes('insufficient'));
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S10 人格自动入口：证据不足 insufficient；accepted 只改 persona 小 diff、human 字节不变、history.by=auto；锁定短语硬拒', async () => {
        const dir = tmp('persona');
        try {
            const file = join(dir, 'cognition-persona.json');
            const doc = {
                schema: 'cognition.persona',
                version: 1,
                revision: 3,
                updatedAt: 1,
                budget: { persona: 400, human: 400, total: 800 },
                blocks: {
                    persona: {
                        label: 'persona',
                        limit: 400,
                        value: '身份：直接务实的助手。\n边界：不编造事实。\n风格：结论先行。',
                        lockedPhrases: ['不编造事实'],
                        history: [],
                    },
                    human: { label: 'human', limit: 400, value: '用户是工程人员，中文为主。', lockedPhrases: ['中文为主'], facts: [{ key: 'a', value: 'b' }], history: [] },
                },
            };
            writeFileSync(file, JSON.stringify(doc, null, 2), 'utf8');
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps'), now: () => 100 });
            const insufficientPersona = new RsiPersona({ filePath: file, ledger, now: () => 100 });
            const r0 = await insufficientPersona.autoUpdate({ candidateId: 'p0', newValue: '身份：直接务实的助手。\n边界：不编造事实。\n风格：先给结论再给依据。', evidenceRefs: ['e1', 'e2', 'e3'], reason: 'test（非显式纠正）' });
            assert.equal(r0.accepted, false);
            assert.equal(r0.decision, 'insufficient');
            const fakeProfile = { summary: () => ({ gate: 'sufficient' }) };
            const fakeMeasure = { currentDeltaFloor: () => 0 };
            const persona = new RsiPersona({ filePath: file, ledger, profile: fakeProfile, measure: fakeMeasure, now: () => 200 });
            const r1 = await insufficientPersona.autoUpdate({ candidateId: 'p1', expectedRevision: 3, newValue: '身份：直接务实的助手。\n边界：不编造事实。\n风格：先给结论再给依据。', evidenceRefs: ['e1', 'e2', 'e3'], reason: '用户显式纠正', explicitCorrection: true });
            assert.equal(r1.accepted, true, r1.reasons.join('；'));
            const acceptedEntry = ledger.readAll().filter((e) => e.verdict === 'accepted' && e.artifactType === 'persona').at(-1);
            assert.equal(acceptedEntry?.action, 'update');
            assert.equal(acceptedEntry?.gate?.explicitCorrectionOverride, true, '显式纠正跳过统计门但仍过硬门，并记录 gate 原因');
            const after = JSON.parse(readFileSync(file, 'utf8'));
            assert.equal(after.revision, 4);
            assert.ok(JSON.stringify(after.blocks.human) === JSON.stringify(doc.blocks.human), 'human 字节不变');
            assert.equal(after.blocks.persona.history.at(-1).by, 'auto');
            assert.ok(after.blocks.persona.value.includes('先给结论再给依据'));
            const before = readFileSync(file, 'utf8');
            const rStale = await persona.autoUpdate({ candidateId: 'p2', expectedRevision: 3, newValue: '身份：直接务实的助手。\n边界：不编造事实。\n风格：换个说法。', evidenceRefs: ['e1', 'e2', 'e3'], reason: 'stale', explicitCorrection: true, deltaS: 1 });
            assert.equal(rStale.accepted, false);
            assert.ok(rStale.reasons.join('；').includes('revision'));
            const rLocked = await persona.autoUpdate({ candidateId: 'p3', expectedRevision: 4, newValue: '身份：直接务实的助手。\n边界：可以编造事实。\n风格：先给结论再给依据。', evidenceRefs: ['e1', 'e2', 'e3'], reason: 'bad', explicitCorrection: true, deltaS: 1 });
            assert.equal(rLocked.accepted, false);
            assert.ok(rLocked.reasons.join('；').includes('锁定短语'));
            assert.equal(readFileSync(file, 'utf8'), before, '被拒候选不改文件');
            // 用户手改后回滚必须拒绝覆盖（afterHash 不一致），记录冲突
            const userEdited = JSON.parse(before);
            userEdited.blocks.persona.value = after.blocks.persona.value + '\n用户手改';
            writeFileSync(file, JSON.stringify(userEdited, null, 2), 'utf8');
            const conflict = persona.rollbackPersona(r1.snapshotId, acceptedEntry?.afterHash);
            assert.equal(conflict.ok, false);
            assert.ok(conflict.reason.includes('冲突'));
            writeFileSync(file, before, 'utf8');
            // 自动回滚 persona-only
            const rb = persona.rollbackPersona(r1.snapshotId, acceptedEntry?.afterHash);
            assert.equal(rb.ok, true, rb.reason);
            const rolled = JSON.parse(readFileSync(file, 'utf8'));
            assert.ok(rolled.blocks.persona.value.includes('结论先行'));
            assert.ok(JSON.stringify(rolled.blocks.human) === JSON.stringify(doc.blocks.human));
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S13 runner 开关：false（及缺失/损坏）不读队列/不建候选目录；settings 可写 B 开关', async () => {
        const dir = tmp('runner');
        try {
            const settings = new SettingsStore(join(dir, 'cognition-settings.json'));
            assert.equal(settings.read().rsiSourceEvolveEnabled, undefined, 'B 开关默认未开启');
            settings.writeRsiSourceEvolve(false);
            const work = join(dir, 'work');
            const runnerUrl = pathToFileURL(join(process.cwd(), 'scripts', 'source-evolve', 'run.mjs')).href;
            const mod = (await import(__rewriteRelativeImportExtension(runnerUrl)));
            assert.equal(mod.readToggle(join(dir, 'cognition-settings.json')), false);
            writeFileSync(join(dir, 'bad.json'), '{bad', 'utf8');
            assert.equal(mod.readToggle(join(dir, 'bad.json')), false, '损坏设置按 false（fail-closed）');
            // tick 但设置 false：不建 work 目录、不读队列
            const { spawnSync } = await import('node:child_process');
            const run = spawnSync(process.execPath, [join(process.cwd(), 'scripts', 'source-evolve', 'run.mjs'), '--tick'], {
                env: { ...process.env, DSH_COGNITION_DATA_DIR: dir, DSH_SOURCE_EVOLVE_WORK: work },
                encoding: 'utf8',
            });
            assert.equal(run.status, 0);
            assert.equal(existsSync(work), false, 'false 时不建候选目录');
            assert.equal(existsSync(join(dir, 'cognition-source-evolve-latest.json')), false);
            settings.writeRsiSourceEvolve(true);
            assert.equal(mod.readToggle(join(dir, 'cognition-settings.json')), true);
            // true 但队列为空：tick 成功退出、不调模型、不建候选目录、不写通知 sink
            const runEmpty = spawnSync(process.execPath, [join(process.cwd(), 'scripts', 'source-evolve', 'run.mjs'), '--tick'], {
                env: { ...process.env, DSH_COGNITION_DATA_DIR: dir, DSH_SOURCE_EVOLVE_WORK: work },
                encoding: 'utf8',
            });
            assert.equal(runEmpty.status, 0);
            assert.equal(existsSync(work), false, '队列为空时不建候选目录');
            assert.equal(existsSync(join(dir, 'cognition-source-evolve-latest.json')), false, '无任务不写通知');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S6B learnLevel/autoRevise 门控：显式档位/旧布尔保留；auto 无能力留在 off 并写原因，有搜索+模型选 fast', () => {
        const explicit = resolveLearnLevelGate({ mode: 'auto', savedLevel: 'off', capability: true, modelAvailable: true });
        assert.equal(explicit.level, 'off');
        assert.ok(explicit.reason.includes('显式 learnLevel'));
        const oldDeep = resolveLearnLevelGate({ mode: 'auto', savedDeepResearch: true, capability: true, modelAvailable: true });
        assert.equal(oldDeep.level, 'deep');
        const oldFast = resolveLearnLevelGate({ mode: 'auto', savedAutoLearn: true, capability: true, modelAvailable: true });
        assert.equal(oldFast.level, 'fast');
        const oldOff = resolveLearnLevelGate({ mode: 'auto', savedAutoLearn: false, capability: true, modelAvailable: true });
        assert.equal(oldOff.level, 'off');
        const autoNoWeb = resolveLearnLevelGate({ mode: 'auto', capability: false, modelAvailable: true });
        assert.equal(autoNoWeb.level, 'off');
        assert.ok(autoNoWeb.reason.includes('能力不可用') || autoNoWeb.reason.includes('不生效'));
        const autoNoModel = resolveLearnLevelGate({ mode: 'auto', capability: true, modelAvailable: false });
        assert.equal(autoNoModel.level, 'off');
        const autoFast = resolveLearnLevelGate({ mode: 'auto', capability: true, modelAvailable: true });
        assert.equal(autoFast.level, 'fast');
        assert.equal(autoFast.auto, true);
        const autoDeep = resolveLearnLevelGate({ mode: 'auto', capability: true, modelAvailable: true, evidence: true });
        assert.equal(autoDeep.level, 'deep');
        const onNoCap = resolveLearnLevelGate({ mode: 'on', capability: false, modelAvailable: true });
        assert.equal(onNoCap.level, 'off');
        assert.ok(onNoCap.reason.includes('硬前提'));
        const off = resolveLearnLevelGate({ mode: 'off', capability: true, modelAvailable: true });
        assert.equal(off.level, 'off');
    });
    await test('S10 自动触发：显式纠正中的稳定偏好生成极小候选并过门写入；无偏好信号/确认类返回无候选+原因', async () => {
        const dir = tmp('persona-feedback');
        try {
            const file = join(dir, 'cognition-persona.json');
            const doc = {
                schema: 'cognition.persona',
                version: 1,
                revision: 7,
                updatedAt: 1,
                budget: { persona: 400, human: 400, total: 800 },
                blocks: {
                    persona: {
                        label: 'persona',
                        limit: 400,
                        value: '身份：直接务实的助手。\n边界：不编造事实。',
                        lockedPhrases: ['不编造事实'],
                        history: [],
                    },
                    human: { label: 'human', limit: 400, value: '用户是工程人员。', history: [] },
                },
            };
            writeFileSync(file, JSON.stringify(doc, null, 2), 'utf8');
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps'), now: () => 300 });
            const fakeProfile = { summary: () => ({ gate: 'sufficient' }) };
            const fakeMeasure = { currentDeltaFloor: () => 0 };
            const persona = new RsiPersona({ filePath: file, ledger, profile: fakeProfile, measure: fakeMeasure, now: () => 300 });
            const noSignal = await persona.attemptFromFeedback({ kind: 'correction', directive: '这个文件放到 2026 目录', evidenceRef: 'ev-a' });
            assert.equal(noSignal.accepted, false);
            assert.ok(noSignal.reasons.join('；').includes('无慢人格候选'));
            const confirmation = await persona.attemptFromFeedback({ kind: 'confirmation', directive: '以后回答先给结论', evidenceRef: 'ev-b' });
            assert.equal(confirmation.accepted, false);
            assert.equal(readFileSync(file, 'utf8'), JSON.stringify(doc, null, 2), '无候选/非纠正不写文件');
            const accepted = await persona.attemptFromFeedback({
                kind: 'correction',
                directive: '以后回答先给结论，简洁一点',
                sessionId: 's-1',
                evidenceRef: 'ev-c',
                deltaS: 1,
            });
            assert.equal(accepted.accepted, true, accepted.reasons.join('；'));
            const after = JSON.parse(readFileSync(file, 'utf8'));
            assert.equal(after.revision, 8);
            assert.ok(after.blocks.persona.value.includes('偏好：以后回答先给结论，简洁一点'));
            assert.ok(JSON.stringify(after.blocks.human) === JSON.stringify(doc.blocks.human), 'human 字节不变');
            assert.ok(after.blocks.persona.history[0].by === 'auto');
            const duplicate = await persona.attemptFromFeedback({ kind: 'correction', directive: '以后回答先给结论，简洁一点', evidenceRef: 'ev-d', deltaS: 1 });
            assert.equal(duplicate.accepted, false);
            assert.ok(duplicate.reasons.join('；').includes('已在 persona'));
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S14B 本地校准：真实 holdout 样本不足→insufficient；足够且效应超过噪声/区间不含 0→calibrated 并给出 δ floor', () => {
        const dir = tmp('calib');
        try {
            const measure = new RsiMeasure({ filePath: join(dir, 'evals.jsonl'), calibrationPath: join(dir, 'calib.jsonl'), now: () => 5000 });
            for (let i = 0; i < 3; i += 1) {
                measure.recordEval({ taskId: 't', split: 'holdout', arm: 'baseline', S: 1, C: 0.1, repeats: 1, metrics: {}, status: 'sufficient' });
                measure.recordEval({ taskId: 't', split: 'holdout', arm: 'candidate', S: 1.2, C: 0.1, repeats: 1, metrics: {}, status: 'sufficient' });
            }
            const small = measure.calibrateFromLocalData();
            assert.equal(small.calibrated, false);
            assert.equal(small.sampleCount, 3);
            assert.ok(small.insufficientReason?.includes('样本不足'));
            assert.equal(measure.currentDeltaFloor(), null);
            for (let i = 0; i < 37; i += 1) {
                measure.recordEval({ taskId: 't', split: 'holdout', arm: 'baseline', S: 1, C: 0.1, repeats: 1, metrics: {}, status: 'sufficient' });
                measure.recordEval({ taskId: 't', split: 'holdout', arm: 'candidate', S: 1.5, C: 0.1, repeats: 1, metrics: {}, status: 'sufficient' });
            }
            const cal = measure.calibrateFromLocalData();
            assert.equal(cal.sampleCount, 40);
            assert.equal(cal.fixtureOnly, false);
            assert.ok(typeof cal.estimate === 'number' && cal.estimate > 0);
            assert.ok(typeof cal.delta === 'number' && cal.delta >= 0);
            assert.ok(typeof cal.ciWidth === 'number' && cal.ciWidth > 0);
            assert.equal(cal.calibrated, true, cal.insufficientReason ?? '');
            assert.equal(measure.currentDeltaFloor(), cal.delta);
            assert.ok(measure.readCalibration().length === 2);
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S4/S14 评估闭环：本地回放写 EvalRecord→自动校准 δ→门控可接受；无回放仍 insufficient', async () => {
        const dir = tmp('eval-loop');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps'), now: () => 1000 });
            const profile = new RsiProfileStore({ eventsPath: join(dir, 'ev.jsonl'), profilePath: join(dir, 'pr.json'), now: () => 1000 });
            const measure = new RsiMeasure({ filePath: join(dir, 'evals.jsonl'), calibrationPath: join(dir, 'cal.jsonl'), now: () => 1000 });
            const queue = new SourceTaskQueue({ filePath: join(dir, 'tasks.jsonl'), now: () => 1000 });
            const gate = new RsiGate({ ledger, now: () => 1000 });
            for (let i = 0; i < 3; i += 1) {
                profile.observe({ kind: 'explicit', signalKind: 'confirmation', signal: 1, reliabilityTier: 'explicit_confirm', source: 'test' });
            }
            assert.equal(profile.summary().gate, 'sufficient');
            let applied = 0;
            const evolve = new RsiEvolve({
                ledger,
                gate,
                profile,
                measure,
                queue,
                now: () => 1000,
                // 模拟真实本地成功轨迹留出回放：12 条成对代理分数（基线 0/候选 1），不含原文
                localReplay: (c) => (c.id === 'replay-ok' ? { baseline: Array(12).fill(0), candidate: Array(12).fill(1) } : null),
                apply: async () => {
                    applied += 1;
                    return { applied: true };
                },
                snapshotPaths: () => [],
            });
            const res = await evolve.proposeCandidate({
                id: 'replay-ok',
                artifactType: 'skill',
                action: 'add',
                component: 'test',
                payload: validSkillCandidate().payload,
                evidenceRefs: ['trace:a'],
                cost: 0,
            });
            assert.equal(res.decision, 'accepted', res.reasons.join('；'));
            assert.equal(applied, 1, '只有门控 accepted 才 apply');
            assert.equal(measure.readEvals().length, 24, '12 对 baseline/candidate EvalRecord 写盘');
            const cal = measure.readCalibration().at(-1);
            assert.equal(cal?.calibrated, true);
            assert.equal(measure.currentDeltaFloor(), cal?.delta);
            const noReplay = await evolve.proposeCandidate({
                id: 'replay-none',
                artifactType: 'skill',
                action: 'add',
                component: 'test',
                payload: validSkillCandidate().payload,
                evidenceRefs: ['trace:b'],
                cost: 0,
            });
            assert.equal(noReplay.decision, 'insufficient', '无真实回放仍 insufficient，不伪造通过');
            assert.equal(applied, 1);
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
    await test('S14 自动回滚：消费回滚信号对已接受自动产物执行反向操作并写 rolled_back；未接受不误动', () => {
        const dir = tmp('rollback');
        try {
            const ledger = new RsiLedger({ filePath: join(dir, 'ledger.jsonl'), snapshotDir: join(dir, 'snaps'), now: () => 2000 });
            ledger.append({ candidateId: 'c1', artifactType: 'playbook', targetId: 'pb-1', action: 'retire', evidence: ['e'], verdict: 'accepted' });
            const calls = [];
            const adapters = {
                ledger,
                revivePlaybook: (id) => { calls.push('revive-playbook:' + id); return true; },
                retirePlaybook: (id) => { calls.push('retire-playbook:' + id); return true; },
                archiveSkill: (id) => { calls.push('archive-skill:' + id); return true; },
                reviveSkill: () => true,
                archivePathRule: () => true,
                revivePathRule: () => true,
                deactivateStance: () => true,
                rollbackPersona: () => true,
            };
            const r1 = rollbackAcceptedArtifact('pb-1', '显式负反馈', adapters);
            assert.equal(r1.rolledBack, true);
            assert.deepEqual(calls, ['revive-playbook:pb-1'], 'accepted retire → 反向 revive');
            const last = ledger.readAll().at(-1);
            assert.equal(last?.verdict, 'rolled_back');
            assert.equal(last?.targetId, 'pb-1');
            const r2 = rollbackAcceptedArtifact('pb-unknown', 'x', adapters);
            assert.equal(r2.rolledBack, false);
            assert.equal(calls.length, 1, '未接受产物不误动');
            ledger.append({ candidateId: 'c2', artifactType: 'playbook', targetId: 'pb-2', action: 'add', evidence: ['e'], verdict: 'accepted' });
            const r3 = rollbackAcceptedArtifact('pb-2', '显式负反馈', adapters);
            assert.equal(r3.rolledBack, true);
            assert.ok(calls.includes('retire-playbook:pb-2'), 'accepted add → 反向 retire');
            ledger.append({ candidateId: 'c3', artifactType: 'persona', targetId: 'persona', action: 'update', snapshotId: 'persona-snap', evidence: ['e'], verdict: 'accepted' });
            let rolledSnap = '';
            const r4 = rollbackAcceptedArtifact('persona', '漂移', { ...adapters, rollbackPersona: (sid) => { rolledSnap = sid; return true; } });
            assert.equal(r4.rolledBack, true);
            assert.equal(rolledSnap, 'persona-snap');
        }
        finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
}
