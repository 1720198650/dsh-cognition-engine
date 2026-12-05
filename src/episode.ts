/**
 * src/episode.ts — 跨会话经验台账：Episode 数据模型（E1 第一步）
 *
 * 对应计划：`docs/upgrade-plan-experience-v3.md` §4。
 *
 * ## 一句话
 *
 * 一次任务结束后，把「要解决什么 / 试了什么 / 结果如何 / **凭什么说成了** / 适用范围」
 * 落成一条 Episode；以后别的会话开工前按 scope 召回。**不是聊天，是蒸馏。**
 *
 * ## 为什么这么设计（每条都有出处）
 *
 * 1. **经验单元 = problem + attempts + outcome**（不是孤立事实）
 *    ExpeL（AAAI 2024, arXiv:2308.10144）：
 *    `extracts insights from success and failure trajectories`，靠 ADD/EDIT/UPVOTE/DOWNVOTE
 *    + importance 计数管理经验。
 *
 * 2. **必须有生命周期 acquire → reuse → refine → prune**（拒绝 append-only）
 *    ReMe（arXiv:2512.10696）：
 *    `If you treat procedural memory as a static archive, it will accumulate
 *     stale/misleading experiences and stop helping.`
 *
 * 3. **结果信号可信度是一等字段，且只有环境验证过的才敢自动注入**
 *    MemoryGraft（arXiv:2512.16962）：被投毒的**程序性记忆**会当作「过去成功经验」被复用，
 *    这是持久化攻击。它的防御叫 Cryptographic Provenance Attestation——
 *    `a valid task is successfully executed and validated by the environment`，
 *    然后带签名入库。我们做不到签名，就退一步：**只认环境能复核的信号**
 *    （文件/提交/测试/命令输出/用户明确确认）。
 *
 * 4. **校验要便宜，别上重 judge**
 *    "How Do Agent Harnesses Create Value?"（arXiv:2609.20474）实测：
 *    一个只读终端校验器拦掉 61% 的无效 episode，只误伤 17% 的正确 episode，
 *    **每 episode 成本 < 1 美分**。所以校验走「读文件/看退出码」这类便宜信号。
 *
 * 5. **不要逐步验证**
 *    "Do We Need to Verify Step by Step?"（Jia/Xie/Rakhlin, ICML 2025）：
 *    outcome supervision 在统计上并不比 process supervision 更难。
 *    所以只验结果，不验每一步——省事，也不假精确。
 *
 * 零依赖：只用 TypeScript 标准库。
 */

/** 一次任务的结果。比 v2.2 的流程状态（merged/verified…）更贴近「成没成」。 */
export type EpisodeOutcome = 'success' | 'partial' | 'fail' | 'blocked' | 'open';

/**
 * 可信度分级（复用 memory 的置信口径）。
 *
 * - `verified`：有环境可复核的信号（测试通过 / 文件产出 / 用户明确确认且带出处）
 * - `reported`：只有会话自述「我成了」，没有可复核证据
 * - `inferred`：从上下文推断
 */
export type Credibility = 'verified' | 'reported' | 'inferred';

/** 结果信号类型。`none` = 没有任何结果证据。 */
export type ResultSignalKind =
  | 'file'
  | 'commit'
  | 'command'
  | 'test-pass'
  | 'user-confirm'
  | 'none';

/**
 * 结果信号（v3 的核心，v2.2 没有）。
 *
 * `verified` 的判定见 {@link deriveCredibility}——**只有环境能复核的才算**。
 * `validatedBy` 记是谁/什么验的（对齐 MemoryGraft 的「environment validated」）。
 */
export interface ResultSignal {
  kind: ResultSignalKind;
  /** 证据标识：文件路径 / commit sha / 命令 / 测试名。`none` 时空串。 */
  ref: string;
  /** 这条信号能不能被独立复核（读文件、重跑命令、看退出码）。 */
  verified: boolean;
  /** 谁验的：`test-runner` / `filesystem` / `user` / 空。 */
  validatedBy?: string;
}

/** 一次尝试。 */
export interface EpisodeAttempt {
  at: number;
  /** 做了什么（≤150 字）。 */
  action: string;
  result: 'progress' | 'fail' | 'blocked';
  note?: string;
}

/** 复用战绩（对齐 ExpeL 的 importance / ReMe 的 utility）。 */
export interface EpisodeReuse {
  count: number;
  good: number;
  bad: number;
  lastReusedAt: number | null;
}

/** 生命周期（ReMe：非 append-only）。`pruned` 保留可查，不删。 */
export type EpisodeLifecycle = 'candidate' | 'active' | 'stale' | 'pruned';

/** 适用范围（决定召回时能不能跨域用）。 */
export interface EpisodeScope {
  topicIds: string[];
  scene?: string[];
  module?: string;
}

