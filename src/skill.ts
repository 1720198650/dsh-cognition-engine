/**
 * src/skill.ts — 技能层（LRN-12a）
 *
 * ## 技能是什么（和记忆、准则、成功轨迹的区别）
 *
 * | 层 | 粒度 | 例子 |
 * |---|---|---|
 * | 记忆（fact） | 一个事实 | 「这个站是 110kV」 |
 * | 准则（playbook） | 一条规则 | 「发版前必须跑六步」 |
 * | **技能（skill）** | **一条多步骤流程** | **「发版流程」= 卸载验证→兼容性检查→…→发布** |
 * | 成功轨迹（trace） | 一次具体经历 | 「这次发版我具体做了什么」 |
 *
 * 技能介于「规则」和「经历」之间：比规则具体（有序步骤），比经历抽象（可复用）。
 *
 * ## 依据
 *
 * **Voyager（arXiv:2305.16291）**：
 * `an ever-growing skill library of executable code for storing and retrieving complex
 * behaviors`。技能特性是 `temporally extended, interpretable, and compositional`，
 * 效果 `compounds the agent's abilities rapidly and **alleviates catastrophic forgetting**`。
 * 实测 **3.3x more unique items**、**2.3x 更远距离**、**15.3x faster** 解锁关键节点，
 * 而且 `utilize the learned skill library in a **new** world`——能迁移。
 *
 * **⚠️ 关键差异（必须说清）**：Voyager 的技能是**可执行代码**（JS 函数，能直接跑）。
 * 我们存的是**自然语言步骤**——因为没有代码执行沙箱可以安全跑技能。
 * 后果：
 * - 我们不能「执行技能」，只能「把步骤注入给模型，让它照着做」
 * - 没有「执行错误」这个信号（Voyager 三大组件之一），所以学不到「哪步失败了」
 * - 成功/失败只能靠用户的认可/纠正来推断
 *
 * **MAGE（arXiv:2605.10064）**：`a skill-level routing bandit selects
 * inference-time strategies`，且附录 G 明确 bandit **不调 LLM**。
 * 附录 D 的超参：`Skill growth cap = 30`、`Principles per skill cap = 12`。
 *
 * **Subgoal-aware（arXiv:2610.31307）**：技能的步骤粒度应该是
 * `consecutive actions sharing a single intent`——不能细到单个动作，
 * 也不能粗到整条轨迹。
 *
 * ## 三条设计约束
 *
 * 1. **技能不进记忆库**。它是流程，不是事实。混进检索会让「发版流程」被当成
 *    「一个关于发版的事实」召回，语义就错了。
 * 2. **技能可以关联准则**（`ruleIds`），但不替代准则。准则是「约束」，
 *    技能是「做法」——一个技能可能同时受多条准则约束。
 * 3. **技能选择走 Thompson bandit**（见 bandit.ts），不按成功率点估计排。
 *
 * ## 三层知识的关系（FEED-04）
 *
 * 本模块是三层之一，转化规则集中在 `docs/knowledge-layers.md`，**改之前先看那份**。
 *
 * ```
 * 成功轨迹（一次经历）
 *    │  ← 需要「多条同类成功轨迹」（strong ≥2 / weak ≥3）
 *    ↓
 * 技能（多步骤流程）        ← 本模块
 *    │  ← 需要「多次成功 + 用户确认」（目前是手工）
 *    ↓
 * 准则（一条判断约束）
 * ```
 *
 * **三条禁止**（依据 MNEMA：`neither reduces to the other`）：
 * - 准则**不能**降级成技能（会丢掉「必须」的强制语义）
 * - 技能**不能**合成轨迹（假经历会让「从经历提炼」失去意义）
 * - 轨迹**不能**直接变准则（一次经历变约束 = 把偶然当规矩）
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { tokenize, textSimilarity } from './memory.ts';
import { resolveDataFile } from './util.ts';
import { selectArm, updateArm, posteriorSpread } from './bandit.ts';
import type { BanditArm, Rng, SkillSelection } from './bandit.ts';

/** 一个技能。 */
export interface Skill {
  id: string;
  /** 名字，要短（渲染进注入时会占预算）。 */
  name: string;
  /** 触发条件：任务文本里出现这些词就算相关（自然语言，不是正则）。 */
  trigger: string;
  /**
   * 有序步骤。
   *
   * **是自然语言，不是可执行代码**——见文件头「关键差异」。
   * 上限 {@link SKILL_STEPS_CAP}（MAGE 的 `Principles per skill cap = 12`）。
   */
  steps: string[];
  /** 完成标志：做到什么算这个技能走完了。 */
  doneWhen?: string;
  /** 关联的准则 id（技能受哪些准则约束）。 */
  ruleIds: string[];
  /** Beta 分布 α = 成功次数 + 1。 */
  alpha: number;
  /** Beta 分布 β = 失败次数 + 1。 */
  beta: number;
  /** 被选中多少次。 */
  pulls: number;
  /** 从哪些成功轨迹提炼来的（可追溯）。 */
  sourceTraceIds: string[];
  createdAt: number;
  updatedAt: number;
  /** S11：软归档（不删除；可 revive）；归档的技能不参与匹配/注入 */
  archived?: boolean;
  archivedAt?: number;
  /** S11：仅显式 auto 来源的条目允许被自动修剪 */
  origin?: 'auto' | 'agent' | 'user';
  evidenceRefs?: string[];
}

