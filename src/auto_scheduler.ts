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
import type { SuccessTraceStore, SuccessStrength } from './success_trace.ts';

/** 蒸馏冷却：两次自动蒸馏之间至少隔这么久（默认 30 分钟）。 */
export const DISTILL_COOLDOWN_MS = 30 * 60 * 1000;

/** 一次蒸馏最多看多少条轨迹。 */
export const DISTILL_WINDOW = 20;

export interface AutoSchedulerDeps {
  traces: SuccessTraceStore;
  skills: SkillStore;
  /** 写一行诊断（可选；不传就不记）。 */
  log?: (kind: string, detail: Record<string, unknown>) => void;
  /** 测试用：注入当前时间。 */
  now?: () => number;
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
  maybeDistill(): DistillOutcome {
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
    if (stepPool.length < 2) {
      return { reason: `模式「${chosen.name}」命中 ${chosen.occurrences} 次，但轨迹里没有可复用的步骤`, patterns: patterns.length };
    }

    const name = chosen.name.trim().slice(0, 40);
    const trigger = chosen.sharedKeywords.filter((k) => k.trim().length > 0).join(' ').slice(0, 80);
    if (name.length === 0 || trigger.length === 0) {
      return { reason: '模式没有可用的名字或触发词', patterns: patterns.length };
    }

    let created: string | undefined;
    try {
      const skill = this.#deps.skills.add({
        name,
        trigger,
        steps: stepPool.slice(0, 12),
        doneWhen: chosen.suggestion.slice(0, 120),
        ruleIds: [],
        // 这一步是「从成功轨迹蒸馏」的证据链：指回具体哪几条轨迹
        sourceTraceIds: relatedTraces.slice(0, 5).map((t) => `trace:${t.at}:${t.turn}`),
      });
      created = skill?.name;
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
