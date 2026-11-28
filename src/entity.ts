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

/* ------------------------------------------------------------------ *
 * D2：消解候选（**默认不自动合并**）
 * ------------------------------------------------------------------ */

/**
 * 一条合并候选。
 *
 * ## 为什么「候选」和「合并」要分开
 *
 * **Hindsight（项目）**：
 * > `A mention has to clear a **real bar** across these signals to merge into an existing
 * > record. When it doesn't, Hindsight **creates a new entity rather than guessing**,
 * > because **a duplicate is recoverable and a bad merge is not**.`
 *
 * 所以 `findCandidates()` **只负责找看起来像的**，`merge()` 要显式调用且必须给理由。
 */
export interface MergeCandidate {
  entity: Entity;
  /** 综合分（0~1） */
  score: number;
  /** 命中了哪些证据（人看的） */
  reasons: string[];
  /**
   * 证据等级：
   * - `strong`：名字归一化/别名命中——**这是唯一能自动合并的等级**
   * - `medium`：子串包含 / 编辑距离近——**记候选，等人确认**
   * - `weak`：只有共现/时间/类型——**只是提示，不算候选**
   */
  tier: 'strong' | 'medium' | 'weak';
}

/** 自动合并的分数门槛（只有 strong 才可能到这）。 */
export const MERGE_AUTO_THRESHOLD = 0.8;

/** 记候选的下限。低于这个不返回。 */
export const MERGE_CANDIDATE_THRESHOLD = 0.5;

/** 编辑距离上限（超过就不算「像」）。 */
export const EDIT_DISTANCE_MAX = 2;

/** 子串包含时，短名/长名的最小长度比。 */
export const SUBSTRING_MIN_RATIO = 0.6;

/**
 * Levenshtein 编辑距离（零依赖实现）。
 *
 * 用**滚动数组**，空间 O(min(a,b))——名字都很短，够用。
 */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  let prev: number[] = [];
  for (let i = 0; i <= shorter.length; i += 1) prev.push(i);
  for (let j = 1; j <= longer.length; j += 1) {
    const curr: number[] = [j];
    for (let i = 1; i <= shorter.length; i += 1) {
      const cost = shorter[i - 1] === longer[j - 1] ? 0 : 1;
      const ins = (curr[i - 1] ?? 0) + 1;
      const del = (prev[i] ?? 0) + 1;
      const sub = (prev[i - 1] ?? 0) + cost;
      curr.push(Math.min(ins, del, sub));
    }
    prev = curr;
  }
  return prev[shorter.length] ?? Math.max(a.length, b.length);
}

/**
/**
 * 去掉电压等级和数字。
 *
 * **为什么需要**：中文站名的简称常省略电压——
 * 「创业110kV变」的简称就是「创业变」。
 *
 * 这时候两者**不是连续子串**（中间隔着 `110kv`），子串判据抓不到。
 *
 * 实测（2026-11-28）：
 * ```
 * looksSimilar('创业变', '创业110kV变') → undefined（错）
 * 去掉数字后：'创业变' vs '创业变' → 相同
 * ```
 *
 * ⚠️ **只在长度都 >=2 时才用这个判据**，否则「变」「站」这种单字会被误判成同一实体。
 */
export function stripNumbers(name: string): string {
  const normalized = normalizeEntityName(name);
  return normalized
    .replace(/\d+\s*(?:kv|千伏|伏|v|a|ma|kw|mw)?/gi, '')
    .replace(/[\s\-_/]+/g, '')
    .trim();
}

/**

 * 两个名字是不是「像」（medium 证据）。
 *
 * **两条独立判据，命中任一就算**：
 * 1. **子串包含**且长度比 >= {@link SUBSTRING_MIN_RATIO}
 *    （「创业变」在「创业110kV变」里——中文组常见「简称 + 全称」）
 * 2. **编辑距离 <= {@link EDIT_DISTANCE_MAX}** 且**两边长度都 >=4**
 *    （「主控楼」vs「控制楼」距离 1；但短名字距离 1 太容易误判，所以要求长度）
 *
 * **为什么要求长度 >=4**：两个字的名字（「甲站」vs「乙站」）距离 1 就完全不一样了。
 *
 * 返回 `undefined` 表示不像。
 */
