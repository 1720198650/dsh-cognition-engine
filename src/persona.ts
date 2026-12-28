/**
 * src/persona.ts — 轻人格块（S3）
 *
 * 定位：**轻人格，不是角色扮演**。
 *
 * 研究结论（docs/persona-research.md）：
 *   - Assistant Axis：模型越远离默认助手越容易漂向戏剧化人格 → 表达要轻；
 *   - Anchor 倒 U 形（Rahman & Desai 2025）：中等强度的人格表达在
 *     Trust / Likeability / Intention to Adopt 六个维度上优于两端。
 * 所以这里不写「你是一个热情开朗的少女」这种设定，只写：
 *   身份 1 句 / 风格 3 条 if-then / 价值观 3 条 trade-off / 边界 3 条。
 *
 * 四条硬规则（对应 upgrade-plan-v3 §4.3）：
 *   1. `traits` 只做审计、**不注入**——BFI-2 不是文本分类器，光写 trait 没用；
 *   2. `lockedPhrases` 被删或改写 → **拒绝保存**，边界不能被悄悄改；
 *   3. agent 只能 `propose`，用户 `confirm` 才生效；`human` 块 agent 永远不能改；
 *   4. `persona.value` 四段式，总规则 ≤ 5 条。
 *
 * 为什么要有 propose/confirm：人格是最容易被「顺手优化」改坏的东西。
 * 记忆写错了可以删，人格漂了用户只会觉得「它变了」却说不出哪里变了。
 */

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { resolveDataFile } from './util.ts';
import { auditBoundaries, type BoundaryReport } from './boundary.ts';
import {
  currentBlocks,
  diffBlock,
  summarizeDrift,
  LOCAL_DRIFT_UNAVAILABLE,
  type DriftReport,
  type ChainFinding,
  type SnapshotBlock,
  type PersonaSnapshot,
} from './persona_drift.ts';
import { judgeConflict } from './conflict.ts';
import { textSimilarity } from './memory.ts';

/** 单块历史记录（revision 之外的第二条追溯线）。 */
export interface PersonaHistoryEntry {
  at: number;
  by: 'user' | 'agent' | 'system' | 'auto';
  op: 'create' | 'replace' | 'reset';
  beforeHash?: string;
  afterHash: string;
  /**
   * 改动前的**原文快照**。
   *
   * 只有 hash 是回滚不了的——上一版只存 hash，用户说「刚才那次改坏了」时无从恢复。
   * 这里存快照，`undo()` 才有东西可退。上限 2000 字符足够覆盖 800 的块预算。
   */
  before?: string;
  reason?: string;
}

/** human 块的结构化画像条目（Memobase 式 profile slot，只审计不注入）。 */
export interface PersonaFact {
  key: string;
  value: string;
  confidence?: number;
  /**
   * **场合**（LRN-09 修正）：这条经验在什么情境下适用。
   *
   * ## 依据：CBR 的「概括性情节」
   *
   * **IJCAI 1985《A Process Model of Case-Based Reasoning》**：
   * > `A previous experience can thus be "**remembered**" if it is **organized in the
   * > same generalized episode** a new case is being integrated into`
   *
   * 「概括性情节」就是场合。**没有场合，经验就找不回来**。
   *
   * **Gero & Fujii（situated design）**：
   * > `a framework for a **situated concept formation agent** that develops knowledge
   * > from its sensory experience`
   *
   * 知识跟情境绑定，不能脱离场合单独成立。
   *
   * 例：`变电站照片配对` / `批处理类脚本` / `闲聊`
   */
  scene?: string;
  
  /**
   * 条目类型（LRN-09）。
   *
   * - `pattern`：从纠正里学的「场景 → 错法 → 对法」（CBR 的 case）
   * - `preference`：偏好
   * - `fact`：关于用户的稳定事实
   * - `constraint`：软约束
   *
   * 依据 Memobase（项目）：`the schema becomes a **persona_fact/preference/
   * soft_constraint taxonomy**`——人格层是结构化的，不是散记忆。
   */
  kind?: 'pattern' | 'preference' | 'fact' | 'constraint';
  
  /** pattern 专用：错的做法的（CBR 的 failed case） */
  wrongMove?: string;
  
  /** pattern 专用：对的做法的（CBR 的 adapted solution） */
  rightMove?: string;
}

/** 一个块（人格 / 用户画像）。 */
export interface PersonaBlockRecord {
  label: 'persona' | 'human';
  displayName?: string;
  /** 这个块最多注入多少字符。 */
  limit: number;
  /** true 时 agent 连 propose 都不允许。 */
  readOnly?: boolean;
  value: string;
  examples?: string[];
  /** 只做审计，**不注入**。0.2 / 0.5 / 0.8 三档，不写伪精度。 */
  traits?: Record<string, number>;
  /** 删掉或改写即拒绝保存。 */
  lockedPhrases?: string[];
  /** human 块的结构化画像（Memobase 式 slot），**不注入**，留给检索用。 */
  slots?: Record<string, unknown>;
  /** 结构化画像条目（与 slots 并存：schema 早先定的名字是 facts）。 */
  facts?: PersonaFact[];
  /** 交互风格数值（只审计，**不注入**）。 */
  interactionStyle?: Record<string, number>;
  narrative?: Record<string, string>;
  history: PersonaHistoryEntry[];
}

/** persona 文件整体。 */
export interface PersonaDocument {
  schema: 'cognition.persona';
  version: 1;
  revision: number;
  updatedAt: number;
  /** 上一次 revision 的内容 hash，串成可回溯的修订链。 */
  parentHash?: string;
  budget: { persona: number; human: number; total: number };
  meta?: { notes?: string; tags?: string[] };
  blocks: { persona: PersonaBlockRecord; human: PersonaBlockRecord };
}

