/**
 * src/success_trace.ts — 成功轨迹（MAGE-02）
 *
 * ## 为什么要有这个
 *
 * 用户认可时，我们现在只做一件事：给准则打一个 `appliedGood` 的分。
 * **分打完了，什么都没留下。** 下次遇到同类任务，没法拿它当参照。
 *
 * 依据：
 *
 * - **AWM（Agent Workflow Memory）**：`AWM_online only induces workflows from
 *   *successful* trajectories, gated by an LM evaluator. Failed trajectories are
 *   discarded.`——**只从成功轨迹提炼**，这是「成功也要沉淀」最直接的项目证据。
 *
 * - **MAGE（arXiv:2605.10064）附录 F**：一条 success memory 存四个 payload——
 *   原问题（verbatim）、冻结 learner 的原始 CoT（有字符上限）、正确答案、
 *   以及多步任务的 `(skill_name, step_output)` 元组。
 *   原文：`The decomposition field is the channel that lets a future similar
 *   multi-step question retrieve not only "here is a question-answer pair" but
 *   "here is the full reasoning trace and the sub-step pattern that worked,"
 *   which is what distinguishes the success-memory channel from ordinary few-shot
 *   exemplars.`
 *
 * - **Subgoal-aware Memory Graph（arXiv:2610.31307）**：粒度依据——
 *   `Single-step actions are often too fine-grained to carry meaningful semantics,
 *   since the success of an individual action does not necessarily imply progress
 *   towards the overall goal. In contrast, whole trajectories are often too
 *   coarse-grained and difficult to reuse across different tasks.`
 *   它把子目标定义为 `consecutive actions sharing a single intent`。
 *   SPA-Bench 上成功率 **+11.11%**。
 *
 * - **Success Leaves Detours（arXiv:2609.22120）**：成功轨迹里也有
 *   `failures, loops, and detours`；要有 `entry conditions, ordered
 *   state–action–effect steps, and completion and failure predicates`。
 *   AUC **+30.0%**、Final-3 **+40.5%**。
 *
 * ## ⚠️ 我们只能做到一半，必须写清
 *
 * | 论文要的 | 我们有没有 | 原因 |
 * |---|---|---|
 * | 原任务（verbatim） | ✅ | 用户上一条消息 |
 * | 推理轨迹 / CoT | ❌ **拿不到** | 我们没有逐轮 CoT 存档 |
 * | 正确答案 | ✅ | 助手那次输出（截断） |
 * | `(skill_name, step_output)` 子步骤 | ⚠️ **只能规则抽取** | 见下 |
 * | 入口条件 / 完成谓词 | ⚠️ 部分（从准则的 boundaryEnvs 推） | |
 *
 * **子步骤是「弱版本」**：从助手最终输出里按规则抽「做了什么」
 * （列表项、文件路径、命令、顺序词）。这**不是**模型真实推理步骤，
 * 只是「可复用的动作线索」。用的时候别当成 CoT。
 *
 * 想要真子步骤，得在认可时调一次模型回看自己的输出提炼——
 * 那是 `successTraceLlm` 开关的事（默认关），不在本文件里。
 *
 * ## 三层知识的关系（FEED-04）
 *
 * 本模块是三层之一（轨迹层），转化规则集中在 `docs/knowledge-layers.md`，**改之前先看那份**。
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

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { resolveDataFile } from './util.ts';

/** 单条成功轨迹。 */
/**
 * 成功信号的强弱（FEED-01）。
 *
 * **weak 的用途有严格边界**：
 * - ✅ 可以喂「重复工作模式检测」（那只是找重复，不产生奖励）
 * - ❌ **不能**单独驱动技能生成（需要 strong，或 ≥2 条高度相似的 weak）
 * - ❌ **不能**影响准则评分（这条在 applyFeedback 里已经保证：implicitOk 只防退役）
 */
export type SuccessStrength = 'strong' | 'weak';

