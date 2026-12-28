/**
 * src/auto_scheduler.ts — 把「有但没人调」的模块挂到自动触发点
 *
 * ## 为什么要这个文件（2026-12-06 用户要求）
 *
 * 「不能有全手动的死模块，找一个合适的地方完成自动。」
 *
 * 实测发现的死模块（import 了但 0 引用 / 压根没 import）：
 *   success_trace（成功轨迹——技能库宣称「从轨迹蒸馏」，实际 sourceTraceIds 全是空）
 *   candidate（RRF 三路融合） / admission（准入） / bandit（Thompson 选臂）
 *   repeat_pattern（重复模式） / lookup_route（先查自己） / proactive_scan（主动接火）
 *
 * 本文件把它们串成两条**真自动**的链：
 *
 *   链 A（每轮，纯规则、零模型）：
 *     turn/end ─→ observeTurn() ─→ SuccessTraceStore.record()
 *
 *   链 B（冷却到期 + 够次数，纯规则、零模型）：
 *     轨迹 ─→ repeat_pattern.detectRepeatedPatterns()
 *          ─→ bandit.selectArm() 选最该固化的那个模式
 *          ─→ admission.redactSensitive() 脱敏
 *          ─→ skill.add({ sourceTraceIds })  ← 这一步让「从轨迹蒸馏」变成真的
 *
 * ## 为什么不挂 lookup_route / proactive_scan 进这两条链
 *
 *   lookup_route 会改变「要不要联网」的行为，接错会让人多花钱，要先有真实检索日志才敢接；
 *   proactive_scan 需要「待办/缺口/过期准则」三份输入，属于定时扫描，不属回合结算。
 *   两者留在原模块，等有数据再接（不假装已经接好）。
 *
 * 零依赖：只用本仓模块 + 标准库。
 */

import { redactSensitive } from './admission.ts';
import { selectArm } from './bandit.ts';
import type { SkillStore } from './skill.ts';
import { extractSteps } from './success_trace.ts';
import type { SuccessTrace, SuccessTraceStore, SuccessStrength } from './success_trace.ts';

/** 蒸馏冷却：两次自动蒸馏之间至少隔这么久（默认 30 分钟）。 */
export const DISTILL_COOLDOWN_MS = 30 * 60 * 1000;

/** 一次蒸馏最多看多少条轨迹。 */
export const DISTILL_WINDOW = 20;

export interface SemanticizeInput {
  /** 簇内每条轨迹的「用户要什么」。 */
  tasks: string[];
  /** 簇内每条轨迹的「模型做了什么」（已截断）。 */
  answers: string[];
  /** 工具序列（聚类依据，可供模型参考）。 */
  toolSequence: string[];
  /** 规则版归纳结果，作为参考与回退。 */
  fallback: { name: string; steps: string[]; doneWhen: string };
}

export interface SemanticizeResult {
  name?: string;
  steps?: string[];
  doneWhen?: string;
}

export interface AutoSchedulerDeps {
  traces: SuccessTraceStore;
  skills: SkillStore;
  /** 写一行诊断（可选；不传就不记）。 */
  log?: (kind: string, detail: Record<string, unknown>) => void;
  /** 测试用：注入当前时间。 */
  now?: () => number;
  /**
   * 可选的模型版 Reflector（Trace2Skill arXiv:2603.25158 的核心）。
   * 给了就用模型把多条轨迹归纳成 name/steps/doneWhen；没给或抛错就回退规则版。
   * 由 index.ts 用宿主 LLM 注入；纯后台、带冷却，不影响会话主链。
   */
  semanticize?: (input: SemanticizeInput) => Promise<SemanticizeResult | null>;
  /**
   * S9：自动技能不再直接 skills.add，改为产候选 → rsi_gate → ledger/snapshot → SkillStore。
   * 不传时保留旧行为（直接 add，仅测试/旧调用兼容）。
   */
  submitSkill?: (input: {
    name: string;
    trigger: string;
    steps: string[];
    doneWhen: string;
    sourceTraceIds: string[];
  }) => Promise<{ accepted: boolean; reason?: string }>;
}