interface SkillsFile {
  version: 1;
  skills: Skill[];
}

/** 技能总数上限。**MAGE 附录 D 的 `Skill growth cap = 30`。** */
export const MAX_SKILLS = 30;
/** 单个技能最多几步。**MAGE 附录 D 的 `Principles per skill cap = 12`。** */
export const SKILL_STEPS_CAP = 12;
/**
 * 任务和技能算「相关」的最低关键词覆盖率。
 *
 * E3：0.3 跟 CTX-14 的 `LOCAL_ENOUGH_COVERAGE = 0.3` 对齐——
 * 那里实测 0.3 以下基本是无关。这不是论文数。
 */
export const SKILL_MATCH_MIN_COVERAGE = 0.3;
/** 从成功轨迹提议技能时，两条轨迹的最低相似度。 */
export const SKILL_MERGE_SIMILARITY = 0.85;

/**
 * 只用弱成功轨迹（implicitOk）时，提议技能的最低条数。
 *
 * **为什么弱信号要 3 条而不是 2 条**（FEED-01）：
 *
 * **Graft**（项目先例）：`a STRONG candidate always wins over a WEAK candidate`，
 * 而且 `a WEAK hit requires more vector similarity than a STRONG hit because it
 * gets less lexical/CE confirmation`——**弱信号需要更高门槛**。
 *
 * **MeRL（Google, ICML 2019）**：从未指定（没区分有意义的成功和偶然的成功）
 * 的反馈里会学到**虚假的正反馈**，导致奖励黑客。
 *
 * 所以：strong 图 2 条相似；weak 图 3 条相似，且相似度要求更高（{@link WEAK_ONLY_SIMILARITY}）。
 *
 * **这是 E3 的工程判断**——论文只说「弱信号要更严」，没给「严多少」。
 */
export const WEAK_ONLY_MIN_TRACES = 3;

/**
 * 只用弱成功轨迹时，合并所需的相似度。
 *
 * 比 {@link SKILL_MERGE_SIMILARITY}（0.85）更高：0.92。
 * 理由同上——弱信号确认更少，需要更强的相似才能认定「是同一套流程」。
 */
export const WEAK_ONLY_SIMILARITY = 0.92;

/**
 * 技能库。纯 JSON 单文件，零外部依赖。
 */
export class SkillStore {
  #filePath: string;
  #data: SkillsFile = { version: 1, skills: [] };
  #loaded = false;
  #now: () => number;
  #rng: Rng;

  constructor(options: { filePath?: string; now?: () => number; rng?: Rng } = {}) {
    this.#filePath = options.filePath ?? resolveDataFile('cognition-skills.json');
    this.#now = options.now ?? (() => Date.now());
    this.#rng = options.rng ?? Math.random;
  }

  get filePath(): string {
    return this.#filePath;
  }