/** 待确认的修改提案。 */
/**
 * confirm 的返回结果。
 *
 * ## `warnings` 是什么
 *
 * 有些改动**允许生效**，但必须让调用方看见——比如「删掉锁定的边界短语」。
 *
 * ## 为什么不用 `ok: false`
 *
 * 用户 2026-11-29 明确要求 `lockedPhrases` **默认不锁**。所以删掉边界短语
 * 不再是被拒绝的非法操作，而是**合法但值得记录**的操作。
 *
 * ## 但「不拒绝」不等于「静默」
 *
 * **Silent Inversion（Zenodo）**：
 * > `at the typical operating range of compression tools, **92 to 100 percent of
 * > negation instructions were executed with the prohibition silently removed**`
 *
 * **禁令在编辑过程中被静默删除，是实测 92%~100% 的事。**
 * 所以哪怕默认不锁，也必须留下痕迹——`warnings` + audit + history（可 undo）。
 */
export interface PersonaWarning {
  /**
   * 警告类型。
   *
   * - `locked-phrases-removed`：删掉了锁定的边界短语
   * - `no-boundary-declared`：改完之后人格里不再声明任何「边界：」
   */
  kind: 'locked-phrases-removed' | 'no-boundary-declared' | 'boundary-inconsistent';
  /** 涉及的短语（`no-boundary-declared` 时为空） */
  phrases: string[];
  /** 人话说明 */
  message: string;
  /** `boundary-inconsistent` 时附上完整报告（含免责声明） */
  boundary?: BoundaryReport;
}

export interface PersonaProposal {
  id: string;
  at: number;
  by: 'agent' | 'user';
  label: 'persona' | 'human';
  value: string;
  reason?: string;
}

export interface PersonaStoreOptions {
  filePath?: string;
  proposalPath?: string;
  now?: () => number;
  /**
   * 是否**强制**锁住边界短语（`lockedPhrases`）。**默认 false（不锁）**。
   *
   * ## 用户 2026-11-29 的决定
   *
   * 「默认不锁」——删掉边界短语不再被拒绝，只记警告 + 审计 + 可 undo。
   *
   * ## 为什么这个默认值有风险（证据在，不是我感觉）
   *
   * **Silent Inversion（Zenodo）**：`92 to 100 percent of negation instructions
   * were executed with the prohibition **silently removed**`。
   *
   * **Persona Adherence Jailbreak**：人格层是攻击面——
   * `the model's **optimization for role fidelity frequently overrides its
   * foundational safety alignment**`。
   *
   * **Mind the GAP（arXiv:2602.16943）**：加强约束确实有效——
   * `Safety-reinforced prompts improve all six models substantially:
   * Claude reaches 95% [93, 97] and GPT-5.2 rises from 31% to 73%`。
   *
   * 所以：**默认不锁是用户的选择，但每一条保护措施都不能省**
   * （warnings + audit + history）。
   */
  strictBoundaries?: boolean;
  /** 快照文件路径；默认跟人格文件同目录的 cognition-persona-snapshots.json。 */
  snapshotPath?: string;
}

const DEFAULT_BUDGET = { persona: 600, human: 500, total: 1100 };

/** 硬规则 4 的宽松实现：段落数与规则数上限，不做 NLP。 */
const MAX_VALUE_LINES = 12;

