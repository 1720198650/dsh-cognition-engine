/**
 * src/stance.ts — 立场层：项目目标 + 判据（goal / prefer / forbid）。
 *
 * 为什么要有这一层（用户 2026-11-19）：
 *   自动化学习若没有评价标准，就会「学得多但没方向」——对用户的话没评价、
 *   对事情没判断、对项目没目标。人格卡管「怎么说话」，四维管「起点偏置」，
 *   真正缺的是「按什么判断」。
 *
 * 边界（宪章 2026-11-19 修订）：
 *   - 禁止：给人格打分、画人格画像、"她是什么样的人"这类汇总。
 *   - 允许：显式、可读、可改的项目目标与判据；不打分、不算总分、不隐藏数值。
 *   - 判据只评「事该不该做」，不评「我是谁」。
 *
 * 零依赖：纯 JSON。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type StanceKind = 'goal' | 'prefer' | 'forbid';

/**
 * 结构化链接（UNIFY-02）：这条立场/人格是从哪来的。
 *
 * ## 为什么不能只靠 `origin` 字符串
 *
 * **sci-rag-kit ADR（项目）**：
 * > `A reference to a paper nobody ingested is **not a graph edge, it is a dangling
 * > pointer**, and **the corpus should not carry pointers it cannot resolve**.`
 *
 * **ai-memory（项目）**：
 * > `**validate_citation) rejects bare strings**; callers must use one of the typed
 * > schemes.`
 *
 * 现在的 `origin: '准则 ctxt-00003'` 是**裸字符串**——
 * 既查不出 ctxt-00003 还在不在，也聚不出「这条准则被多少立场引用过」。
 *
 * ## 跟 ai-memory-mcp 的做法对齐
 *
 * > `A **Persona** is a curator-generated Markdown profile of an entity, synthesised
 * > from a cluster of MemoryKind::Reflection rows`
 * >
 * > `The substrate writes one `derived_from` `memory_link` edge per source reflection
 * > so the KG walker can follow the **Persona → Reflection → Observation chain
 * > end-to-end**.`
 *
 * 我们也想能走这条链：立场 → 准则 → 用户原话。
 */
export interface StanceLink {
  /**
   * 指向什么东西：
   * - `rule`：工作准则（`ctxt-*` / `LRN-*` 这类 id）
   * - `fact`：一条记忆（`mem-*`）
   * - `source`：资料库里的资料（`src-*`）
   * - `persona`：人格块里的条目
   */
  kind: 'rule' | 'fact' | 'source' | 'persona';
  /** 目标 id（如 `ctxt-00003` / `mem-7-249d46` / `src-35`） */
  id: string;
  /** 可选备注（人看的，不参与校验） */
  note?: string;
}

/** 校验结果：能解析的 / 悬空的。 */
export interface LinkCheck {
  valid: StanceLink[];
  /** 解析不到的——**不该留着**，sci-rag-kit 明确说「语料库不该带解析不了的指针」 */
  dangling: StanceLink[];
}

export interface StanceItem {
  id: string;
  kind: StanceKind;
  text: string;
  /**
   * 只对 forbid 有意义：候选/记忆里出现这些词就算违反。
   * 必须谨慎填——过宽的词会误杀正常内容。
   */
  deny?: string[];
  active: boolean;
  /** 从哪来的：用户原话 / 已有准则 id / 人工 */
  origin: string;
  /**
   * 结构化链接（UNIFY-02）。**`origin` 保留是因为它是人读的**，
   * 但机器要能校验就得靠这个。
   *
   * 为空表示「来源不明」——不是错误，但没法追溯。
   */
  links?: StanceLink[];
  /** S8 工具护栏：旧规则缺省按 audit（只记录不阻断）；不设 remind */
  enforcement?: 'audit' | 'ask' | 'deny';
  /** S8 结构化匹配：tools 精确（工具名），args 有界小写字面子串（无 regex） */
  match?: { tools?: string[]; args?: string[] };
  /** 规则来源：用户显式 / 自动候选 / 种子 */
  enforcementSource?: 'user' | 'auto' | 'seed';
  /** 自动候选的证据引用（哈希/编号，不含原文） */
  evidenceRefs?: string[];
  validTo?: number;
  createdAt: number;
  updatedAt: number;
}

interface StanceFile {
  items: StanceItem[];
  nextId: number;
  /**
   * **种过哪些种子**（PER-19）。
   *
   * ## 为什么记「哪些」而不是「到哪个版本」
   *
   * `seed_once.py`（项目）的做法是 `once per application version`。
   * 但那个方案有个缺陷：新版本加了种子 B、工程把版本号 +1，
   * **会把用户已经删掉的种子 A 也重新种回来**——用户会以为「删不掉」。
   *
   * **ASP.NET Core 的做法更准**：给种子固定 ID，
   * 只检查「这个 ID 在不在」，在就跳过。
   *
   * 我们没有固定 ID（`add()` 是自动生成 `st-N` 的），
   * 所以用**种子文本**当标识——种子是常量，文本就是它的身份。
   *
   * 这样：
   * - 用户删了种子 A → A 还在 `seededTexts` 里 → **不再种** ✅
   * - 新版本加种子 B → B 不在 → **种** ✅
   */
  seededTexts?: string[];
}