export interface SuccessTrace {
  /**
   * 这条轨迹有多可信（FEED-01）。
   *
   * - `strong`：用户**明确认可**（「对/没错/就是这样」）
   * - `weak`：用户**没纠正、继续说了别的**（implicitOk）
   *
   * ## 为什么要分级（不是洁癖）
   *
   * **MeRL（Google, ICML 2019）《Learning to Generalize from Sparse and
   * Underspecified Rewards》**：
   * 从**未指定（没有区分有意义的成功和偶然的成功）**的反馈里学习，
   * 代理**会收到虚假的正反馈，导致奖励黑客**。
   *
   * **Noisy-TV**（Zenodo 2026）：`unpredictable observations can keep receiving
   * high reward even when they teach no stable structure`——不可预测的观测也能持续拿高分。
   *
   * **Graft**（项目先例）：`a STRONG candidate always wins over a WEAK candidate`，
   * 而且 `a WEAK hit requires more vector similarity than a STRONG hit because it
   * gets less lexical/CE confirmation`——**弱信号需要更高门槛**。
   *
   * ## 我们自己的教训（最硬的一条）
   *
   * `classifyFeedback` 早期把「可以/好的/行/嗯」当确认，**把 appliedGood 洗白了**。
   * 所以「没被纠正」这种信号**只能当弱证据**，绝不能让它驱动准则评分。
   */
  strength: SuccessStrength;
  /** 本轮实际调用过的工具名（按顺序）。聚类依据；老数据没有此字段。 */
  toolSequence?: string[];
  id: string;
  at: number;
  sessionId: string;
  turn: number;
  /** 任务：用户上一条消息（截断）。 */
  task: string;
  /** 助手那次被认可的输出（截断）。**不是完整 CoT。** */
  answer: string;
  /** 用户的认可原话。 */
  approval: string;
  /** 当时生效的准则 id。 */
  ruleIds: string[];
  /**
   * 弱子步骤：从 {@link answer} 里按规则抽出的「做了什么」。
   *
   * **别当推理步骤用。** 这是动作线索（改了哪个文件、跑了什么命令、分了几个点），
   * 按 Subgoal-aware（2610.31307）的粒度要求，它连「连续动作共享一个意图」都算不上。
   */
  steps: string[];
}

interface TracesFile {
  version: 1;
  traces: SuccessTrace[];
}

/** 单条轨迹最多留多少字符（task / answer 各自）。 */
export const TRACE_TEXT_CAP = 600;
/** 每条轨迹最多抽几个步骤。 */
export const MAX_STEPS = 6;
/** 单步最长字符。 */
export const STEP_CHARS = 80;
/** 文件里最多留多少条（FIFO，多了丢最旧）。 */
export const MAX_TRACES = 50;

/** 顺序词：出现它就说明这句话在描述步骤。 */
const ORDER_WORDS = /(?:^|[，。；\s])(?:先|再|然后|接著|接着|最后|第一步|第二步|第三步)/;

/**
 * 从一段输出里抽「做了什么」。
 *
 * 抽三类线索（按可信度降序）：
 * 1. **命令**：`npm run build`、`git commit` 这类——最能说明做了什么
 * 2. **文件路径**：`src/playbook.ts`、`D:\...`——说明动了哪里
 * 3. **列表项**：`- xxx` / `1. xxx`——说明分了几个点
 *
 * 去重、截断、保持出现顺序。**这不是推理轨迹**，是动作线索。
 */
