/**
 * src/entity.ts — 实体层（UNIFY-01 / D1）
 *
 * ## 这个模块在架构里的位置
 *
 * ```
 * ① 观察（Observation）  只追加不改   cognition-verbatim.jsonl（MEM-19）
 *    ↓ 抽出提到哪些实体
 * ② 实体（Entity）       可合并留痕   ← **本模块**
 *    ↓ 断言
 * ③ 命题（Proposition）  可取代       TemporalFact
 * ```
 *
 * ## 为什么需要实体层（真问题，不是加字段）
 *
 * 现在 `TemporalFact.subject` 是**字符串分类**（`资料:审批规则`），不是实体。
 * M9-B 实测后果：232 条记忆检出 **221 处「冲突」，没有一处是真的**——
 * 因为「同 subject」只说明「同分类」，不说明「说同一件事」。
 *
 * **caura `contradiction_detector.py`**：
 * > `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to
 * > the SAME real-world entity** ... false for two people sharing a...`
 *
 * 有了实体，`same_subject` 能升级成 `same_entity`。
 *
 * ## 核心原则：宁可不合并
 *
 * **Hindsight（项目）**：
 * > `A mention has to clear a **real bar** across these signals to merge into an existing
 * > record. When it doesn't, Hindsight **creates a new entity rather than guessing**,
 * > because **a duplicate is recoverable and a bad merge is not**.`
 *
 * **重复的代价是「多一个实体」，错误合并的代价是「两条不同的事被当成一件」。**
 * 所以本模块的 `resolve()` 默认**新建**，只有名字归一化后**完全相同**才自动合并。
 *
 * ## 名字归一化：能做什么、不能做什么
 *
 * **能做**（都有依据）：
 * - **NFKC**（Unicode 标准库内置）：全角字母数字 → 半角，兼容字符 → 组合字符
 *   依据 lore-weave：`NFKC subsumes NFC`
 * - **casefold 的近似**：JS 没有 `String.prototype.casefold`，用 `toLowerCase()`
 *   依据 Unicode TR31：`same case-folded form shall be treated as equivalent`
 * - **空白折叠**：连续空白压成一个，首尾去掉
 *
 * **不能做**（零依赖的硬约束）：
 * - **完整的 Unicode casefold**：`toLowerCase()` 只覆盖大部分场景，
 *   像 `ß → ss`、`İ → i̇` 这种它做不到。**接受这个损失**，因为中文场景几乎用不到。
 * - **繁简转换**：lore-weave 用词表做 `CJK traditional->simplified`，
 *   我们**零依赖做不到**（那是几千字的映射表）。**接受这个损失**——
 *   实测语料里繁简混用极少。
 *
 * **不做过度归一化**（这条比能做什么更重要）：
 * - 不删标点：「创业变」和「创业变。」是同一个，但「创业变」和「创业变电站」
 *   **不是**——删字会制造错误合并。
 * - 不统一「变/变电站」这类简称：那是**别名**该干的事（显式登记），不是归一化偷偷干的事。
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/* ------------------------------------------------------------------ *
 * 类型
 * ------------------------------------------------------------------ */

/**
 * 实体类型。
 *
 * `cap` / `task` / `exp` / `env` 来自 **MAGE-04 的四子图分法**
 * （`docs/evidence-mage.md`）。其余是本项目补充的。
 *
 * **为什么不细分**：实体的「类型」目前只用于**阻止错误合并**
 * （类型不同不合并），不参与检索排序。细分没收益，反而增加分类负担。
 */
export type EntityKind =
  | 'cap' // 能力（能做什么）
  | 'task' // 任务（要做什么）
  | 'exp' // 经验（做过什么）
  | 'env' // 环境（在哪做）
  | 'person' // 人
  | 'place' // 地点
  | 'thing' // 具体物件
  | 'unknown'; // 没判出来（**默认值，不是错误**）