/** 一条经验。 */
export interface Episode {
  id: string;
  scope: EpisodeScope;
  source: {
    sessionId?: string;
    turnFrom?: number;
    turnTo?: number;
    harness: 'dsh' | 'manual';
  };
  problem: string;
  attempts: EpisodeAttempt[];
  outcome: EpisodeOutcome;
  failureType?: string;
  resultSignal: ResultSignal;
  evidence: { factIds?: string[]; ruleIds?: string[]; traceIds?: string[] };
  lifecycle: EpisodeLifecycle;
  reuse: EpisodeReuse;
  credibility: Credibility;
  createdAt: number;
  updatedAt: number;
}

/** 经验池上限（Trajectories→Workflows, REALM 2026：经验要「有界」，不能无限长）。 */
export const EPISODE_MAX_ACTIVE = 300;
/** stale 超过这么久没再被复用 → 可剪枝。**E3：30 天是我定的，论文没给。** */
export const EPISODE_STALE_MS = 30 * 24 * 60 * 60 * 1000;
/** problem 长度上限。 */
export const PROBLEM_MAX_CHARS = 300;

/**
 * 从结果信号推可信度。
 *
 * **这是防 MemoryGraft 的第一道闸**：
 * - 有 `verified` 的**环境信号**（file/commit/command/test-pass）→ verified
 * - `user-confirm` 且 verified → verified（用户亲眼确认也算环境验证）
 * - `user-confirm` 但未 verified → reported（用户说了，但我们没复核）
 * - `none` 或 verified=false → reported / inferred
 *
 * ⚠️ **`verified=false` 的信号一律降级**——哪怕 kind 是 test-pass。
 * 因为「自称测试通过」和「我们真看过测试退出码」是两件事。
 */
export function deriveCredibility(signal: ResultSignal): Credibility {
  if (signal.kind === 'none' || signal.ref.trim().length === 0) return 'inferred';
  if (signal.verified !== true) return 'reported';
  return 'verified';
}

/** 能不能每轮自动注入。**只有 verified 敢自动注入**，其余只作「仅参考」。 */
export function mayAutoInject(episode: Episode): boolean {
  return episode.credibility === 'verified' && episode.lifecycle === 'active';
}

/** 该经验当前的有效权重：证据 × 胜率 × 新鲜度（对齐 v2.2 §5.3 的口径）。 */
export function episodeWeight(episode: Episode, now: number): number {
  const base = episode.credibility === 'verified' ? 1 : episode.credibility === 'reported' ? 0.6 : 0.3;
  const r = episode.reuse;
  // Beta(1,1) 先验：没被用过时胜率按 0.5 算，不夸也不贬
  const winRate = (r.good + 1) / (r.good + r.bad + 2);
  const ageDays = Math.max(0, (now - episode.updatedAt) / (24 * 60 * 60 * 1000));
  const freshness = 1 / (1 + ageDays / 30);
  return base * winRate * freshness;
}

/** 该剪枝吗（ReMe 的 refine：过期的要降级/清掉）。 */
export function shouldPrune(episode: Episode, now: number, staleMs: number = EPISODE_STALE_MS): boolean {
  if (episode.lifecycle === 'pruned') return false;
  if (episode.lifecycle === 'candidate') return false;
  const idle = now - (episode.reuse.lastReusedAt ?? episode.updatedAt);
  if (idle < staleMs) return false;
  // 只有「没被证明有用」的才剪：被复用过且 good 占优的不剪
  return episode.reuse.good <= episode.reuse.bad;
}

/** 记一次复用结果，返回新对象（不改入参）。 */
export function recordReuse(episode: Episode, good: boolean, now: number): Episode {
  return {
    ...episode,
    reuse: {
      count: episode.reuse.count + 1,
      good: episode.reuse.good + (good ? 1 : 0),
      bad: episode.reuse.bad + (good ? 0 : 1),
      lastReusedAt: now,
    },
    updatedAt: now,
  };
}

/** 生命周期迁移（候选→生效→过期→剪枝）。返回新对象。 */
export function advanceLifecycle(episode: Episode, now: number): Episode {
  if (episode.lifecycle === 'candidate' && episode.credibility === 'verified') {
    return { ...episode, lifecycle: 'active', updatedAt: now };
  }
  if (episode.lifecycle === 'active' && shouldPrune(episode, now)) {
    return { ...episode, lifecycle: 'pruned', updatedAt: now };
  }
  const idle = now - (episode.reuse.lastReusedAt ?? episode.updatedAt);
  if (episode.lifecycle === 'active' && idle >= EPISODE_STALE_MS) {
    return { ...episode, lifecycle: 'stale', updatedAt: now };
  }
  return episode;
}