export interface ObserveTurnInput {
  sessionId: string;
  turn: number;
  /** 本轮用户要干什么（用户原话，会脱敏）。 */
  task: string;
  /** 模型给出的结论（截断）。拿不到就给空串——不编。 */
  answer: string;
  /** 用户的认可/纠正（空串 = 没表态）。 */
  approval: string;
  /** 本轮注入了哪些准则。 */
  ruleIds: readonly string[];
  /** strong = 用户明确认可；weak = 用户没纠正继续说了别的。 */
  strength: SuccessStrength;
}

export interface DistillOutcome {
  /** 新建技能名；没建就是 undefined。 */
  created?: string;
  /** 为什么没建 / 建了依据什么（给面板和日志看）。 */
  reason: string;
  /** 参与判断的模式数。 */
  patterns: number;
}

export class AutoScheduler {
  readonly #deps: AutoSchedulerDeps;
  readonly #now: () => number;
  #lastDistillAt = 0;

  constructor(deps: AutoSchedulerDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? (() => Date.now());
  }

  /**
   * 链 A：每轮结束记一条成功轨迹。
   *
   * 只在「用户确实表了态」时记——strong（明确认可）或 weak（没纠正）。
   * 两条都没有就不记，避免把偶然成功当证据（MeRL 的 reward hacking）。
   */
  observeTurn(input: ObserveTurnInput): void {
    const task = redactSensitive(String(input.task ?? '')).trim();
    if (task.length === 0) return;
    const approval = String(input.approval ?? '').trim();
    if (approval.length === 0) return;
    try {
      this.#deps.traces.record({
        sessionId: input.sessionId,
        turn: input.turn,
        task: task.slice(0, 600),
        answer: redactSensitive(String(input.answer ?? '')).slice(0, 600),
        approval: approval.slice(0, 200),
        ruleIds: [...input.ruleIds],
        strength: input.strength,
      });
      this.#deps.log?.('trace-recorded', { turn: input.turn, strength: input.strength, chars: task.length });
    } catch {
      /* 记轨迹失败绝不影响会话 */
    }
  }

  /**
   * 链 B：从轨迹里找重复模式，固化成一个技能。
   *
   * 三重门槛，缺一不可：
   *   1. 冷却到期（默认 30 分钟）—— 防止每轮都算一遍；
   *   2. 至少 3 条轨迹 + 至少 3 次重复（repeat_pattern 的默认口径「2 次是偶然」）；
   *   3. 技能库没满（MAX_SKILLS）且不同名。
   *
   * 选哪个模式：bandit.selectArm —— 按成功率的后验分布挑，不是简单取最多的。
   */
  async maybeDistill(): Promise<DistillOutcome> {
    const now = this.#now();
    if (now - this.#lastDistillAt < DISTILL_COOLDOWN_MS) {
      return { reason: '冷却中', patterns: 0 };
    }
    let recent: ReturnType<SuccessTraceStore['recent']>;
    try {
      recent = this.#deps.traces.recent(DISTILL_WINDOW);
    } catch {
      return { reason: '读轨迹失败', patterns: 0 };
    }
    if (recent.length < 3) {
      return { reason: `轨迹只有 ${recent.length} 条（至少 3）`, patterns: 0 };
    }

    /**
     * 判据换成「工具序列聚类」，不再用任务文本相似度。
     *
     * 2026-12-06 实测结论：用户的输入都是短命令（「B」「正常吗」「三个都修」），
     * 文本相似度永远聚不起来；而做同一类活时**工具序列会一样**（读→改→测）。
     * 所以按工具集合的 Jaccard 相似度聚类，簇内 ≥3 条即成模式。
     */
    /**
     * 工具序列（**保序**）。
     *
     * 依据 [src-99] GraphMind：从轨迹提 workflow 要抓 actions **and their causal
     * relationships**；依据 [src-102] process mining：trace 是**有序**事件序列。
     * 所以这里不能退化成「用过哪些工具的集合」——
     * read→edit→test 与 test→edit→read 集合相同，但做法完全不同。
     */
    const seqOf = (t: { steps?: readonly string[] }): string[] => {
      const seq: string[] = [];
      for (const step of t.steps ?? []) {
        const s = String(step);
        if (s.startsWith('tool:')) seq.push(s.slice(5));
      }
      return seq;
    };

    /** 最长公共子序列长度（顺序敏感）。 */
    const lcsLen = (a: readonly string[], b: readonly string[]): number => {
      const m = a.length;
      const n = b.length;
      if (m === 0 || n === 0) return 0;
      let prev = new Array<number>(n + 1).fill(0);
      let cur = new Array<number>(n + 1).fill(0);
      for (let i = 1; i <= m; i += 1) {
        for (let j = 1; j <= n; j += 1) {
          cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, cur[j - 1]!);
        }
        const tmp = prev;
        prev = cur;
        cur = tmp;
        cur.fill(0);
      }
      return prev[n]!;
    };

    /**
     * 序列相似度 = LCS / max(长度)。
     *
     * 这是 process mining 里 trace 对齐的最朴素的版本（[src-102]）。真实做法会同时
     * 看控制流/时间/资源多视角并用 outranking 合成，这里只看「工具顺序」一个视角，
     * 属于简化版 —— 不假装等价。
     */
    const seqSim = (a: readonly string[], b: readonly string[]): number => {
      if (a.length === 0 || b.length === 0) return 0;
      return lcsLen(a, b) / Math.max(a.length, b.length);
    };

    /**
     * 聚类阈值 0.6。
     *
     * **诚实标注**：这个数没有在本插件的真实轨迹上评估过（process mining 那边用
     * silhouette 在日志上选阈值，见 [src-102]）。取 0.6 是因为「同类活共用大部分
     * 工具步骤」时 LCS/max 通常在 0.6 以上；等轨迹攒够应改用 silhouette 复核。
     */
    const CLUSTER_MIN = 0.6;

    const withTools = recent.filter((t) => seqOf(t).length > 0);
    if (withTools.length < 3) {
      return {
        reason: `带工具序列的轨迹只有 ${withTools.length} 条（至少 3；老轨迹没记 toolSequence）`,
        patterns: 0,
      };
    }

    // 贪心聚类：与簇的**代表序列**相似度 ≥ CLUSTER_MIN 就并入
    const clusters: Array<{ rep: string[]; members: typeof withTools }> = [];
    for (const trace of withTools) {
      const seq = seqOf(trace);
      const hit = clusters.find((cl) => seqSim(cl.rep, seq) >= CLUSTER_MIN);
      if (hit === undefined) {
        clusters.push({ rep: seq, members: [trace] });
      } else {
        hit.members.push(trace);
        // 代表序列取更长的那个（信息更全）
        if (seq.length > hit.rep.length) hit.rep = seq;
      }
    }
    const patterns = clusters
      .filter((cl) => cl.members.length >= 3)
      .map((cl) => ({
        id: 'cl-' + cl.rep.join('-').slice(0, 40),
        name: cl.rep.slice(0, 3).join('→') || '工具序列模式',
        occurrences: cl.members.length,
        evidence: cl.members.slice(0, 5).map((t) => ({ at: t.at, excerpt: String(t.task ?? '').slice(0, 80) })),
        firstAt: Math.min(...cl.members.map((t) => t.at)),
        lastAt: Math.max(...cl.members.map((t) => t.at)),
        suggestion: '这类任务共走了 ' + cl.rep.join(' → ') + '，可固化成技能',
        sharedKeywords: cl.rep.slice(0, 6),
        members: cl.members,
        rep: cl.rep,
      }));

    if (patterns.length === 0) {
      return {
        reason: `${withTools.length} 条带工具序列的轨迹里，没有簇达到 3 条（相似度阈值 ${CLUSTER_MIN}）`,
        patterns: 0,
      };
    }

    // 用 bandit 选臂：每只臂 = 一个重复模式，初始 α=β=1（无信息）
    const arms = patterns.map((p) => ({ id: p.id, alpha: 1, beta: 1, pulls: 0 }));
    const picked = selectArm(arms);
    const chosen = patterns.find((p) => p.id === picked.chosen) ?? patterns[0]!;

    this.#lastDistillAt = now;

    // 这一步用聚类成员本身——它们就是「同一类活」的证据，不用再按关键词猜
    const relatedTraces = (chosen as { members: typeof withTools }).members;
    const stepPool: string[] = [];
    for (const trace of relatedTraces) {
      for (const step of trace.steps ?? []) {
        const s = redactSensitive(step).trim();
        if (s.length > 0 && !stepPool.includes(s)) stepPool.push(s);
      }
      if (stepPool.length >= 12) break;
    }
    // 注：这里不再按「工具步数」拦截——聚类用的是工具序列，但技能是否可固化要看
    // 「语义步骤」够不够（见下面 semSteps 的检查）。工具序列去重后很短（如全是 run_code）
    // 不代表讲不出一个可复用的流程。stepPool 保留只用于日志统计。

    // 蒸馏语义化（S2a 配套，参考 Trace2Skill arXiv:2603.25158 的「多条轨迹归纳」）：
    // name / steps / doneWhen 从轨迹的 task 与 answer 提炼「做什么」，不再用工具名拼接。
    const trigger = chosen.sharedKeywords.filter((k) => k.trim().length > 0).join(' ').slice(0, 80);
    if (trigger.length === 0) {
      return { reason: '模式没有可用的触发词', patterns: patterns.length };
    }
    let name = deriveSkillName(relatedTraces, chosen).slice(0, 40);
    let semSteps = deriveSkillSteps(relatedTraces);
    let semDoneWhen = deriveDoneWhen(relatedTraces);

    // 模型版 Reflector（可选）：把多条轨迹归纳成更好的 name/steps/doneWhen。
    // 失败/超时一律回退规则版，绝不让模型问题堵住蒸馏。
    if (this.#deps.semanticize !== undefined) {
      try {
        const refined = await this.#deps.semanticize({
          tasks: relatedTraces.map((tr) => tr.task),
          answers: relatedTraces.map((tr) => String(tr.answer ?? '').slice(0, 800)),
          toolSequence: relatedTraces.flatMap((tr) => tr.toolSequence ?? []),
          fallback: { name, steps: semSteps, doneWhen: semDoneWhen },
        });
        if (refined !== null && refined !== undefined) {
          if (typeof refined.name === 'string' && refined.name.trim().length > 0) name = refined.name.trim().slice(0, 40);
          if (Array.isArray(refined.steps) && refined.steps.length >= 2) semSteps = refined.steps.map((s) => String(s)).slice(0, 12);
          if (typeof refined.doneWhen === 'string' && refined.doneWhen.trim().length > 0) semDoneWhen = refined.doneWhen.trim().slice(0, 160);
        }
      } catch {
        // 模型不可用/超时：保持规则版结果
      }
    }

    if (name.length === 0) {
      return { reason: '模式没有可用的名字', patterns: patterns.length };
    }
    if (semSteps.length < 2) {
      return { reason: '语义步骤不足（' + semSteps.length + ' 步），不固化', patterns: patterns.length };
    }

    // S2a 资产验证闸门（判据与依据见文件末尾 validateSkillCandidate 注释）。
    // 不过闸门就不入库；被拒原因写日志，供面板与后续蒸馏改进查看。
    const verdict = validateSkillCandidate({
      name,
      trigger,
      steps: stepPool,
      doneWhen: chosen.suggestion.slice(0, 120),
    });
    if (!verdict.ok) {
      this.#deps.log?.('skill-rejected', {
        name,
        reasons: verdict.reasons,
        defects: verdict.defects.map((d) => d.kind),
        occurrences: chosen.occurrences,
        steps: stepPool.length,
      });
      return { reason: `候选技能未过验证闸门：${verdict.reasons.join('；')}`, patterns: patterns.length };
    }

    let created: string | undefined;
    try {
      const sourceTraceIds = relatedTraces.slice(0, 5).map((t) => `trace:${t.at}:${t.turn}`);
      if (this.#deps.submitSkill !== undefined) {
        const outcome = await this.#deps.submitSkill({ name, trigger, steps: semSteps, doneWhen: semDoneWhen, sourceTraceIds });
        if (!outcome.accepted) {
          this.#deps.log?.('skill-candidate-not-accepted', {
            name,
            reasons: [outcome.reason ?? 'rsi_gate 未接受（拒绝/证据不足）'],
            occurrences: chosen.occurrences,
            steps: stepPool.length,
          });
          return { reason: `候选技能未通过 rsi_gate：${outcome.reason ?? '未接受（拒绝/证据不足）'}`, patterns: patterns.length };
        }
        created = name;
      } else {
        const skill = this.#deps.skills.add({
          name,
          trigger,
          steps: semSteps,
          doneWhen: semDoneWhen,
          ruleIds: [],
          // 这一步是「从成功轨迹蒸馏」的证据链：指回具体哪几条轨迹
          sourceTraceIds,
          origin: 'auto',
          evidenceRefs: sourceTraceIds,
        });
        created = skill?.name;
      }
    } catch {
      return { reason: '写技能抛错', patterns: patterns.length };
    }

    if (created === undefined) {
      return { reason: '技能库已满或同名技能已存在', patterns: patterns.length };
    }
    this.#deps.log?.('skill-distilled', {
      name: created,
      occurrences: chosen.occurrences,
      steps: stepPool.length,
      fromTraces: relatedTraces.length,
      pickedByBandit: picked.reason ?? '',
    });
    return { created, reason: `模式出现 ${chosen.occurrences} 次，从 ${relatedTraces.length} 条轨迹提了 ${stepPool.length} 步`, patterns: patterns.length };
  }
}