/** 一个实体。 */
export interface Entity {
  /** `ent-<hash 前 12 位>`，由规范化后的名字算出 */
  id: string;
  /** 规范名（人看的，保留原始写法） */
  canonical: string;
  /**
   * 别名（同一实体的不同说法）。
   *
   * **不包含 canonical 本身**——依据 lore-weave ADR：
   * `writes entity_alias_map rows for each alias **EXCEPT the entity's own
   * canonical_name** (that's already implicit via the entity's id)`
   */
  aliases: string[];
  /** 类型 */
  kind: EntityKind;
  /** 第一次出现的时间（yantrikdb 的 `first_seen`） */
  firstSeenAt: number;
  /** 最后一次确认的时间（yantrikdb 的 `last_confirmed`） */
  lastConfirmedAt: number;
  /** 出现次数（yantrikdb 的 `occurrence_count`） */
  occurrenceCount: number;
  /**
   * 支持这个实体的观察 id（`vrb-xxx`）。
   *
   * **只存 id 不存内容**——原文在 `verbatim` 里，这里只做指针。
   */
  observationIds: string[];
  /**
   * 合并历史。
   *
   * **合并必须留痕**：依据 IETF Agent Audit Trail
   * （`agent keys not be authorised to tombstone their own records`），
   * 合并不能静默——要能查「谁跟谁合并了、为什么」。
   */
  mergeHistory: Array<{ from: string; to: string; at: number; reason: string }>;
}

/** 存储文档。 */
export interface EntityDoc {
  schema: 'cognition.entities';
  version: 1;
  entities: Entity[];
  updatedAt: number;
}

export interface EntityStoreOptions {
  filePath: string;
  now?: () => number;
  /** 上限，默认 2000。超出按「最久没确认」淘汰。 */
  maxEntities?: number;
}

/** 默认上限。 */
export const ENTITY_MAX = 2000;

/* ------------------------------------------------------------------ *
 * 名字归一化
 * ------------------------------------------------------------------ */

/**
 * 把名字规范化，用于**去重比较**（不是用来显示）。
 *
 * 步骤（顺序有讲究）：
 * 1. **NFKC**：全角 → 半角，兼容字符归一
 * 2. **小写**：`toLowerCase()`（近似 casefold，JS 没有完整的）
 * 3. **空白折叠**：连续空白压成一个空格，首尾去掉
 * 4. **去掉包裹空白和常见分隔符**：`（）()【】[]` 这类在中文里常跟名字混写
 *
 * **不删内容字符**——删了会制造错误合并（「创业变」vs「创业变电站」）。
 */
export function normalizeEntityName(name: string): string {
  let s = name.trim();
  if (s.length === 0) return '';
  // 1. NFKC（全角 → 半角、兼容字符归一）
  s = s.normalize('NFKC');
  // 2. 小写（近似 casefold）
  s = s.toLowerCase();
  // 3. 空白折叠
  s = s.replace(/\s+/g, ' ').trim();
  // 3.5 **中文与中文之间的空格删掉**（2026-11-28 实测发现的问题）：
  //     「创业　变」（全角空格，输入法误触）会归一成「创业 变」，
  //     跟「创业变」变成两个实体——这是**假分裂**。
  //     但英文/数字之间的空格要保留（「110kV 创业变」不能粘成「110kv创业变」）。
  s = s.replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '');
  // 4. 去掉首尾的括号（只去首尾，不动中间的）
  s = s.replace(/^[（）()【】\[\]「」『』]+/, '').replace(/[（）()【】\[\]「」『』]+$/, '');
  return s.trim();
}

/** 由规范化名字算实体 id。 */
export function entityIdOf(name: string): string {
  const normalized = normalizeEntityName(name);
  const hash = createHash('sha256').update(normalized, 'utf8').digest('hex');
  return `ent-${hash.slice(0, 12)}`;
}

/* ------------------------------------------------------------------ *
 * 存储
 * ------------------------------------------------------------------ */

export class EntityStore {
  readonly filePath: string;
  readonly #now: () => number;
  readonly #maxEntities: number;
  #doc: EntityDoc | undefined;

  constructor(options: EntityStoreOptions) {
    this.filePath = options.filePath;
    this.#now = options.now ?? (() => Date.now());
    this.#maxEntities = Math.max(1, options.maxEntities ?? ENTITY_MAX);
  }

