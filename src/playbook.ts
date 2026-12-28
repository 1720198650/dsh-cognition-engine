/**
 * src/playbook.ts — 准则本（Playbook）
 *
 * 把记忆蒸馏成一份常驻上下文的「工作准则」。设计依据：
 *
 *   - ACE (ICLR 2026)：条目是 bullet，带 helpful/harmful 双向计数；
 *     **LLM 只产候选，合并/去重/淘汰由确定性代码做**——这是 delta 优于 rewrite 的根因。
 *   - Dynamic Cheatsheet (EACL 2026)：分节 + 计数；整篇重写会因模型写「...」而逐轮退化，
 *     所以这里条目化存储、单条增删。
 *   - MemGPT/Letta：准则本对应 Core Memory——常驻、短、由调用方维护。
 *
 * 本文件只负责「数据 + 确定性合并 + 渲染」，不调用任何模型。
 *
 * ## 三层知识的关系（FEED-04）
 *
 * 本模块是三层之一（准则层），转化规则集中在 `docs/knowledge-layers.md`，**改之前先看那份**。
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

import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cosine, lcsSimilarity, normalizeForCompare, textSimilarity, tokenize } from './memory.ts';
import { resolveDataFile, resolveUserPath } from './util.ts';

/* ------------------------------------------------------------------ */
/* 类型                                                                 */
/* ------------------------------------------------------------------ */

/**
 * MAGE-01：新近度加成的 λ（每轮加多少分）。
 *
 * 依据 MAGE（arXiv:2605.10064）式 (1) 的 `λ > 0`，但**具体值是我们的**：
 * effectiveScore 区间约 [-3, 13]，λ=0.4 时隔 10 轮 +4，
 * 刚好够追平 legacy=3 的条目，又压不过有 appliedGood 的高价值条目。
 * **E3：0.4 是我按分数区间定的，论文没给这个数。**
 */
const RECENCY_LAMBDA = 0.4;

/**
 * MAGE-01：新近度加成的上限。
 *
 * 为什么要有上限：没有上限的话，隔 100 轮就是 +40，
 * 一条从没被检验过的准则会把所有高价值准则挤掉——那不是「公平轮转」，
 * 是「用最差的换掉最好的」。上限 4 = 追平 legacy 的最大值。
 */
const RECENCY_BONUS_CAP = 4;
export const PLAYBOOK_SECTIONS = ['约定', '坑', '状态', '未分类'] as const;

/**
 * tentative（弱准则）试运行的节奏（2026-12-02）。
 *
 * ## 为什么要有这个
 *
 * 原来 tentative 条目在 renderDetailed 里被**硬过滤**，永远不注入。
 * 而「升正」的判断依据是 usage.implicitOk —— 需要它被注入过才有反馈。
 * 于是形成死锁：不注入 → 没反馈 → 永远不升正 → 永远不注入。
 *
 * 这跟 MAGE-01 解决过的「从没注入→分数追不上→永远不注入」是同一类问题，
 * 但 MAGE 的 recency bonus 只解决了分数，管不了 tentative 这个布尔硬过滤。
 *
 * ## 怎么破
 *
 * 每 TENTATIVE_TRIAL_EVERY 轮，挑 TENTATIVE_TRIAL_MAX 条**最久没注入的**
 * tentative 条目混进注入（试运行）。拿到 implicitOk 后，
 * promoteTentative() 按阈值自动升正。这样死锁被打通。
 */
export const TENTATIVE_TRIAL_EVERY = 8;
/** 一次试运行最多带几条 tentative（别挤占正式条目的预算）。 */
export const TENTATIVE_TRIAL_MAX = 1;
/** 升正阈值：隐含应用这么多次且零纠正，就认为这条站得住。 */
export const TENTATIVE_UPLIFT_IMPLICIT = 3;
export type PlaybookSection = (typeof PLAYBOOK_SECTIONS)[number];

export type PlaybookStatus = 'active' | 'pending' | 'retired' | 'expired' | 'rejected';

/** 来源等级：只升不降，agent 不能自封 human。 */
export type PlaybookOrigin = 'human' | 'agent' | 'auto';

/**
 * 使用统计——为什么要把 helpful/harmful 拆开。
 *
 * 调研结论：用户说「不对」时，可能是**准则错**、**模型没用它**、或**理解错需求**。
 * 混在一个 harmful 计数里，检索错误会被记到准则头上，
 * 准则本会因此越用越保守，最后把对的条目也淘汰掉。
 *
 * 所以按「应用 / 应用且好 / 应用且差 / 该用没用 / 用户纠正」分开记，
 * 每次变化都能追到原因。
 */
export interface UsageStats {
  /** 被应用次数（模型点名引用）。 */
  applied: number;
  /** 应用且结果好。**只记外部来源**（用户确认 / 系统判定）。 */
  appliedGood: number;
  /** 应用且结果差（准则可能错）。**只记外部来源**。 */
  appliedBad: number;
  /** 该用而没用（检索/触发条件问题，不是准则错）。 */
  missed: number;
  /** 用户明确纠正。 */
  userCorrected: number;
  /**
   * **模型自报**的「用得好」次数。单独存，绝不参与降级/升级判断。
   *
   * 为什么不合并：把打分权力交给被评的对象，就是在给它刷分的激励。
   * 证据：自评与奖励耦合会诱发 wireheading（arXiv:2511.23092）；
   * 模型自评普遍偏向自己（arXiv:2404.13076）；无参照判官打的是「像不像对」而不是「对不对」
   * （arXiv:2607.05904）。所以自报只作为线索展示，决策只认外部信号。
   */
  selfAppliedGood?: number;
  /** 模型自报的「用得差」次数。同样不参与决策。 */
  selfAppliedBad?: number;
  /**
   * **隐式正信号**：注入后用户没纠正、并继续推进（MOD-11）。
   *
   * **语义必须抠准**：它证明的是「这次注入**没造成伤害**」，不是「帮上了忙」。
   * 因为用户不说话时我们什么都看不到——看不到「他其实没看」「他默默绕过了」。
   *
   * **权重规则（关键）**：它**不进降级判断的样本数**，只能用来
   * **阻止自动退役**。理由：让弱信号参与裁决，等于给准则刷分的机会
   * （arXiv:2511.23092 的 wireheading）。
   */
  implicitOk?: number;
  /** 最近一次变化的说明，便于复盘。 */
  lastTrace?: string;
}

/** 打标的种类。 */
export type UsageKind = keyof Omit<UsageStats, 'lastTrace' | 'selfAppliedGood' | 'selfAppliedBad'>;

/**
 * 打分来源。只有 `user` / `system` 能推动准则升级或降级；
 * `self`（模型自报）只落在 selfApplied* 计数器里。
 */
export type UsageSource = 'user' | 'system' | 'self';

const EMPTY_USAGE: UsageStats = {
  applied: 0,
  appliedGood: 0,
  appliedBad: 0,
  missed: 0,
  userCorrected: 0,
  selfAppliedGood: 0,
  selfAppliedBad: 0,
  implicitOk: 0,
};

/** 证据链状态。 */
export interface EvidenceState {
  /** 仍然有效的来源记忆 id。 */
  supported: string[];
  /** 已失效的来源记忆 id（被取代 / 删除 / 归档）。 */
  orphaned: string[];
  /** intact=全部有效，weakened=部分失效，orphaned=全部失效。 */
  status: 'intact' | 'weakened' | 'orphaned';
  checkedAt: number;
}

/** 条目的历史版本（revise 时保留，不原地覆盖）。 */
export interface PlaybookHistoryEntry {
  content: string;
  replacedAt: number;
  /** 为什么改（P4-1，必填）：一句话诊断 */
  diagnosis?: string;
  /** 依据：记忆 id / 会话 id / 链接 */
  evidence?: string;
  /** 改之前的成绩快照，便于事后判断这次修订是否真的更好 */
  outcome?: string;
}

export interface PlaybookEntry {
  id: string;
  section: PlaybookSection;
  content: string;
  /** ACE 式双向计数：一个条目既可能被证明有用，也可能误导过。 */
  helpful: number;
  harmful: number;
  /** 来自哪几条记忆（证据链）；手动条目为空。 */
  sourceIds: string[];
  /**
   * 适用边界：什么情况下**不**适用（如「仅限本地 profile」「仅限单仓库」）。
   *
   * 空数组 = 未声明。**新条目没有边界不允许生效**——没有边界的准则等于口号，
   * 会被到处套用。依据：Hy-Memory 的 Working 经验层 `boundary_envs`。
   */
  boundaryEnvs?: string[];
  /**
   * 置信度 0..1，人工或模型给出的**展示用**估计。
   * 注意：冲突裁决仍用 helpful/harmful 推导出的强度，不读这个字段。
   */
  confidence?: number;
  /**
   * 「弱准则」：自动学到、但证据还不够硬（例如只来自一次纠正）。
   *
   * 弱准则**不参与每轮注入**，只在被问到 / recall 时出现。
   * 依据：Huang et al. 2024——没有外部反馈的自学越改越差；用户 2026-11-19 定
   * 「一次纠正不等于永久规矩」。要升成正式准则，得再来一次印证或用户明说。
   */
  tentative?: boolean;
  /**
   * MAGE-01：最近一次被注入的轮次号。
   *
   * 为什么必须持久化这个数：MAGE（arXiv:2605.10064）的 recency-weighted round-robin
   * 是 `s(t) = n_fail(t) + λ·(k − k_last(t))`——**k_last 是存下来的**，不是推算的。
   *
   * 之前试过用「helpful+harmful===0」当代理，失败了：effectiveScore 对新条目已给了
   * 中性分 5（Beta 先验），冷门条目的分数**不低**，问题在组顺序而不是分数。
   *
   * 缺省 undefined = 从没注入过。向后兼容：老数据没有这个字段，按 0 处理。
   */
  lastInjectedTurn?: number;
  /** 何时生效；null 表示不限。 */
  validFrom: number | null;
  /** 何时失效；null 表示长期有效。P3 才会自动生成。 */
  validTo: number | null;
  status: PlaybookStatus;
  createdAt: number;
  updatedAt: number;
  note: string;
  history: PlaybookHistoryEntry[];
  /** 与哪条准则疑似冲突（入库时检测，人工裁决）。 */
  conflictWith?: string;
  /**
   * 未决冲突组 id。
   *
   * 两条准则互相矛盾、但证据强度差不多时，**不强行选一条**——
   * 都给它们挂同一个组 id，注入时并排呈现，明确标注「存在未决分歧」。
   * 这是 LeAP 的做法：`new ≥ 1.2×old` 才取代，否则两条都 active。
   */
  conflictGroupId?: string;
  /**
   * 墓碑：这条**本来就是错的**，不是被更好的取代。
   *
   * 与 superseded 必须分开记——「被推翻」和「被超越」是两种完全不同的历史。
   */
  tombstone?: { revokedAt: number; reason: string; replacedBy?: string };

  /* —— 三道约束开关（默认全关：准则本来只是提醒）—— */

