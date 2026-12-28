/**
 * src/path_rules.ts — 路径触发规则（S7）
 *
 * 约束：
 *   - 只从已验证的结构化路径字段（path / file_path）采集；shell/patch/未知字段不解析，
 *     返回 path-unsupported 并留原因。
 *   - 相对路径只按宿主提供的可信工作区根（cwd）解析；无基准 → path-unresolved。
 *   - 按自动派生的项目 scope（工作区路径哈希）隔离；只存归一化相对路径/哈希，
 *     不存绝对 home、原始命令、用户原文。
 *   - 仅从带路径证据的重复信号生成候选；候选必须经 rsi_gate 才生效。
 *   - 首触不预注入（采集发生在工具调用时），下一轮渲染才生效。
 *   - 冲突规则 fail-closed 不注入。
 */
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { resolveDataFile } from "./util.js";
const DEFAULT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MIN_COUNT = 2;
const MAX_OBSERVATIONS = 5_000;
const RULE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
function sha256(text) {
    return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}
function sleepMs(ms) {
    const arr = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(arr, 0, 0, ms);
}
function withFileLock(lockPath, fn) {
    mkdirSync(dirname(lockPath), { recursive: true });
    let fd;
    for (let i = 0; i < 600; i += 1) {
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
                /* 另一个进程可能先清理了 */
            }
            sleepMs(5);
        }
    }
    if (fd === undefined)
        throw new Error('路径规则锁获取失败');
    try {
        return fn();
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
/** 归一化相对路径：统一分隔符、拒绝绝对路径/盘符/../空段。 */
export function normalizeRelativePath(input) {
    if (typeof input !== 'string')
        return null;
    let p = input.trim().replace(/\\/g, '/');
    if (p.length === 0 || p.length > 1024)
        return null;
    if (/^[A-Za-z]:/.test(p) || p.startsWith('/') || p.startsWith('~'))
        return null;
    if (/[\u0000-\u001f]/.test(p))
        return null;
    while (p.startsWith('./'))
        p = p.slice(2);
    const segments = p.split('/');
    if (segments.some((s) => s.length === 0 || s === '.' || s === '..'))
        return null;
    if (segments.length > 32)
        return null;
    return segments.join('/');
}
/** 自动派生项目 scope（工作区根哈希；不存根路径本身）。 */
export function deriveScope(cwd) {
    const normalized = cwd.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    return `scope-${sha256(normalized)}`;
}
function escapeRegex(ch) {
    return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/** 简化 glob：** 跨段、* 段内、? 单字符；其余按字面量。 */
export function globToRegExp(pattern) {
    const norm = normalizeRelativePath(pattern);
    if (norm === null)
        return null;
    let out = '^';
    for (let i = 0; i < norm.length; i += 1) {
        const ch = norm[i];
        if (ch === '*') {
            if (norm[i + 1] === '*') {
                if (norm[i + 2] === '/') {
                    out += '(?:.*/)?';
                    i += 2;
                }
                else {
                    out += '.*';
                    i += 1;
                }
            }
            else {
                out += '[^/]*';
            }
        }
        else if (ch === '?') {
            out += '[^/]';
        }
        else {
            out += escapeRegex(ch);
        }
    }
    out += '$';
    return new RegExp(out, 'i');
}
export function pathMatches(pattern, relPath) {
    const norm = normalizeRelativePath(relPath);
    if (norm === null)
        return false;
    const re = globToRegExp(pattern);
    if (re === null)
        return false;
    return re.test(norm);
}
export class PathRuleStore {
    filePath;
    observationsPath;
    now;
    windowMs;
    minCount;
    constructor(options = {}) {
        this.filePath = options.filePath === undefined ? resolveDataFile('cognition-path-rules.json') : resolve(options.filePath);
        this.observationsPath =
            options.observationsPath === undefined
                ? resolveDataFile('cognition-path-observations.jsonl')
                : resolve(options.observationsPath);
        this.now = options.now ?? (() => Date.now());
        this.windowMs = Math.max(1_000, options.windowMs ?? DEFAULT_WINDOW_MS);
        this.minCount = Math.max(1, Math.trunc(options.minCount ?? DEFAULT_MIN_COUNT));
    }
    readRules() {
        try {
            if (!existsSync(this.filePath))
                return { rules: [], nextId: 1 };
            const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
            const rules = Array.isArray(raw.rules) ? raw.rules.filter((r) => r !== null && typeof r === 'object' && typeof r.id === 'string' && typeof r.pattern === 'string') : [];
            return { rules, nextId: typeof raw.nextId === 'number' ? raw.nextId : rules.length + 1 };
        }
        catch {
            return { rules: [], nextId: 1 };
        }
    }
    writeRules(data) {
        mkdirSync(dirname(this.filePath), { recursive: true });
        const tmp = `${this.filePath}.tmp-${process.pid}-${this.now()}`;
        writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
        renameSync(tmp, this.filePath);
    }
    list(includeDisabled = true) {
        return this.readRules().rules.filter((r) => includeDisabled || r.enabled).map((r) => ({ ...r }));
    }
    /** 采集一次结构化路径。返回 status + 归一化相对路径/哈希；不落绝对路径。 */
    observe(input) {
        const toolName = typeof input.toolName === 'string' ? input.toolName.trim() : '';
        if (toolName.length === 0)
            return { status: 'path-unsupported', reason: '缺少工具名' };
        if (input.pathValue === undefined || input.pathValue === null) {
            return { status: 'path-unsupported', reason: '调用不含已验证的结构化路径字段 path/file_path' };
        }
        if (typeof input.pathValue !== 'string' || input.pathValue.trim().length === 0 || input.pathValue.length > 1024) {
            return { status: 'path-invalid', reason: '路径字段不是合法字符串' };
        }
        if (/[\u0000-\u001f]/.test(input.pathValue))
            return { status: 'path-invalid', reason: '路径含控制字符' };
        const raw = input.pathValue.trim();
        let rel;
        let scope;
        if (isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\')) {
            if (typeof input.cwd !== 'string' || input.cwd.trim().length === 0 || !isAbsolute(input.cwd)) {
                return { status: 'path-unresolved', reason: '绝对路径缺少可信工作区根（cwd）' };
            }
            const root = resolve(input.cwd);
            const resolved = resolve(raw);
            const relRaw = relative(root, resolved);
            if (relRaw.length === 0 || relRaw.startsWith('..') || isAbsolute(relRaw)) {
                return { status: 'path-unresolved', reason: '路径不在可信工作区根内' };
            }
            rel = normalizeRelativePath(relRaw);
            scope = deriveScope(root);
        }
        else {
            if (typeof input.cwd !== 'string' || input.cwd.trim().length === 0 || !isAbsolute(input.cwd)) {
                return { status: 'path-unresolved', reason: '相对路径缺少可信工作区根（cwd）' };
            }
            rel = normalizeRelativePath(raw);
            scope = deriveScope(resolve(input.cwd));
        }
        if (rel === null)
            return { status: 'path-invalid', reason: '路径归一化失败（绝对/穿越/非法段）' };
        const hash = sha256(`${scope}:${rel}`);
        const observation = {
            seq: this.readObservations().length + 1,
            at: this.now(),
            scope,
            relPath: rel,
            hash,
            toolName: toolName.slice(0, 80),
            kind: input.kind ?? 'positive',
            sessionId: (input.sessionId ?? '').slice(0, 80),
            turn: typeof input.turn === 'number' && Number.isFinite(input.turn) ? input.turn : -1,
            ...(typeof input.evidenceRef === 'string' && input.evidenceRef.length > 0 ? { evidenceRef: input.evidenceRef.slice(0, 120) } : {}),
        };
        this.appendObservation(observation);
        return { status: 'observed', scope, relPath: rel, hash };
    }
    readObservations() {
        try {
            if (!existsSync(this.observationsPath))
                return [];
            const out = [];
            for (const line of readFileSync(this.observationsPath, 'utf8').split(/\r?\n/)) {
                const t = line.trim();
                if (t.length === 0)
                    continue;
                try {
                    const o = JSON.parse(t);
                    if (o !== null && typeof o === 'object' && typeof o.scope === 'string' && typeof o.relPath === 'string' && typeof o.at === 'number')
                        out.push(o);
                }
                catch {
                    /* 坏行跳过 */
                }
            }
            return out;
        }
        catch {
            return [];
        }
    }
    appendObservation(observation) {
        mkdirSync(dirname(this.observationsPath), { recursive: true });
        withFileLock(`${this.observationsPath}.lock`, () => {
            appendFileSync(this.observationsPath, `${JSON.stringify(observation)}\n`, 'utf8');
            // 有界：超过上限时保留时间最近的 MAX_OBSERVATIONS 条（原子重写）
            const all = existsSync(this.observationsPath)
                ? readFileSync(this.observationsPath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0)
                : [];
            if (all.length > MAX_OBSERVATIONS) {
                const kept = all.slice(-MAX_OBSERVATIONS);
                const tmp = `${this.observationsPath}.tmp-${process.pid}`;
                writeFileSync(tmp, `${kept.join('\n')}\n`, 'utf8');
                renameSync(tmp, this.observationsPath);
            }
        });
    }
    /**
     * 从重复的路径证据确定性生成候选（需同一 scope+relPath 在窗口内达到最小次数，
     * 且至少有 correction/negative 或同轮/同会话多次正向命中；不存原文）。
     */
    generateCandidates(options = {}) {
        const now = options.now ?? this.now();
        const from = now - this.windowMs;
        const observations = this.readObservations().filter((o) => o.at >= from && o.at <= now);
        const groups = new Map();
        for (const o of observations) {
            if (o.kind === 'positive' && o.toolName === '')
                continue;
            const key = `${o.scope}|${o.relPath}`;
            const list = groups.get(key) ?? [];
            list.push(o);
            groups.set(key, list);
        }
        const existing = new Set(this.list().filter((r) => r.enabled).map((r) => `${r.scope}|${r.pattern}`));
        const candidates = [];
        for (const [key, list] of groups) {
            if (list.length < this.minCount)
                continue;
            const [scope, pattern] = key.split('|');
            if (existing.has(key))
                continue;
            const corrections = list.filter((o) => o.kind !== 'positive');
            // 仅重复正向命中但不带任何纠正/负向证据的，不生成候选（交 S9 观察）
            if (corrections.length === 0 && list.length < this.minCount + 1)
                continue;
            const evidenceRefs = [...new Set(list.map((o) => o.evidenceRef ?? o.hash))].slice(0, 12);
            const text = `涉及路径 ${pattern} 时，先参考此前在该文件上的纠正与约定（自动规则，证据 ${list.length} 条）。`;
            candidates.push({
                id: `path-auto-${sha256(`${scope}:${pattern}:${evidenceRefs.join(',')}`)}`,
                scope,
                pattern,
                text,
                evidenceRefs,
                count: list.length,
                window: { from: Math.min(...list.map((o) => o.at)), to: Math.max(...list.map((o) => o.at)) },
            });
        }
        return candidates;
    }
    /** 自动候选过门后写入（origin 必须为 auto）；返回已存在时幂等。 */
    addAutoRule(input) {
        const pattern = normalizeRelativePath(input.pattern);
        if (pattern === null)
            return null;
        const text = input.text.trim();
        if (text.length < 4 || text.length > 500)
            return null;
        return withFileLock(`${this.filePath}.lock`, () => {
            const data = this.readRules();
            const existing = data.rules.find((r) => r.scope === input.scope && r.pattern === pattern);
            if (existing !== undefined)
                return { ...existing };
            const now = this.now();
            const rule = {
                id: `path-${data.nextId}`,
                origin: input.origin ?? 'auto',
                scope: input.scope,
                pattern,
                text,
                evidenceRefs: input.evidenceRefs.slice(0, 20),
                enabled: true,
                createdAt: now,
                updatedAt: now,
                ...(input.validTo === undefined ? {} : { validTo: input.validTo }),
            };
            data.rules.push(rule);
            data.nextId += 1;
            this.writeRules(data);
            return { ...rule };
        });
    }
    /** 软归档（禁用，不删除；用户规则也只禁用不删）。 */
    archive(id) {
        return withFileLock(`${this.filePath}.lock`, () => {
            const data = this.readRules();
            const rule = data.rules.find((r) => r.id === id);
            if (rule === undefined)
                return false;
            rule.enabled = false;
            rule.updatedAt = this.now();
            this.writeRules(data);
            return true;
        });
    }
    revive(id) {
        return withFileLock(`${this.filePath}.lock`, () => {
            const data = this.readRules();
            const rule = data.rules.find((r) => r.id === id);
            if (rule === undefined)
                return false;
            rule.enabled = true;
            rule.updatedAt = this.now();
            this.writeRules(data);
            return true;
        });
    }
    /** 过期规则自动清理（validTo 过了或超过保留期）。 */
    pruneExpired(now = this.now()) {
        return withFileLock(`${this.filePath}.lock`, () => {
            const data = this.readRules();
            const before = data.rules.length;
            data.rules = data.rules.filter((r) => {
                if (r.validTo !== undefined && r.validTo <= now)
                    return false;
                if (r.origin === 'auto' && now - r.updatedAt > RULE_RETENTION_MS && r.enabled === false)
                    return false;
                return true;
            });
            if (data.rules.length !== before)
                this.writeRules(data);
            return before - data.rules.length;
        });
    }
    /** 匹配当前会话观察到的路径；冲突（同 scope+pattern 多条不同文本）fail-closed 不注入。 */
    match(input) {
        const now = input.now ?? this.now();
        const rules = this.readRules().rules.filter((r) => r.enabled && r.scope === input.scope && (r.validTo === undefined || r.validTo > now));
        const byPattern = new Map();
        for (const r of rules) {
            const list = byPattern.get(r.pattern) ?? [];
            list.push(r);
            byPattern.set(r.pattern, list);
        }
        const conflicts = [];
        const conflictPatterns = new Set();
        for (const [pattern, list] of byPattern) {
            const texts = new Set(list.map((r) => r.text));
            if (texts.size > 1) {
                conflicts.push({ pattern, ruleIds: list.map((r) => r.id) });
                conflictPatterns.add(pattern);
            }
        }
        const entries = [];
        for (const raw of input.relPaths) {
            const rel = normalizeRelativePath(raw);
            if (rel === null)
                continue;
            for (const [pattern, list] of byPattern) {
                if (conflictPatterns.has(pattern))
                    continue;
                if (!pathMatches(pattern, rel))
                    continue;
                for (const rule of list) {
                    entries.push({ ruleId: rule.id, pattern, text: rule.text, matchedPath: rel });
                }
            }
        }
        return { entries, conflicts };
    }
    /** 渲染命中规则的动态段文本（无命中返回空串）。 */
    render(input) {
        const maxChars = Math.max(60, input.maxChars ?? 400);
        const matched = this.match(input);
        if (matched.entries.length === 0)
            return { text: '', ruleIds: [], conflicts: matched.conflicts };
        const lines = [];
        const ids = [];
        let used = 0;
        for (const entry of matched.entries) {
            const line = `- [${entry.ruleId}] ${entry.text}`;
            if (used + line.length + 1 > maxChars)
                break;
            lines.push(line);
            ids.push(entry.ruleId);
            used += line.length + 1;
        }
        if (lines.length === 0)
            return { text: '', ruleIds: [], conflicts: matched.conflicts };
        return {
            text: `\n\n【路径规则（自动生成，命中当前文件路径）】\n${lines.join('\n')}`,
            ruleIds: ids,
            conflicts: matched.conflicts,
        };
    }
    /**
     * S4/S14B 本地留出回放（代理指标，不是任务成功真值）：
     * 在近期同 scope 的纠正/负向路径观察（时间留出=最近 30%）上，比较现有启用规则与加入候选规则后的覆盖率。
     * 只返回 0/1 聚合分数，不返回原文；证据不足返回 null（→ insufficient）。
     */
    replayCandidate(input) {
        const all = this.readObservations()
            .filter((o) => o.scope === input.scope)
            .sort((a, b) => a.at - b.at);
        if (all.length < 2)
            return null;
        const holdout = all.slice(-Math.max(2, Math.ceil(all.length * 0.3)));
        const relevant = holdout.filter((o) => o.kind === 'correction' || o.kind === 'negative');
        if (relevant.length < 2)
            return null;
        const active = this.list(false);
        const baseline = [];
        const candidate = [];
        for (const o of relevant) {
            const covered = active.some((r) => r.scope === input.scope && pathMatches(r.pattern, o.relPath)) ? 1 : 0;
            const candCovered = covered === 1 || pathMatches(input.pattern, o.relPath) ? 1 : 0;
            baseline.push(covered);
            candidate.push(candCovered);
        }
        return { baseline, candidate };
    }
}
