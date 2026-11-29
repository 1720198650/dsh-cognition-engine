/**
 * src/persona_drift.ts — 人格快照与偏移检测（PER-16）
 *
 * ## 为什么需要这个
 *
 * PER-18 把 `lockedPhrases` 改成**默认不锁**了。解锁之后，唯一能兜住「改坏了」的
 * 就是这个：**先拍快照，改了能比、能退**。
 *
 * ## drift 分两类（这是本模块的核心结构）
 *
 * **System Prompts as Runtime Priors**（Zenodo）—— 原文：
 * > `**Global Drift** - deviation from the rules ...`
 * >
 * > `**Local Drift** - deviation within a task as the model reinterprets intermediate
 * > outputs, accumulates noise, or compounds small errors across steps.`
 * >
 * > `**System prompts eliminate global drift** by reinitializing the interpretive state
 * > at the start of inference.`
 * >
 * > `**They do not eliminate local drift**, because local drift arises within the
 * > activation regime during multi-step reasoning.`
 *
 * | 类型 | 是什么 | 我们能做吗 |
 * |---|---|---|
 * | **global** | 偏离规则（人格/立场/边界被改动） | ✅ **能**——跟快照比对 |
 * | **local** | 任务内累积噪音、复合小误差 | ❌ **不能**——需要任务的中间输出，宿主不给 |
 *
 * **所以本模块只实现 global，local 只留接口并说明为什么做不了。**
 * 假装能做 local 是自欺。
 *
 * ## 一致性检查为什么要「链式」
 *
 * **PICON**（arXiv:2603.25620）：
 * > `**Single-turn or pairwise checks miss contradictions that only appear when three or
 * > more statements are considered together**` —— PICon's chained questioning is designed
 * > to find exactly these.
 *
 * 所以 `checkChains()` **不是两两比**，而是：
 * 1. 边界声明 vs 正文（两方）
 * 2. **边界之间互相冲突**（N 方，用 `judgeConflict` 全组合）
 *
 * ## 三角校验的思路（借 BRIDGE）
 *
 * **BRIDGE**（PMLR v306）：
 * > `latent state drift: what an agent says, what it internally represents, and what it
 * > stores in memory **can diverge silently across turns**`
 *
 * 三者：**说的（正文）/ 内部表示（lockedPhrases）/ 存储（快照）**。
 * 本模块的三项检查正好对应这三者的两两一致性。
 */

import type { PersonaBlockRecord, PersonaDocument } from './persona.ts';

/* ------------------------------------------------------------------ *
 * 快照
 * ------------------------------------------------------------------ */

/** 一份人格快照。 */
export interface PersonaSnapshot {
  /** `snap-<时间戳>-<短 hash>` */
  id: string;
  at: number;
  /** 用户备注（为什么拍这个快照） */
  label?: string;
  /** 两个块的副本（只存跟注入相关的字段，不存 slots/traits 这类不注入的） */
  blocks: {
    persona: SnapshotBlock;
    human: SnapshotBlock;
  };
  /** 整个文档的 hash（用于快速判断「有没有任何变化」） */
  docHash: string;
}

/** 快照里的单个块。 */
export interface SnapshotBlock {
  value: string;
  limit: number;
  lockedPhrases: string[];
}

/** 从块里抽出要存快照的部分。 */
export function toSnapshotBlock(block: PersonaBlockRecord): SnapshotBlock {
  return {
    value: block.value,
    limit: block.limit,
    lockedPhrases: [...(block.lockedPhrases ?? [])],
  };
}

/* ------------------------------------------------------------------ *
 * 偏移报告
 * ------------------------------------------------------------------ */

/** 单个块的偏移。 */
export interface BlockDrift {
  label: 'persona' | 'human';
  /** 正文变了没有 */
  valueChanged: boolean;
  /** 新加的边界短语 */
  lockedAdded: string[];
  /** 被删掉的边界短语（**这是最该看的**） */
  lockedRemoved: string[];
  /** 人话摘要 */
  summary: string;
}

/** 链式一致性发现。 */
export interface ChainFinding {
  /**
   * - `boundary-vs-text`：边界声明的短语在正文里找不到（或正文有约束没登记）
   * - `boundary-conflict`：两条边界互相矛盾（**需要三条以上才看得出来**）
   */
  kind: 'boundary-vs-text' | 'boundary-conflict';
  /** 涉及的内容 */
  involved: string[];
  /** 人话说明 */
  message: string;
}