  /** 自查：渲染进「开工前自查」清单，要求模型动手前先点名适用项。 */
  guard: boolean;
  /** 拦截：工具调用前校验，违反则直接拒绝执行。需要 trigger + required。 */
  enforce: boolean;
  /** 审计：命中但未拦截时记一次违反，写进审计日志与计数。 */
  audit: boolean;
  /**
   * 拦截/审计的触发条件（正则）。工具名 + 参数 JSON 匹配它才认为「这条准则适用」。
   * 例：`npm\s+publish`。留空则这条的拦截/审计不生效——否则每条准则都会命中所有调用。
   */
  trigger: string;
  /**
   * 适用时「必须满足」的条件（正则）。触发匹配了但它没匹配 → 违反。
   * 例：`--registry`。
   */
  required: string;
  /**
   * 来源等级。
   *
   * - `human`：用户手写或明确确认过
   * - `agent`：模型通过工具写入、但没有人确认
   * - `auto`：蒸馏器自动产出
   *
   * 依据 LeAP/CITE 的四层认识类型：**agent 永远不能自封为 human**，
   * 晋升只能由用户侧触发，且一次一级、不可跳级。
   * 注入时把等级翻译成措辞——human 直接陈述，agent 标「AI 记录，待核实」。
   */
  origin: PlaybookOrigin;
  /** S11：保留独立 auto 标记（markActive 会把 origin auto→agent，不能丢自动来源） */
  autoOrigin?: boolean;
  /**
   * 何时适用（自然语言，如「发布版本时」「改 JS 脚本时」）。
   *
   * forge_dc (NeurIPS 2026) 实测：同一条纠正写成**带触发点的祈使 RULE** 合规 95%，
   * 写成描述性文本只有 55%，且规则方案 token 少约 10 倍。
   * 「带触发点」就是把「什么时候该用它」显式写在条目里。
   *
   * 和下面 trigger（正则，给拦截器机械判定用）不是一回事：
   * when 给人/模型看，trigger 给代码跑。
   */
  when: string;
  /**
   * 归属主题（多对多）。空 = 未归类。
   * 用于「按任务只注入相关准则」——这是主题层对准则本最直接的收益。
   */
  topicIds: string[];
  /**
   * 证据链状态。
   *
   * 依据 Doyle 的 TMS（1979）：**撤回一个信念不是删一条记录**，
   * 而是要让依赖它的下游结论失去支撑。删除源记忆却留下「由它推出的准则」，
   * 准则会变成没有主人的事实——看起来干净了，污染还在。
   *
   * 所以每次源记忆变动都要沿 sourceIds 重算可达性：
   * 只靠已失效前提支撑的准则标 orphaned（不删、不注入），部分失效标 weakened。
   */
  evidence?: EvidenceState;
  /** 分项使用统计（比 helpful/harmful 更细，见 UsageStats 注释）。 */
  usage?: UsageStats;
  /** 累计违反次数。 */
  violations: number;
  /** 最近一次违反时间；从未违反为 null。 */
  lastViolationAt: number | null;
}

export interface PlaybookFile {
  version: number;
  revision: number;
  updatedAt: number;
  entries: PlaybookEntry[];
}

/** 待合并的候选（由 Reflector/Curator 产生，或人工新增）。 */
export interface PlaybookCandidate {
  section?: string;
  content: string;
  /** 来源等级；蒸馏产出一律 auto，用户手写传 human。 */
  origin?: PlaybookOrigin;
  /** 何时适用（自然语言）。 */
  when?: string;
  sourceIds?: string[];
  validTo?: number | null;
  /** 适用边界；空 = 未声明，准入时会被打回。 */
  boundaryEnvs?: string[];
  /** 展示用置信度 0..1。 */
  confidence?: number;
  /** 弱准则：生效但不进每轮注入。 */
  tentative?: boolean;
}

export interface MergeOutcome {
  accepted: boolean;
  /** 被接受时是新建条目；命中重复则为空。 */
  entry?: PlaybookEntry;
  reason?: string;
  /** 与哪条已有条目重复。 */
  duplicateOf?: string;
}

export interface PlaybookOptions {
  /** 判断一条来源记忆是否仍然有效（未被取代 / 删除 / 归档）。 */
  isSourceAlive?: (id: string) => boolean;
  filePath?: string;
  now?: () => number;
  /** 注入预算（字符）。默认 700。 */
  maxChars?: number;
  /** 条目数上限。默认 12。 */
  maxEntries?: number;
  /** 每个 section 的条数上限。默认 5。 */
  maxPerSection?: number;
  /**
   * 冲突裁决倍率：新条证据强度 ≥ 旧条 × 该值才取代。
   *
   * 默认 1.2，来自 LeAP 的做法，但**这个系数本身没有消融**（audit-evidence.md 判为经验值）。
   */
  conflictRatio?: number;
  /**
   * 去重阈值（余弦）。
   *
   * 注意：ACE 报告的 0.90 是**稠密向量**口径，不能直接搬。
   * 我们用字二元组词频余弦，实测标定点：
   *   完全相同 1.000 / 只差几个字 0.759 / 同义改写 0.694
   *   / 意思相同措辞不同 0.522 / 无关 0.000
   * 所以取 0.70——能拦住"只差几个字"和"同义改写"，又不至于把无关条目误判成重复。
   */
  dedupeThreshold?: number;
  /** 校验来源 id 是否真实存在；不提供则跳过校验。 */
  validateSourceIds?: (ids: readonly string[]) => string[];
  /**
   * 是否强制要求「适用边界」（P3-1）。插件运行时开 true；库测试默认 false，避免旧夹具全部要改。
   */
  requireBoundary?: boolean;
  /** 是否要求修订准则必须写诊断（P4-1）。插件运行时开 true；库测试默认 false。 */
  requireRevisionDiagnosis?: boolean;
}

export interface PlaybookStats {
  active: number;
  pending: number;
  retired: number;
  expired: number;
  chars: number;
  /** 带冲突标记的条数。 */
  conflicted: number;
  /** 累计违反次数。 */
  violationsTotal: number;
  /** 勾了自查 / 拦截 / 审计的生效条数。 */
  guarded: number;
  enforced: number;
  audited: number;
  helpfulTotal: number;
  harmfulTotal: number;
  /**
   * 还挂着 tentative 的生效条数（2026-12-04）。
   *
   * 面板要显示「N 条待确认」并给一键升正按钮。
   * 这些条目每 TENTATIVE_TRIAL_EVERY 轮才试运行一次，不点按钮就得等几十轮。
   */
  tentative: number;
}

/* ------------------------------------------------------------------ */
/* 常量                                                                 */
/* ------------------------------------------------------------------ */

const MAX_SNAPSHOTS = 5;
const CONTENT_MIN = 12;
// 60 字对含 URL 的准则太紧（实测「npm 发布必须加 --registry」被误杀）。
// 放宽到 80：仍然足够短，又能容纳一条带命令/URL 的准则。
const CONTENT_MAX = 80;

/**
 * 套话库：这些内容换成任何项目都成立，按 Dynamic Cheatsheet 的 DC-∅ 结论，
 * 它们与「指令本身」没有区别，增益为零，不该进准则本。
 */
const CLICHE_PATTERNS: readonly RegExp[] = Object.freeze([
  /认真(检查|对待|阅读)/,
  /注意(边界|细节|安全)/,
  /(仔细|认真)(思考|核对)/,
  /保持(代码|风格)?(整洁|一致)/,
  /(多|要)写(单元)?测试/,
  /(确保|保证)(正确性|质量|可用)/,
  /遵循(最佳实践|规范)/,
  /(及时|经常)备份/,
  /think (carefully|step by step)/i,
  /follow best practices/i,
  /write (unit )?tests/i,
]);

/* ------------------------------------------------------------------ */
/* 工具                                                                 */
/* ------------------------------------------------------------------ */

function clampSection(section: string | undefined): PlaybookSection {
  const value = (section ?? '').trim();
  return (PLAYBOOK_SECTIONS as readonly string[]).includes(value) ? (value as PlaybookSection) : '未分类';
}

/** 长度按「字符数」算；中文与英文一视同仁。 */
function normalizeContent(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** 极简否定检测：够用即可，冲突最终由人裁决。 */
/**
 * 否定触发词（NegEx 思路：找触发词，再取它后面的作用域）。
 *
 * 为什么不能只判断「有没有不」：
 *   「不可跳步」和「不必执行」都含「不」，但否定的是**不同的东西**，
 *   不构成矛盾。必须看否定词管到哪一段。
 *
 * 依据 NegEx（Chapman 2001）：触发词 + 作用域窗口 + 终止规则。
 * 它在临床上能做到 ~95% 精度 / 80% 召回，纯正则、确定性、可审计。
 */
/**
 * 伪否定词：**含"不/无/非/别"但根本不是否定**。
 *
 * 不做这层过滤，「非常重要的是要跑测试」会被判成否定句，冲突检测立刻假阳性。
 */
const PSEUDO_NEGATION = [
  '非常', '未来', '别人', '别的', '无锡', '非洲', '非法', '是非', '非议',
  '无意', '无关', '无穷', '无限', '无奈', '无耻', '特别', '区别', '分别',
  '级别', '类别', '差别', '告别', '送别', '休息', '退休', '未免', '不免',
  '不妨', '不禁', '不由得', '不料', '不愧', '差不多', '差点', '恨不得', '巴不得',
];

/**
 * 非否定标记：条件、例外、递进、选择。
 *
 * 「除非 X 否则不 Y」= 只有 X 才 Y；里面的"不"作用于条件结果，不是否定 Y。
 */
const NON_NEGATION = [
  '不管', '不论', '无论', '除非', '除了', '否则', '是否',
  '不仅', '不但', '不光', '不只', '不单', '非但', '不止', '不啻',
];

/**
 * 双重否定：中文里绝大多数是**加强肯定**（8,639 句统计：83.2%）。
 * 不归一化就会把「不得不先跑测试」判成否定句。
 */
const DOUBLE_NEGATION_PATTERNS: RegExp[] = [
  /不(?:得|能|会|敢|可|应|该|肯|愿|由|妨|禁|觉|免|惜|够)不/g,
  /不(?:是|为)[^，。；！？]{0,12}不/g,
  /非[^，。；！？]{0,12}(?:不可|不行|莫属)/g,
  /(?:未尝|未必|并非|并不是|不无|无不|无非|莫不|没有不)/g,
  /不[^，。；！？]{0,8}(?:不行|不好)/g,
  /(?:不否认|不排除|未尝不可|不无可能|不无道理)/g,
];

/** 把伪否定 / 非否定 / 双重否定摘掉，只留真正的否定信号。 */
function normalizeNegationText(text: string): string {
  let out = text;
  for (const re of DOUBLE_NEGATION_PATTERNS) out = out.replace(re, '【强调肯定】');
  for (const word of PSEUDO_NEGATION) out = out.split(word).join('');
  for (const word of NON_NEGATION) out = out.split(word).join('【条件标记】');
  return out;
}

const NEGATION_TRIGGERS = [
  '不必', '不要', '不可', '不能', '不应', '不得', '不准', '不需要', '无需', '禁止', '避免', '切勿', '别',
  '不', '没', '无', '非', '未',
];

/** 作用域截断符：遇到这些标点/连词就认为否定范围结束。 */
const SCOPE_STOP = /[，。；;,：:、\n]/;

/** 一段被否定的文本：触发词 + 它支配的范围。 */
interface NegationSpan {
  trigger: string;
  /** 作用域文本（触发词之后、到终止符为止）。 */
  scope: string;
}

/**
 * 提取文本里的否定作用域。
 *
 * 简化版 NegEx：只处理「向后作用域」（触发词在前），
 * 因为我们面对的是祈使句准则，极少出现「X 被排除」这种后置否定。
 */
function negationSpans(text: string): NegationSpan[] {
  const spans: NegationSpan[] = [];
  // 先摘掉伪否定/非否定/双重否定，否则「非常」「除非」「不得不」都会误触发
  const lower = normalizeNegationText(text).toLowerCase();
  let i = 0;
  while (i < lower.length) {
    const hit = NEGATION_TRIGGERS.find((trig) => lower.startsWith(trig, i));
    if (hit === undefined) {
      i += 1;
      continue;
    }
    // 取作用域：从触发词末尾到终止符，最长 12 字
    let end = i + hit.length;
    let taken = 0;
    while (end < lower.length && taken < 12 && !SCOPE_STOP.test(lower[end] ?? '')) {
      end += 1;
      taken += 1;
    }
    const scope = lower.slice(i + hit.length, end).trim();
    if (scope.length > 0) spans.push({ trigger: hit, scope });
    i = end;
  }
  return spans;
}

/**
 * 判断两段文本是否构成矛盾（相比只比「有没有否定词」更精确）。
 *
 * 规则：
 *   A 否定了 X，而 B 明确含有 X 且没有否定它 → 矛盾
 *   B 否定了 Y，而 A 明确含有 Y 且没有否定它 → 矛盾
 *
 * 两条都否定同一件事（如都说「不可跳步」）则不矛盾。
 */
function contradictoryNegation(a: string, b: string): boolean {
  const spansA = negationSpans(a);
  const spansB = negationSpans(b);

  // 作用域是一串词，直接用整串匹配会失败（「依次执行：卸载验证」中间有标点）。
  // 改成看二元组覆盖率：作用域的大部分词出现在对方文本里，就算「对方提到了这件事」。
  const bigrams = (s: string): Set<string> => {
    const out = new Set<string>();
    for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2));
    return out;
  };
  const covers = (spans: NegationSpan[], target: string): boolean => {
    const grams = bigrams(target);
    return spans.some((s) => {
      const scopeGrams = bigrams(s.scope);
      let hit = 0;
      for (const g of scopeGrams) if (grams.has(g)) hit += 1;
      return scopeGrams.size > 0 && hit / scopeGrams.size >= 0.6;
    });
  };
  const mentions = (text: string, scope: string): number => {
    const grams = bigrams(scope);
    if (grams.size === 0) return 0;
    let hit = 0;
    for (const g of grams) if (text.includes(g)) hit += 1;
    return hit / grams.size;
  };

  for (const s of spansA) {
    if (s.scope.length < 2) continue;
    // 对方也提到了同样的内容，但没有否定它 → 矛盾
    if (mentions(b, s.scope) >= 0.6 && !covers(spansB, s.scope)) return true;
  }
  for (const s of spansB) {
    if (s.scope.length < 2) continue;
    if (mentions(a, s.scope) >= 0.6 && !covers(spansA, s.scope)) return true;
  }
  return false;
}