/**
 * S2a 资产验证闸门：技能入库前的结构筛（纯规则、可独立判定，不问模型）。
 *
 * 为什么不能问模型：Proof-Gated Skill Compilation（NeurIPS 2026）做了 560 次
 * 让前沿"教师"模型自查并宣称验证通过，独立执行只确认 52 次 —— **89% 的自报
 * 验证是假的**。所以判据必须是可独立判定的结构证据，不是模型的自我报告。
 *
 * 本函数是准入的**前置结构筛**，不替代 Certifying That an Agent Skill Helps
 * （arXiv:2611.40028）要求的"有/无技能配对 + 统计检验"；后者需要评分函数 s
 * 与任务集（见 docs/scoring.md）。对齐 Zep Agent Skills（arXiv:2611.01386）的
 * Curator 角色：只用可验证证据，不合格不进库。
 *
 * S2a-1b：拒绝理由不再是一句"不合格"，而是**归类的缺陷**。照 SwarmAgentic
 * （arXiv:2506.15672 §4.2 Flaw Identification）把失败结构化的做法——它把缺陷分
 * 成"缺失 / 冗余 / 模糊 / 上下文不完整 / 结果错位"几族，好处是拒绝原因可聚合、
 * 能直接告诉蒸馏侧该补什么。五类与判据的对应：
 *   ambiguous-name      名字模糊      → 名字是工具名拼接，或名字只是工具标识符
 *   missing-semantics   缺语义        → 全部步骤是裸工具名（模型不知道做什么）
 *   incomplete-context  上下文不完整  → 部分步骤是裸工具名（缺对象/参数）
 *   redundant           冗余          → 有完全重复的步骤
 *   misaligned-outcome  结果错位      → doneWhen 缺失，或写的是生成理由
 *
 * 注：SwarmAgentic 消融显示"失败驱动调整"边际最小（完整 8.8 → 去掉 8.4），
 * 所以这里只借它的**缺陷分类学**，不引入它的 PSO 迭代。
 */