/** 召回用的一行摘要（≤120 字，带 id 和可信度标记）。 */
export function summarizeForRecall(episode: Episode, maxChars = 120): string {
  const mark =
    episode.credibility === 'verified' ? '' : episode.credibility === 'reported' ? '[仅参考]' : '[推断]';
  const verdict = episode.outcome === 'fail' ? '别这样：' : '';
  const head = `${mark}${verdict}${episode.problem}`;
  const text = `${head}（${episode.id}）`;
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

/**
 * 唯一 id：ep-<ts36>-<seq><rand>。
 *
 * **2026-12-05 修**：原来用 `problem.length` 当随机数，结果同毫秒、同长度问题的两条
 * Episode 会撞同一个 id，后一条把前一条覆盖掉（测试抓到的真 bug）。
 * 现在用「进程内自增序列 + 随机数」保证唯一：seq 保证同进程内不撞，rand 降低跨进程撞。
 */
let episodeSeq = 0;
export function newEpisodeId(now: number): string {
  episodeSeq = (episodeSeq + 1) % 46656;
  const rnd = Math.floor(Math.random() * 46656);
  return `ep-${now.toString(36)}-${episodeSeq.toString(36).padStart(3, '0')}${rnd.toString(36).padStart(3, '0')}`;
}

/** 构造一条 Episode（补默认值、裁剪长度）。 */
export function createEpisode(input: {
  id?: string;
  scope: EpisodeScope;
  source: Episode['source'];
  problem: string;
  attempts?: EpisodeAttempt[];
  outcome: EpisodeOutcome;
  failureType?: string;
  resultSignal: ResultSignal;
  evidence?: Episode['evidence'];
  createdAt: number;
}): Episode {
  const credibility = deriveCredibility(input.resultSignal);
  const problem = input.problem.trim().slice(0, PROBLEM_MAX_CHARS);
  return {
    id: input.id ?? newEpisodeId(input.createdAt),
    scope: {
      topicIds: [...(input.scope.topicIds ?? [])],
      ...(input.scope.scene === undefined ? {} : { scene: [...input.scope.scene] }),
      ...(input.scope.module === undefined ? {} : { module: input.scope.module }),
    },
    source: { ...input.source },
    problem,
    attempts: [...(input.attempts ?? [])],
    outcome: input.outcome,
    ...(input.failureType === undefined ? {} : { failureType: input.failureType }),
    resultSignal: { ...input.resultSignal },
    evidence: { ...(input.evidence ?? {}) },
    // 有环境验证信号的直接进 active 候选；否则先 candidate 等人工/后续验证
    lifecycle: credibility === 'verified' ? 'active' : 'candidate',
    reuse: { count: 0, good: 0, bad: 0, lastReusedAt: null },
    credibility,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

/** 经验池是否超上限，超了返回该淘汰的 id（lowest weight 优先，pruned 的不算在内）。 */

/**
 * 反馈 → Episode（E1-3b 采集助手，2026-12-05）。
 *
 * **只在「用户显式确认 / 显式纠正」时调用**，不在 implicitOk（没纠正）时用。
 *
 * 依据：
 * - CueBank / Project Thalamus（Zenodo 22054927）：`Only entries that have been explicitly
 *   reviewed and promoted by a human can be recalled. The language model itself has no direct
 *   write access to verified memory.` → 人的显式确认才是可召回的门槛。
 * - gbrain《Memory trust》：信任分层 `user_confirmed > operator_curated > tool_observed >
 *   agent_written > unknown` → 用户确认在最上，agent 自述在最下。
 * - pi-persistent-intelligence《Maintenance and Reinforcement》：`explicit_reinforcement`
 *   （用户直接确认）= +1.0；而 `implicit_success` **必须**来自「已记录的 successful test/
 *   typecheck/lint/build outcome」——「没纠正」不算。
 * - Nemori（arXiv:2508.03341）：`extract facts every turn produces noisy, redundant stores`
 *   → 弱信号不落，靠显式信号触发。
 */
export function episodeFromFeedback(input: {
  kind: 'confirmation' | 'correction';
  task: string;
  message: string;
  sessionId?: string;
  turn: number;
  ruleIds?: readonly string[];
  now: number;
  /** 若有环境验证的工具信号（测试/文件/命令），优先用它当 resultSignal。 */
  envSignal?: ResultSignal;
}): Episode {
  const task = input.task.trim();
  return createEpisode({
    scope: { topicIds: [] },
    source: {
      harness: 'dsh',
      ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
      ...(input.turn > 0 ? { turnTo: input.turn } : {}),
    },
    problem: task.length > 0 ? task : '（未记录任务）',
    outcome: input.kind === 'confirmation' ? 'success' : 'fail',
    resultSignal:
      input.envSignal !== undefined && input.envSignal.verified
        ? input.envSignal
        : { kind: 'user-confirm', ref: `turn:${input.turn}`, verified: true, validatedBy: 'user' },
    evidence: input.ruleIds === undefined ? {} : { ruleIds: [...input.ruleIds] },
    attempts: [
      {
        at: input.now,
        action: input.kind === 'confirmation' ? '用户确认' : `被用户纠正：${input.message.slice(0, 80)}`,
        result: input.kind === 'confirmation' ? 'progress' : 'fail',
      },
    ],
    createdAt: input.now,
  });
}

export function pickEvictions(
  episodes: readonly Episode[],
  now: number,
  cap: number = EPISODE_MAX_ACTIVE,
): string[] {
  const alive = episodes.filter((e) => e.lifecycle === 'active' || e.lifecycle === 'candidate');
  if (alive.length <= cap) return [];
  return alive
    .slice()
    .sort((a, b) => episodeWeight(a, now) - episodeWeight(b, now))
    .slice(0, alive.length - cap)
    .map((e) => e.id);
}