/** 保留旧函数名做兼容：是否含有否定表述。 */
function hasNegation(text: string): boolean {
  // 必须先用归一化文本：直接跑正则会把这些判成否定——
  //   「非常重要的是要跑测试」（非常）
  //   「不得不先跑测试」（双重否定 = 加强肯定）
  //   「除非 X 否则不 Y」（条件标记）
  // 误判会让冲突检测出一堆假阳性。
  return negationSpans(text).length > 0;
}

/** 非法正则不能抛错：用户填错一个括号不该让整个插件崩掉。 */
function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

function isCliche(text: string): boolean {
  return CLICHE_PATTERNS.some((pattern) => pattern.test(text));
}

function emptyFile(): PlaybookFile {
  return { version: 1, revision: 0, updatedAt: 0, entries: [] };
}

/* ------------------------------------------------------------------ */
/* 主体                                                                 */
/* ------------------------------------------------------------------ */

export class PlaybookStore {
  private readonly filePath: string;
  private readonly snapshotDir: string;
  private readonly clock: () => number;
  private readonly maxChars: number;
  private readonly maxEntries: number;
  private readonly maxPerSection: number;
  /** 冲突裁决倍率（经验值，默认 1.2，可配） */
  private readonly conflictRatio: number;
  private readonly dedupeThreshold: number;
  private readonly validateSourceIds: ((ids: readonly string[]) => string[]) | undefined;
  private readonly requireBoundary: boolean;
  private readonly requireRevisionDiagnosis: boolean;
  /**
   * 注入渲染缓存（P2）。
   * key = 调用方给的 cacheKey（如 topicId / 'all' + indexOnly）；
   * 指纹由参与渲染的字段算出，任何一条准则变了就失效。
   */
  private readonly renderCache = new Map<string, { fp: string; section: string; ruleIds: string[] }>();
  private readonly isSourceAlive: ((id: string) => boolean) | undefined;
  private data: PlaybookFile = emptyFile();
  private seq = 0;

  constructor(options: PlaybookOptions = {}) {
    this.filePath = options.filePath === undefined
      ? resolveDataFile('cognition-playbook.json')
      : resolveUserPath(options.filePath);
    this.snapshotDir = join(dirname(this.filePath), '.snapshots', 'playbook');
    this.clock = options.now ?? (() => Date.now());
    this.maxChars = Math.max(200, options.maxChars ?? 700);
    this.maxEntries = Math.max(1, options.maxEntries ?? 12);
    this.maxPerSection = Math.max(1, options.maxPerSection ?? 5);
    this.conflictRatio = Math.max(1, options.conflictRatio ?? 1.2);
    // 默认 0.85：分档后这一档代表「自动合并」，不可逆，要比原来的 0.70 更保守
    this.dedupeThreshold = Math.min(0.99, Math.max(0.5, options.dedupeThreshold ?? 0.85));
    this.validateSourceIds = options.validateSourceIds;
    this.requireBoundary = options.requireBoundary === true;
    this.requireRevisionDiagnosis = options.requireRevisionDiagnosis === true;
    this.isSourceAlive = options.isSourceAlive;
  }

  get path(): string {
    return this.filePath;
  }

  /* ------------------------------ 读写 ------------------------------ */