export type SkillDefectKind =
  | 'ambiguous-name'
  | 'missing-semantics'
  | 'incomplete-context'
  | 'redundant'
  | 'misaligned-outcome';

export interface SkillDefect {
  kind: SkillDefectKind;
  /** 给面板/日志看的中文短标签。 */
  label: string;
  /** 具体哪里有问题。 */
  detail: string;
}

export interface SkillVerdict {
  ok: boolean;
  defects: SkillDefect[];
  /** defects 的扁平文字版，兼容旧的日志与 reason 拼接。 */
  reasons: string[];
}

export function validateSkillCandidate(c: {
  name: string;
  trigger: string;
  steps: readonly string[];
  doneWhen?: string;
}): SkillVerdict {
  const defects: SkillDefect[] = [];
  const add = (kind: SkillDefectKind, label: string, detail: string): void => {
    defects.push({ kind, label, detail });
  };

  const steps = c.steps.map((s) => s.trim()).filter((s) => s.length > 0);
  const isBareTool = (s: string): boolean => /^tool:[a-z0-9_]+$/i.test(s);
  /** 纯 ASCII 标识符：pwsh / job_output / dsh_browser_open。中文名不会命中。 */
  const isAsciiIdent = (s: string): boolean => /^[a-z][a-z0-9]*([_-][a-z0-9]+)*$/i.test(s.trim());
  /** 单个标识符要更严格：必须有下划线或 dsh/tool 前缀，免得把 "release" 这类英文单词当工具名。 */
  const isToolLike = (s: string): boolean =>
    isBareTool(s.trim()) ||
    /^dsh[_-][a-z0-9_]+$/i.test(s.trim()) ||
    /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/i.test(s.trim());

  // ── 1. 名字模糊
  const segs = c.name.split(/→|\u2192|->/).map((s) => s.trim()).filter((s) => s.length > 0);
  if (segs.length >= 2 && segs.every(isAsciiIdent)) {
    add('ambiguous-name', '名字模糊', '名字是工具名拼接，不说明这个技能做什么');
  } else if (segs.length === 1 && isToolLike(c.name)) {
    add('ambiguous-name', '名字模糊', '名字只是工具标识符，不说明职责');
  }

  // ── 2. 缺语义 / 上下文不完整（互斥：全部裸工具名 vs 部分）
  const bareCount = steps.filter(isBareTool).length;
  if (steps.length > 0 && bareCount === steps.length) {
    add('missing-semantics', '缺语义', '步骤全是裸工具名，没有「做什么」，模型无法照着执行');
  } else if (bareCount > 0) {
    add('incomplete-context', '上下文不完整', bareCount + '/' + steps.length + ' 步只有工具名，缺对象或参数');
  }

  // ── 3. 冗余：完全相同的步骤重复
  const dup = steps.length - new Set(steps).size;
  if (dup > 0) {
    add('redundant', '冗余', '有 ' + dup + ' 个完全重复的步骤');
  }

  // ── 4. 结果错位：doneWhen 不是可判定的完成标志
  const doneWhen = (c.doneWhen ?? '').trim();
  if (doneWhen.length === 0) {
    add('misaligned-outcome', '结果错位', 'doneWhen 缺失，没说「做到什么算完成」');
  } else if (/可固化成技能|共走了|这类任务共|可提炼为技能|可沉淀|可固化为/.test(doneWhen)) {
    add('misaligned-outcome', '结果错位', 'doneWhen 写的是生成理由，不是完成标志');
  }

  return { ok: defects.length === 0, defects, reasons: defects.map((d) => d.label + '：' + d.detail) };
}