/**
 * 校验一组链接：哪些能解析、哪些悬空（UNIFY-02）。
 *
 * **sci-rag-kit ADR（项目）**：
 * > `the corpus should not carry pointers it cannot resolve`
 *
 * **Provenance-Carrying Retrieval（Zenodo）**：
 * > `**Provenance must be a gate, never a score**`
 * >
 * > `**Provenance is an admission predicate, not a weighted input to a ranking
 * > function.**`
 *
 * 所以这里**只是准入门槛**：能解析的留下，解析不了的挑出来让调用方处理。
 * 不做「按溯源质量打分」——那是把 gate 当 score，明确被点名反对。
 *
 * @param links 要校验的链接
 * @param exists 解析器：告诉你「这个 kind 的这个 id 还在不在」
 */
export function validateLinks(
  links: readonly StanceLink[],
  exists: (kind: StanceLink['kind'], id: string) => boolean,
): LinkCheck {
  const valid: StanceLink[] = [];
  const dangling: StanceLink[] = [];
  for (const link of links) {
    const id = link.id.trim();
    if (id.length === 0) {
      dangling.push(link);
      continue;
    }
    let ok = false;
    try {
      ok = exists(link.kind, id);
    } catch {
      ok = false; // 解析器自己抛错也当解析不了
    }
    (ok ? valid : dangling).push(link);
  }
  return { valid, dangling };
}

/** 把链接数组规范化：去空、去重、限制条数。 */
export function normalizeLinks(input: unknown): StanceLink[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: StanceLink[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const kind = rec['kind'];
    const id = rec['id'];
    if (typeof id !== 'string' || id.trim().length === 0) continue;
    if (kind !== 'rule' && kind !== 'fact' && kind !== 'source' && kind !== 'persona') continue;
    const key = kind + ':' + id.trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind,
      id: id.trim(),
      ...(typeof rec['note'] === 'string' && rec['note'].trim().length > 0
        ? { note: rec['note'].trim().slice(0, 100) }
        : {}),
    });
    if (out.length >= 10) break; // 一条立场不需要指向十个来源
  }
  return out.length === 0 ? undefined : out;
}

export class StanceStore {
  readonly filePath: string;
  private readonly clock: () => number;
  private data: StanceFile | undefined;

  constructor(options: { filePath: string; now?: () => number }) {
    this.filePath = options.filePath;
    this.clock = options.now ?? (() => Date.now());
  }