  /** 启动时恢复；文件不存在或损坏都按空准则本启动，绝不阻断插件加载。 */
  loadSync(): boolean {
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      this.restore(JSON.parse(raw.replace(/^\uFEFF/, '')) as PlaybookFile);
      return true;
    } catch {
      this.data = emptyFile();
      return false;
    }
  }

  async load(): Promise<boolean> {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      this.restore(JSON.parse(raw.replace(/^\uFEFF/, '')) as PlaybookFile);
      return true;
    } catch {
      this.data = emptyFile();
      return false;
    }
  }

  private restore(file: PlaybookFile): void {
    const entries = Array.isArray(file.entries) ? file.entries.filter((entry) => typeof entry?.content === 'string') : [];
    this.data = {
      version: 1,
      revision: Number(file.revision ?? 0),
      updatedAt: Number(file.updatedAt ?? 0),
      entries: entries.map((entry) => ({
        id: String(entry.id ?? ''),
        section: clampSection(entry.section),
        content: normalizeContent(entry.content),
        helpful: Number(entry.helpful ?? 0),
        harmful: Number(entry.harmful ?? 0),
        sourceIds: Array.isArray(entry.sourceIds) ? entry.sourceIds.map(String) : [],
        validFrom: entry.validFrom === null || entry.validFrom === undefined ? null : Number(entry.validFrom),
        validTo: entry.validTo === null || entry.validTo === undefined ? null : Number(entry.validTo),
        status: (entry.status ?? 'active') as PlaybookStatus,
        createdAt: Number(entry.createdAt ?? 0),
        updatedAt: Number(entry.updatedAt ?? 0),
        note: String(entry.note ?? ''),
        history: Array.isArray(entry.history) ? entry.history : [],
        // 老文件没有这些字段，一律按「全关」恢复，保持向后兼容
        guard: entry.guard === true,
        enforce: entry.enforce === true,
        audit: entry.audit === true,
        origin: entry.origin === 'agent' ? 'agent' : entry.origin === 'auto' ? 'auto' : 'human',
        ...(entry.evidence === undefined ? {} : { evidence: entry.evidence as EvidenceState }),
        ...(entry.usage === undefined ? {} : { usage: { ...EMPTY_USAGE, ...(entry.usage as Partial<UsageStats>) } }),
        ...(entry.conflictGroupId === undefined ? {} : { conflictGroupId: String(entry.conflictGroupId) }),
        ...(entry.tombstone === undefined ? {} : { tombstone: entry.tombstone as { revokedAt: number; reason: string; replacedBy?: string } }),
        trigger: typeof entry.trigger === 'string' ? entry.trigger : '',
        when: typeof entry.when === 'string' ? entry.when : '',
        topicIds: Array.isArray(entry.topicIds) ? entry.topicIds.map(String).filter((t) => t.length > 0) : [],
        // P3-1 的字段必须一起恢复，否则重启即丢（2026-11-17 实测踩到）
        boundaryEnvs: Array.isArray(entry.boundaryEnvs)
          ? entry.boundaryEnvs.map(String).map((value) => value.trim()).filter((value) => value.length > 0)
          : [],
        ...(entry.confidence === undefined ? {} : { confidence: Number(entry.confidence) }),
        ...(entry.tentative === true ? { tentative: true } : {}),
        required: typeof entry.required === 'string' ? entry.required : '',
        violations: Number(entry.violations ?? 0),
        lastViolationAt:
          entry.lastViolationAt === null || entry.lastViolationAt === undefined
            ? null
            : Number(entry.lastViolationAt),
      })),
    };
    // 从已有 id 里续上序号，避免重启后 id 冲突
    this.seq = this.data.entries.reduce((max, entry) => {
      const match = /^ctxt-(\d+)$/.exec(entry.id);
      return match === null ? max : Math.max(max, Number(match[1]));
    }, 0);
  }

  async flush(): Promise<void> {
    await this.snapshot();
    this.data.revision += 1;
    this.data.updatedAt = this.clock();
    const payload = `${JSON.stringify(this.data, null, 2)}\n`;
    const temp = `${this.filePath}.tmp`;
    try {
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFile(temp, payload, 'utf8');
      await rename(temp, this.filePath);
    } catch {
      // 写盘失败不能变成未捕获拒绝
    }
  }

  private async snapshot(): Promise<void> {
    try {
      await stat(this.filePath);
    } catch {
      return;
    }
    try {
      await mkdir(this.snapshotDir, { recursive: true });
      const name = `${basename(this.filePath)}.${Date.now()}.json`;
      const { copyFile } = await import('node:fs/promises');
      await copyFile(this.filePath, join(this.snapshotDir, name));
      const names = (await readdir(this.snapshotDir)).filter((item) => item.endsWith('.json')).sort();
      for (const old of names.slice(0, Math.max(0, names.length - MAX_SNAPSHOTS))) {
        await rm(join(this.snapshotDir, old), { force: true }).catch(() => undefined);
      }
    } catch {
      // 快照失败不影响写入
    }
  }

  /* ------------------------------ 查询 ------------------------------ */

  all(): PlaybookEntry[] {
    return this.data.entries.map((entry) => ({ ...entry }));
  }

  get(id: string): PlaybookEntry | undefined {
    const entry = this.data.entries.find((item) => item.id === id);
    return entry === undefined ? undefined : { ...entry };
  }

  /** 生效中的条目：status=active 且未被 validTo 判过期。 */
  active(now: number = this.clock()): PlaybookEntry[] {
    return this.data.entries.filter((entry) => entry.status === 'active' && !this.isExpired(entry, now));
  }

  pending(): PlaybookEntry[] {
    return this.data.entries.filter((entry) => entry.status === 'pending');
  }

  stats(): PlaybookStats {
    const now = this.clock();
    const active = this.active(now);
    return {
      active: active.length,
      pending: this.pending().length,
      retired: this.data.entries.filter((entry) => entry.status === 'retired').length,
      expired: this.expired(now).length,
      conflicted: this.data.entries.filter((entry) => entry.status !== 'retired' && entry.conflictWith !== undefined).length,
      chars: this.render(now).length,
      violationsTotal: this.data.entries.reduce((sum, entry) => sum + entry.violations, 0),
      guarded: active.filter((entry) => entry.guard).length,
      enforced: active.filter((entry) => entry.enforce).length,
      audited: active.filter((entry) => entry.audit).length,
      helpfulTotal: active.reduce((sum, entry) => sum + entry.helpful, 0),
      harmfulTotal: active.reduce((sum, entry) => sum + entry.harmful, 0),
      tentative: active.filter((entry) => entry.tentative === true).length,
    };
  }

  isExpired(entry: PlaybookEntry, now: number = this.clock()): boolean {
    if (entry.validTo === null) return false;
    return entry.validTo <= now;
  }

  /* ---------------------------- 确定性合并 ---------------------------- */

  /**
   * 提交一个候选。
   *
   * 这里就是 ACE 说的 "lightweight, non-LLM logic"：
   * 去重、长度、分节、来源、套话全部由代码判定，模型只负责提议。
   */
  submit(candidate: PlaybookCandidate): MergeOutcome {
    const content = normalizeContent(candidate.content ?? '');
    if (content.length === 0) return { accepted: false, reason: '内容为空' };
    if (content.length < CONTENT_MIN) return { accepted: false, reason: `内容过短（<${CONTENT_MIN} 字）` };
    if (content.length > CONTENT_MAX) return { accepted: false, reason: `内容过长（>${CONTENT_MAX} 字）` };
    if (isCliche(content)) return { accepted: false, reason: '通用套话：换成任何项目都成立，按 DC-∅ 结论增益为零' };

    const sourceIds = Array.isArray(candidate.sourceIds) ? candidate.sourceIds.map(String) : [];
    const boundary = Array.isArray(candidate.boundaryEnvs)
      ? candidate.boundaryEnvs.map((value) => String(value).trim()).filter((value) => value.length > 0)
      : [];
    const validSourceIds = this.validateSourceIds === undefined ? sourceIds : this.validateSourceIds(sourceIds);
    // 明确给了来源却全部无效 → 说明是臆造，丢弃；没给来源则视为手动条目
    if (sourceIds.length > 0 && validSourceIds.length === 0) {
      return { accepted: false, reason: '来源记忆全部不存在（可能已删除）' };
    }

    // 先判冲突，再判重复。
    // 顺序很重要：否定翻转的准则与原文相似度很高（常 >0.7），如果先做去重会被当成
    // 「重复」直接丢掉——但它其实是一条**互相矛盾的**准则，必须留给人工裁决。
    const section = clampSection(candidate.section);
    const conflictWith = this.detectConflict(content, section);

    // 记录「与哪条相近」——去重不再一刀切，相近的收下但标注
    let relatedTo: string | undefined;

    if (conflictWith === undefined) {
      // 去重分三档（调研结论：二元阈值 0.70 既会误删也会漏判）：
      //   归一化后完全相同        → 直接拒（零成本，收益最高的一档）
      //   min(余弦, LCS) >= 0.85 → 自动合并（不可逆，所以要求两个指标都高）
      //   0.50 ~ 0.85            → 收下，但标注「与 X 相近」
      //
      // 合并用 min 而不是 max：max 是召回导向，适合冲突提示；
      // 合并不可逆，必须两个度量都确认——宁可漏合并，不可错合并。
      const normalized = normalizeForCompare(content);
      const ownTokens = tokenize(content);
      for (const entry of this.data.entries) {
        if (entry.status === 'retired') continue;
        if (normalizeForCompare(entry.content) === normalized) {
          return { accepted: false, reason: `与 ${entry.id} 内容相同（归一化后一致）`, duplicateOf: entry.id };
        }
        const cos = cosine(ownTokens, tokenize(entry.content));
        const lcs = lcsSimilarity(content, entry.content);
        const merged = Math.min(cos, lcs);
        if (merged >= this.dedupeThreshold) {
          return {
            accepted: false,
            reason: `与 ${entry.id} 高度重复（余弦 ${cos.toFixed(2)} / LCS ${lcs.toFixed(2)}）`,
            duplicateOf: entry.id,
          };
        }
        if (merged >= 0.5 && relatedTo === undefined) relatedTo = entry.id;
      }
    }

    // 数量上限：满了就把打分最低的 retired 掉，而不是拒绝新条目
    // 只有 **active** 才占名额：候选（pending）不该把生效的准则挤掉（2026-11-17 实测踩过）
    if (this.data.entries.filter((entry) => entry.status === 'active').length >= this.maxEntries) {
      const victim = this.worstEntry();
      if (victim !== undefined) this.markRetired(victim.id, '条目数超限，按 helpful−harmful×2 淘汰');
    }

    const now = this.clock();
    const entry: PlaybookEntry = {
      id: this.nextId(),
      section,
      content,
      helpful: 0,
      harmful: 0,
      sourceIds: sourceIds.length === 0 ? [] : validSourceIds,
      ...(boundary.length === 0 ? {} : { boundaryEnvs: boundary }),
      ...(candidate.confidence === undefined ? {} : { confidence: Math.min(1, Math.max(0, Number(candidate.confidence))) }),
      ...(candidate.tentative === true ? { tentative: true } : {}),
      validFrom: null,
      validTo: candidate.validTo === undefined ? null : candidate.validTo,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      note:
        conflictWith !== undefined
          ? `与 ${conflictWith} 疑似冲突，待人工裁决`
          : relatedTo !== undefined
            ? `与 ${relatedTo} 内容相近，注意是否重复`
            : '',
      history: [],
      ...(conflictWith === undefined ? {} : { conflictWith }),
      // 蒸馏/模型产出一律 auto，用户手写的走 addManual 显式标 human
      origin: candidate.origin ?? 'auto',
      usage: { ...EMPTY_USAGE },
      // 新条目默认只是一句提醒，三道约束都要人工勾选才生效
      guard: false,
      enforce: false,
      audit: false,
      trigger: '',
      required: '',
      when: (candidate.when ?? '').slice(0, 60),
      topicIds: [],
      violations: 0,
      lastViolationAt: null,
    };
    this.data.entries.push(entry);
    return { accepted: true, entry: { ...entry } };
  }

  /**
   * 冲突检测：同 section + 内容相近 + 一方有否定词。
   *
   * 不做自动裁决——自动合并就是另一种「整篇重写」，会悄悄丢掉差异。
   * 只标记，交给人工在审核界面并排看。
   */
  detectConflict(content: string, section: PlaybookSection): string | undefined {
    const ownText = content;
    const ownNegated = hasNegation(content);
    for (const entry of this.active()) {
      if (entry.section !== section) continue;
      // 综合相似度：二元组余弦 + LCS 取大。
      // 标定（本项目真实准则）：真实准则两两最高 0.173，远低于阈值；
      // 改否定词的冲突对 0.769 / 0.933 / 0.875，能稳定检出。
      // 冲突只是打标记给人看，误报代价远小于漏报。
      const similarity = textSimilarity(ownText, entry.content);
      if (similarity < 0.38) continue;
      // 否定作用域比对（NegEx 思路）：只有「一方否定 X、另一方肯定 X」才算矛盾。
      // 只比「有没有否定词」会把「不可跳步」和「不必执行」误判成同极性而漏检。
      if (hasNegation(entry.content) !== ownNegated) return entry.id;
      if (contradictoryNegation(ownText, entry.content)) return entry.id;
    }
    return undefined;
  }

  /** 已过期的条目（status 仍是 active，但 validTo 已过）。 */
  expired(now: number = this.clock()): PlaybookEntry[] {
    return this.data.entries.filter((entry) => entry.status === 'active' && this.isExpired(entry, now));
  }

  /** 延长有效期（复核后确认继续有效）。 */
  extend(id: string, validTo: number | null): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.validTo = validTo;
    entry.updatedAt = this.clock();
    entry.note = validTo === null ? '' : '已延长有效期';
    return true;
  }

  /** 人工直接新增（跳过审核，直接 active）。 */
  /** 用户手写/确认的条目，来源直接记 human。 */
  addManual(input: {
    section?: string;
    content: string;
    validTo?: number | null;
    when?: string;
    boundaryEnvs?: string[];
    confidence?: number;
    /** 弱准则：生效但不进每轮注入，等二次印证或用户确认再升 */
    tentative?: boolean;
  }): MergeOutcome {
    const boundary = Array.isArray(input.boundaryEnvs)
      ? input.boundaryEnvs.map((value) => String(value).trim()).filter((value) => value.length > 0)
      : [];
    if (this.requireBoundary && boundary.length === 0 && input.tentative !== true) {
      return { accepted: false, reason: '准则必须写明适用边界（boundaryEnvs）：没有边界的准则会被到处套用' };
    }
    const outcome = this.submit({ ...input, boundaryEnvs: boundary, origin: 'human' });
    if (!outcome.accepted || outcome.entry === undefined) return outcome;
    this.markActive(outcome.entry.id);
    return { accepted: true, entry: this.get(outcome.entry.id) };
  }

  /* ------------------------------ 状态流转 ------------------------------ */

  /**
   * 接受一条待审准则。
   *
   * 如果它与现有生效准则冲突，这里做**确定性裁决**（LeAP 的 1.2× 规则）：
   *   - 新条证据强度 ≥ 1.2×旧条 → 旧条退场（被更强证据取代）
   *   - 旧条 ≥ 1.2×新条          → 拒绝新条（更弱的证据不能推翻更稳的）
   *   - 差不多                    → **两条都生效**，挂同一个 conflictGroupId，
   *                                 注入时并排显示「存在未决分歧」
   *
   * 最后一种最重要：证据差不多时**不强行选一条**。
   * 强行选会静默丢掉分歧，而分歧本身是有价值的信息。
   */
  accept(id: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined || entry.status !== 'pending') return false;

    // 没有适用边界的准则不允许生效：会被无条件套用到所有场景（P3-1）
    if (this.requireBoundary && (entry.boundaryEnvs ?? []).length === 0) {
      entry.note = '缺少适用边界（boundaryEnvs），不能生效；请补边界后再接受';
      entry.updatedAt = this.clock();
      return false;
    }

    if (entry.conflictWith !== undefined) {
      const other = this.entryRef(entry.conflictWith);
      if (other !== undefined && other.status === 'active') {
        const mine = this.confidenceOf(entry);
        const theirs = this.confidenceOf(other);
        if (mine >= theirs * this.conflictRatio) {
          // 新条更强：旧条退出（记清楚是被谁取代）
          other.status = 'retired';
          other.note = `被更强的准则 ${entry.id} 取代（证据强度 ${mine} vs ${theirs}）`;
          other.updatedAt = this.clock();
          entry.conflictWith = undefined;
        } else if (theirs >= mine * this.conflictRatio) {
          // 旧条更强：新条不能生效，留档说明原因
          entry.status = 'retired';
          entry.note = `证据强度不足，未推翻 ${other.id}（${mine} vs ${theirs}）`;
          entry.updatedAt = this.clock();
          return false;
        } else {
          // 势均力敌：两条都保留，进入未决组
          const gid = `cf-${entry.id}-${other.id}`;
          entry.conflictGroupId = gid;
          other.conflictGroupId = gid;
          entry.note = `与 ${other.id} 存在未决分歧，两条都生效`;
          other.note = `与 ${entry.id} 存在未决分歧，两条都生效`;
        }
      }
    }

    this.markActive(id);
    this.enforceActiveCap();
    return true;
  }

  /**
   * 活跃条目上限保护。
   *
   * 准则本的价值随条数**先升后降**：预算固定时条目越多，每条被注入的概率越低，
   * 最后等于什么都没说。调研建议上限 300，超过就按证据强度淘汰最弱的。
   */
  private enforceActiveCap(cap = 300): void {
    const active = this.data.entries.filter((entry) => entry.status === 'active');
    if (active.length <= cap) return;
    const weakest = active
      .slice()
      .sort((a, b) => this.effectiveScore(a) - this.effectiveScore(b))
      .slice(0, active.length - cap);
    for (const entry of weakest) {
      entry.status = 'retired';
      entry.note = '超出活跃条目上限，按证据强度淘汰';
      entry.updatedAt = this.clock();
    }
  }

  /**
   * 人工标记两条准则冲突。
   *
   * 为什么需要这个：**自然语言的矛盾检测不可靠**。
   * 例：「不可跳步」和「不必执行」都含「不」，否定词启发式会判成同极性。
   * 调研结论是「没有 SPO 就不猜」——所以自动检测只当提示，
   * 真正的冲突由人或模型显式标记，再由 confidence 做确定性裁决。
   */
  markConflict(aId: string, bId: string): boolean {
    const a = this.entryRef(aId);
    const b = this.entryRef(bId);
    if (a === undefined || b === undefined || aId === bId) return false;
    if (a.status !== 'active' || b.status !== 'active') return false;
    const mine = this.confidenceOf(a);
    const theirs = this.confidenceOf(b);
    // 差 1.2 倍以上直接裁决，否则挂未决组
    if (mine >= theirs * this.conflictRatio) {
      b.status = 'retired';
      b.note = `被更强的准则 ${aId} 取代（${mine} vs ${theirs}）`;
      b.updatedAt = this.clock();
      return true;
    }
    if (theirs >= mine * this.conflictRatio) {
      a.status = 'retired';
      a.note = `被更强的准则 ${bId} 取代（${theirs} vs ${mine}）`;
      a.updatedAt = this.clock();
      return true;
    }
    const gid = `cf-${aId}-${bId}`;
    a.conflictGroupId = gid;
    b.conflictGroupId = gid;
    a.note = `与 ${bId} 存在未决分歧，两条都生效`;
    b.note = `与 ${aId} 存在未决分歧，两条都生效`;
    a.updatedAt = this.clock();
    b.updatedAt = this.clock();
    return true;
  }

  /**
   * 手动裁决未决冲突：保留哪一条。
   *
   * 调用方在界面上点了「以这条为准」后调用——人做最终决定，代码只执行。
   */
  resolveConflict(keepId: string, dropId: string, reason = '人工裁决'): boolean {
    const keep = this.entryRef(keepId);
    const drop = this.entryRef(dropId);
    if (keep === undefined || drop === undefined) return false;
    if (keep.conflictGroupId === undefined || keep.conflictGroupId !== drop.conflictGroupId) return false;
    drop.status = 'retired';
    drop.note = `${reason}：由 ${keepId} 胜出`;
    drop.updatedAt = this.clock();
    keep.conflictGroupId = undefined;
    keep.note = '';
    keep.updatedAt = this.clock();
    return true;
  }

  /**
   * 立墓碑：这条本来就错了（不是被更好的取代）。
   *
   * 与 retired 的区别见 tombstone 字段注释——「被推翻」和「被超越」是两种历史。
   */
  revoke(id: string, reason: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.status = 'retired';
    entry.tombstone = { revokedAt: this.clock(), reason: reason.slice(0, 120) };
    entry.note = `已撤销：${reason.slice(0, 80)}`;
    entry.updatedAt = this.clock();
    return true;
  }

  /**
   * 丢弃一条待审准则。
   *
   * **保留记录**（status=rejected + 原因），不删条目：
   * "被否掉的备选"本身是决策历史的一部分（SkillHone 的批评就是只留最终产物）。
   * 2026-11-17 实测：原实现直接 splice 删除，四条候选丢了就再也说不清为什么没要。
   */
  reject(id: string, reason?: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined || entry.status !== 'pending') return false;
    entry.status = 'rejected';
    entry.note = reason === undefined || reason.trim() === '' ? '已丢弃（未填原因）' : `已丢弃：${reason.trim()}`;
    entry.updatedAt = this.clock();
    return true;
  }

  /**
   * 永久删除一条准则（任意状态）。
   *
   * 和 retire 的区别：停用是「不再注入但留着记录」，删除是「当它没存在过」。
   * 删除前 flush() 会先留快照，所以还能从 .snapshots/ 找回来。
   */
  remove(id: string): boolean {
    const index = this.data.entries.findIndex((entry) => entry.id === id);
    if (index < 0) return false;
    this.data.entries.splice(index, 1);
    return true;
  }

  retire(id: string, reason = ''): boolean {
    return this.markRetired(id, reason);
  }

  revive(id: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.status = 'active';
    entry.updatedAt = this.clock();
    entry.note = '';
    return true;
  }

  /** 编辑条目：旧内容进 history（带诊断/证据/成绩快照），不原地丢弃。 */
  revise(id: string, content: string, meta?: { diagnosis?: string; evidence?: string }): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    const next = normalizeContent(content);
    if (next.length < CONTENT_MIN || next.length > CONTENT_MAX) return false;
    if (next === entry.content) return false;

    const diagnosis = (meta?.diagnosis ?? '').trim();
    // P4-1：改准则必须说清"为什么改"（SkillHone 的批评：只留最终产物 = 丢掉决策历史）
    if (this.requireRevisionDiagnosis && diagnosis.length < 4) {
      throw new Error('修订准则必须写诊断（为什么改，至少 4 个字）；没有诊断的修订不予接受');
    }

    entry.history.push({
      content: entry.content,
      replacedAt: this.clock(),
      ...(diagnosis.length === 0 ? {} : { diagnosis }),
      ...(meta?.evidence === undefined || meta.evidence.trim().length === 0
        ? {}
        : { evidence: meta.evidence.trim() }),
      outcome: `helpful=${entry.helpful} harmful=${entry.harmful}`,
    });
    entry.content = next;
    entry.updatedAt = this.clock();
    return true;
  }

  /** 设置适用边界（什么情况下不适用）。返回是否成功。 */
  setBoundary(id: string, envs: readonly string[]): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    const clean = envs.map((value) => String(value).trim()).filter((value) => value.length > 0);
    entry.boundaryEnvs = clean;
    entry.updatedAt = this.clock();
    return true;
  }

  /** 记录一次使用反馈（ACE 的双向计数）。 */
  mark(id: string, kind: 'helpful' | 'harmful', amount = 1): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    if (kind === 'helpful') entry.helpful += Math.max(0, amount);
    else entry.harmful += Math.max(0, amount);
    entry.updatedAt = this.clock();

    // 坏条目的伤害大于好条目的收益（ACE：噪声反射 66.7 < 基线 70.7），
    // 所以 harmful 到阈值直接退场，不靠人记得去点。
    if (entry.harmful >= 3 && entry.harmful > entry.helpful) {
      entry.status = 'retired';
      entry.note = '有害标记过多，自动退场';
    }
    return true;
  }

  /* ------------------------------ 三道约束 ------------------------------ */

  /**
   * 设置某条准则的三道约束开关。
   *
   * 默认全关：准则本身就是给模型的提醒，强制是例外而非常态。
   */
  setFlags(
    id: string,
    flags: { guard?: boolean; enforce?: boolean; audit?: boolean; trigger?: string; required?: string; when?: string },
  ): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    if (flags.guard !== undefined) entry.guard = flags.guard;
    if (flags.enforce !== undefined) entry.enforce = flags.enforce;
    if (flags.audit !== undefined) entry.audit = flags.audit;
    if (flags.trigger !== undefined) entry.trigger = flags.trigger.slice(0, 200);
    if (flags.required !== undefined) entry.required = flags.required.slice(0, 200);
    if (flags.when !== undefined) entry.when = flags.when.slice(0, 60);
    entry.updatedAt = this.clock();
    return true;
  }

  /**
   * 重算所有条目的证据链状态。
   *
   * 源记忆被取代 / 删除 / 归档后调用。复杂度 O(条款数 × 来源数)，几百条无压力。
   * 返回状态有变化的条目 id。
   */
  recheckEvidence(now: number = this.clock()): string[] {
    const changed: string[] = [];
    for (const entry of this.data.entries) {
      if (entry.sourceIds.length === 0) continue;
      const supported: string[] = [];
      const orphaned: string[] = [];
      for (const sourceId of entry.sourceIds) {
        if (this.isSourceAlive === undefined || this.isSourceAlive(sourceId)) supported.push(sourceId);
        else orphaned.push(sourceId);
      }
      const status: EvidenceState['status'] =
        orphaned.length === 0 ? 'intact' : supported.length === 0 ? 'orphaned' : 'weakened';
      const before = entry.evidence?.status;
      entry.evidence = { supported, orphaned, status, checkedAt: now };
      // orphaned 的条目自动退出注入，但不删除——前提恢复后会自动回来
      if (status === 'orphaned' && entry.status === 'active') {
        entry.note = '证据链断裂：所有来源记忆都已失效，待复核';
      } else if (status !== 'orphaned' && entry.note.startsWith('证据链断裂')) {
        entry.note = '';
      }
      if (before !== status) changed.push(entry.id);
    }
    return changed;
  }

  /**
   * 条目的有效分值——注入排序用。
   *
   * 依据：
   * - ACE / ExpeL：**计数来自实际使用结果**，不是手填
   * - ReasoningBank：判官只有 72.7% 准确，但 70–90% 噪声下性能不敏感
   *   → 所以样本不足时不给强判断，用 Beta 先验收缩
   * - TMS：证据链断裂的条目要沉下去
   */
  effectiveScore(entry: PlaybookEntry): number {
    const u = entry.usage ?? EMPTY_USAGE;
    // Beta(1,1) 先验 + 样本量收缩：n=0 时给中性分 5（而不是 0）。
    // 原来的公式 0 样本 = 0 分，导致**新条目永远排最后**，
    // 活跃条目到上限时反而先淘汰刚加入的那条。
    const good = u.appliedGood;
    const bad = u.appliedBad + u.userCorrected;
    const n = good + bad;
    const ratio = (good + 1) / (n + 2);
    const feedback = 0.5 + (ratio - 0.5) * (n / (n + 2));
    const base = 10 * feedback;
    // 老字段兜底：必须 clamp。
    // 不 clamp 的话 20 次 helpful 就是 +20，彻底压过 base 上限 10，
    // 老条目会永久霸榜——这正是"计数淘汰"要避免的。
    const legacy = Math.max(-3, Math.min(3, entry.helpful - entry.harmful * 2));
    // 证据链：orphaned 沉底但不删除（render 会直接过滤掉它）。
    // 用有界惩罚而不是 -100，避免 legacy 很大时惩罚失效。
    const evidencePenalty =
      entry.evidence?.status === 'orphaned' ? -20 : entry.evidence?.status === 'weakened' ? -5 : 0;
    return base + legacy + evidencePenalty;
  }

  /**
   * MAGE-01：新近度加成。
   *
   * 依据 MAGE（arXiv:2605.10064）式 (1)：
   *   s(t) = n_fail(t) + λ·(k − k_last(t)),  λ > 0
   * 定理 2（Bounded Coverage Gap）的证明关键：冷门条目隔 g 轮后 s ≥ λg，
   * 只要 λg 超过热门条目的上限，它就一定被选中。
   *
   * **语义反转**：MAGE 的 n_fail 是「失败次数，越多越该补」，
   * 我们的 effectiveScore 是「越好分越高，越高越该用」。方向相反，
   * 所以不能照搬 `+λ·recency`。我们这里 recency 加成只做一件事：
   * **保证久未注入的条目有机会被检验**，不追求压倒高价值条目。
   *
   * 参数（E3，按我们自己的分数区间定）：
   * - effectiveScore 区间约 [-3, 13]（base 0-10 + legacy -3~3）
   * - λ = 0.4，隔 10 轮 +4（够追平 legacy=3 的条目）
   * - 上限 4：再久也不超过，避免冷门条目无脑霸榜
   */
  private recencyBonus(entry: PlaybookEntry, currentTurn?: number): number {
    if (currentTurn === undefined || !Number.isFinite(currentTurn)) return 0;
    const last = entry.lastInjectedTurn ?? 0;
    const gap = Math.max(0, currentTurn - last);
    return Math.min(RECENCY_BONUS_CAP, RECENCY_LAMBDA * gap);
  }

  /**
   * MAGE-01：记录这批准则在本轮被注入了，供下一轮算 recency。
   *
   * 为什么不放在 render 里做：render 必须保持纯函数（历史教训：
   * 渲染里写盘会让面板轮询也产生副作用）。所以由调用方在注入完成后回写。
   *
   * 返回实际更新的条数（0 表示没有匹配的条目，不静默当成功）。
   */
  markInjected(ruleIds: readonly string[], turn: number): number {
    if (!Number.isFinite(turn) || ruleIds.length === 0) return 0;
    let changed = 0;
    for (const id of ruleIds) {
      const entry = this.entryRef(id);
      if (entry === undefined) continue;
      // 只前进不后退：乱序回写（并发/补写）不会把已记录的时间顶回过去
      if (entry.lastInjectedTurn !== undefined && entry.lastInjectedTurn >= turn) continue;
      entry.lastInjectedTurn = turn;
      entry.updatedAt = this.clock();
      changed += 1;
    }
    if (changed > 0) {
      this.renderCache.clear();
      void this.flush();
    }
    return changed;
  }

  /**
   * 弱准则自动升正（2026-12-02）。
   *
   * 依据：tentative 条目现在会轮转试运行（见 renderDetailed 的 trial 逻辑）。
   * 试运行攒到 implicitOk ≥ TENTATIVE_UPLIFT_IMPLICIT 且零纠正零差评，
   * 说明这条在真实对话里站得住，升为正式准则（不再 tentative）。
   *
   * 为什么用 implicitOk 而不是 appliedGood 作升正依据：
   *   implicitOk 是「跟着做了且没被反驳」的弱信号，数量多、能反映真实使用；
   *   appliedGood 要用户明确确认，极其罕见，拿它当门槛等于永远不升。
   * 所以用 implicitOk 升正、用 appliedBad/userCorrected 一票否决——保守组合。
   */
  promoteTentative(minImplicit: number = TENTATIVE_UPLIFT_IMPLICIT): { promoted: string[] } {
    const promoted: string[] = [];
    for (const entry of this.data.entries) {
      if (entry.status !== 'active' || entry.tentative !== true) continue;
      const u = entry.usage ?? EMPTY_USAGE;
      if ((u.implicitOk ?? 0) < minImplicit) continue;
      // 一票否决：被用户纠正过、或明确判过差评，就不升
      if ((u.appliedBad ?? 0) > 0 || (u.userCorrected ?? 0) > 0) continue;
      entry.tentative = undefined;
      entry.note = `自动升正：试运行期间隐含应用 ${u.implicitOk} 次，无纠正无差评`;
      entry.updatedAt = this.clock();
      promoted.push(entry.id);
    }
    if (promoted.length > 0) {
      this.renderCache.clear();
      void this.flush();
    }
    return { promoted };
  }

  /**
   * 手动强制升正单条弱准则（2026-12-04）。
   *
   * 为什么不复用 promoteTentative 的阈值：那条要攒够 implicitOk 才升，
   * 而刚上线的弱准则 implicitOk=0，用户等不了几十轮。
   * 用户看一眼内容觉得对，就该能立刻让它生效——判断权归用户，不归计数器。
   *
   * 只允许对 active + tentative 的条目操作：
   *   - pending（没审过）不走这里，该走 accept()
   *   - 已 retired / rejected 的不能靠这个复活，该走 revive()
   */
  forcePromote(id: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    if (entry.status !== 'active' || entry.tentative !== true) return false;
    entry.tentative = undefined;
    entry.note = '手动升正：用户确认后立即生效（未经试运行积累）';
    entry.updatedAt = this.clock();
    this.renderCache.clear();
    void this.flush();
    return true;
  }

  /** 一键升正全部弱准则（面板「全部升正」按钮用）。 */
  forcePromoteAll(): { promoted: string[]; skipped: string[] } {
    const promoted: string[] = [];
    const skipped: string[] = [];
    for (const entry of this.data.entries) {
      if (entry.status !== 'active' || entry.tentative !== true) {
        if (entry.tentative === true) skipped.push(entry.id);
        continue;
      }
      entry.tentative = undefined;
      entry.note = '手动升正：用户一键确认后立即生效';
      entry.updatedAt = this.clock();
      promoted.push(entry.id);
    }
    if (promoted.length > 0) {
      this.renderCache.clear();
      void this.flush();
    }
    return { promoted, skipped };
  }

  /** 当前还挂着 tentative 的条目（面板要显示「有几条待确认」）。 */
  tentativeEntries(): PlaybookEntry[] {
    return this.data.entries.filter((entry) => entry.tentative === true);
  }

  /**
   * 分项打标。
   *
   * 只有 appliedGood / appliedBad / userCorrected 会影响降级判断——
   * missed 记的是检索问题，不该算到准则头上。
   */
  markUsage(id: string, kind: UsageKind, trace = '', source: UsageSource = 'system'): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    const usage = entry.usage ?? { ...EMPTY_USAGE };
    // 模型自报的「好/差」不碰主计数器——它只会落在 selfApplied* 里。
    // 这样即使在实现层面被滥用，也推不动准则的生死。
    if (source === 'self' && (kind === 'appliedGood' || kind === 'appliedBad')) {
      const key = kind === 'appliedGood' ? 'selfAppliedGood' : 'selfAppliedBad';
      usage[key] = (usage[key] ?? 0) + 1;
      if (trace.length > 0) usage.lastTrace = `[自报] ${trace.slice(0, 116)}`;
      entry.usage = usage;
      entry.updatedAt = this.clock();
      return true;
    }
    usage[kind] = (usage[kind] ?? 0) + 1;
    if (trace.length > 0) usage.lastTrace = trace.slice(0, 120);
    entry.usage = usage;
    entry.updatedAt = this.clock();

    // 降级门槛（ReasoningBank 的噪声结论）：样本够 + 好评率低才降级。
    //
    // MOD-11：弱的隐式正信号在这里起**缓冲**作用，不是直接当正分。
    // 规则：**3 次 implicitOk 抵 1 次 appliedBad**。
    // 为什么不能直接加进 good：那等于给弱信号刷分的通道（wireheading）。
    // 为什么必须让它有点用：一条「每次注入都没出事、但也从没被明确夸过」的准则，
    // 若被纯强负信号一票否决，会误杀——而它恰恰可能是沉默但正确的那类。
    const good = usage.appliedGood;
    const weakOk = usage.implicitOk ?? 0;
    const rawBad = usage.appliedBad + usage.userCorrected;
    const bad = Math.max(0, rawBad - Math.floor(weakOk / 3));
    const samples = good + bad;
    if (samples >= 5 && good / samples < 0.3) {
      if (this.isEvidenceProtected(entry)) {
        // **证据门控（CPE）**：用户亲自确认过、且证据链完好的条目，
        // 不许被「自动打分」退场。理由是能力侵蚀研究里最直接的一条：
        // 高证据知识被低置信度的自动信号驱逐，是「越学越差」的主要途径。
        // 遇到这种情况只标注，让人来裁决。
        entry.note = `实测好评率偏低（${good}/${samples}），但证据完好，按证据门控保留（需人工裁决）`;
      } else {
        entry.status = 'retired';
        entry.note =
          weakOk > 0
            ? `实测好评率过低（${good}/${samples}，其中 ${weakOk} 次弱正已抵扣 ${Math.floor(weakOk / 3)} 次负信号），自动退场`
            : `实测好评率过低（${good}/${samples}），自动退场`;
      }
    }
    return true;
  }

  /**
   * 是否受证据门控保护。
   *
   * 判据只有两条，都可代码判定（不让模型自评）：
   *   1. 来源是用户（origin === 'human'）——人说过的话不该被统计噪声推翻；
   *   2. 证据链完好或没有证据链（undefined 视为未建立，不惩罚）。
   * 证据链已 weakened / orphaned 的**不**保护——它的支撑确实没了。
   */
  isEvidenceProtected(entry: PlaybookEntry): boolean {
    if (entry.origin !== 'human') return false;
    if (entry.evidence === undefined) return true;
    return entry.evidence.status === 'intact';
  }

  /**
   * 证据强度（confidence）——冲突裁决的依据。
   *
   * 由**代码算**，不让模型自报（LeAP：层级由代码控制，而非模型输出）。
   *
   * 设计原则：**已验证 > 未验证，而不是新 > 旧**（AGM / veritas 的核心立场）。
   *   human + 证据完好 = 1.0（用户确认过，最高）
   *   agent（AI 记录、人确认过）= 0.6
   *   auto（模型自产）= 0.4
   * 证据链部分失效 ×0.7，完全失效 ×0.2。
   */
  confidenceOf(entry: PlaybookEntry): number {
    const tier = entry.origin === 'human' ? 1 : entry.origin === 'agent' ? 0.6 : 0.4;
    const evidence =
      entry.evidence === undefined
        ? 1
        : entry.evidence.status === 'intact'
          ? 1
          : entry.evidence.status === 'weakened'
            ? 0.7
            : 0.2;
    return Number((tier * evidence).toFixed(3));
  }

  /**
   * 用时可复用等级（SEU：selective experience use）。
   *
   * 依据 PATH-Bench：检索到的经验**在使用时逐条判断**怎么用——
   * preserve（可直接复用）/ abstract（只取高层模式）/ ignore（忽略），
   * 这一层判断让 FGT 最多降 16.84pp，且不动记忆库本身，是最便宜的抗负迁移。
   *
   * 我们的三档：
   *   reusable  证据完好 + 用户确认 → 可以直接套用
   *   reference 来源是 AI 或样本不足 → 只借鉴思路，别当铁律
   *   doubtful  证据部分失效 / 未决冲突 / 实测差评 → 提出来时标明不确定
   */
  usageHint(entry: PlaybookEntry): 'reusable' | 'reference' | 'doubtful' {
    // 有反证：实测差评明显多于好评
    const u = entry.usage ?? EMPTY_USAGE;
    const bad = u.appliedBad + u.userCorrected;
    if (bad >= 2 && bad > u.appliedGood) return 'doubtful';
    // 证据链部分失效 / 未决冲突 → 存疑
    if (entry.evidence?.status === 'weakened' || entry.evidence?.status === 'orphaned') return 'doubtful';
    if (entry.conflictGroupId !== undefined) return 'doubtful';
    // 用户确认过的才算「可直接复用」；AI 来源一律先当参考
    if (entry.origin === 'human') return 'reusable';
    return 'reference';
  }

  /** 设置证据来源（sourceIds），调用方随后应重算证据链。 */
  setSourceIds(id: string, sourceIds: string[]): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    const valid = sourceIds.filter((x) => x.length > 0);
    entry.sourceIds = [...new Set(valid)];
    entry.updatedAt = this.clock();
    return true;
  }

  /** 设置归属主题（多对多，空数组 = 未归类）。 */
  setTopics(id: string, topicIds: string[]): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.topicIds = [...new Set(topicIds.filter((t) => t.length > 0))];
    entry.updatedAt = this.clock();
    return true;
  }

  /** 记一次违反。 */
  recordViolation(id: string, now: number = this.clock()): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.violations += 1;
    entry.lastViolationAt = now;
    return true;
  }

  /**
   * 校验一次工具调用。
   *
   * 规则：`trigger` 匹配「工具名 + 参数 JSON」→ 这条准则适用；
   * 适用时 `required` 必须也匹配，否则算违反。
   * 只有 `trigger` 非空的条目参与判定——否则每条准则都会命中所有调用。
   *
   * 纯函数，不写盘：调用方决定是拒绝（enforce）还是只记录（audit）。
   */
  checkToolCall(text: string): { blocked: PlaybookEntry[]; violated: PlaybookEntry[] } {
    const blocked: PlaybookEntry[] = [];
    const violated: PlaybookEntry[] = [];
    for (const entry of this.active()) {
      if (entry.trigger.trim().length === 0) continue;
      if (!entry.enforce && !entry.audit) continue;
      const trigger = safeRegex(entry.trigger);
      if (trigger === null || !trigger.test(text)) continue;
      // required 留空表示「只要触发就算违反」（例如某类操作整体禁止）
      const required = entry.required.trim().length === 0 ? null : safeRegex(entry.required);
      const satisfied = required === null ? false : required.test(text);
      if (satisfied) continue;
      violated.push(entry);
      if (entry.enforce) blocked.push(entry);
    }
    return { blocked, violated };
  }

  /**
   * 自查清单：勾了「自查」的条目会渲染到注入文本最前面。
   *
   * 内容很少（通常一两条），目的是让模型在动手前显式确认，而不是把长清单塞进上下文。
   */
  renderSelfCheck(now: number = this.clock()): string {
    const list = this.active(now).filter((entry) => entry.guard);
    if (list.length === 0) return '';
    const lines = list.map((entry) => `- [${entry.id}] ${entry.content}`).join('\n');
    // 「仅当真要做事」这半句是必须的：不加的话，用户只说一句「你好」，
    // 模型也会把整套发版流程当自查项念一遍——这是实测出来的最重的「人机味」。
    return (
      '【开工前自查】**仅当这一轮确实要动手做事时**，先确认适用哪几条并在回复里点名；\n' +
      '如果用户只是打招呼、闲聊、聊状态，**不要自查、不要点名、不要提以下任何一条**。\n' +
      `${lines}`
    );
  }

  /* ------------------------------ 渲染 ------------------------------ */

  /**
   * 渲染成注入文本。
   *
   * 格式照 ACE：`[ctxt-00001] helpful=2 harmful=0 :: 正文`——
   * 模型可以点名引用，我们才能回写计数。
   */
  /**
   * 渲染成注入文本。
   *
   * 分组优先级：**有主题就按主题分组**，没主题退回按 section（约定/坑/状态）。
   *
   * 为什么按主题：调研发现业界主流是「主题路由 + 主题摘要注入」。
   * 按主题分组后，模型能先判断当前任务属于哪个主题，只采用相关准则——
   * 而不是 12 条准则不分场合全塞进来。
   *
   * @param topicName 把 topicId 解析成显示名的回调；不传则按 section 分组。
   */
  render(now: number = this.clock(), budget?: number, topicName?: (id: string) => string | undefined): string {
    return this.renderDetailed(now, budget, topicName).text;
  }

  /**
   * 同 render，但额外返回被预算挤掉的条数。
   *
   * 低分条目（helpful−harmful×2 靠后）在预算紧张时会被静默丢弃——
   * 调用方据此在注入文本里补一句「另有 N 条省略」，避免用户以为准则丢了。
   */
  renderDetailed(
    now: number = this.clock(),
    budget?: number,
    topicName?: (id: string) => string | undefined,
    filter?: (entry: PlaybookEntry) => boolean,
    /**
     * MAGE-01：当前轮次号。传了才启用新近度加成。
     *
     * 加了它之后，久未被注入的准则在排序里获得 `min(4, 0.4×间隔)` 加成，
     * 目的是打破「从没注入 → 分数追不上 → 永远不注入」的死锁。
     * **不传就完全保持旧行为**（所有调用方默认不受影响）。
     */
    currentTurn?: number,
  ): { text: string; omitted: number; ruleIds: string[] } {
    const maxChars = Math.max(120, Math.round(budget ?? this.maxChars));
    // 证据链断裂的条目不注入——但不是删除，前提恢复后它会自动回来
    // filter 用于主题隔离：只注入当前任务相关主题的条目（ACL 2026, 1770：窄示例会外溢）
    const eligible = this.active(now)
      .filter((entry) => entry.evidence?.status !== 'orphaned')
      .filter((entry) => (filter === undefined ? true : filter(entry)));

    // 正式条目：每轮都参与（弱准则除外）。
    const firm = eligible.filter((entry) => entry.tentative !== true);

    // 弱准则试运行（2026-12-02 修死锁）。
    //
    // 原来这里是一条 `.filter((entry) => entry.tentative !== true)`，把弱准则挡死，
    // 依据是 2026-11-19「一次纠正不等于永久规矩」——那个意图是对的。
    // 但硬过滤让它永远拿不到 implicitOk 反馈，而升正恰恰要看 implicitOk，
    // 于是死锁：不注入 → 没反馈 → 永不升正 → 永不注入。
    //
    // 现在改成轮转：每 TENTATIVE_TRIAL_EVERY 轮，挑最久没注入的
    // TENTATIVE_TRIAL_MAX 条试运行一次。拿到反馈后 promoteTentative() 自动升正。
    // 不传 currentTurn 的调用方（面板预览等）保持旧行为——完全不试运行。
    const tentativePool = eligible
      .filter((entry) => entry.tentative === true)
      .sort((a, b) => (a.lastInjectedTurn ?? 0) - (b.lastInjectedTurn ?? 0));
    const trial =
      currentTurn !== undefined &&
      tentativePool.length > 0 &&
      currentTurn > 0 &&
      currentTurn % TENTATIVE_TRIAL_EVERY === 0
        ? tentativePool.slice(0, TENTATIVE_TRIAL_MAX)
        : [];

    const active = [...firm, ...trial];
    if (active.length === 0) return { text: '', omitted: 0, ruleIds: [] };

    const score = (entry: PlaybookEntry): number => this.effectiveScore(entry);
    // MAGE-01：注入排序专用——基础分 + 新近度加成。
    // 不能改 effectiveScore 本身：它还被 active 排序、淘汰判断共用，
    // 加 recency 会污染那些语义（淘汰最弱的准则不该受注入间隔影响）。
    const scoreForInject = (entry: PlaybookEntry): number =>
      score(entry) + this.recencyBonus(entry, currentTurn);
    // 用主题分组：每个条目挂在它的第一个主题下；没有主题的进「未归类」
    const groups = new Map<string, { title: string; list: PlaybookEntry[] }>();
    for (const entry of active) {
      const topicId = entry.topicIds[0];
      const name = topicId === undefined ? undefined : topicName?.(topicId);
      const key = name ?? (topicId === undefined ? '__inbox__' : topicId);
      const title = name ?? (topicId === undefined ? '未归类' : topicId);
      const group = groups.get(key) ?? { title, list: [] };
      group.list.push(entry);
      groups.set(key, group);
    }

    const blocks: string[] = [];
    // 记录**实际注入**的准则 id——注入快照要用它回写反馈
    const emittedIds: string[] = [];
    let used = 0;
    let total = 0;

    // MAGE-01：**组也要按最高分排序**。
    //
    // 上一轮失败的关键：只做组内提权没用——组按插入顺序处理，
    // 未归类组排最后，字符预算耗尽时整组被跳过，ctxt-00010/11 永远进不来。
    // 冷门条目拿到 recency 加成后组最高分变高，组才会被提前处理。
    const orderedGroups = [...groups.values()].sort((a, b) => {
      const maxA = a.list.reduce((m, e) => Math.max(m, scoreForInject(e)), Number.NEGATIVE_INFINITY);
      const maxB = b.list.reduce((m, e) => Math.max(m, scoreForInject(e)), Number.NEGATIVE_INFINITY);
      return maxB - maxA;
    });
    for (const group of orderedGroups) {
      const list = group.list.sort((a, b) => scoreForInject(b) - scoreForInject(a));
      if (list.length === 0) continue;

      const lines: string[] = [];
      const header = `## ${group.title}`;
      let blockChars = header.length + 1;
      for (const entry of list) {
        if (lines.length >= this.maxPerSection) break;
        if (total >= this.maxEntries) break;
        // 来源等级翻译成措辞：human 直接陈述，agent 标「AI 记录待核实」。
        // auto 不标注——它根本进不了 active，不会出现在这里。
        const originMark = entry.origin === 'agent' ? '（AI 记录，待核实）' : '';
        const evidenceMark = entry.evidence?.status === 'weakened' ? '（证据已部分失效）' : '';
        // 准入标注：只标非「可复用」的——大多数条目没有标记本身就是信息，
        // 「没标记 = 可放心用」，这样也更省预算。
        const hint = this.usageHint(entry);
        // 适用边界：有就带上，让人知道这条不该被到处套用
        const boundaryMark =
          (entry.boundaryEnvs ?? []).length > 0 ? `（不适用于：${entry.boundaryEnvs!.join('、')}）` : '';
        const hintMark = hint === 'doubtful' ? '[存疑]' : hint === 'reference' ? '[仅参考]' : '';
        // 未决冲突必须让模型看见——静默选一条等于丢掉分歧
        const conflictMark =
          entry.conflictGroupId === undefined ? '' : `（与同组条目存在未决分歧，${entry.conflictGroupId}）`;
        const line =
          entry.when.length > 0
            ? `- [${entry.id}] helpful=${entry.helpful} harmful=${entry.harmful} :: ${entry.when}：${entry.content}${boundaryMark}${hintMark}${originMark}${evidenceMark}${conflictMark}`
            : `- [${entry.id}] helpful=${entry.helpful} harmful=${entry.harmful} :: ${entry.content}${boundaryMark}${hintMark}${originMark}${evidenceMark}${conflictMark}`;
        if (used + blockChars + line.length + 1 > maxChars) {
          // 预算不够时，至少保证每组有一条
          if (lines.length === 0) {
            const trimmed = line.length > 80 ? `${line.slice(0, 77)}…` : line;
            lines.push(trimmed);
            emittedIds.push(entry.id);
            blockChars += trimmed.length + 1;
            total += 1;
          }
          break;
        }
        lines.push(line);
        emittedIds.push(entry.id);
        blockChars += line.length + 1;
        total += 1;
      }
      if (lines.length === 0) continue;
      if (used + blockChars > maxChars) break;
      blocks.push(`${header}\n${lines.join('\n')}`);
      used += blockChars + 1;
    }

    // 按**实际渲染出来的行数**算省略，不能按 total——被整组丢弃的条目已计过 total，
    // 那样会算成 omitted=0，用户看到「少了条目」却没有任何提示。
    const emitted = blocks.reduce((sum, block) => sum + (block.match(/^- \[ctxt/gm)?.length ?? 0), 0);
    return { text: blocks.join('\n\n'), omitted: Math.max(0, active.length - emitted), ruleIds: emittedIds };
  }

  /**
   * 把渲染结果包成可注入的段落；空准则本返回空串，由调用方回退 digest。
   *
   * **maxChars 是整段的总预算**，不是正文预算——自查块、标题、尾注都要先扣掉，
   * 否则总长度会超（实测过 619 > 600）。正文按剩余额度渲染。
   */
  /**
   * 索引模式：只输出「id + 一句话摘要」，正文留给 cognition_recall 取。
   *
   * 依据：Anthropic《The components of agent memory》——注入层只放索引
   * （Claude Code 只加载 MEMORY.md 前 200 行 / 25 KB），正文放在下层按需读。
   * 好处是注入 token 大幅下降；代价是多一步工具调用，所以默认关闭，等实测再定。
   */
  /**
   * 索引模式：只给 id + 标题，正文靠 `cognition_recall` 取。
   *
   * OPS-05：同时返回**实际列入**的 id。原来这里有两个不一致：
   * - 正文（本方法）过滤了 `orphaned`，但 `renderSectionCached` 算 ruleIds 用的
   *   `active` **只过滤了 input.filter**，没过滤 orphaned/tentative → **记录多报**；
   * - 正文**不接受 filter**，所以主题隔离在索引模式下失效，而 ruleIds 又应用了 filter
   *   → 两边描述的不是同一批。
   * 现在正文和 id 出自同一个 `active` 过滤链，原子一致。
   */
  private renderIndexOnlyWithIds(
    now: number = this.clock(),
    topicName?: (id: string) => string | undefined,
    filter?: (entry: PlaybookEntry) => boolean,
    /**
     * MAGE-01 的轮次号。**索引模式不用它**——索引没有条数/预算截断，
     * 所有 active 条目都会输出，不存在「冷门条目被截掉」的死锁。
     * 只为跟 renderSectionWithIds 保持同一签名，方便缓存层统一透传。
     */
    _currentTurn?: number,
  ): { section: string; ruleIds: string[] } {
    const active = this.active(now)
      .filter((entry) => entry.evidence?.status !== 'orphaned')
      .filter((entry) => entry.tentative !== true)
      .filter((entry) => (filter === undefined ? true : filter(entry)));
    if (active.length === 0) return { section: '', ruleIds: [] };
    const header = '【工作准则·索引】（正文用 cognition_recall 按 id 取；这里只给标题）';
    const ordered = active
      .map((entry) => ({ entry, score: this.effectiveScore(entry) }))
      .sort((a, b) => b.score - a.score)
      .map(({ entry }) => entry);
    const lines = ordered.map((entry) => {
      const topic = entry.topicIds[0] === undefined ? '' : topicName?.(entry.topicIds[0]);
      const label = entry.content.replace(/\s+/g, ' ').slice(0, 46);
      return `- [${entry.id}] ${label}${topic === undefined ? '' : `（${topic}）`}`;
    });
    return {
      section: `${header}\n${lines.join('\n')}`,
      ruleIds: ordered.map((entry) => entry.id),
    };
  }

  renderIndexOnly(now: number = this.clock(), topicName?: (id: string) => string | undefined): string {
    return this.renderIndexOnlyWithIds(now, topicName, undefined).section;
  }
  /**
   * 同时返回渲染文本和**实际展开**的准则 id（OPS-05）。
   *
   * 为什么要拆出来：原来 `renderSectionCached` 是这么算的——
   *
   * ```ts
   * const detailed = this.renderDetailed(now, undefined, ...);  // budget=undefined，不截断
   * const section  = this.renderSection(now, ...);              // 内部有 maxChars 预算，会截断
   * const ruleIds  = [...detailed.ruleIds];                     // ← 用的是不截断那次
   * ```
   *
   * 两次渲染的预算不一样：`renderDetailed` 不截断时 `ruleIds` 是**全部 active**，
   * 而 `section` 里因为 `maxChars` 只放得下一部分，其余进了 `omitted`。
   * 于是**记进 injectionLog 的 ruleIds 包含根本没进正文的准则**——
   * 归因链从源头就错了：某条准则被记成「注入过」，实际模型从没看见。
   *
   * 依据：
   * - 《Context Truncation — Wire-Level Debrief》：`the steps[] observation log —
   *   which is NOT what the model receives`，`the observation preview is a different
   *   record`——同构问题，它用 wire proxy 抓真实 payload 才定位到。
   * - 《Logging requirements — the audit-trail minimum》：`If it is not logged, it did
   *   not happen`；`Every decision and every action leaves exactly one record ...
   *   never reconstructed after the fact`。
   * - VERUM（Governance Tuple）：审计轨迹必须反映 `what the system actually did
   *   rather than what it claims to have done`。
   *
   * 所以这里让**文本和 id 出自同一次渲染**，两者原子一致。
   */
  private renderSectionWithIds(
    now: number = this.clock(),
    topicName?: (id: string) => string | undefined,
    filter?: (entry: PlaybookEntry) => boolean,
    currentTurn?: number,
  ): { section: string; ruleIds: string[] } {
    const selfCheck = this.renderSelfCheck(now);
    const header = '【工作准则】（由记忆蒸馏，累计 helpful/harmful）';
    // 尾注顺带告诉模型怎么回写使用效果——不写这句，分项计数永远是 0。
    const footer =
      '（用到某条时按 appliedGood/appliedBad/missed 回写；细节调 cognition_recall。）';
    const hasBody = this.active(now).length > 0;

    // 固定开销：各段之间的分隔符 \n\n 也算进去
    const overhead =
      (selfCheck.length > 0 ? selfCheck.length + 2 : 0) +
      (hasBody ? header.length + 2 + footer.length : 0);

    // 给「另有 N 条省略」预留空间，否则提示自己会把总长顶出预算
    const hintReserve = 32;
    const detail = hasBody
      ? this.renderDetailed(now, this.maxChars - overhead - hintReserve, topicName, filter, currentTurn)
      : { text: '', omitted: 0, ruleIds: [] as string[] };
    const body = detail.text;
    const omittedHint = detail.omitted > 0 ? `（另有 ${detail.omitted} 条准则因预算省略）` : '';
    if (body.length === 0 && selfCheck.length === 0) return { section: '', ruleIds: [] };

    const parts: string[] = [];
    if (selfCheck.length > 0) parts.push(selfCheck);
    if (body.length > 0) parts.push(`${header}\n${body}${omittedHint === '' ? '' : `\n${omittedHint}`}`);
    parts.push(footer);
    return { section: parts.join('\n\n'), ruleIds: [...detail.ruleIds] };
  }

  renderSection(
    now: number = this.clock(),
    topicName?: (id: string) => string | undefined,
    filter?: (entry: PlaybookEntry) => boolean,
  ): string {
    return this.renderSectionWithIds(now, topicName, filter).section;
  }

  /**
   * 带指纹缓存的渲染（P2）。
   *
   * 为什么只缓存渲染、不缓存"结论"：HarnessesMM 的教训是别重复推理；
   * 但我们没有等价推理链，能安全复用的只有**纯函数渲染结果**。
   * 指纹覆盖所有影响输出的字段——漏一个就会返回过期文本。
   */
  renderSectionCached(input: {
    cacheKey: string;
    now?: number;
    topicName?: (id: string) => string | undefined;
    filter?: (entry: PlaybookEntry) => boolean;
    indexOnly?: boolean;
    currentTurn?: number;
  }): { section: string; ruleIds: string[]; cached: boolean } {
    const active = this.active(input.now).filter(
      (entry) => input.filter === undefined || input.filter(entry),
    );
    const fp = [
      String(input.indexOnly === true),
      String(input.currentTurn ?? ''),
      String(this.maxChars),
      String(this.maxEntries),
      ...active
        .map((entry) =>
          [
            entry.id,
            entry.status,
            entry.content,
            entry.helpful,
            entry.harmful,
            entry.origin,
            entry.evidence?.status ?? '',
            entry.conflictGroupId ?? '',
            entry.when,
            (entry.boundaryEnvs ?? []).join(','),
            entry.updatedAt,
          ].join('~'),
        )
        .sort(),
    ].join('|');

    const hit = this.renderCache.get(input.cacheKey);
    if (hit !== undefined && hit.fp === fp) {
      return { section: hit.section, ruleIds: [...hit.ruleIds], cached: true };
    }

    // OPS-05：section 和 ruleIds 必须出自**同一次渲染**。
    // 原来这里是 `renderDetailed(now, undefined, ...)` 算 id、`renderSection` 算正文，
    // 前者不截断、后者按 maxChars 截断，导致 ruleIds 多报没进正文的准则。
    const rendered =
      input.indexOnly === true
        ? this.renderIndexOnlyWithIds(input.now, input.topicName, input.filter, input.currentTurn)
        : this.renderSectionWithIds(input.now, input.topicName, input.filter, input.currentTurn);
    const section = rendered.section;
    const ruleIds = [...rendered.ruleIds];

    this.renderCache.set(input.cacheKey, { fp, section, ruleIds: [...ruleIds] });
    return { section, ruleIds, cached: false };
  }

  /** 清缓存（改文件/恢复/测试时用）。 */
  clearRenderCache(): void {
    this.renderCache.clear();
  }

  /* ------------------------------ 内部 ------------------------------ */

  private entryRef(id: string): PlaybookEntry | undefined {
    return this.data.entries.find((entry) => entry.id === id);
  }

  private nextId(): string {
    this.seq += 1;
    return `ctxt-${String(this.seq).padStart(5, '0')}`;
  }

  private markActive(id: string): void {
    const entry = this.entryRef(id);
    if (entry === undefined) return;
    // 人工确认即晋升一级（auto → agent），但绝不跳到 human——human 只能用户手写
    if (entry.origin === 'auto') {
      entry.autoOrigin = true;
      entry.origin = 'agent';
    }
    entry.status = 'active';
    entry.updatedAt = this.clock();
    // 已有 active 条数超限时，淘汰打分最低的
    while (this.active().length > this.maxEntries) {
      const victim = this.worstEntry();
      if (victim === undefined || victim.id === id) break;
      this.markRetired(victim.id, '条目数超限');
    }
  }

  private markRetired(id: string, reason: string): boolean {
    const entry = this.entryRef(id);
    if (entry === undefined) return false;
    entry.status = 'retired';
    entry.note = reason;
    entry.updatedAt = this.clock();
    return true;
  }

  /** 打分最低的 active 条目（helpful − harmful×2，同分取最旧）。 */
  private worstEntry(): PlaybookEntry | undefined {
    const score = (entry: PlaybookEntry): number => this.effectiveScore(entry);
    return this.active()
      .slice()
      .sort((a, b) => score(a) - score(b) || a.updatedAt - b.updatedAt)[0];
  }
}