// ───────────────────────── 蒸馏语义化（S2a 配套） ─────────────────────────
// 依据 Trace2Skill（ACL 2026，arXiv:2603.25158）：从多条轨迹「归纳」出可迁移的
// 声明式技能，而不是复述单条轨迹。以及 Zep Agent Skills（arXiv:2611.01386）：
// skill 的 frontmatter 必须有 name + description，且只用已验证轨迹当证据。
//
// 现实约束：本插件自动蒸馏是「纯规则、零模型」的后台动作（30 分钟冷却），
// 不能每簇都调 LLM。所以这里做「规则版归纳」：从轨迹的 task（用户要什么）和
// answer（模型做了什么）抽语义，替代原来的工具名拼接。质量不如 LLM Reflector，
// 但能从「垃圾」提升到「可读、可执行、能过闸门」。

const isBareToolStep = (s: string): boolean => /^tool:[a-z0-9_]+$/i.test(s.trim());

/** 一条轨迹的「做什么」步骤：优先用已存的语义 steps；老数据（存的是 tool:xxx）从 answer 现抽。 */
export function semanticStepsOf(trace: SuccessTrace): string[] {
  const own = (trace.steps ?? []).map((s) => s.trim()).filter((s) => s.length > 0 && !isBareToolStep(s));
  if (own.length >= 2) return own;
  try {
    return extractSteps(String(trace.answer ?? '').replace(/\r\n/g, '\n'));
  } catch {
    return own;
  }
}