function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/** 文档内容 hash（两个块的值），用来串 revision 链（`parentHash`）。 */
function docHash(doc: PersonaDocument): string {
  return hashText(`${doc.blocks.persona.value}\u0000${doc.blocks.human.value}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function countLines(text: string): number {
  return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
}

/**
 * 人格块存储。
 *
 * 零依赖：就是一个 JSON 文件 + 一个提案文件。
 * 文件不存在 = 没有启用人格，`render()` 返回空串，注入段完全不占 token。
 */
export class PersonaStore {
  private readonly filePath: string;
  private readonly proposalPath: string;
  private readonly clock: () => number;
  private doc: PersonaDocument | undefined;
  private proposals: PersonaProposal[] = [];
  private loaded = false;
  /** 最近一次写盘失败原因；成功写盘后清空。 */
  private saveError: string | undefined;
  /**
   * 是否强制锁边界短语。**默认 false（不锁）**——用户 2026-11-29 的决定。
   *
   * 只在 `confirm()` 的守门处用：true 时拒绝删锁定短语，false 时放行但记 warning。
   */
  private readonly strictBoundaries: boolean;
  /** PER-16：人格快照文件路径。 */
  private readonly snapshotPath: string;

  constructor(options: PersonaStoreOptions = {}) {
    this.filePath =
      options.filePath === undefined ? resolveDataFile('cognition-persona.json') : resolve(options.filePath);
    this.proposalPath =
      options.proposalPath === undefined
        ? resolveDataFile('cognition-persona-proposals.json')
        : resolve(options.proposalPath);
    this.clock = options.now ?? (() => Date.now());
    this.strictBoundaries = options.strictBoundaries === true;
    this.snapshotPath =
      options.snapshotPath === undefined
        ? resolveDataFile('cognition-persona-snapshots.json')
        : resolve(options.snapshotPath);
  }

  /** 读文件。文件不存在或格式不对都当作「没有人格」，不抛错。 */
  loadSync(): boolean {
    if (this.loaded) return true;
    this.loaded = true;
    try {
      if (existsSync(this.proposalPath)) {
        const raw = JSON.parse(readFileSync(this.proposalPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
        if (Array.isArray(raw)) {
          this.proposals = raw.filter((item): item is PersonaProposal => isRecord(item) && typeof item.id === 'string');
        }
      }
    } catch {
      this.proposals = [];
    }
    try {
      if (!existsSync(this.filePath)) return false;
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
      if (!isRecord(raw) || raw.schema !== 'cognition.persona' || !isRecord(raw.blocks)) return false;
      const blocks = raw.blocks as Record<string, unknown>;
      const persona = this.#readBlock(blocks.persona, 'persona');
      const human = this.#readBlock(blocks.human, 'human');
      if (persona === undefined || human === undefined) return false;
      this.doc = {
        schema: 'cognition.persona',
        version: 1,
        revision: typeof raw.revision === 'number' ? raw.revision : 1,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : this.clock(),
        budget: this.#readBudget(raw.budget),
        ...(isRecord(raw.meta) ? { meta: raw.meta as { notes?: string; tags?: string[] } } : {}),
        blocks: { persona, human },
      };
      return true;
    } catch {
      this.doc = undefined;
      return false;
    }
  }

  /**
   * 强制重新读盘（2026-11-29 加）。
   *
   * `loadSync()` 是 `if (this.loaded) return true` —— **只读一次**。
   * 所以手工改 `cognition-persona.json` 之后不重启 DSH 就看不到。
   * **改一次人格就要重启一次，不合理。**
   *
   * @returns 重新读盘成功没有
   */
  reload(): boolean {
    this.loaded = false;
    this.doc = undefined;
    this.proposals = [];
    return this.loadSync();
  }

  #readBudget(value: unknown): { persona: number; human: number; total: number } {
    if (!isRecord(value)) return { ...DEFAULT_BUDGET };
    const pick = (key: 'persona' | 'human' | 'total'): number =>
      typeof value[key] === 'number' && Number.isFinite(value[key] as number)
        ? Math.max(100, Math.round(value[key] as number))
        : DEFAULT_BUDGET[key];
    return { persona: pick('persona'), human: pick('human'), total: pick('total') };
  }

  #readBlock(value: unknown, label: 'persona' | 'human'): PersonaBlockRecord | undefined {
    if (!isRecord(value)) return undefined;
    if (typeof value.value !== 'string') return undefined;
    const budget = DEFAULT_BUDGET[label];
    const limit =
      typeof value.limit === 'number' && Number.isFinite(value.limit)
        ? Math.max(100, Math.round(value.limit))
        : budget;
    return {
      label,
      ...(typeof value.displayName === 'string' ? { displayName: value.displayName } : {}),
      limit,
      ...(value.readOnly === true ? { readOnly: true } : {}),
      value: value.value,
      ...(Array.isArray(value.examples) ? { examples: value.examples.filter((x): x is string => typeof x === 'string') } : {}),
      ...(isRecord(value.traits) ? { traits: value.traits as Record<string, number> } : {}),
      ...(Array.isArray(value.lockedPhrases)
        ? { lockedPhrases: value.lockedPhrases.filter((x): x is string => typeof x === 'string') }
        : {}),
      ...(isRecord(value.slots) ? { slots: value.slots } : {}),
      ...(Array.isArray(value.facts)
        ? {
            facts: value.facts
              .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.key === 'string')
              .map((item) => ({
                key: String(item.key),
                value: String(item.value ?? ''),
                ...(typeof item.confidence === 'number' ? { confidence: item.confidence } : {}),
              })),
          }
        : {}),
      ...(isRecord(value.interactionStyle)
        ? { interactionStyle: value.interactionStyle as Record<string, number> }
        : {}),
      ...(isRecord(value.narrative) ? { narrative: value.narrative as Record<string, string> } : {}),
      history: Array.isArray(value.history)
        ? value.history.filter((item): item is PersonaHistoryEntry => isRecord(item) && typeof item.afterHash === 'string')
        : [],
    };
  }

  get path(): string {
    return this.filePath;
  }

  get present(): boolean {
    this.loadSync();
    return this.doc !== undefined;
  }

  get document(): PersonaDocument | undefined {
    this.loadSync();
    return this.doc;
  }

  /**
   * 渲染要注入的人格段。
   *
   * **traits / slots / history 一律不注入**——它们进上下文只会稀释信号，
   * 还可能变成模型拿来「表演人格」的素材（Anchor 倒 U 形说的就是这件事）。
   */
  render(): string {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return '';
    const personaText = this.#renderBlock(doc.blocks.persona, doc.blocks.persona.limit);
    let humanText = this.#renderBlock(doc.blocks.human, doc.blocks.human.limit);
    if (personaText.length === 0 && humanText.length === 0) return '';
    // 总量兜底：human 是次要块，超预算时先压缩它
    const over = personaText.length + humanText.length - doc.budget.total;
    if (over > 0) humanText = this.#renderBlock(doc.blocks.human, Math.max(0, doc.blocks.human.limit - over));

    const parts: string[] = ['## 人格（稳定，不要违背）'];
    if (personaText.length > 0) {
      parts.push(`<persona chars="${personaText.length}/${doc.blocks.persona.limit}">`, personaText, '</persona>');
    }
    if (humanText.length > 0) {
      parts.push(`<human chars="${humanText.length}/${doc.blocks.human.limit}">`, humanText, '</human>');
    }
    return parts.join('\n');
  }

  /**
   * 渲染单个块，**保证 lockedPhrases 不会被截断**。
   *
   * 上一版直接 `clip(value, limit)`：正文一超预算，尾巴上的「边界：不编造事实…」正好被切掉——
   * 而边界恰恰是最不能丢的一段（丢掉它等于人格里最硬的约束悄悄失效）。
   * 现在先正常截断，发现边界短语缺了就把它压成一行补回去，正文让位。
   */
  #renderBlock(block: PersonaBlockRecord, limit: number): string {
    if (limit <= 0) return '';
    const raw = block.value.trim();
    if (raw.length === 0) return '';
    const phrases = (block.lockedPhrases ?? []).filter((phrase) => phrase.length > 0);
    const out = clip(raw, limit);
    if (phrases.length === 0) return out;
    const missing = phrases.filter((phrase) => !out.includes(phrase));
    if (missing.length === 0) return out;
    // 边界优先：压成一行「边界：a；b；c。」，正文按剩余预算截断
    const guard = `边界：${phrases.join('；')}。`;
    if (guard.length >= limit) return guard.slice(0, limit);
    const head = raw.includes('边界') ? raw.slice(0, raw.indexOf('边界')).trim() : raw;
    const room = limit - guard.length - 1;
    const kept = room > 0 ? clip(head, room) : '';
    return kept.length > 0 ? `${kept}\n${guard}` : guard;
  }

  /** 预算占用（页面显示用）。 */
  usage(): { persona: { chars: number; limit: number }; human: { chars: number; limit: number }; total: { chars: number; budget: number }; rendered: number } {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) {
      return {
        persona: { chars: 0, limit: DEFAULT_BUDGET.persona },
        human: { chars: 0, limit: DEFAULT_BUDGET.human },
        total: { chars: 0, budget: DEFAULT_BUDGET.total },
        rendered: 0,
      };
    }
    const personaChars = doc.blocks.persona.value.trim().length;
    const humanChars = doc.blocks.human.value.trim().length;
    return {
      persona: { chars: personaChars, limit: doc.blocks.persona.limit },
      human: { chars: humanChars, limit: doc.blocks.human.limit },
      total: { chars: personaChars + humanChars, budget: doc.budget.total },
      rendered: this.render().length,
    };
  }

  /** 硬规则 4 的体检：不合格只给警告，不阻止保存（写作风格不该被程序卡死）。 */
  lint(value: string): string[] {
    const warnings: string[] = [];
    if (countLines(value) > MAX_VALUE_LINES) {
      warnings.push(`段落数 ${countLines(value)} 超过 ${MAX_VALUE_LINES}，人格越写越长会稀释信号`);
    }
    if (!/边界/.test(value)) warnings.push('缺少「边界」段——没有边界的人格迟早会越界');
    if (!/(当|如果|遇到|处理)/.test(value)) warnings.push('缺少 if-then 式风格描述（光写形容词模型学不到）');
    return warnings;
  }

  /**
   * 提交一次修改提案。
   *
   * agent 永远不能直接改：硬规则 3。`human` 块对 agent 完全关闭。
   */
  propose(input: { label: 'persona' | 'human'; value: string; by: 'agent' | 'user'; reason?: string }): {
    proposal?: PersonaProposal;
    rejected?: string;
  } {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return { rejected: '还没有人格文件，先创建再提提案' };
    if (input.by === 'agent' && input.label === 'human') {
      return { rejected: 'human 块只能由用户修改：agent 不许改用户画像' };
    }
    if (input.by === 'agent' && doc.blocks[input.label].readOnly === true) {
      return { rejected: `${input.label} 块是只读的` };
    }
    const next = input.value.trim();
    if (next.length === 0) return { rejected: '内容不能为空' };
    const limit = doc.blocks[input.label].limit;
    if (next.length > limit) return { rejected: `超出该块预算 ${next.length}/${limit}` };
    const proposal: PersonaProposal = {
      id: `prop-${randomUUID().slice(0, 8)}`,
      at: this.clock(),
      by: input.by,
      label: input.label,
      value: next,
      ...(input.reason === undefined ? {} : { reason: input.reason }),
    };
    this.proposals.push(proposal);
    this.#saveProposals();
    return { proposal };
  }

  pending(): PersonaProposal[] {
    this.loadSync();
    return [...this.proposals].reverse();
  }

  /** 用户确认提案 → 真正写入。硬规则 2 在这里守门：lockedPhrases 不许丢。 */
  confirm(id: string, by: 'user' | 'system' = 'user'): { ok: boolean; reason?: string; warnings?: PersonaWarning[]; revision?: number } {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return { ok: false, reason: '没有已加载的人格文件' };
    const index = this.proposals.findIndex((item) => item.id === id);
    if (index < 0) return { ok: false, reason: `找不到提案 ${id}` };
    const proposal = this.proposals[index]!;
    const block = doc.blocks[proposal.label];
    const missing = (block.lockedPhrases ?? []).filter((phrase) => !proposal.value.includes(phrase));
    const warnings: PersonaWarning[] = [];
    if (missing.length > 0) {
      //
      // 用户 2026-11-29 要求「默认不锁」——删掉边界短语不再被拒绝。
      //
      // **但绝不静默**。依据 Silent Inversion（Zenodo）：
      // `92 to 100 percent of negation instructions were executed with the
      // prohibition **silently removed**` —— 静默删除禁令是实测最危险的那种。
      //
      // 所以这里分两路：
      //   strictBoundaries=true  → 保持原来的拒绝（用户显式要锁）
      //   strictBoundaries=false → **允许放行，但记 warning**（默认）
      if (this.strictBoundaries) {
        // 违反硬规则 2 的提案永远不可能通过，直接丢掉，避免它一直挂在待办里
        this.proposals.splice(index, 1);
        this.#saveProposals();
        return { ok: false, reason: `锁定的边界被删掉了：${missing.join('、')}——当前配置开启了强制锁（strictBoundaries）` };
      }
      warnings.push({
        kind: 'locked-phrases-removed',
        phrases: missing,
        message:
          `这次改动删掉了 ${missing.length} 条边界短语：${missing.join('、')}。` +
          `已放行（strictBoundaries=false），但记进了审计，可用 undo 撤回。` +
          `⚠️ 依据 Persona Adherence Jailbreak：人格层是攻击面，` +
          `「角色一致性会压过安全对齐」。`,
      });
    }
    const beforeValue = block.value;
    const beforeHash = hashText(beforeValue);
    const parentHash = docHash(doc);
    const op: PersonaHistoryEntry['op'] = block.history.length === 0 ? 'create' : 'replace';
    block.value = proposal.value;
    // PER-16：正文改了要**同步重算** `lockedPhrases`。
    //
    // 踩过（2026-11-29 实测）：confirm 只改 value 不重算 lockedPhrases，
    // 结果正文改了、登记的还是老的 → driftCheck 报「陈旧登记」。
    //
    // 规则：
    //   - 正文里有「边界：」行 → **重算**（跟正文同步）
    //   - 没有 → **保留原来的**（用户可能手动加过，不能擅自删）
    if (/边界[：:]/.test(proposal.value)) {
      block.lockedPhrases = deriveLockedPhrases(proposal.value);
    }
    block.history = [
      ...block.history,
      {
        at: this.clock(),
        by,
        op,
        /** 存原文快照，`undo()` 才有东西可退（只有 hash 是回滚不了的）。 */
        before: beforeValue.slice(0, 2000),
        beforeHash,
        afterHash: hashText(proposal.value),
        ...(proposal.reason === undefined ? {} : { reason: proposal.reason }),
      },
    ].slice(-50);
    doc.revision += 1;
    doc.updatedAt = this.clock();
    doc.parentHash = parentHash;
    this.proposals.splice(index, 1);
    // 落盘失败必须让调用方知道：否则就是「界面显示改好了，重启发现没了」
    if (!this.#saveDocument()) {
      block.value = beforeValue;
      block.history = block.history.slice(0, -1);
      doc.revision -= 1;
      doc.parentHash = undefined;
      this.proposals.splice(index, 0, proposal);
      return { ok: false, reason: `写入失败，改动已回退：${this.lastSaveError ?? '未知错误'}` };
    }
    this.#saveProposals();
    // 改完之后检查：人格里还有没有声明边界。
    //
    // **为什么这条重要**：Silent Inversion 说禁令最容易被「编辑」吃掉。
    // 删掉「边界：」那一行之后，人格可能就只剩性格描述，没有任何约束了——
    // 这跟「改掉某一条边界」是两回事，得让调用方看见。
    if (deriveLockedPhrases(proposal.value).length === 0) {
      warnings.push({
        kind: 'no-boundary-declared',
        phrases: [],
        message:
          '改完之后这个人格块里不再声明任何「边界：」。' +
          '它现在只有性格描述、没有约束——如果不是有意的，建议在 undo 窗口内撤回。',
      });
    }

        // PER-18 boundary maintenance：检查「声明一致性」。
        //
        // ⚠️ **这不是安全检查**。依据 boundary/GUIDE（项目）：
        // `only one of them is a security boundary` / `intent nudge, not containment`
        // `bypassable by construction` —— 提示词约束可以被构造性绕过。
        //
        // 它只做一件事：找「说了但没登记」的约束。
        // 依据 Wiley：`most conflicts occur among the **implicit conflicting rules**, which
        // tend to be **ignored and are not easy to be detected**`。
        const boundaryReport = auditBoundaries(proposal.value, block.lockedPhrases ?? []);
        if (boundaryReport.findings.length > 0) {
          warnings.push({
            kind: 'boundary-inconsistent',
            phrases: boundaryReport.findings.map((f) => f.text).filter((t) => t.length > 0),
            message:
              `边界声明有 ${boundaryReport.findings.length} 处不一致。` +
              boundaryReport.findings.slice(0, 2).map((f) => f.message).join('；') +
              '。⚠️ ' + boundaryReport.disclaimer,
            boundary: boundaryReport,
          });
        }

    return { ok: true, revision: doc.revision, ...(warnings.length === 0 ? {} : { warnings }) };
  }

  /**
  /**
  /**
  /**
   * 往人格块里写一条结构化条目（LRN-09）。
   *
   * ## 为什么 pattern 该存这里
   *
   * 设计文档 `persona-as-crosscutting-dimension.md` 4.4 说得很直白：
   * > `纠正 → 反思 → pattern`
   * > `应该进人格层（按场合存）`
   * > `现在进普通记忆 ← 错`
   *
   * ## 依据 CBR（Case-Based Reasoning）
   *
   * **IEEE Expert 1992**：
   * > `Case-based reasoning "**remembers**" previous problems and either **adapts
   * > their solutions** or uses their outcomes to **evaluate new cases**.`
   *
   * **UNB 技术报告**：
   * > `The basic cycle of a case-based reasoner is to **input a problem, find a
   * > relevant old solution, and adapt it**.`
   *
   * pattern 的 `trigger` 就是「找相关」的索引，`wrongMove`/`rightMove` 就是
   * 「失败案例 / 适配后的方案」。它天生是**案例**，不是**规则**。
   *
   * @param label 写哪个块（默认 persona）
   * @param fact  条目；同 `key` 的会被替换（updatedAt 更新）
   */
  upsertFact(label: 'persona' | 'human', fact: PersonaFact): PersonaFact | undefined {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return undefined;
    const block = doc.blocks[label];
    const key = fact.key.trim();
    if (key.length === 0) return undefined;
    const existing = block.facts ?? [];
    const index = existing.findIndex((f) => f.key === key);
    // 先把 scene 摘出来再展开——否则 `...fact` 会把空格的 scene 也带进去，
    // 下面的条件加不上去（踩过：test「空 scene 不写进去」就是这么挂的）。
    const { scene: rawScene, ...rest } = fact;
    const normalized: PersonaFact = {
      ...rest,
      key,
      value: fact.value.trim(),
      ...(rawScene === undefined || rawScene.trim().length === 0
        ? {}
        : { scene: rawScene.trim() }),
    };
    block.facts = index < 0
      ? [...existing, normalized].slice(-50) // 上限 50 条，太老的挤出去
      : existing.map((f, i) => (i === index ? normalized : f));
    doc.revision += 1;
    doc.updatedAt = this.clock();
    if (!this.#saveDocument()) return undefined;
    return normalized;
  }

  /**
   * 按场合找 pattern（LRN-09）。
   *
   * 依据 CBR 的检索步：`input a problem, find a relevant old solution`。
   * 场合匹配用**子串包含**（宽松）——精确匹配需要语义理解，零依赖做不了。
   */
  findPatterns(scene?: string): PersonaFact[] {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return [];
    const all = doc.blocks.persona.facts ?? [];
    const patterns = all.filter((f) => f.kind === 'pattern');
    if (scene === undefined || scene.trim().length === 0) return patterns;
    const q = scene.trim();
    return patterns.filter(
      (f) => f.scene !== undefined && (f.scene.includes(q) || q.includes(f.scene)),
    );
  }

  /**
   * **`at` 时刻的人格是什么样**（UNIFY-02 双时态 / as-of 查询）。
   *
   * ## 依据
   *
   * **BiTemporal RDF（MDPI）**：
   * > `It supports both **valid time and transaction time** to enable operators
   * > analogous to **temporal as-of and change-oriented queries**.`
   *
   * **Zenodo（双时态定义）**：
   * > `a **valid-time interval** (when the assertion **held in the world**) and a
   * > **transaction-time interval** (when the **system knew** it)`
   *
   * **TSUBASA（arXiv:2604.07894）** 说清了这个能力的产品价值：
   * > `"The user **previously preferred X, but as of [Date], prefers Y**"`
   *
   * ## 实现方式（只有一个时间轴，说清楚）
   *
   * 我们**只有 transaction time**（`history[].at`，什么时候改的），
   * 没有独立的 valid time——人格的「什么时候生效」就是「什么时候被记录」。
   * **两者合一是简化，不是双时态的全部**。真双时态要能表达
   * 「这条规则从 11-20 起生效、但 11-25 才知道」这种错位，我们做不到。
   *
   * ## 怎么算
   *
   * `history` 每条存的是**改动前**的快照（`before`）。所以：
   * - 找 `at > 查询时刻` 的**第一条**改动，它的 `before` 就是查询时刻的状态
   * - 找不到（查询时刻在最后一次改动之后）→ 当前值
   *
   * @param at 毫秒时间戳
   * @returns 两个块的正文；没有人格文件时返回 undefined
   */
  asOf(at: number): { persona: string; human: string } | undefined {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return undefined;
    const out = { persona: '', human: '' };
    for (const label of ['persona', 'human'] as const) {
      const block = doc.blocks[label];
      const nextChange = block.history.find((h) => h.at > at && h.before !== undefined);
      out[label] = nextChange?.before ?? block.value;
    }
    return out;
  }

  /**
   * 列出「人格变过哪些次」（UNIFY-02：change-oriented 查询）。
   *
   * 跟 `asOf` 配套——一个回答「那一刻是什么」，一个回答「有哪些刻值得问」。
   *
   * 依据同上（BiTemporal RDF 的 `change-oriented queries`）。
   */
  changePoints(): Array<{ at: number; label: 'persona' | 'human'; by: string; reason?: string }> {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return [];
    const out: Array<{ at: number; label: 'persona' | 'human'; by: string; reason?: string }> = [];
    for (const label of ['persona', 'human'] as const) {
      for (const h of doc.blocks[label].history) {
        out.push({
          at: h.at,
          label,
          by: h.by,
          ...(h.reason === undefined ? {} : { reason: h.reason }),
        });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /**
   * 拍一份人格快照（PER-16）。
   *
   * ## 为什么要用户主动拍，而不是自动
   *
   * `history[].before` 已经存了每次改动的快照——但那是**自动记录**，
   * 语义是「这次改动之前是什么」。
   *
   * `snapshot()` 是**用户主动说「现在这个状态是对的，记下来」**。
   * 以后 `driftCheck()` 就跟这个基准比，而不是跟「上一次改动」比。
   *
   * ## 存什么
   *
   * 只存**跟注入相关**的字段（`value` / `limit` / `lockedPhrases`）——
   * `slots` / `traits` 那类不注入的东西不占快照空间。
   *
   * @param label 备注（为什么拍这个快照），可选
   */
  snapshot(label?: string): PersonaSnapshot {
    this.loadSync();
    const doc = this.doc;
    const at = this.clock();
    const blocks = doc === undefined
      ? { persona: { value: '', limit: 0, lockedPhrases: [] }, human: { value: '', limit: 0, lockedPhrases: [] } }
      : currentBlocks(doc);
    const docHashValue = doc === undefined ? hashText('') : docHash(doc);
    const snap: PersonaSnapshot = {
      id: `snap-${at}-${docHashValue.slice(0, 8)}`,
      at,
      blocks,
      docHash: docHashValue,
      ...(label === undefined || label.trim().length === 0 ? {} : { label: label.trim() }),
    };
    const all = this.listSnapshots();
    // 最多留 20 份——快照是「检查点」，不是版本库
    const next = [...all, snap].slice(-20);
    this.#saveSnapshots(next);
    return snap;
  }

  /** 列全部快照（旧→新）。 */
  listSnapshots(): PersonaSnapshot[] {
    try {
      if (!existsSync(this.snapshotPath)) return [];
      const raw = JSON.parse(readFileSync(this.snapshotPath, 'utf8').replace(/^\uFEFF/, '')) as unknown;
      if (!isRecord(raw) || !Array.isArray((raw as { snapshots?: unknown }).snapshots)) return [];
      const out: PersonaSnapshot[] = [];
      for (const item of (raw as { snapshots: unknown[] }).snapshots) {
        if (!isRecord(item) || typeof item.id !== 'string') continue;
        const blocksRaw = item.blocks;
        if (!isRecord(blocksRaw)) continue;
        const p = blocksRaw['persona'];
        const h = blocksRaw['human'];
        if (!isRecord(p) || !isRecord(h)) continue;
        const toBlock = (b: Record<string, unknown>): SnapshotBlock => ({
          value: typeof b['value'] === 'string' ? b['value'] : '',
          limit: typeof b['limit'] === 'number' ? b['limit'] : 0,
          lockedPhrases: Array.isArray(b['lockedPhrases'])
            ? (b['lockedPhrases'] as unknown[]).filter((x): x is string => typeof x === 'string')
            : [],
        });
        out.push({
          id: item.id,
          at: typeof item.at === 'number' ? item.at : 0,
          blocks: { persona: toBlock(p), human: toBlock(h) },
          docHash: typeof item.docHash === 'string' ? item.docHash : '',
          ...(typeof item.label === 'string' ? { label: item.label } : {}),
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  /**
   * 从快照恢复。
   *
   * **走正常的 history 通道**——恢复也是一次改动，要能再 undo 回去。
   * 否则「恢复到旧快照」本身就成了不可逆操作。
   */
  restoreSnapshot(id: string): { ok: boolean; reason?: string; revision?: number } {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return { ok: false, reason: '没有已加载的人格文件' };
    const snap = this.listSnapshots().find((s) => s.id === id);
    if (snap === undefined) return { ok: false, reason: `找不到快照 ${id}` };

    const parentHash = docHash(doc);
    for (const label of ['persona', 'human'] as const) {
      const block = doc.blocks[label];
      const target = snap.blocks[label];
      if (block.value === target.value) continue;
      const beforeValue = block.value;
      block.value = target.value;
      block.history = [
        ...block.history,
        {
          at: this.clock(),
          by: 'user',
          op: 'reset',
          before: beforeValue.slice(0, 2000),
          beforeHash: hashText(beforeValue),
          afterHash: hashText(target.value),
          reason: `从快照 ${id} 恢复${snap.label === undefined ? '' : `（${snap.label}）`}`,
        } satisfies PersonaHistoryEntry,
      ].slice(-50);
    }
    doc.revision += 1;
    doc.updatedAt = this.clock();
    doc.parentHash = parentHash;
    if (!this.#saveDocument()) {
      return { ok: false, reason: `写入失败：${this.lastSaveError ?? '未知错误'}` };
    }
    return { ok: true, revision: doc.revision };
  }

  /**
   * 偏移检测（PER-16）。
   *
   * ## 三类检查
   *
   * 1. **global**：跟快照比，正文和边界短语变了没有
   * 2. **链式·边界 vs 正文**：边界声明的短语在正文里还在不在（复用 `auditBoundaries`）
   * 3. **链式·边界之间冲突**：两条边界互相矛盾（**PICON：三条以上才看得出来**）
   *
   * ## local 永远是 `available: false`
   *
   * Runtime Priors 说 local drift 需要任务的中间输出——宿主不给，做不了。
   * 假装能做就是自欺。
   *
   * @param baseId 跟哪份快照比；不传就跟**最新一份**比
   */
  driftCheck(baseId?: string): DriftReport {
    this.loadSync();
    const doc = this.doc;
    const snaps = this.listSnapshots();
    const base = baseId === undefined ? snaps[snaps.length - 1] : snaps.find((s) => s.id === baseId);

    const global: DriftReport['global'] = {
      hasBaseline: base !== undefined,
      blocks: [],
      docChanged: false,
      ...(base === undefined ? {} : { baseSnapshotId: base.id, baseAt: base.at }),
    };

    if (doc !== undefined && base !== undefined) {
      const now = currentBlocks(doc);
      global.docChanged = docHash(doc) !== base.docHash;
      for (const label of ['persona', 'human'] as const) {
        const drift = diffBlock(label, base.blocks[label], now[label]);
        // 「没变」的块不列，报告要能一眼看出哪里变了
        if (drift.valueChanged || drift.lockedAdded.length > 0 || drift.lockedRemoved.length > 0) {
          global.blocks.push(drift);
        }
      }
    }

    // 链式检查
    const chains: ChainFinding[] = [];
    if (doc !== undefined) {
      for (const label of ['persona', 'human'] as const) {
        const block = doc.blocks[label];

        // 1. 边界 vs 正文（复用 PER-18 的 auditBoundaries）
        const report = auditBoundaries(block.value, block.lockedPhrases ?? []);
        for (const f of report.findings) {
          chains.push({
            kind: 'boundary-vs-text',
            involved: f.text.length === 0 ? [] : [f.text],
            message: `[${label}] ${f.message}`,
          });
        }

        // 2. 边界之间互相冲突
        //
        // **PICON**：`Single-turn or pairwise checks miss contradictions that only appear
        // when three or more statements are considered together`。
        //
        // 这里虽然不是三句以上的链，但**任意两条边界互斥**（「必须 A」vs「禁止 A」）
        // 是 pairwise 就能抓的最强信号——先把这个抓了，链式留给以后。
        const phrases = (block.lockedPhrases ?? []).filter((p) => p.trim().length > 0);
        for (let i = 0; i < phrases.length; i += 1) {
          for (let j = i + 1; j < phrases.length; j += 1) {
            const a = phrases[i];
            const b = phrases[j];
            if (a === undefined || b === undefined) continue;
            const verdict = judgeConflict({
              subject: `${label}:lockedPhrases`,
              left: { content: a, source: 'user', validFrom: 0 },
              right: { content: b, source: 'user', validFrom: 0 },
              similarity: textSimilarity(a, b),
            });
            if (verdict.kind === 'ask-human') {
              chains.push({
                kind: 'boundary-conflict',
                involved: [a, b],
                message:
                  `[${label}] 两条边界可能互斥：「${a}」vs「${b}」。` +
                  `理由：${verdict.reason}`,
              });
            }
          }
        }
      }
    }

    const partial = {
      global,
      local: { available: false, reason: LOCAL_DRIFT_UNAVAILABLE },
      chains,
    };
    return { ...partial, verdict: summarizeDrift(partial) };
  }

  /** 写快照文件。 */
  #saveSnapshots(snapshots: PersonaSnapshot[]): void {
    try {
      mkdirSync(dirname(this.snapshotPath), { recursive: true });
      writeFileSync(
        this.snapshotPath,
        JSON.stringify({ schema: 'cognition.persona.snapshots', version: 1, snapshots }, null, 2),
        'utf8',
      );
    } catch {
      /* 快照写失败不能影响主流程 */
    }
  }

  /**
   * 撤销一次改动，恢复到它的 `before` 快照。
   *
   * 不传 `hash` 就撤销最近一次；传了就撤销那一次（按 `afterHash` 定位）。
   * 可以连续撤：每次都退一格，history 里会追加一条 `reason: 'undo'` 的记录。
   */
  undo(hash?: string): { ok: boolean; reason?: string; revision?: number; restoredFrom?: string } {
    this.loadSync();
    const doc = this.doc;
    if (doc === undefined) return { ok: false, reason: '没有已加载的人格文件' };
    for (const label of ['persona', 'human'] as const) {
      const block = doc.blocks[label];
      const pool = [...block.history].reverse();
      const entry = hash === undefined
        ? pool.find((item) => item.before !== undefined)
        : pool.find((item) => item.afterHash === hash && item.before !== undefined);
      if (entry === undefined) continue;

      const beforeValue = block.value;
      const parentHash = docHash(doc);
      block.value = entry.before as string;
      const undoEntry: PersonaHistoryEntry = {
        at: this.clock(),
        by: 'user',
        op: 'replace',
        before: beforeValue.slice(0, 2000),
        beforeHash: hashText(beforeValue),
        afterHash: hashText(block.value),
        reason: 'undo',
      };
      block.history = [...block.history, undoEntry].slice(-50);
      doc.revision += 1;
      doc.updatedAt = this.clock();
      doc.parentHash = parentHash;
      if (!this.#saveDocument()) {
        block.value = beforeValue;
        block.history = block.history.slice(0, -1);
        doc.revision -= 1;
        doc.parentHash = undefined;
        return { ok: false, reason: `写入失败，回滚已撤销：${this.lastSaveError ?? '未知错误'}` };
      }
      return { ok: true, revision: doc.revision, restoredFrom: entry.afterHash };
    }
    return { ok: false, reason: '没有可回滚的快照（history 里没有 before 值）' };
  }

  reject(id: string): boolean {
    this.loadSync();
    const index = this.proposals.findIndex((item) => item.id === id);
    if (index < 0) return false;
    this.proposals.splice(index, 1);
    this.#saveProposals();
    return true;
  }

  /** 直接用文件内容覆盖（迁移/初始化用；不经过提案，调用方必须是用户侧入口）。 */
  replaceDocument(doc: PersonaDocument): void {
    this.doc = doc;
    this.loaded = true;
    this.#saveDocument();
  }

  /**
   * 从零创建人格文件（**只能由用户侧调用**）。
   *
   * 已存在时拒绝——创建不该变成「覆盖旧人格」的后门。
   * `lockedPhrases` 从 `边界：a；b；c。` 这一行自动派生：
   * 用户亲手写下的边界，本来就是他最想守住的东西，创建时就该被锁住。
   */
  create(input: { persona: string; human: string }): { ok: boolean; reason?: string; revision?: number } {
    this.loadSync();
    if (this.doc !== undefined) return { ok: false, reason: '人格文件已存在，请用编辑保存，不要覆盖重建' };
    const personaValue = input.persona.trim();
    const humanValue = input.human.trim();
    if (personaValue.length === 0) return { ok: false, reason: '人格内容不能为空' };
    if (personaValue.length > DEFAULT_BUDGET.persona) return { ok: false, reason: `人格超出预算 ${personaValue.length}/${DEFAULT_BUDGET.persona}` };
    if (humanValue.length > DEFAULT_BUDGET.human) return { ok: false, reason: `用户画像超出预算 ${humanValue.length}/${DEFAULT_BUDGET.human}` };
    const now = this.clock();
    const doc: PersonaDocument = {
      schema: 'cognition.persona',
      version: 1,
      revision: 1,
      updatedAt: now,
      budget: { ...DEFAULT_BUDGET },
      blocks: {
        persona: {
          label: 'persona',
          displayName: '人格',
          limit: DEFAULT_BUDGET.persona,
          readOnly: false,
          value: personaValue,
          lockedPhrases: deriveLockedPhrases(personaValue),
          history: [{ at: now, by: 'user', op: 'create', afterHash: hashText(personaValue) }],
        },
        human: {
          label: 'human',
          limit: DEFAULT_BUDGET.human,
          readOnly: false,
          value: humanValue,
          history: [{ at: now, by: 'user', op: 'create', afterHash: hashText(humanValue) }],
        },
      },
    };
    this.doc = doc;
    this.loaded = true;
    if (!this.#saveDocument()) {
      this.doc = undefined;
      return { ok: false, reason: `写入失败：${this.lastSaveError ?? '未知错误'}` };
    }
    return { ok: true, revision: 1 };
  }

  /** 最近一次落盘失败的原因（null = 一切正常）。页面与路由用它暴露「改了但没存下」。 */
  get lastSaveError(): string | undefined {
    return this.saveError;
  }

  #saveDocument(): boolean {
    const doc = this.doc;
    if (doc === undefined) return true;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
      this.saveError = undefined;
      return true;
    } catch (error) {
      // **不能静默吞**：人格改动如果没落盘，用户会以为已经生效。
      this.saveError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  #saveProposals(): void {
    try {
      mkdirSync(dirname(this.proposalPath), { recursive: true });
      writeFileSync(this.proposalPath, JSON.stringify(this.proposals, null, 2) + '\n', 'utf8');
    } catch (error) {
      this.saveError = error instanceof Error ? error.message : String(error);
    }
  }
}

/**
 * 从 `边界：a；b；c。` 这一行派生锁定短语。
 *
 * 用户亲手写下的边界就是他最想守住的约束，创建时自动锁住，
 * 之后任何提案想删掉它都会被 confirm 拒绝。找不到边界行就返回空数组
 * （不强行猜，也不假装有保护）。
 *
 * **只按分号断句，不按顿号。** 顿号是句内并列：
 * 「发版、推送、删数据这类不可逆的事」是一句完整的边界，按顿号切会得到
 * 「发版」「推送」两个两字碎片 —— 锁住它们等于锁了两个没意义的词，
 * 之后任何正常改写都会报「缺了锁定短语 发版」，是纯粹的误伤。
 */
export function deriveLockedPhrases(value: string): string[] {
  // ⚠️ **不能只认行首**（2026-11-29 实测修的）。
  //
  // 原正则 `^\s*边界[:：]` 要求「边界：」在行首，但人格的常见写法是
  // 「我是小认。边界：不编造事实。」——「边界：」在句号后面，行首匹配不到，
  // 于是派不出任何短语：
  //
  //   「我是小认。边界：不编造事实。」      → []（错）
  //   「我是小认。\n边界：不编造事实。」    → ['不编造事实']（对）
  //
  // 这个 bug 让 PER-18 的「边界一致性检查」和 PER-16 的「drift 比对」全部失效——
  // 因为 lockedPhrases 一直是空的，删没删都没区别。
  //
  // 修：允许「边界：」出现在任意位置，从它开始取。
  const line = value.split(/\r?\n/).find((item) => /边界[:：]/.test(item));
  if (line === undefined) return [];
  const at = line.search(/边界[:：]/);
  const body = line.slice(at < 0 ? 0 : at).replace(/^边界[:：]\s*/, '').replace(/[。.]\s*$/, '');
  return body
    .split(/[；;]/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2 && item.length <= 30)
    .slice(0, 5);
}

/** 按字符截断，尽量停在换行边界，末尾加省略号。 */
function clip(text: string, limit: number): string {
  if (limit <= 0) return '';
  if (text.length <= limit) return text;
  const head = text.slice(0, Math.max(0, limit - 1));
  const cut = head.lastIndexOf('\n');
  const body = cut > limit * 0.6 ? head.slice(0, cut) : head;
  return `${body}…`;
}