export function looksSimilar(a: string, b: string): { reason: string; score: number } | undefined {
  const na = normalizeEntityName(a);
  const nb = normalizeEntityName(b);
  if (na.length === 0 || nb.length === 0) return undefined;
  if (na === nb) return { reason: '归一化后完全相同', score: 1 };

  // 判据 1：子串包含 + 长度比
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (longer.includes(shorter)) {
    const ratio = shorter.length / longer.length;
    if (ratio >= SUBSTRING_MIN_RATIO) {
      return { reason: '子串包含（长度比 ' + ratio.toFixed(2) + '）', score: 0.6 + 0.3 * ratio };
    }
    return undefined;
  }

  // 判据 1.5：**去掉电压/数字后相同**（中文简称的核心场景）
  //
  // 实测（2026-11-28）：「创业变」vs「创业110kV变」不是连续子串，
  // 子串判据抓不到，但去掉数字后完全相同——这正是中文站名简称的规律
  // （{站名}{电压}变 的简称常省略电压）。
  //
  // 要求双方长度都 >=2：否则「变」「站」这种单字会被判成同一实体。
  const sa = stripNumbers(na);
  const sb = stripNumbers(nb);
  if (sa.length >= 2 && sb.length >= 2) {
    if (sa === sb) {
      // **封顶 0.75**：还是 medium，不能自动合并（Hindsight：duplicate is recoverable）
      return { reason: '去掉电压/数字后相同（' + sa + '）', score: 0.75 };
    }
    if (sb.includes(sa) || sa.includes(sb)) {
      const shorter2 = sa.length <= sb.length ? sa : sb;
      const longer2 = sa.length <= sb.length ? sb : sa;
      const ratio2 = shorter2.length / longer2.length;
      if (ratio2 >= SUBSTRING_MIN_RATIO) {
        return { reason: '去掉电压/数字后子串包含（比 ' + ratio2.toFixed(2) + '）', score: 0.62 + 0.2 * ratio2 };
      }
    }
  }

  // 判据 2：编辑距离（要求两边够长）
  if (na.length >= 4 && nb.length >= 4) {
    const dist = editDistance(na, nb);
    if (dist <= EDIT_DISTANCE_MAX) {
      const base = Math.min(na.length, nb.length);
      const score = Math.max(0.5, 0.9 - (dist / Math.max(4, base)) * 1.2);
      return { reason: '编辑距离 ' + dist + '（长度 ' + base + '）', score };
    }
  }
  return undefined;
}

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

  /**
   * 找合并候选（D2）。
   *
   * ## 只找「像的」，不做合并
   *
   * 返回三类：
   * - **strong**：归一化后完全相同 / 别名命中——`resolve()` 会自动处理，这里也会返回
   * - **medium**：子串包含 / 编辑距离近——**要人确认**
   * - **weak**：只有共现/时间/类型信号——**只是提示**
   *
   * ## 为什么 medium 的分数封顶 0.79
   *
   * 依据 Hindsight：`a duplicate is recoverable and a bad merge is not`。
   *
   * **名字不完全一样的合并，风险太高**——「创业变」和「创业变电站」可能是一个，
   * 也可能是「创业 110kV 变」和「创业 35kV 变」两条不同的记录。
   *
   * 所以 medium 证据**无论多强，都不能到 {@link MERGE_AUTO_THRESHOLD}**。
   * 这不是保守，是把「不可逆的错误」挡在门外。
   *
   * ## 共现的作用（tie-breaker）
   *
   * **Hindsight**：`The 0.3 graph weight **breaks the tie**, and the fact attaches to
   * the right Alex.`
   *
   * **共现加的分很少（最多 +0.1）**，只用来在两条 medium 候选里排先后。
   *
   * **ACL 的《Co-occurrence Graph-based Personal Name Alias Extraction》**对共现的定义是
   * `two anchor texts containing these words **link to the same url**`——
   * 「指向同一个东西」才是共现，不是「出现在同一段话」。
   *
   * 我们的近似：**两个实体的 `observationIds` 有交集**（同一条观察里都提到）。
   * **这个近似比「同一段话」严**，但仍然不等于「指向同一个东西」——
   * 所以它只能当 tie-breaker，不能当合并证据。
   *
   * @param name 要查的名字
   * @param opts.kind 已知类型（类型冲突的会降分）
   * @param opts.observationId 这次是在哪条观察里出现的（用于算共现）
   * @param opts.limit 最多返回几条，默认 5
   */
  findCandidates(
    name: string,
    opts?: { kind?: EntityKind; observationId?: string; limit?: number },
  ): MergeCandidate[] {
    const trimmed = name.trim();
    if (trimmed.length === 0) return [];
    const limit = Math.max(1, opts?.limit ?? 5);
    const out: MergeCandidate[] = [];

    for (const entity of this.#load().entities) {
      const reasons: string[] = [];
      let score = 0;
      let tier: MergeCandidate['tier'] = 'weak';

      // ---- strong：名字或别名精确命中 ----
      const exact =
        normalizeEntityName(entity.canonical) === normalizeEntityName(trimmed) ||
        entity.aliases.some((a) => normalizeEntityName(a) === normalizeEntityName(trimmed));
      if (exact) {
        score = 1;
        tier = 'strong';
        reasons.push(
          normalizeEntityName(entity.canonical) === normalizeEntityName(trimmed)
            ? '名字归一化后完全相同'
            : '命中已有别名',
        );
      } else {
        // ---- medium：像 ----
        const similar = looksSimilar(trimmed, entity.canonical);
        const aliasSimilar = entity.aliases
          .map((a) => looksSimilar(trimmed, a))
          .find((x) => x !== undefined);
        const best = similar ?? aliasSimilar;
        if (best !== undefined) {
          score = best.score;
          tier = 'medium';
          reasons.push(best.reason);
        }
      }

      // ---- weak 信号：只加分，不改变 tier ----
      // 共现（observationIds 有交集）
      if (opts?.observationId !== undefined && entity.observationIds.includes(opts.observationId)) {
        score += 0.1;
        reasons.push('共现（同一条观察里都提到）');
      }
      // 时间接近：7 天内确认过
      //
      // **只记理由，不加分**（2026-11-28 踩过）：
      // 第一版时间 +0.05、类型 +0.05，再加上共现 +0.1 就到了 0.95，
      // 封顶 0.79 之后**共现和不共现分数一样**——加分完全失效。
      //
      // Hindsight 说共现是 tie-breaker、时间是 nudge，那就不该跟主证据同分累积。
      const daysSince = (this.#now() - entity.lastConfirmedAt) / 86_400_000;
      if (Number.isFinite(daysSince) && daysSince >= 0 && daysSince <= 7) {
        reasons.push('最近 7 天出现过');
      }
      // 类型相同：同样只记理由
      if (opts?.kind !== undefined && opts.kind !== 'unknown' && entity.kind === opts.kind) {
        reasons.push('类型相同');
      }
      // 类型冲突：直接判为不可合并（分数归零）
      if (
        opts?.kind !== undefined &&
        opts.kind !== 'unknown' &&
        entity.kind !== 'unknown' &&
        entity.kind !== opts.kind
      ) {
        score = 0;
        reasons.push('类型冲突（不可合并）');
      }

      // ---- 分数封顶 ----
      // medium 最多 0.79（**绝不能自动合并**）；weak 最多 0.49（连候选都不算）
      const cap = tier === 'strong' ? 1 : tier === 'medium' ? MERGE_AUTO_THRESHOLD - 0.01 : MERGE_CANDIDATE_THRESHOLD - 0.01;
      score = Math.min(cap, Math.max(0, score));

      // 低于候选下限的不返回（strong 永远返回）
      if (tier !== 'strong' && score < MERGE_CANDIDATE_THRESHOLD) continue;

      out.push({ entity: { ...entity, aliases: [...entity.aliases], observationIds: [...entity.observationIds], mergeHistory: [...entity.mergeHistory] }, score, reasons, tier });
    }

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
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