/** 归纳多条轨迹的步骤：取在 ≥2 条轨迹出现的共识步骤（按首现顺序）；不足则取最长一条。 */
export function deriveSkillSteps(traces: readonly SuccessTrace[]): string[] {
  const lists = traces.map(semanticStepsOf).filter((x) => x.length > 0);
  if (lists.length === 0) return [];
  const freq = new Map<string, { n: number; first: number }>();
  let order = 0;
  for (const list of lists) {
    for (const s of list) {
      const key = s.toLowerCase();
      const cur = freq.get(key);
      if (cur === undefined) freq.set(key, { n: 1, first: order++ });
      else cur.n += 1;
    }
  }
  const minSupport = lists.length >= 2 ? 2 : 1;
  const consensus = [...freq.entries()]
    .filter(([, v]) => v.n >= minSupport)
    .sort((a, b) => a[1].first - b[1].first)
    .map(([k]) => k);
  if (consensus.length >= 2) return consensus.slice(0, 12);
  const longest = lists.reduce((a, b) => (b.length > a.length ? b : a), lists[0] as string[]);
  return longest.slice(0, 12);
}

/** 提炼技能名：从簇内 task 取一条最具体的「要做什么」，清掉指令词与补充说明。 */
export function deriveSkillName(
  traces: readonly SuccessTrace[],
  pattern: { name: string; sharedKeywords: string[] },
): string {
  const clean = (s: string): string =>
    s
      .replace(/^(?:(?:请|帮我|麻烦|继续|先|再|然后|接着)\s*)+/, '')
      .replace(/[，,。；;].*$/, '')
      .replace(/(记得|注意|别忘了).*$/g, '')
      .trim();
  const cands = traces
    .map((t) => clean(String(t.task ?? '')))
    .filter((s) => s.length >= 4 && !isBareToolStep(s));
  const best = cands.sort((a, b) => Math.min(b.length, 30) - Math.min(a.length, 30))[0];
  if (best !== undefined) return best;
  return String(pattern.name ?? '').trim();
}

/** 提炼完成标志：从 answer 里找「完成/通过/全绿」之类的结论句；退而用 approval，再退用首句。 */
export function deriveDoneWhen(traces: readonly SuccessTrace[]): string {
  const DONE_RE = /(完成|通过|全绿|成功|已交付|已落库|已入库|零误判|全过|已安装|已验证)/;
  const segsOf = (s: string): string[] =>
    String(s ?? '')
      .split(/[。\n]/)
      .map((x) => x.replace(/^[#*\-\s⏵>]+/, '').trim())
      .filter((x) => x.length >= 6 && x.length <= 120 && !isBareToolStep(x));
  for (const tr of traces) {
    const hit = segsOf(String(tr.answer ?? '')).find((s) => DONE_RE.test(s));
    if (hit !== undefined) return hit;
  }
  for (const tr of traces) {
    const s = String(tr.approval ?? '').trim();
    if (s.length >= 6 && DONE_RE.test(s)) return s.slice(0, 100);
  }
  const firstSeg = traces.map((tr) => segsOf(String(tr.answer ?? ''))[0]).find((x) => x !== undefined);
  return firstSeg === undefined ? '' : firstSeg;
}