  #load(): EntityDoc {
    if (this.#doc !== undefined) return this.#doc;
    if (!existsSync(this.filePath)) {
      this.#doc = { schema: 'cognition.entities', version: 1, entities: [], updatedAt: this.#now() };
      return this.#doc;
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<EntityDoc>;
      const entities: Entity[] = [];
      for (const e of Array.isArray(raw.entities) ? raw.entities : []) {
        if (typeof e?.id !== 'string' || typeof e.canonical !== 'string') continue;
        entities.push({
          id: e.id,
          canonical: e.canonical,
          aliases: Array.isArray(e.aliases) ? e.aliases.filter((x): x is string => typeof x === 'string') : [],
          kind: (e.kind ?? 'unknown') as EntityKind,
          firstSeenAt: typeof e.firstSeenAt === 'number' ? e.firstSeenAt : 0,
          lastConfirmedAt: typeof e.lastConfirmedAt === 'number' ? e.lastConfirmedAt : 0,
          occurrenceCount: typeof e.occurrenceCount === 'number' ? e.occurrenceCount : 1,
          observationIds: Array.isArray(e.observationIds)
            ? e.observationIds.filter((x): x is string => typeof x === 'string')
            : [],
          mergeHistory: Array.isArray(e.mergeHistory) ? e.mergeHistory : [],
        });
      }
      this.#doc = {
        schema: 'cognition.entities',
        version: 1,
        entities,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : this.#now(),
      };
      return this.#doc;
    } catch {
      this.#doc = { schema: 'cognition.entities', version: 1, entities: [], updatedAt: this.#now() };
      return this.#doc;
    }
  }

  #persist(): void {
    const doc = this.#load();
    doc.updatedAt = this.#now();
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
  }

  /* ---------------- 查询 ---------------- */

  /** 按 id 取。 */
  get(id: string): Entity | undefined {
    return this.#load().entities.find((e) => e.id === id);
  }

  /**
   * 按名字或别名找（**用规范化后的比较**）。
   *
   * 返回 `undefined` 表示没有——**不猜**。
   */
  findByName(name: string): Entity | undefined {
    const target = normalizeEntityName(name);
    if (target.length === 0) return undefined;
    for (const e of this.#load().entities) {
      if (normalizeEntityName(e.canonical) === target) return e;
      for (const alias of e.aliases) {
        if (normalizeEntityName(alias) === target) return e;
      }
    }
    return undefined;
  }

  /** 全部实体（副本）。 */
  list(): Entity[] {
    return this.#load().entities.map((e) => ({ ...e, aliases: [...e.aliases], observationIds: [...e.observationIds], mergeHistory: [...e.mergeHistory] }));
  }

  /** 统计。 */
  stats(): { total: number; byKind: Record<string, number>; withObservations: number; merged: number } {
    const entities = this.#load().entities;
    const byKind: Record<string, number> = {};
    let withObservations = 0;
    let merged = 0;
    for (const e of entities) {
      byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
      if (e.observationIds.length > 0) withObservations += 1;
      if (e.mergeHistory.length > 0) merged += 1;
    }
    return { total: entities.length, byKind, withObservations, merged };
  }

  /* ---------------- 写入 ---------------- */

  /**
   * **解析**一个名字到实体（UNIFY-01 D2 的核心，这里先给最小版）。
   *
   * 行为：
   * 1. 归一化后能精确命中已有实体 → **确认它**（更新 lastConfirmed / count），返回 `{ entity, created: false }`
   * 2. 命中某实体的别名 → 同上
   * 3. **否则新建**（依据 Hindsight：`creates a new entity rather than guessing`）
   *
   * **不做的**：模糊匹配、相似度合并。那是 D2 的事，而且
   * **默认不自动合并**——候选合并要留给人确认。
   */
  resolve(input: {
    name: string;
    kind?: EntityKind;
    observationId?: string;
  }): { entity: Entity; created: boolean } {
    const name = input.name.trim();
    if (name.length === 0) throw new Error('resolve: name 不能为空');

    const existing = this.findByName(name);
    if (existing !== undefined) {
      existing.lastConfirmedAt = this.#now();
      existing.occurrenceCount += 1;
      if (input.observationId !== undefined && !existing.observationIds.includes(input.observationId)) {
        existing.observationIds.push(input.observationId);
      }
      // 类型从 unknown 升级到具体（但不从具体降级）
      if (existing.kind === 'unknown' && input.kind !== undefined && input.kind !== 'unknown') {
        existing.kind = input.kind;
      }
      this.#persist();
      return { entity: existing, created: false };
    }

    const now = this.#now();
    const entity: Entity = {
      id: entityIdOf(name),
      canonical: name,
      aliases: [],
      kind: input.kind ?? 'unknown',
      firstSeenAt: now,
      lastConfirmedAt: now,
      occurrenceCount: 1,
      observationIds: input.observationId === undefined ? [] : [input.observationId],
      mergeHistory: [],
    };
    const doc = this.#load();
    doc.entities.push(entity);
    // 超上限淘汰「最久没确认」的
    while (doc.entities.length > this.#maxEntities) {
      let idx = 0;
      for (let i = 1; i < doc.entities.length; i += 1) {
        if ((doc.entities[i]?.lastConfirmedAt ?? 0) < (doc.entities[idx]?.lastConfirmedAt ?? 0)) idx = i;
      }
      doc.entities.splice(idx, 1);
    }
    this.#persist();
    return { entity, created: true };
  }

  /** 加别名。别名**不能等于** canonical（依据 lore-weave ADR）。 */
  addAlias(id: string, alias: string): boolean {
    const entity = this.get(id);
    if (entity === undefined) return false;
    const trimmed = alias.trim();
    if (trimmed.length === 0) return false;
    if (normalizeEntityName(trimmed) === normalizeEntityName(entity.canonical)) return false;
    if (entity.aliases.includes(trimmed)) return false;
    entity.aliases.push(trimmed);
    entity.lastConfirmedAt = this.#now();
    this.#persist();
    return true;
  }

  /**
   * 合并两个实体（`from` 并入 `to`）。
   *
   * **必须给理由**——依据 IETF Agent Audit Trail：
   * `agent keys not be authorised to tombstone their own records`，
   * 合并不能静默。
   *
   * `from` 的 canonical 会变成 `to` 的别名，`from` 的观察和合并史都并过去。
   */
  merge(fromId: string, toId: string, reason: string): boolean {
    if (fromId === toId) return false;
    if (reason.trim().length === 0) return false; // 没理由不合并
    const doc = this.#load();
    const from = doc.entities.find((e) => e.id === fromId);
    const to = doc.entities.find((e) => e.id === toId);
    if (from === undefined || to === undefined) return false;
    if (from.kind !== 'unknown' && to.kind !== 'unknown' && from.kind !== to.kind) return false; // 类型冲突不合并

    const now = this.#now();
    // from 的名字进别名
    if (normalizeEntityName(from.canonical) !== normalizeEntityName(to.canonical)) {
      if (!to.aliases.includes(from.canonical)) to.aliases.push(from.canonical);
    }
    for (const a of from.aliases) {
      if (normalizeEntityName(a) !== normalizeEntityName(to.canonical) && !to.aliases.includes(a)) {
        to.aliases.push(a);
      }
    }
    for (const oid of from.observationIds) {
      if (!to.observationIds.includes(oid)) to.observationIds.push(oid);
    }
    to.occurrenceCount += from.occurrenceCount;
    to.firstSeenAt = Math.min(to.firstSeenAt, from.firstSeenAt);
    to.lastConfirmedAt = now;
    to.mergeHistory.push({ from: fromId, to: toId, at: now, reason });
    // 继承 from 的合并史，保证链条完整
    for (const h of from.mergeHistory) to.mergeHistory.push(h);

    doc.entities = doc.entities.filter((e) => e.id !== fromId);
    this.#persist();
    return true;
  }

  /** 清空（测试用）。 */
  clear(): void {
    this.#doc = { schema: 'cognition.entities', version: 1, entities: [], updatedAt: this.#now() };
    this.#persist();
  }
}
