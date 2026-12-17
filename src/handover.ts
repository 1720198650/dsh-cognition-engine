/**
 * src/handover.ts — 自动化交接卡（POT-01）。
 *
 * 依据：lauren（@poteto）《Automate Anything with Grok Bot》（X 2026-11-18，
 * 2123159537016533493）。文章是一篇方法随笔，**没有实验数据**；这里只借它的流程结构：
 *
 *   1. 目标（最终要什么、为什么）≠ 流程（现在怎么一步步做）；
 *   2. 交代六件事：步骤 / 留意点 / 工具 / 怎么验完成 / 信息来源 / 反馈来源；
 *   3. 教「没写出来的判断」：信息冲突时信谁、什么才算完成、待定的事要跟住别重复建；
 *      再给真实例子（包括出过错或临时变通过的）；
 *   4. 顺序：先一次问一个缺的字段，字段齐了先出「复述卡」等人确认，**确认前不执行**；
 *      自动触发（routine）放最后。
 *
 * 这里全是纯函数，不调模型、不落盘、不碰宿主；状态由调用方（cognition_clarify 的入参 brief）
 * 带进来。检测只做表面信号，宁可多给一次访谈，不会阻断任何操作。
 */

export type HandoverFieldKey =
  | 'goal'
  | 'process'
  | 'watchouts'
  | 'verification'
  | 'infoSources'
  | 'feedbackSources'
  | 'tools'
  | 'conflicts'
  | 'pending'
  | 'examples';

export interface HandoverFieldDef {
  key: HandoverFieldKey;
  /** 给模型看的中文字段名（复述卡里也用这个）。 */
  label: string;
  /** 一次只问这一个问题；自带一个「为什么问」的说明由 hint 承担。 */
  question: string;
  /** 这个字段为什么不能省。 */
  hint: string;
}

/**
 * 字段顺序 = 访谈顺序（poteto 文章里的顺序）：
 * 目标 → 流程 → 留意点 → 验收 → 信息来源 → 反馈来源 → 工具 → 冲突信谁 → 待定状态 → 失败例子。
 */
export const HANDOVER_FIELDS: readonly HandoverFieldDef[] = [
  {
    key: 'goal',
    label: '目标',
    question: '这件事最后要拿到什么结果、为什么做它（增收/降本/别的）？先别讲现在怎么做。',
    hint: '目标不是填表、发邮件这种步骤；目标说不清，流程再顺也是白忙。',
  },
  {
    key: 'process',
    label: '流程',
    question: '你现在通常分哪几步做？',
    hint: '步骤要能照着做；确认前不要执行。',
  },
  {
    key: 'watchouts',
    label: '留意点',
    question: '做的时候你会特别留意什么、警惕什么？',
    hint: '你下意识在看的东西，机器人现在看不到。',
  },
  {
    key: 'verification',
    label: '怎么验完成',
    question: '怎么检查活儿干对了？给一条能验收的标准。',
    hint: '发出去不等于做完；要能核对结果本身。',
  },
  {
    key: 'infoSources',
    label: '信息来源',
    question: '做这件事要用的信息从哪来（邮件/群/系统/某份文件）？',
    hint: '不知道去哪取数，流程走不动。',
  },
  {
    key: 'feedbackSources',
    label: '反馈来源',
    question: '做完之后，反馈从哪来（客户评价/同事/数据）？',
    hint: '没有反馈来源就只能等人来纠正，不会自己变好。',
  },
  {
    key: 'tools',
    label: '工具',
    question: '会用哪些 app 或工具？',
    hint: '要接哪些工具、权限，后面再说；先把要用的列出来。',
  },
  {
    key: 'conflicts',
    label: '冲突信谁',
    question: '两边信息对不上时以谁为准，你当时会信哪个？',
    hint: '例如邮件和系统里的时间不一致，先定一个权威源。',
  },
  {
    key: 'pending',
    label: '待定怎么跟',
    question: '有哪些事要等别人回话、回头接着办、又不至于重复建一条？',
    hint: '等待中的状态要能接上，别重复建约、重复发。',
  },
  {
    key: 'examples',
    label: '真实例子',
    question: '说一两个真实例子，包括出过错或你临时变通过的？',
    hint: '例子最能把隐性规则问出来；说完请它先复述打算怎么处理。',
  },
];

/** 交接卡内容：字段 → 答案（字符串或多行数组都接受）。缺的字段就是还没问。 */
export type HandoverBrief = Partial<Record<HandoverFieldKey, string | string[]>>;