  private load(): StanceFile {
    if (this.data !== undefined) return this.data;
    this.data = { items: [], nextId: 1 };
    if (!existsSync(this.filePath)) return this.data;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<StanceFile>;
      const items = Array.isArray(parsed.items) ? (parsed.items as StanceItem[]) : [];
      const nextId = typeof parsed.nextId === 'number' && parsed.nextId > 0 ? parsed.nextId : items.length + 1;
      // PER-19：种子标记必须读回来，否则 seedIfNeeded 每次都以为「没种过」。
      const seededTexts = Array.isArray(parsed.seededTexts)
        ? (parsed.seededTexts as unknown[]).filter((x): x is string => typeof x === 'string')
        : undefined;
      this.data = { items, nextId, ...(seededTexts === undefined ? {} : { seededTexts }) };
    } catch {
      this.data = { items: [], nextId: 1 };
    }
    return this.data;
  }

  private persist(): void {
    const data = this.load();
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }

  /**
   * 种种子（PER-19）——**只种没种过的**。
   *
   * ## 修的是什么 bug
   *
   * `index.ts` 原来的逻辑：`if (stance.list().length === 0) { 种五条 }`。
   * 用户把立场全删光后重启 → `length === 0` → **又长回来**。
   *
   * 这不是我们独有的问题——腾讯云上就有人问同一个：
   * > `当他删除测试数据（由 Seed 方法引入）时，下次他登录到应用程序时，它仍然存在`
   * > `种子方法将始终运行，所以是的——您的数据将被重新创建`
   *
   * ## 幂等性
   *
   * **Wheels `seedOnce()`**：`Data that should exist gets declared once, idempotently`
   *
   * 本方法跑多少次结果都一样：已经种过的（在 `seededTexts` 里）跳过，
   * 用户手动改过文本也算「种过」——种子不会再覆盖用户的修改。
   *
   * @returns 这次种了几条；`skipped` 表示全部跳过（都种过）
   */
  seedIfNeeded(
    seed: ReadonlyArray<{
      kind: StanceKind;
      text: string;
      deny?: string[];
      origin?: string;
      enforcement?: 'audit' | 'ask' | 'deny';
      match?: { tools?: string[]; args?: string[] };
      enforcementSource?: 'user' | 'auto' | 'seed';
      evidenceRefs?: string[];
      validTo?: number;
    }>,
  ): { seeded: number; skipped: boolean } {
    const data = this.load();
    const done = new Set(data.seededTexts ?? []);
    let seeded = 0;
    for (const item of seed) {
      const key = item.text.trim();
      if (key.length === 0) continue;
      if (done.has(key)) continue;
      try {
        this.add(item);
        done.add(key);
        seeded += 1;
      } catch {
        // 单条失败（比如太短）不挡其余的
      }
    }
    if (seeded > 0) {
      data.seededTexts = [...done];
      this.persist();
    }
    return { seeded, skipped: seeded === 0 };
  }

  add(input: {
    kind: StanceKind;
    text: string;
    deny?: string[];
    origin?: string;
    /** UNIFY-02：结构化来源（origin 是人读的，这个是机器校验的） */
    links?: StanceLink[];
    enforcement?: 'audit' | 'ask' | 'deny';
    match?: { tools?: string[]; args?: string[] };
    enforcementSource?: 'user' | 'auto' | 'seed';
    evidenceRefs?: string[];
    validTo?: number;
  }): StanceItem {
    const text = input.text.trim();
    if (text.length < 4) throw new Error('判据太短（至少 4 字）');
    const data = this.load();
    const existing = data.items.find((item) => item.text === text && item.kind === input.kind);
    if (existing !== undefined) return { ...existing };
    const now = this.clock();
    const item: StanceItem = {
      id: `st-${data.nextId}`,
      kind: input.kind,
      text,
      ...(input.deny === undefined ? {} : { deny: input.deny.map((word) => word.trim()).filter((word) => word.length > 0) }),
      active: true,
      origin: input.origin ?? 'user',
      ...(input.links === undefined || input.links.length === 0 ? {} : { links: input.links }),
      ...(input.enforcement === undefined ? {} : { enforcement: input.enforcement }),
      ...(input.match === undefined ? {} : { match: input.match }),
      ...(input.enforcementSource === undefined ? {} : { enforcementSource: input.enforcementSource }),
      ...(input.evidenceRefs === undefined || input.evidenceRefs.length === 0 ? {} : { evidenceRefs: input.evidenceRefs }),
      ...(input.validTo === undefined ? {} : { validTo: input.validTo }),
      createdAt: now,
      updatedAt: now,
    };
    data.items.push(item);
    data.nextId += 1;
    this.persist();
    return { ...item };
  }

  remove(id: string): boolean {
    const data = this.load();
    const index = data.items.findIndex((item) => item.id === id);
    if (index < 0) return false;
    data.items.splice(index, 1);
    this.persist();
    return true;
  }

  /**
   * 部分更新一条立场（PER-20）。**PATCH 语义**。
   *
   * ## 为什么需要这个（修的是什么）
   *
   * 现在只能「删了重加」，后果：
   * - **id 变了**（`st-3` → `st-9`），任何引用它的地方全断
   * - **`origin` 丢了**（「用户原话 2026-11-19」变成默认值）——溯源没了
   * - **`createdAt` 被重置**，打乱 `render(320)` 的截断顺序（它按添加顺序）
   *
   * ## PATCH 语义的依据
   *
   * **FieldMask / OpenAPI**：
   * > `The HTTP kind of an update operation which uses a field mask must be set to
   * > **PATCH instead of PUT** in order to satisfy HTTP semantics (**PUT must only be
   * > used for full updates**)`
   *
   * **CMIS-129**：
   * > `we'll be using **PATCH instead of PUT for partial updates**`
   * > `This does a **partial replacement** ... **except properties can be omitted**`
   *
   * ## 关键：区分「没传」和「显式清空」
   *
   * | 调用 | 结果 |
   * |---|---|
   * | `update(id, {})` | 什么都不改 |
   * | `update(id, { deny: [] })` | **清空 deny** |
   * | `update(id, { deny: ['x'] })` | 改成 `['x']` |
   * | `update(id, { active: false })` | 停用（**不删**） |
   *
   * 用 `in` 判断属性存在——`{ deny: [] }` 和 `{}` 在运行时能分开。
   *
   * @returns 更新后的副本；找不到 id 或校验不过返回 `undefined`（不抛错）
   */
  update(
    id: string,
    patch: {
      text?: string;
      kind?: StanceKind;
      deny?: string[];
      origin?: string;
      active?: boolean;
      /** UNIFY-02：传空数组 = 清空；不传 = 不改 */
      links?: StanceLink[];
      enforcement?: 'audit' | 'ask' | 'deny';
      match?: { tools?: string[]; args?: string[] };
      enforcementSource?: 'user' | 'auto' | 'seed';
      evidenceRefs?: string[];
      validTo?: number;
    },
  ): StanceItem | undefined {
    const data = this.load();
    const item = data.items.find((x) => x.id === id);
    if (item === undefined) return undefined;

    // 先在副本上算，全部校验通过才落盘——避免改一半
    const next: StanceItem = { ...item };

    if ('text' in patch) {
      const text = (patch.text ?? '').trim();
      if (text.length < 4) return undefined; // 跟 add 的校验一致
      // 改文本要查重：同 kind 下不能有两条一样的
      const dup = data.items.find((x) => x.id !== id && x.kind === next.kind && x.text === text);
      if (dup !== undefined) return undefined;
      next.text = text;
    }

    if ('kind' in patch && patch.kind !== undefined) {
      next.kind = patch.kind;
      // 换 kind 之后 deny 可能没意义了（只有 forbid 用 deny），但**不自动清**——
      // 用户可能是把 prefer 改成 forbid，deny 还要留着。
    }

    if ('deny' in patch) {
      // **显式传空数组 = 清空**；不传 = 不改
      const words = (patch.deny ?? []).map((w) => w.trim()).filter((w) => w.length > 0);
      if (words.length === 0) delete next.deny;
      else next.deny = words;
    }

    if ('origin' in patch && patch.origin !== undefined) {
      next.origin = patch.origin.trim();
    }

    if ('active' in patch && patch.active !== undefined) {
      next.active = patch.active;
    }

    if ('links' in patch) {
      // 跟 deny 一样：**显式传空数组 = 清空**；不传 = 不改
      const links = patch.links ?? [];
      if (links.length === 0) delete next.links;
      else next.links = links;
    }

    if ('enforcement' in patch) {
      if (patch.enforcement === undefined) delete next.enforcement;
      else next.enforcement = patch.enforcement;
    }
    if ('match' in patch) {
      if (patch.match === undefined) delete next.match;
      else next.match = patch.match;
    }
    if ('enforcementSource' in patch) {
      if (patch.enforcementSource === undefined) delete next.enforcementSource;
      else next.enforcementSource = patch.enforcementSource;
    }
    if ('evidenceRefs' in patch) {
      if (patch.evidenceRefs === undefined || patch.evidenceRefs.length === 0) delete next.evidenceRefs;
      else next.evidenceRefs = patch.evidenceRefs;
    }
    if ('validTo' in patch) {
      if (patch.validTo === undefined) delete next.validTo;
      else next.validTo = patch.validTo;
    }

    next.updatedAt = this.clock();
    // **id / createdAt 不变**——这就是「更新」跟「删了重加」的区别
    const index = data.items.findIndex((x) => x.id === id);
    data.items[index] = next;
    this.persist();
    return { ...next };
  }

  list(activeOnly = false): StanceItem[] {
    const items = this.load().items;
    return (activeOnly ? items.filter((item) => item.active) : [...items]).map((item) => ({ ...item }));
  }

  /**
   * 违反判据检查：候选/记忆文本命中任一 active forbid 的 deny 词即算违反。
   *
   * 只做**明确词命中**，不做语义推断——宁可漏判也不误杀正常内容。
   */
  violates(text: string): { violates: boolean; rule?: StanceItem; word?: string } {
    const lower = text.toLowerCase();
    for (const item of this.load().items) {
      if (item.active !== true || item.kind !== 'forbid') continue;
      for (const word of item.deny ?? []) {
        if (word.length >= 2 && lower.includes(word.toLowerCase())) {
          return { violates: true, rule: { ...item }, word };
        }
      }
    }
    return { violates: false };
  }

  /**
   * 渲染成注入段：目标在前、判据在后。限额 chars，超了按顺序截。
   *
   * 不打分、不排序、不给"倾向"——顺序就是添加顺序，人能预测。
   */
  render(maxChars = 320): string {
    const items = this.list(true);
    if (items.length === 0) return '';
    const goals = items.filter((item) => item.kind === 'goal');
    const prefs = items.filter((item) => item.kind === 'prefer');
    const forbids = items.filter((item) => item.kind === 'forbid');
    const lines: string[] = [];
    let used = 0;
    const push = (line: string): boolean => {
      if (used + line.length + 1 > maxChars) return false;
      lines.push(line);
      used += line.length + 1;
      return true;
    };
    push('【立场】按这个判断，与用户要求冲突时先说明分歧：');
    for (const item of goals) if (!push('目标：' + item.text)) break;
    for (const item of prefs) if (!push('· ' + item.text)) break;
    for (const item of forbids) if (!push('· 禁止：' + item.text)) break;
    return lines.length <= 1 ? '' : lines.join('\n');
  }
}