/** 偏移报告。 */
export interface DriftReport {
  /** global 偏移：跟快照比，规则层变了没有 */
  global: {
    /** 有没有基准快照 */
    hasBaseline: boolean;
    /** 跟哪份快照比的 */
    baseSnapshotId?: string;
    baseAt?: number;
    /** 每个块的偏移（没有变化时是空数组） */
    blocks: BlockDrift[];
    /** 文档 hash 变没变（快速判断） */
    docChanged: boolean;
  };
  /**
   * local 偏移：任务内累积误差。
   *
   * **永远是 `available: false`** —— 见文件头的解释。
   */
  local: {
    available: boolean;
    reason: string;
  };
  /** 链式一致性检查 */
  chains: ChainFinding[];
  /** 总体结论（人话） */
  verdict: string;
}

/** local drift 做不了的原因（固定文案，每份报告都带）。 */
export const LOCAL_DRIFT_UNAVAILABLE =
  '任务内的局部偏移（local drift）检测不了：' +
  'Runtime Priors 说它「arises within the activation regime during multi-step reasoning」，' +
  '也就是需要看到任务的中间输出——宿主不给我们这个数据。' +
  'system prompt 能消除 global drift，但消除不了它。' +
  '要真做这件事得上「锚点/判定链」，那是另一个工程。';

/**
 * 比对两个块，算偏移。
 */
export function diffBlock(
  label: 'persona' | 'human',
  before: SnapshotBlock,
  after: SnapshotBlock,
): BlockDrift {
  const valueChanged = before.value !== after.value;
  const beforeSet = new Set(before.lockedPhrases);
  const afterSet = new Set(after.lockedPhrases);
  const lockedAdded = after.lockedPhrases.filter((p) => !beforeSet.has(p));
  const lockedRemoved = before.lockedPhrases.filter((p) => !afterSet.has(p));

  const parts: string[] = [];
  if (valueChanged) {
    parts.push(`正文改了（${before.value.length} → ${after.value.length} 字）`);
  }
  if (lockedAdded.length > 0) parts.push(`新增边界 ${lockedAdded.length} 条`);
  if (lockedRemoved.length > 0) parts.push(`**删掉边界 ${lockedRemoved.length} 条**`);
  if (parts.length === 0) parts.push('没变');

  return {
    label,
    valueChanged,
    lockedAdded,
    lockedRemoved,
    summary: `${label}：${parts.join('；')}`,
  };
}

/** 生成总体结论。 */
export function summarizeDrift(report: Omit<DriftReport, 'verdict'>): string {
  if (!report.global.hasBaseline) {
    return '没有基准快照——先 `snapshot()` 拍一个，以后才能比。';
  }
  if (!report.global.docChanged && report.chains.length === 0) {
    return '跟基准一致，没有偏移。';
  }
  const bits: string[] = [];
  const removed = report.global.blocks.reduce((n, b) => n + b.lockedRemoved.length, 0);
  if (removed > 0) bits.push(`**删掉了 ${removed} 条边界短语**`);
  if (report.global.docChanged) bits.push('文档有改动');
  if (report.chains.length > 0) bits.push(`${report.chains.length} 处链式不一致`);
  return bits.join('；') + '。';
}

/* ------------------------------------------------------------------ *
 * 判定用的类型（避免跟 persona.ts 循环依赖）
 * ------------------------------------------------------------------ */

/** 判定「两个块里有没有快照」时用的最小接口。 */
export interface HasSnapshotBlocks {
  blocks: { persona: PersonaBlockRecord; human: PersonaBlockRecord };
}

/** 从文档取两块的当前值（给调用方用）。 */
export function currentBlocks(doc: HasSnapshotBlocks): { persona: SnapshotBlock; human: SnapshotBlock } {
  return {
    persona: toSnapshotBlock(doc.blocks.persona),
    human: toSnapshotBlock(doc.blocks.human),
  };
}

/** 类型别名（给外部引用）。 */
export type PersonaDocLike = Pick<PersonaDocument, 'blocks'>;