export function extractSteps(text: string): string[] {
  const clean = (text ?? '').replace(/\r\n/g, '\n');
  if (clean.trim().length === 0) return [];

  const found: Array<{ at: number; text: string }> = [];
  const push = (at: number, raw: string): void => {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (t.length < 4) return;
    // 去掉太泛的词，它们不构成「做了什么」
    if (/^(好的|可以|是的|没问题|完成)$/.test(t)) return;
    found.push({ at, text: t.length > STEP_CHARS ? `${t.slice(0, STEP_CHARS - 1)}…` : t });
  };

  // 1) 命令：行内反引号包住的、或以 $ / > 开头的
  const cmdRe = /(?:^|\n)\s*(?:\$|>)?\s*`([^`\n]{4,80})`/g;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(clean)) !== null) {
    const body = m[1] ?? '';
    // 只收看起来像命令的（含空格 + 常见命令词）
    if (/(?:npm|pnpm|node|npx|git|pwsh|powershell|dotnet)\s/i.test(body)) push(m.index, body);
  }
  // 也收裸写的常见命令（没有反引号）
  const bareCmdRe = /(?:^|\n)\s*((?:npm|pnpm|node|npx|git)\s+(?:run\s+)?[a-z][\w:-]*(?:\s+--?[\w-]+)*)/gi;
  while ((m = bareCmdRe.exec(clean)) !== null) push(m.index, m[1] ?? '');

  // 2) 文件路径：src/xxx.ts、D:\xxx、xxx.json
  // ⚠️ 必须支持中文目录名——实测 `<workspace>\<中文目录>\...` 在「2026」处被截断，
  //    因为 \w 不含中文。这是照片文档那种中文路径的常态。
  const pathRe =
    /((?:[A-Za-z]:\\|\/)[\w\u4e00-\u9fa5.\\/-]{3,}|(?:src|docs|lib|test)\/[\w\u4e00-\u9fa5./-]+\.(?:ts|md|js|json))/g;
  while ((m = pathRe.exec(clean)) !== null) push(m.index, m[1] ?? '');

  // 3) 列表项（- xxx / 1. xxx）
  const itemRe = /(?:^|\n)\s*(?:[-*]|\d+[.)])\s+([^\n]{6,120})/g;
  while ((m = itemRe.exec(clean)) !== null) push(m.index, m[1] ?? '');

  // 4) 顺序句（含「先…再…」的整句）
  if (ORDER_WORDS.test(clean)) {
    for (const sentence of clean.split(/[。\n]/)) {
      if (sentence.length >= 8 && ORDER_WORDS.test(sentence)) push(clean.indexOf(sentence), sentence);
    }
  }

  // 去重：先按文本去重，再去掉「被别的条目包含」的短条目。
  //
  // 为什么加第二层：实测同一条信息会从两条规则各抽一次——
  // `在 src/playbook.ts 加了 recencyBonus 方法`（列表项）和 `src/playbook.ts`（路径规则）
  // 会同时出现，后者完全是冗余。
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const item of found.sort((a, b) => a.at - b.at)) {
    const key = item.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item.text);
  }
  const out: string[] = [];
  for (const text of deduped) {
    const lower = text.toLowerCase();
    const covered = deduped.some((other) => other !== text && other.toLowerCase().includes(lower));
    if (covered) continue;
    out.push(text);
    if (out.length >= MAX_STEPS) break;
  }
  return out;
}

/**
 * 成功轨迹库。纯 JSON 单文件，零外部依赖。
 *
 * 为什么单独一个文件、不并进记忆库：它是**参照样本**，不是事实。
 * 混进记忆检索会污染（一条「这次配对对了」被当成事实召回没意义）。
 */
export class SuccessTraceStore {
  #filePath: string;
  #data: TracesFile = { version: 1, traces: [] };
  #loaded = false;
  readonly #now: () => number;

  constructor(options: { filePath?: string; now?: () => number } = {}) {
    this.#filePath = options.filePath ?? resolveDataFile('cognition-success-traces.json');
    this.#now = options.now ?? (() => Date.now());
  }

  get filePath(): string {
    return this.#filePath;
  }

  loadSync(): void {
    if (this.#loaded) return;
    this.#loaded = true;
    try {
      if (!existsSync(this.#filePath)) return;
      const parsed = JSON.parse(readFileSync(this.#filePath, 'utf8').replace(/^\uFEFF/, '')) as Partial<TracesFile>;
      if (Array.isArray(parsed.traces)) {
        this.#data.traces = parsed.traces.filter(
          (t): t is SuccessTrace =>
            t !== null &&
            typeof t === 'object' &&
            typeof t.task === 'string' &&
            typeof t.at === 'number',
        );
        // 老数据（0.15.0 之前）没有 strength 字段——那时只有 confirmation 才记轨迹，
        // 所以补成 strong 是准确的，不是猜的。
        this.#data.traces = this.#data.traces.map((t) =>
          t.strength === undefined ? { ...t, strength: 'strong' as const } : t,
        );
      }
    } catch {
      // 坏文件不阻塞：按空库继续，下次写入会覆盖
      this.#data = { version: 1, traces: [] };
    }
  }

  /**
   * 记一条成功轨迹。
   *
   * @returns 新轨迹；给了空任务或空认可时返回 undefined（不静默造垃圾记录）
   */
  record(input: {
    sessionId: string;
    turn: number;
    task: string;
    answer: string;
    approval: string;
    ruleIds: readonly string[];
    /** 这条轨迹有多可信。不传按 strong 处理（老调用方语义不变）。 */
    strength?: SuccessStrength;
    /**
     * 本轮实际调用过的工具名，按顺序。
     *
     * **为什么需要它**（2026-12-06 实测）：原来 steps 只从 answer 文本里正则抽，
     * 抽出的是 /result、/prefer/forbid 这种误匹配 —— 拿去固化技能就是废技能。
     * 工具序列是「这类活怎么做的」最硬的证据，而且不依赖文本写法。
     */
    toolSequence?: readonly string[];
  }): SuccessTrace | undefined {
    this.loadSync();
    const task = (input.task ?? '').replace(/\s+/g, ' ').trim();
    const approval = (input.approval ?? '').replace(/\s+/g, ' ').trim();
    if (task.length === 0 || approval.length === 0) return undefined;

    const trace: SuccessTrace = {
      id: `suc-${this.#now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      at: this.#now(),
      sessionId: input.sessionId,
      turn: input.turn,
      task: task.length > TRACE_TEXT_CAP ? `${task.slice(0, TRACE_TEXT_CAP - 1)}…` : task,
      answer:
        input.answer.length > TRACE_TEXT_CAP
          ? `${input.answer.slice(0, TRACE_TEXT_CAP - 1)}…`
          : input.answer,
      approval: approval.length > 200 ? `${approval.slice(0, 199)}…` : approval,
      ruleIds: [...new Set(input.ruleIds)],
      // 缺省 strong：老调用方（只有 confirmation 那一条路径）语义不变
      strength: input.strength ?? 'strong',
      ...(input.toolSequence !== undefined && input.toolSequence.length > 0
        ? { toolSequence: [...new Set(input.toolSequence.map((t) => String(t).trim()).filter((t) => t.length > 0))] }
        : {}),
      steps:
      input.toolSequence !== undefined && input.toolSequence.length > 0
        ? [...new Set(input.toolSequence.map((t) => 'tool:' + String(t).trim()).filter((t) => t.length > 5))].slice(0, MAX_STEPS)
        : extractSteps(input.answer),
    };

    this.#data.traces.push(trace);
    // FIFO 上限
    if (this.#data.traces.length > MAX_TRACES) {
      this.#data.traces = this.#data.traces.slice(-MAX_TRACES);
    }
    this.#persist();
    return trace;
  }

  /** 最近的几条（新的在前）。 */
  recent(limit = 10): SuccessTrace[] {
    this.loadSync();
    const n = Math.max(1, Math.min(MAX_TRACES, limit));
    return this.#data.traces.slice(-n).reverse();
  }

  /** 总条数。 */
  count(): number {
    this.loadSync();
    return this.#data.traces.length;
  }

  /** 清空（测试/维护用）。 */
  clear(): void {
    this.#data = { version: 1, traces: [] };
    this.#loaded = true;
    try {
      rmSync(this.#filePath, { force: true });
    } catch {
      /* 删不掉也不阻塞 */
    }
  }

  #persist(): void {
    try {
      mkdirSync(dirname(this.#filePath), { recursive: true });
      const tmp = `${this.#filePath}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(this.#data, null, 2)}\n`, 'utf8');
      renameSync(tmp, this.#filePath);
    } catch {
      /* 写失败不炸主流程：轨迹是增益，不是功能必需 */
    }
  }
}