export interface HandoverPlan {
  /** ask = 还有字段没交代，问下一个；restate = 齐了，出复述卡等确认。 */
  stage: 'ask' | 'restate';
  /** 当前该问的字段（stage=restate 时为空串）。 */
  field: HandoverFieldKey | '';
  /** 一次只问这一个问题（stage=restate 时为空串）。 */
  question: string;
  /** 还缺哪些字段（按 HANDOVER_FIELDS 顺序）。 */
  missingFields: HandoverFieldKey[];
}

export interface HandoverReport extends HandoverPlan {
  /** 复述卡正文；只有 stage=restate 时给出。 */
  card: string;
  /** 硬规矩：确认前不执行、不建技能/routine。 */
  rule: string;
}

const KEYS: readonly HandoverFieldKey[] = HANDOVER_FIELDS.map((f) => f.key);

const KEY_SET: ReadonlySet<string> = new Set<string>(KEYS);

/**
 * 这句话看起来是在要求「以后都这样做 / 自动化 / 定时 / 长期交给你」吗？
 *
 * 只做表面信号判断：宁可多触发一次访谈（模型可以不调这个工具、或用户直接答完），
 * 不会因为误报而阻断任何操作。
 */
const HANDOVER_PATTERNS: readonly RegExp[] = [
  /自动化|流程化|做成\s*(?:一个)?\s*(?:流程|技能|routine|定时)/i,
  /(?:以后|今后|往后)[^，。；！？\n]{0,10}(?:每次|都|一律|全都|全部)/,
  /每次(?:遇到|收到|看到|到|都)/,
  /(?:每天|每周|每月|每晚|每天早上|隔天|每隔[^，。；！？\n]{0,4}(?:天|小时|周))/,
  /(?:交给你|由你)(?:负责|来做|处理|办|盯)/,
  /(?:帮我|替我)(?:盯着|跟进|留意|盯住)/,
];

export function looksLikeHandoverRequest(text: string): boolean {
  const t = (text ?? '').trim();
  if (t.length === 0) return false;
  return HANDOVER_PATTERNS.some((re) => re.test(t));
}

/** 只认我们定义的字段；空串、全空白的答案不算已交代。 */
export function normalizeBrief(raw: unknown): HandoverBrief {
  const out: HandoverBrief = {};
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!KEY_SET.has(key)) continue;
    const k = key as HandoverFieldKey;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) out[k] = trimmed;
    } else if (Array.isArray(value)) {
      const items = value.filter((v): v is string => typeof v === 'string').map((v) => v.trim()).filter((v) => v.length > 0);
      if (items.length > 0) out[k] = items;
    }
  }
  return out;
}

function valueOf(brief: HandoverBrief, key: HandoverFieldKey): string {
  const v = brief[key];
  if (v === undefined) return '';
  return Array.isArray(v) ? v.join('；') : v;
}

/** 还缺哪些字段（没有答案、或答案只有空白）。 */
export function missingHandoverFields(brief: HandoverBrief): HandoverFieldKey[] {
  return KEYS.filter((key) => valueOf(brief, key).trim().length === 0);
}

/**
 * 下一步该干什么：
 * - 有缺的字段 → stage=ask，只问第一个缺的（一次一个）；
 * - 都齐了 → stage=restate，给复述卡等确认；**不是「可以执行了」**。
 */
export function planHandover(brief: HandoverBrief): HandoverPlan {
  const missing = missingHandoverFields(brief);
  if (missing.length === 0) {
    return { stage: 'restate', field: '', question: '', missingFields: [] };
  }
  const first = HANDOVER_FIELDS.find((f) => f.key === missing[0])!;
  return { stage: 'ask', field: first.key, question: first.question, missingFields: missing };
}

/** 复述卡：字段齐了之后给模型/人核对用；缺的字段标「（待确认）」。 */
export function renderHandoverCard(brief: HandoverBrief): string {
  const lines: string[] = ['自动化交接卡（先复述、等确认；确认前不执行、不建技能/routine）'];
  for (const def of HANDOVER_FIELDS) {
    const value = valueOf(brief, def.key).trim();
    lines.push(`【${def.label}】${value.length > 0 ? value : '（待确认）'}`);
  }
  return lines.join('\n');
}

export const HANDOVER_RULE = '先把上面的目标与流程用自己的话复述给用户、等用户确认；确认之前不要执行，也不要建技能/routine。';

/**
 * 给 cognition_clarify 用的总入口：不是自动化/交接类请求返回 null（行为与旧版一致）；
 * 是的话给出「下一个该问的字段」或「复述卡」。
 */
export function inspectHandover(text: string, brief?: HandoverBrief): HandoverReport | null {
  if (!looksLikeHandoverRequest(text)) return null;
  const normalized = normalizeBrief(brief);
  const plan = planHandover(normalized);
  return {
    ...plan,
    card: plan.stage === 'restate' ? renderHandoverCard(normalized) : '',
    rule: HANDOVER_RULE,
  };
}