  loadSync(): void {
    if (this.#loaded) return;
    this.#loaded = true;
    try {
      if (!existsSync(this.#filePath)) return;
      const parsed = JSON.parse(readFileSync(this.#filePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<SkillsFile>;
      if (Array.isArray(parsed.skills)) {
        this.#data.skills = parsed.skills.filter(
          (s): s is Skill =>
            s !== null &&
            typeof s === 'object' &&
            typeof s.id === 'string' &&
            typeof s.name === 'string' &&
            Array.isArray(s.steps),
        );
      }
    } catch {
      this.#data = { version: 1, skills: [] };
    }
  }

  all(): Skill[] {
    this.loadSync();
    return this.#data.skills.map((s) => ({ ...s }));
  }

  get(id: string): Skill | undefined {
    this.loadSync();
    const found = this.#data.skills.find((s) => s.id === id);
    return found === undefined ? undefined : { ...found };
  }

  /**
   * 加一个技能。
   *
   * @returns 新技能；输入不合法或超过上限时 undefined
   */
  add(input: {
    name: string;
    trigger: string;
    steps: readonly string[];
    doneWhen?: string;
    ruleIds?: readonly string[];
    sourceTraceIds?: readonly string[];
    origin?: 'auto' | 'agent' | 'user';
    evidenceRefs?: readonly string[];
  }): Skill | undefined {
    this.loadSync();
    const name = (input.name ?? '').trim();
    const trigger = (input.trigger ?? '').trim();
    const steps = input.steps.map((s) => s.trim()).filter((s) => s.length > 0);
    if (name.length === 0 || trigger.length === 0 || steps.length === 0) return undefined;
    if (this.#data.skills.length >= MAX_SKILLS) return undefined;
    // 同名不重复建（宁可 update）
    if (this.#data.skills.some((s) => s.name === name)) return undefined;

    const now = this.#now();
    const skill: Skill = {
      id: `skl-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      trigger,
      steps: steps.slice(0, SKILL_STEPS_CAP),
      ...(input.doneWhen === undefined ? {} : { doneWhen: input.doneWhen.trim() }),
      ruleIds: [...new Set(input.ruleIds ?? [])],
      alpha: 1,
      beta: 1,
      pulls: 0,
      sourceTraceIds: [...new Set(input.sourceTraceIds ?? [])],
      ...(input.origin === undefined ? {} : { origin: input.origin }),
      ...(input.evidenceRefs === undefined || input.evidenceRefs.length === 0 ? {} : { evidenceRefs: [...new Set(input.evidenceRefs)] }),
      createdAt: now,
      updatedAt: now,
    };
    this.#data.skills.push(skill);
    this.#persist();
    return { ...skill };
  }

  /** 按任务文本找相关技能（分数 ≥ {@link SKILL_MATCH_MIN_COVERAGE}）。 */
  match(task: string, options: { minCoverage?: number } = {}): Array<{ skill: Skill; coverage: number }> {
    this.loadSync();
    const min = options.minCoverage ?? SKILL_MATCH_MIN_COVERAGE;
    const text = (task ?? '').trim();
    if (text.length === 0) return [];
    const taskTokens = tokenize(text);
    const out: Array<{ skill: Skill; coverage: number }> = [];
    for (const skill of this.#data.skills) {
      if (skill.archived === true) continue;
      const coverage = matchScore(skill.trigger, taskTokens);
      if (coverage >= min) out.push({ skill: { ...skill }, coverage });
    }
    return out.sort((a, b) => b.coverage - a.coverage);
  }

  /**
   * 选一个技能：先按任务匹配，再用 Thompson bandit 从候选里挑。
   *
   * @returns 没有候选时 chosen 为 undefined
   */
  pick(task: string, options: { minCoverage?: number; warmup?: number; rng?: Rng } = {}): {
    chosen?: Skill;
    candidates: Array<{ skill: Skill; coverage: number }>;
    selection: SkillSelection;
  } {
    const candidates = this.match(task, options);
    if (candidates.length === 0) {
      return { candidates: [], selection: { samples: [], reason: '没有匹配当前任务的技能' } };
    }
    const arms: BanditArm[] = candidates.map(({ skill }) => ({
      id: skill.id,
      alpha: skill.alpha,
      beta: skill.beta,
      pulls: skill.pulls,
    }));
    const selection = selectArm(arms, {
      rng: options.rng ?? this.#rng,
      ...(options.warmup === undefined ? {} : { warmup: options.warmup }),
    });
    const hit = candidates.find((c) => c.skill.id === selection.chosen);
    return {
      ...(hit === undefined ? {} : { chosen: hit.skill }),
      candidates,
      selection,
    };
  }

  /**
   * 记一次使用结果，更新后验。
   *
   * @returns 更新后的技能；没找到 id 时 undefined
   */
  recordOutcome(id: string, outcome: 'success' | 'failure' | 'neutral'): Skill | undefined {
    this.loadSync();
    const skill = this.#data.skills.find((s) => s.id === id);
    if (skill === undefined) return undefined;
    const updated = updateArm({ id: skill.id, alpha: skill.alpha, beta: skill.beta, pulls: skill.pulls }, outcome);
    skill.alpha = updated.alpha;
    skill.beta = updated.beta;
    skill.pulls = updated.pulls;
    skill.updatedAt = this.#now();
    this.#persist();
    return { ...skill };
  }

  /** 删除（技能库满时腾位置用）。 */
  remove(id: string): boolean {
    this.loadSync();
    const before = this.#data.skills.length;
    this.#data.skills = this.#data.skills.filter((s) => s.id !== id);
    if (this.#data.skills.length === before) return false;
    this.#persist();
    return true;
  }

  /** S11：软归档（不硬删，可恢复）。 */
  archive(id: string): boolean {
    this.loadSync();
    const skill = this.#data.skills.find((s) => s.id === id);
    if (skill === undefined || skill.archived === true) return false;
    skill.archived = true;
    skill.archivedAt = this.#now();
    skill.updatedAt = this.#now();
    this.#persist();
    return true;
  }

  /** S11：恢复软归档技能。 */
  revive(id: string): boolean {
    this.loadSync();
    const skill = this.#data.skills.find((s) => s.id === id);
    if (skill === undefined || skill.archived !== true) return false;
    delete skill.archived;
    delete skill.archivedAt;
    skill.updatedAt = this.#now();
    this.#persist();
    return true;
  }

  /**
   * 从成功轨迹里提议技能。
   *
   * ## 判据（E3，我们的启发式）
   *
   * 两条轨迹的 **steps 拼接文本**相似度 ≥ {@link SKILL_MERGE_SIMILARITY}（0.85）
   * 就算「同一套流程做过两次」——一次是偶然，两次才是流程。
   *
   * **不做的事**：不自动写入技能库。只提议，由调用方（模型/用户）决定。
   * 理由：自动造技能会把一次偶然的动作固化成「标准流程」，
   * 依据是 Huang et al. 2024——没有外部反馈的自学越改越差。
   */
  proposeFromTraces(
    traces: ReadonlyArray<{ id: string; task: string; steps: readonly string[]; strength?: 'strong' | 'weak' }>,
  ): Array<{ name: string; trigger: string; steps: string[]; sourceTraceIds: string[] }> {
    // FEED-01：按强弱给不同门槛。
    //
    // strong（用户明确认可）→ 2 条相似即可
    // weak（只是没被纠正）  → 3 条且相似度 ≥0.92
    //
    // 依据见 WEAK_ONLY_MIN_TRACES 的注释：Graft 说弱信号要更高门槛，
    // MeRL 说未指定反馈会带来虚假正反馈。
    const strong = traces.filter((t) => (t.strength ?? 'strong') === 'strong' && t.steps.length >= 2);
    const weak = traces.filter((t) => t.strength === 'weak' && t.steps.length >= 2);
    // 弱信号够数时也参与，但用更严的阈值（下面按组判定）
    const usable = weak.length >= WEAK_ONLY_MIN_TRACES ? [...strong, ...weak] : strong;
    // 只要参与集合里有任何 weak，整个合并就用更严的相似度。
    //
    // 为什么是「整组」而不是「逐对」：弱信号的问题是**确认不足**，
    // 一条 weak 混进 strong 的组里，会让整组的可信度下降——
    // 按 Graft 的做法（STRONG 优先），有弱就按弱的规矩来。
    const anyWeak = usable.some((t) => t.strength === 'weak');
    const threshold = anyWeak ? WEAK_ONLY_SIMILARITY : SKILL_MERGE_SIMILARITY;
    const proposals: Array<{ name: string; trigger: string; steps: string[]; sourceTraceIds: string[] }> = [];
    const used = new Set<number>();

    for (let i = 0; i < usable.length; i += 1) {
      if (used.has(i)) continue;
      const group = [usable[i]!];
      const base = usable[i]!.steps.join('；');
      // 组里有 weak 就用更严的相似度（弱信号确认更少）
      for (let j = i + 1; j < usable.length; j += 1) {
        if (used.has(j)) continue;
        const sim = textSimilarity(base, usable[j]!.steps.join('；'));
        if (sim >= threshold) {
          group.push(usable[j]!);
          used.add(j);
        }
      }
      // 至少两条才算流程
      if (group.length < 2) continue;
      used.add(i);
      // 步骤取最长的那条（信息最全），相关字段从第一条来
      const richest = group.reduce((best, cur) => (cur.steps.length > best.steps.length ? cur : best), group[0]!);
      proposals.push({
        name: `流程：${group[0]!.task.slice(0, 20)}`,
        trigger: group.map((g) => g.task).join(' ').slice(0, 200),
        steps: [...richest.steps].slice(0, SKILL_STEPS_CAP),
        sourceTraceIds: group.map((g) => g.id),
      });
    }
    return proposals;
  }

  /** 渲染一个技能，供注入。 */
  render(skill: Skill): string {
    const spread = posteriorSpread({ id: skill.id, alpha: skill.alpha, beta: skill.beta, pulls: skill.pulls });
    const lines: string[] = [];
    lines.push(`## 技能：${skill.name}（用过 ${skill.pulls} 次，成功率 ${(spread.mean * 100).toFixed(0)}%）`);
    lines.push(`触发：${skill.trigger}`);
    skill.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
    if (skill.doneWhen !== undefined && skill.doneWhen.length > 0) lines.push(`完成标志：${skill.doneWhen}`);
    if (skill.pulls < 3) {
      // 样本少时明确标出来，防止模型把一次成功当成熟流程
      lines.push('（这个技能还没用够次数，步骤仅供参考，别当既定流程）');
    }
    return lines.join('\n');
  }

  #persist(): void {
    try {
      mkdirSync(dirname(this.#filePath), { recursive: true });
      const tmp = `${this.#filePath}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(this.#data, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.#filePath);
    } catch {
      /* 写失败不炸主流程：技能是增益，不是功能必需 */
    }
  }
}

/**
 * 任务和技能的相关性分数。
 *
 * ## 为什么不用 queryCoverage（覆盖率）
 *
 * 第一版用的是 `命中词数 / 任务词数` 的双向覆盖率，实测有个硬伤：
 *
 * ```
 * 任务「这次要发版了，帮我走一遍流程」（8+ 个词）
 * trigger「发版 发布 publish npm 上线」（5 个词）
 * 只命中「发版」一个 → 覆盖率 0.2 → 低于阈值 0.3 → **匹配失败**
 * ```
 *
 * 但「发版」这一个词就足以判断相关性了。**比率算法把短任务稀释了。**
 *
 * ## 改法
 *
 * 分母用 `min(3, trigger 词数)`：**命中 3 个词就算完全匹配**。
 * - 「发版」例：命中 1，分母 3 → 0.33 ✓ 匹配
 * - 「照片文档」例：命中 3，分母 3 → 1.0 ✓
 * - 无关任务：命中 0 → 0 ✗
 *
 * 为什么是 3：E3 的工程判断——trigger 通常写 3~5 个词，命中 3 个已经很强了。
 * 这不是论文数，是「不要把写法长度变成匹配门槛」。
 */
export function matchScore(trigger: string, taskTokens: Map<string, number>): number {
  const triggerTokens = [...tokenize(trigger).keys()].filter((t) => t.length >= 2);
  if (triggerTokens.length === 0) return 0;
  let hit = 0;
  for (const t of triggerTokens) if (taskTokens.has(t)) hit += 1;
  if (hit === 0) return 0;
  return Math.min(1, hit / Math.min(3, triggerTokens.length));
}

/** 关键词（给面板/调试看「这个技能的 trigger 有哪些词」）。 */
export function triggerKeywords(trigger: string): string[] {
  return [...tokenize(trigger).keys()].filter((t) => t.length >= 2);
}


/**
 * 结构相似度（双编码的第二维）。
 *
 * ## 依据
 *
 * **[src-96] Cross-Domain Transfer of the Procedural Skill Cache（IEEE）**：
 * ``naive cross-domain retrieval that ignores this structure risks **negative transfer**
 * by applying an inappropriate skill without adaptation``，
 * 解法是把技能「encodes ... both by **surface features** and by a
 * **domain-invariant structural schema**」。
 *
 * 本插件的两维：
 *   - **surface**   = trigger 关键词命中（现有 matchScore）
 *   - **structure** = 技能 steps 里的动作/对象与当前任务的重合
 *
 * 为什么用 steps 而不是 trigger 算结构：trigger 写「什么时候用」（表层），
 * steps 写「怎么做」（结构）——后者更接近论文说的 structural schema。
 *
 * 分母用 ``min(3, 词数)``：与 matchScore 完全一致 ——
 * 试算时先是用了 min(5)，结果「照片文档整理」这种明确任务的结构分只有 0.20，
 * 因为技能有 7 步、词汇量大，命中几个也被稀释。这正是 matchScore 当初踩过的坑，
 * 注释里写着「比率算法把短任务稀释了」，我这里又踩了一次。
 */
export function structureScore(steps: readonly string[], taskTokens: Map<string, number>): number {
  const stepText = steps.join(' ').trim();
  if (stepText.length === 0) return 0;
  const stepTokens = [...tokenize(stepText).keys()].filter((t) => t.length >= 2);
  if (stepTokens.length === 0) return 0;
  let hit = 0;
  for (const t of stepTokens) if (taskTokens.has(t)) hit += 1;
  if (hit === 0) return 0;
  return Math.min(1, hit / Math.min(3, stepTokens.length));
}

/** 双编码匹配的一行结果。 */
export interface DualMatch {
  skill: Skill;
  /** 表层：trigger 命中率（0..1）。 */
  surface: number;
  /** 结构：steps 与任务的重合率（0..1）。 */
  structure: number;
  /** 加权后的最终分（0..1）。 */
  final: number;
  /**
   * 灰区：表层够、结构不够。
   *
   * [src-96] 的核心警告就是这种情形——关键词对上了但做法不适配，
   * 直接把技能步骤注入会**负迁移**。所以这类结果只提示、不自动注入。
   */
  uncertain: boolean;
}

/** 表层权重（0.7）与结构权重（0.3）。 */
export const DUAL_SURFACE_WEIGHT = 0.7;
export const DUAL_STRUCTURE_WEIGHT = 0.3;
/** 结构低于这个值就判为灰区（只在表层已达标时才看）。 */
export const DUAL_STRUCTURE_FLOOR = 0.25;

/**
 * 双编码匹配：surface + structure，并标出灰区。
 *
 * 与 ``match`` 并存而不是替换：``match`` 是既有调用方（注入、面板）在用的，
 * 改它会连带改变注入行为；``matchEx`` 先只给新调用方用，验证过再决定是否切换。
 */
export function dualMatch(
  skills: ReadonlyArray<Skill>,
  task: string,
  options: { minSurface?: number } = {},
): DualMatch[] {
  const minSurface = options.minSurface ?? SKILL_MATCH_MIN_COVERAGE;
  const text = (task ?? '').trim();
  if (text.length === 0) return [];
  const taskTokens = tokenize(text);
  const out: DualMatch[] = [];
  for (const skill of skills) {
    const surface = matchScore(skill.trigger, taskTokens);
    if (surface < minSurface) continue;
    const structure = structureScore(skill.steps, taskTokens);
    const final = DUAL_SURFACE_WEIGHT * surface + DUAL_STRUCTURE_WEIGHT * structure;
    out.push({
      skill,
      surface,
      structure,
      final,
      uncertain: structure < DUAL_STRUCTURE_FLOOR,
    });
  }
  return out.sort((a, b) => b.final - a.final);
}
