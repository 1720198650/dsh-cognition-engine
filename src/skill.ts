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
      const parsed = JSON.parse(readFileSync(this.#filePath, 'utf8')) as Partial<SkillsFile>;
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
    traces: ReadonlyArray<{ id: string; task: string; steps: readonly string[] }>,
  ): Array<{ name: string; trigger: string; steps: string[]; sourceTraceIds: string[] }> {
    const usable = traces.filter((t) => t.steps.length >= 2);
    const proposals: Array<{ name: string; trigger: string; steps: string[]; sourceTraceIds: string[] }> = [];
    const used = new Set<number>();

    for (let i = 0; i < usable.length; i += 1) {
      if (used.has(i)) continue;
      const group = [usable[i]!];
      const base = usable[i]!.steps.join('；');
      for (let j = i + 1; j < usable.length; j += 1) {
        if (used.has(j)) continue;
        const sim = textSimilarity(base, usable[j]!.steps.join('；'));
        if (sim >= SKILL_MERGE_SIMILARITY) {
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

