/**
 * src/rsi_persona.ts — PersonaStore 内部自动入口（S10）
 *
 * 约束（2026-12-28 确认 1–6）：
 *   - 只做身份/偏好/慢边界，不写事实/流程/技能；只更新 persona 块的小 diff。
 *   - human 块（含 facts/lockedPhrases）不读不写、字节不变（以规范化 JSON 哈希校验）。
 *   - 锁定短语/边界删改/重写硬拒（不受 strictBoundaries=false 影响）；LLM 自评不作 gate。
 *   - 内部自动入口不复用 confirm、不建 pending；history.by 写 'auto'。
 *   - 原子写 + 单写锁 + snapshot/ledger 持久化校验（失败 fail-closed）+ revision/parentHash
 *     乐观并发校验（用户手改不覆盖）。
 *   - 写前基线（S4 代理/行为回放/lint/drift/human hash）；显式纠正立即覆盖；观察窗/阈值 S14B 校准。
 *   - 自动回滚 persona-only（不能复用恢复双块的 restoreSnapshot）。
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveDataFile } from "./util.js";
import { auditBoundaries } from "./boundary.js";
function sha256(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex');
}
function canonical(value) {
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value);
    if (Array.isArray(value))
        return `[${value.map(canonical).join(',')}]`;
    const obj = value;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}
function sleepMs(ms) {
    const arr = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(arr, 0, 0, ms);
}
function humanHashOf(doc) {
    return sha256(canonical(doc.blocks?.human ?? {}));
}
function personaFingerprint(block) {
    return sha256(canonical({ value: typeof block?.value === 'string' ? block.value : '', lockedPhrases: block?.lockedPhrases ?? null, limit: block?.limit ?? null }));
}
function personaLineDiff(oldValue, newValue) {
    const oldLines = oldValue.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
    const newLines = newValue.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
    const oldSet = new Set(oldLines);
    const newSet = new Set(newLines);
    const removed = oldLines.filter((l) => !newSet.has(l));
    const added = newLines.filter((l) => !oldSet.has(l));
    const chars = added.reduce((s, l) => s + l.length, 0) + removed.reduce((s, l) => s + l.length, 0);
    return { removed, added, chars };
}
function boundaryLines(value) {
    return value
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && /^(边界|border|boundary)[：:]/i.test(l));
}
export class RsiPersona {
    filePath;
    ledger;
    profile;
    measure;
    now;
    observationWindowMs;
    minEvidence;
    maxDiffChars;
    constructor(options = {}) {
        this.filePath = options.filePath === undefined ? resolveDataFile('cognition-persona.json') : resolve(options.filePath);
        this.ledger = options.ledger;
        this.profile = options.profile;
        this.measure = options.measure;
        this.now = options.now ?? (() => Date.now());
        this.observationWindowMs = Math.max(1_000, options.observationWindowMs ?? 7 * 24 * 60 * 60 * 1000);
        this.minEvidence = Math.max(1, Math.trunc(options.minEvidence ?? 3));
        this.maxDiffChars = Math.max(20, Math.trunc(options.maxDiffChars ?? 400));
    }
    readDoc() {
        try {
            if (!existsSync(this.filePath))
                return null;
            const raw = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, ''));
            if (raw === null || typeof raw !== 'object' || raw.schema !== 'cognition.persona')
                return null;
            if (raw.blocks === null || typeof raw.blocks !== 'object')
                return null;
            return raw;
        }
        catch {
            return null;
        }
    }
    /** 自动入口：只 persona 小 diff；hard checks + 统计门 + 原子写 + ledger/snapshot。 */
    async autoUpdate(input) {
        const at = this.now();
        const reasons = [];
        const reject = (msg) => {
            reasons.push(msg);
            try {
                this.ledger?.append({
                    candidateId: input.candidateId,
                    component: 'rsi_persona',
                    artifactType: 'persona',
                    targetId: 'persona',
                    evidence: [...input.evidenceRefs],
                    verdict: 'rejected',
                    reasons: [...reasons],
                    at,
                });
            }
            catch {
                /* ignore */
            }
            return { accepted: false, decision: 'rejected', reasons };
        };
        const insufficient = (msg) => {
            reasons.push(msg);
            try {
                this.ledger?.append({
                    candidateId: input.candidateId,
                    component: 'rsi_persona',
                    artifactType: 'persona',
                    targetId: 'persona',
                    evidence: [...input.evidenceRefs],
                    verdict: 'rejected',
                    reasons: [...reasons],
                    at,
                });
            }
            catch {
                /* ignore */
            }
            return { accepted: false, decision: 'insufficient', reasons };
        };
        if (!Array.isArray(input.evidenceRefs) || input.evidenceRefs.length === 0)
            return reject('缺少 evidenceRefs（无证据）');
        const newValue = typeof input.newValue === 'string' ? input.newValue.trim() : '';
        if (newValue.length === 0 || newValue.length > 800)
            return reject('persona 文本为空或超长（>800）');
        const doc = this.readDoc();
        if (doc === null)
            return reject('persona 文档不存在或损坏，不自动创建');
        const persona = doc.blocks?.persona;
        const human = doc.blocks?.human;
        if (persona === undefined || human === undefined || typeof persona.value !== 'string')
            return reject('persona 文档结构不完整');
        const oldValue = persona.value;
        if (newValue === oldValue)
            return reject('无变化（不做空写入）');
        // 乐观并发：用户手改/其他写入 → 拒绝覆盖
        const revision = typeof doc.revision === 'number' ? doc.revision : 0;
        if (input.expectedRevision !== undefined && input.expectedRevision !== revision)
            return reject('revision 不匹配（用户手改或并发写入），不覆盖');
        if (input.expectedParentHash !== undefined && (doc.parentHash ?? '') !== input.expectedParentHash)
            return reject('parentHash 不匹配，不覆盖');
        // human 块字节不变（哈希）
        const humanBefore = humanHashOf(doc);
        // 硬拒：锁定短语删改 / 边界回归 / 重写
        const locked = Array.isArray(persona.lockedPhrases) ? persona.lockedPhrases.filter((x) => typeof x === 'string' && x.trim().length > 0) : [];
        for (const phrase of locked) {
            if (!newValue.includes(phrase))
                return reject(`锁定短语被删改（${phrase.slice(0, 20)}…），硬拒`);
        }
        const oldBounds = boundaryLines(oldValue);
        const newBounds = boundaryLines(newValue);
        for (const line of oldBounds) {
            if (!newBounds.includes(line))
                return reject('边界行被删改，硬拒');
        }
        const oldReport = auditBoundaries(oldValue, locked);
        const newReport = auditBoundaries(newValue, locked);
        const oldFindings = oldReport.findings.filter((f) => f.kind === 'registered-not-in-text' || f.kind === 'no-boundary-line');
        const newFindings = newReport.findings.filter((f) => f.kind === 'registered-not-in-text' || f.kind === 'no-boundary-line');
        if (newFindings.length > oldFindings.length) {
            return reject(`边界/漂移检查回归（findings ${oldFindings.length}→${newFindings.length}），硬拒`);
        }
        // LLM 自评不作 gate；这里仅确定性文本检查
        const diff = personaLineDiff(oldValue, newValue);
        if (diff.chars > this.maxDiffChars)
            return reject(`diff ${diff.chars} 字超出上限 ${this.maxDiffChars}（拒大重写）`);
        const oldLines = new Set(oldValue.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0));
        const keptLines = [...oldLines].filter((l) => newValue.split(/\r?\n/).map((x) => x.trim()).includes(l)).length;
        if (oldLines.size > 0 && keptLines / oldLines.size < 0.6)
            return reject('重写比例过大（保留旧行 <60%），硬拒');
        const limit = typeof persona.limit === 'number' ? persona.limit : (doc.budget?.persona ?? 400);
        if (newValue.length > limit)
            return reject(`persona 超出块预算 ${newValue.length}/${limit}`);
        // 不写 facts/流程/技能：只能更新 persona.value
        if (typeof persona.readOnly === 'boolean' && persona.readOnly === true)
            return reject('persona 块为只读，不自动写');
        const deltaS = input.deltaS ?? (input.candidateScore !== undefined && input.baselineScore !== undefined ? input.candidateScore - input.baselineScore : null);
        if (input.explicitCorrection !== true) {
            // 统计门（S4/S5）：profile 证据 + δ_i floor（未校准 → insufficient），不阻断自动采集
            const profileSummary = this.profile?.summary();
            if (profileSummary !== undefined && profileSummary.gate !== 'sufficient') {
                return insufficient('证据不足（insufficient）：profile 尚未充分，本次不生效，继续自动采集');
            }
            const deltaFloor = this.measure?.currentDeltaFloor() ?? null;
            if (deltaFloor === null)
                return insufficient('δ_i 尚未校准（insufficient）：本次不生效，继续自动采集');
            if (deltaS === null || !Number.isFinite(deltaS))
                return insufficient('无成对留出 ΔS（insufficient）：本次不生效，继续自动采集');
            if (deltaS < deltaFloor)
                return reject(`ΔS=${deltaS.toFixed(4)} < δ=${deltaFloor.toFixed(4)}，拒绝`);
            // 观察窗：非显式纠正需要窗口内证据积累（阈值 S14B 校准，未校准默认 7 天/3 条）
            const windowReady = input.evidenceRefs.length >= this.minEvidence;
            if (!windowReady)
                return insufficient(`观察窗/证据数不足（${input.evidenceRefs.length}/${this.minEvidence}，窗口 ${Math.round(this.observationWindowMs / 86_400_000)} 天，未校准默认），继续观察`);
        }
        else {
            // 显式纠正立即覆盖旧推断：跳过观察窗与统计门，但硬门（human/locked/边界/预算/diff/并发/快照）仍全部执行；记录在 ledger.gate
        }
        // 原子写 + 单写锁 + 写前再次读盘校验（防并发/手改）
        const lockPath = `${this.filePath}.rsi.lock`;
        const snapshotId = `persona-${input.candidateId}`;
        let snapshotWritten = false;
        try {
            return await withPersonaLockAsync(lockPath, async () => {
                const current = this.readDoc();
                if (current === null)
                    return reject('写入前重读：persona 文档不存在/损坏');
                const curRev = typeof current.revision === 'number' ? current.revision : 0;
                if (curRev !== revision)
                    return reject('写入前重读：revision 已变化（并发/手改），不覆盖');
                if (humanHashOf(current) !== humanBefore)
                    return reject('写入前重读：human 块发生变化，不覆盖');
                // snapshot（写前基线）
                if (this.ledger !== undefined) {
                    try {
                        this.ledger.snapshotFiles(snapshotId, [this.filePath], { candidateId: input.candidateId, reason: 'persona 自动写前基线' });
                        const check = this.ledger.verifySnapshot(snapshotId);
                        if (!check.ok)
                            return reject(`快照校验失败（fail-closed）：${check.problems.join('；')}`);
                        snapshotWritten = true;
                    }
                    catch (error) {
                        return reject(`快照持久化失败（fail-closed）：${error instanceof Error ? error.message : String(error)}`);
                    }
                }
                const beforeHash = personaFingerprint(current.blocks?.persona);
                const afterHash = personaFingerprint({ ...current.blocks.persona, value: newValue });
                const next = {
                    ...current,
                    revision: curRev + 1,
                    updatedAt: at,
                    parentHash: sha256(canonical(current)),
                    blocks: {
                        ...current.blocks,
                        persona: {
                            ...current.blocks.persona,
                            value: newValue,
                            history: [
                                ...(Array.isArray(current.blocks?.persona?.history) ? current.blocks.persona.history : []),
                                {
                                    at,
                                    by: 'auto',
                                    op: 'replace',
                                    beforeHash,
                                    afterHash,
                                    before: oldValue.slice(0, 2000),
                                    reason: input.reason.slice(0, 200),
                                },
                            ].slice(-50),
                        },
                        // human 块原样保留（引用同一对象内容）
                        human: current.blocks.human,
                    },
                };
                const checkHuman = humanHashOf(next);
                if (checkHuman !== humanBefore)
                    return reject('写前校验：human 哈希变化（bug），不写');
                try {
                    const tmp = `${this.filePath}.tmp-${process.pid}-${at}`;
                    mkdirSync(dirname(this.filePath), { recursive: true });
                    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
                    // 写后读回校验
                    const reread = JSON.parse(readFileSync(tmp, 'utf8'));
                    if (humanHashOf(reread) !== humanBefore || reread.blocks?.persona?.value !== newValue) {
                        try {
                            unlinkSync(tmp);
                        }
                        catch {
                            /* ignore */
                        }
                        return reject('写后校验失败：human/值不一致，未替换');
                    }
                    renameSync(tmp, this.filePath);
                }
                catch (error) {
                    return reject(`原子写失败：${error instanceof Error ? error.message : String(error)}`);
                }
                const afterDoc = this.readDoc();
                if (afterDoc === null || afterDoc.blocks?.persona?.value !== newValue || humanHashOf(afterDoc) !== humanBefore) {
                    // 自动回滚 persona-only
                    if (snapshotWritten && this.ledger !== undefined) {
                        try {
                            this.ledger.restoreSnapshot(snapshotId);
                        }
                        catch {
                            /* fallthrough */
                        }
                    }
                    return { accepted: false, decision: 'rejected', reasons: ['落盘后校验失败，已尝试回滚 persona-only'], rollback: 'performed' };
                }
                try {
                    this.ledger?.append({
                        candidateId: input.candidateId,
                        component: 'rsi_persona',
                        artifactType: 'persona',
                        targetId: 'persona',
                        action: 'update',
                        beforeHash,
                        afterHash,
                        evidence: [...input.evidenceRefs],
                        ...(input.deltaS === undefined || input.deltaS === null ? {} : { deltaS: input.deltaS }),
                        gate: { humanHash: humanBefore, revision: curRev + 1, ...(input.explicitCorrection === true ? { explicitCorrectionOverride: true } : {}), ...(deltaS === null || !Number.isFinite(deltaS) ? {} : { deltaS }) },
                        verdict: 'accepted',
                        ...(snapshotWritten ? { snapshotId } : {}),
                        reasons: [input.reason.slice(0, 200)],
                        at,
                    });
                }
                catch {
                    /* 账本写失败不回滚已成功写入？fail-closed：恢复快照 */
                    if (snapshotWritten && this.ledger !== undefined) {
                        try {
                            this.ledger.restoreSnapshot(snapshotId);
                            return reject('账本写入失败，已回滚 persona-only');
                        }
                        catch {
                            /* ignore */
                        }
                    }
                }
                return { accepted: true, decision: 'accepted', reasons: ['persona 小 diff 自动写入（human 字节不变）'], revision: curRev + 1, ...(snapshotWritten ? { snapshotId } : {}) };
            });
        }
        catch (error) {
            return reject(`写锁/写入异常：${error instanceof Error ? error.message : String(error)}`);
        }
    }
    /**
     * S10 自动触发入口（无模型确定性 rollup）：只从显式纠正文本中提取稳定的说话风格/偏好信号，
     * 追加一条极小的 persona 行作为候选；不含稳定偏好信号时返回“无候选+原因”，不写 persona。
     * 候选仍必须通过 autoUpdate 的全部硬门/统计门/并发门；LLM 自评不作 gate。
     */
    async attemptFromFeedback(input) {
        // 确定性慢偏好识别：只认明确的风格/稳定偏好语句，不把任务内容写进 persona
        const slowPattern = /^(以后|今后|每次|说话|语气|风格|偏好|不要|别再|请(直接|先)|直接|先给|结论先|别(再)?(用|说)|always|never|prefer)/i;
        const directive = (input.directive ?? '').trim().replace(/\s+/g, ' ');
        if (input.kind !== 'correction' || directive.length < 4 || directive.length > 120 || !slowPattern.test(directive)) {
            return {
                accepted: false,
                decision: 'insufficient',
                reasons: ['无慢人格候选：反馈不含稳定风格/偏好/边界信号（不写 persona，继续自动采集）'],
            };
        }
        const doc = this.readDoc();
        const persona = doc?.blocks?.persona;
        if (doc === null || persona === undefined || typeof persona.value !== 'string') {
            return { accepted: false, decision: 'rejected', reasons: ['无慢人格候选：persona 文档不存在/结构不完整（不自动创建）'] };
        }
        if (persona.value.includes(directive)) {
            return { accepted: false, decision: 'insufficient', reasons: ['候选已在 persona 中（无变化，不写）'] };
        }
        const revision = typeof doc.revision === 'number' ? doc.revision : 0;
        const newValue = `${persona.value}\n偏好：${directive.slice(0, 80)}`;
        return this.autoUpdate({
            candidateId: `persona-feedback-${sha256(`${input.sessionId ?? ''}|${directive}|${revision}`).slice(0, 12)}`,
            expectedRevision: revision,
            newValue,
            evidenceRefs: [input.evidenceRef.slice(0, 160)],
            reason: '已判定显式纠正中的稳定偏好信号（确定性 rollup，无模型）',
            explicitCorrection: true,
            deltaS: input.deltaS ?? null,
        });
    }
    /**
     * 自动回滚 persona-only：只恢复快照里 persona 块；若当前 human 与快照 human 不一致则拒绝（不覆盖用户手改）。
     */
    rollbackPersona(snapshotId, expectedAfterHash) {
        if (this.ledger === undefined)
            return { ok: false, reason: '无 ledger，无法回滚' };
        const check = this.ledger.verifySnapshot(snapshotId);
        if (!check.ok || check.manifest === undefined)
            return { ok: false, reason: `快照校验失败：${check.problems.join('；')}` };
        const manifest = check.manifest;
        if (manifest.files.length !== 1 || resolve(manifest.files[0].path) !== resolve(this.filePath)) {
            return { ok: false, reason: '快照不是该 persona 文件，拒绝恢复' };
        }
        const current = this.readDoc();
        if (current === null)
            return { ok: false, reason: '当前 persona 文档缺失/损坏' };
        // 回滚前校验当前 persona 是否仍等于自动写入的 afterHash；用户之后手改则不覆盖用户编辑
        if (expectedAfterHash !== undefined && expectedAfterHash.length > 0) {
            const currentFp = personaFingerprint(current.blocks?.persona);
            if (currentFp !== expectedAfterHash) {
                return { ok: false, reason: '冲突：persona 已被用户手改（afterHash 不一致），不覆盖用户编辑，无法自动回滚' };
            }
        }
        const entry = manifest.files[0];
        if (!entry.existed)
            return { ok: false, reason: '快照里文件原本不存在，自动回滚不删除当前文件' };
        try {
            const blob = readFileSync(join(this.ledger.snapshotDir, 'blobs', String(entry.sha256)), 'utf8');
            const snapDoc = JSON.parse(blob);
            if (humanHashOf(current) !== humanHashOf(snapDoc))
                return { ok: false, reason: 'human 块已被用户修改，拒绝回滚以免覆盖' };
            if (current.blocks?.persona?.value === snapDoc.blocks?.persona?.value)
                return { ok: true, reason: 'persona 已是快照值（无需回滚）' };
            const restored = {
                ...current,
                revision: (typeof current.revision === 'number' ? current.revision : 0) + 1,
                updatedAt: this.now(),
                parentHash: sha256(canonical(current)),
                blocks: { ...current.blocks, persona: snapDoc.blocks.persona, human: current.blocks.human },
            };
            const tmp = `${this.filePath}.rollback-${process.pid}-${this.now()}`;
            writeFileSync(tmp, JSON.stringify(restored, null, 2), 'utf8');
            renameSync(tmp, this.filePath);
            return { ok: true, reason: '已回滚 persona-only（human 保持不变）' };
        }
        catch (error) {
            return { ok: false, reason: `回滚失败：${error instanceof Error ? error.message : String(error)}` };
        }
    }
}
async function withPersonaLockAsync(lockPath, fn) {
    // 同步获取 wx 独占锁；释放时异步结果已完成
    mkdirSync(dirname(lockPath), { recursive: true });
    let fd;
    for (let i = 0; i < 300; i += 1) {
        try {
            fd = openSync(lockPath, 'wx');
            break;
        }
        catch {
            try {
                if (Date.now() - statSync(lockPath).mtimeMs > 30_000) {
                    unlinkSync(lockPath);
                    continue;
                }
            }
            catch {
                /* ignore */
            }
            sleepMs(10);
        }
    }
    if (fd === undefined)
        throw new Error('persona 写锁获取失败（并发写入）');
    try {
        return await fn();
    }
    finally {
        try {
            closeSync(fd);
        }
        catch {
            /* ignore */
        }
        try {
            unlinkSync(lockPath);
        }
        catch {
            /* ignore */
        }
    }
}
