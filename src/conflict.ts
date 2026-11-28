/**
 * src/conflict.ts — 判断两条记忆到底是不是「真冲突」（M9-B / CONF-01~03）
 *
 * ## 这个模块要解决的问题
 *
 * 2026-11-28 实测：232 条记忆检出 **221 处「冲突」**，其中「反思:发布流程」占 **205 处（93%）**。
 * 逐条看，**没有一处是真冲突**——全是「同主题的两条不同规定」：
 *
 * ```
 * A: 防夹等安全装置异常时必须停用
 * B: 排查电动门故障应先保障安全，再按顺序判断
 * ```
 *
 * 两条都对，不互斥。让用户在这两条之间选一个保留，**问题的前提就是错的**。
 *
 * 用户的反馈原话：
 * > 「这些东西有很多是你学来的应该你自己判断，我又不懂，还有很多空的不知道为什么记进来了。」
 *
 * ## 依据（四条）
 *
 * **caura `contradiction_detector.py`**（项目，最直接）：
 * > `same_subject (bool): true **ONLY when the candidate and the NEW statement refer to the
 * > SAME real-world entity** (exact name / known alias / role+name in context / unambiguously
 * > resolved pronoun). **false for two people sharing a...**`
 *
 * 我们的 `subject` 是**字符串分类**（`资料:审批规则`），不是实体。
 * 所以「同 subject」**根本不等于「说同一件事」**——这是 221 处假阳性的根源。
 *
 * **SKG-Eval（arXiv:2605.16650）**：
 * > `the contradiction engine evaluates inconsistencies through **progressively weaker regimes**:
 * > (i) explicit polarity contradictions, (ii) directional semantic contradictions,
 * > (iii) structural exclusivity conflicts, and (iv) residual semantic divergence`
 * >
 * > `**High-precision symbolic conflicts, such as explicit negation and antonymic reversal,
 * > are evaluated first.**`
 *
 * **「先高精度符号冲突，后语义分歧」**——这就是本模块的分级结构。
 *
 * **矛盾检测实证（Negation/Numeric/Antonym）**：
 * > `four different types of contradictions: negation, antonyms, numerical, and structural`
 * >
 * > `the best results are obtained with **negation contradiction (F1m = 98%)**,
 * > whereas **structural contradictions obtain the lowest results (F1m = 69%)**`
 *
 * **否定/数值/反义可靠，结构性（同主题）最不可靠。** 这正好解释我们为什么会错。
 *
 * **规则式冲突优先级（arXiv:2508.07742）**：
 * > `a rule-based approach to specifying a **priority relation between conflicting facts**`
 *
 * 支撑「按来源权威自动裁决」。
 *
 * ## 核心设计转变
 *
 * **从「默认是冲突」改成「默认不是冲突」**。
 *
 * 旧判据：同 subject + 相似度 ≥ 0.2 → 冲突（门槛太低，同主题任意两条都能凑）
 * 新判据：**只有命中互斥信号才是冲突**，其余一律不算
 */

/** 冲突的处置方式。 */
export type ConflictKind =
  /** 不算冲突（最常见） */
  | 'not-conflict'
  /** 引擎自己裁决，不问人 */
  | 'auto-resolve'
  /** 才需要人拍板 */
  | 'ask-human';

/** 互斥信号的类型（命中才可能是真冲突）。 */
export type ConflictSignal = 'negation' | 'numeric' | 'direction' | 'similarity';

export interface ConflictVerdict {
  kind: ConflictKind;
  /** 判定理由（写进审计，可追溯） */
  reason: string;
  /** 命中的互斥信号（只有 ask-human 时才有） */
  signal?: ConflictSignal;
  /** auto-resolve 时保留哪一条 */
  keep?: 'left' | 'right';
}

export interface ConflictInput {
  subject: string;
  left: { content: string; source: string; validFrom: number };
  right: { content: string; source: string; validFrom: number };
  /** 内容相似度（0~1），由调用方算好传进来 */
  similarity: number;
}

/* ------------------------------------------------------------------ *
 * 第一级：根本不参与冲突检测
 * ------------------------------------------------------------------ */

/** 这些 subject 是「桶」不是「主题」，里面任意两条都能凑成同主题。 */
const BUCKET_SUBJECTS = new Set(['待归类', '未完成事项', '未分类', '—', '']);

/**
 * 这些前缀的 subject **不参与冲突检测**。
 *
 * - `反思:` —— 反思产物是**思考记录**，不是「当前真值」。
 *   两条反思记录说法不同很正常（不同时间的不同看法），不是需要裁决的矛盾。
 *   实测 205/221 处冲突都来自这里。
 * - `漫游:` —— 语感样本同理（如果以后有）。
 *
 * ⚠️ **注意 `资料:` 不在此列**：外部资料之间确实可能有真冲突（两个版本的规范），
 * 但那些应该**自动裁决**（按时间/权威），而不是「不参与」。见第二级。
 */
const EXCLUDED_SUBJECT_PREFIXES = ['反思:', '漫游:'];

/** 来源权威等级。数字大的更权威。 */
const SOURCE_RANK: Record<string, number> = {
  user: 3,
  agent: 2,
  imported: 1,
};

/** 默认权威等级（未知来源按中档处理，不轻易让它覆盖别人）。 */
const DEFAULT_RANK = 2;

/* ------------------------------------------------------------------ *
 * 第三级：互斥信号（纯正则，零 LLM）
 * ------------------------------------------------------------------ */

/**
 * 肯定性义务词。
 *
 * 注意：不能包含裸「要」（2026-11-28 踩过）。
 * 「不要」里的「要」会被它匹配，导致「不要停用」既是义务又是禁止，
 * 于是「纯禁止」判断失效，真否定冲突识别不出来。
 *
 * 代价是「标题要写故障处理」这类纯口语义务识别不到——可接受：
 * 宁可漏，不可误判（SKG-Eval 说先做高精度符号冲突）。
 */
const OBLIGATION = /(?:必须|应当|应该|需要|务必|一定要)/;

/** 否定性禁止词。 */
const PROHIBITION = /(?:不要|禁止|不能|不得|严禁|不可|别(?!的|人|处|家|个))/;

/** 数值（含单位）：110kV / 0.03A / 3 次 / 22 米 */
const NUMBER_PATTERN = /(\d+(?:\.\d+)?)\s*(kV|KV|kv|V|A|mA|次|米|m|个|条|块|张|天|小时|分钟|%|℃|平方|立方)?/g;

/** 方向性动词（「保留 A」vs「保留 B」这种）。 */
const DIRECTION_PATTERN = /(?:保留|改成|改为|换成|采用|用)/g;

/** 提取文本里的数值（数字 + 单位）。 */
export function extractNumbers(text: string): string[] {
  const out: string[] = [];
  NUMBER_PATTERN.lastIndex = 0;
  let m = NUMBER_PATTERN.exec(text);
  while (m !== null) {
    const num = m[1];
    const unit = m[2] ?? '';
    if (num !== undefined) out.push(`${num}${unit}`);
    m = NUMBER_PATTERN.exec(text);
  }
  return out;
}

/**
 * 检测否定对：一侧有「必须/应当」，另一侧有「不要/禁止」。
 *
 * **依据**：矛盾检测实证里 `negation contradiction (F1m = 98%)` —— 最可靠的一类。
 */
function hasNegationOpposition(left: string, right: string): boolean {
  // ⚠️ 必须要求「**纯**义务 vs **纯**禁止」，不能只看「一侧有必须、另一侧有不能」。
  //
  // 踩过的坑（2026-11-28 实测）：
  //   A: 防夹等安全装置异常时**必须**停用或封控，**不能**为维持运行而短接或屏蔽
  //   B: 排查电动门故障应先保障安全…**不能**直接更换电机
  // 第一版判成「否定对」——但 A 的「不能」修饰「短接」，B 的「不能」修饰「换电机」，
  // 说的根本不是同一件事。
  //
  // 改成「纯」之后：
  //   A 有必须 + 有不能 → 混合，两边都不算
  //   B 只有不能 → 纯禁止
  //   → 不匹配 ✅
  //
  // 而真冲突（必须停用 vs 不要停用）：
  //   A 只有必须 → 纯义务 ✅
  //   B 只有不要 → 纯禁止 ✅
  //   → 匹配 ✅
  const isPureObligation = (t: string): boolean => OBLIGATION.test(t) && !PROHIBITION.test(t);
  const isPureProhibition = (t: string): boolean => PROHIBITION.test(t) && !OBLIGATION.test(t);

  return (
    (isPureObligation(left) && isPureProhibition(right)) ||
    (isPureProhibition(left) && isPureObligation(right))
  );
}

/**
 * 检测数值对：两侧都提到数字，且有同单位但不同值。
 *
 * **为什么要求「同单位」**：110kV 和 3 次 不是冲突，只是提到不同的事物。
 * 只有「同一维度上不同数值」才可能是矛盾（110kV vs 220kV 说同一个站）。
 */
function hasNumericConflict(left: string, right: string): boolean {
  const ln = extractNumbers(left);
  const rn = extractNumbers(right);
  if (ln.length === 0 || rn.length === 0) return false;

  // 按单位分组
  const groupByUnit = (nums: string[]): Map<string, Set<string>> => {
    const map = new Map<string, Set<string>>();
    for (const n of nums) {
      const m = /^(\d+(?:\.\d+)?)(.*)$/.exec(n);
      if (m === null) continue;
      const value = m[1] ?? '';
      const unit = m[2] ?? '';
      if (unit.length === 0) continue; // 没单位的数字太模糊，不判
      const set = map.get(unit) ?? new Set<string>();
      set.add(value);
      map.set(unit, set);
    }
    return map;
  };

  const lg = groupByUnit(ln);
  const rg = groupByUnit(rn);

  for (const [unit, lVals] of lg) {
    const rVals = rg.get(unit);
    if (rVals === undefined) continue;
    // 同单位、两侧都有值、且**不相交**（完全不同的数值）→ 可能矛盾
    let overlap = false;
    for (const v of lVals) if (rVals.has(v)) { overlap = true; break; }
    if (!overlap && lVals.size > 0 && rVals.size > 0) return true;
  }
  return false;
}

/**
 * 检测方向对：两侧都用方向性动词，但指向不同对象。
 *
 * 这是最弱的一类（`structural contradictions F1m = 69%` 那档），
 * 所以只在**相似度已经很高**时才采信。
 */
function hasDirectionalConflict(left: string, right: string): boolean {
  const lMatch = DIRECTION_PATTERN.test(left);
  const rMatch = DIRECTION_PATTERN.test(right);
  // 两侧都有方向动词还不够，必须「像在说同一个位置的不同做法」
  // 判据从简：两侧都命中方向动词 → 交给相似度门槛决定
  return lMatch && rMatch;
}

/* ------------------------------------------------------------------ *
 * 主判定
 * ------------------------------------------------------------------ */

/** 相似度门槛：低于这个**完全不考虑**冲突（SKG-Eval：先精确后模糊）。 */
export const CONFLICT_MIN_SIMILARITY = 0.35;

/** 相似度门槛：高于这个才可能是「说同一件事」。 */
export const CONFLICT_CORE_SIMILARITY = 0.6;

/**
 * 极高相似度门槛：达到这个值本身就是一种「互斥信号」。
 *
 * 实测（2026-11-28，构造样本 + 真实数据）：
 *   同实体不同取值（真冲突）: 0.833 / 0.800 / 0.875
 *   同主题不同规定（假阳性）: 0.200
 *
 * **分离得很干净**。真实 534 对同主题里，≥0.7 只有 1 对，
 * 所以这个信号不会重新引入假阳性。
 *
 * 为什么需要它：有些真冲突**没有任何否定词/数值词/方向词**——
 * 比如「发布窗口：周三」vs「发布窗口：周五」，纯粹是同一实体的两个取值。
 */
export const CONFLICT_VERY_HIGH_SIMILARITY = 0.75;

/**
 * 判断两条记忆是不是真冲突。
 *
 * 判定顺序（**从高精度到低精度**，依据 SKG-Eval）：
 *
 * 1. **桶 / 反思 / 漫游 → 不参与**（连算都不算）
 * 2. **相似度太低 → 不是冲突**（< 0.35）
 * 3. **来源权威不同 → 自动裁决**（user > agent > imported），不问人
 * 4. **命中互斥信号 → 才问人**（否定 > 数值 > 方向）
 * 5. **其余 → 不是冲突**
 */
export function judgeConflict(input: ConflictInput): ConflictVerdict {
  const { subject, left, right, similarity } = input;

  // ===== 1. 桶 / 排除前缀 =====
  if (BUCKET_SUBJECTS.has(subject.trim())) {
    return { kind: 'not-conflict', reason: '桶不是主题（待归类/未完成事项里的条目互相无关）' };
  }
  for (const prefix of EXCLUDED_SUBJECT_PREFIXES) {
    if (subject.startsWith(prefix)) {
      return {
        kind: 'not-conflict',
        reason: `${prefix}* 是思考记录/语感样本，不是「当前真值」，不同时间说法不同不算矛盾`,
      };
    }
  }

  // ===== 2. 相似度门槛 =====
  if (similarity < CONFLICT_MIN_SIMILARITY) {
    return { kind: 'not-conflict', reason: `相似度 ${similarity.toFixed(2)} < ${CONFLICT_MIN_SIMILARITY}，不是同一件事` };
  }

  // ===== 3. 来源权威不同 → 自动裁决 =====
  const lRank = SOURCE_RANK[left.source] ?? DEFAULT_RANK;
  const rRank = SOURCE_RANK[right.source] ?? DEFAULT_RANK;
  if (lRank !== rRank) {
    return {
      kind: 'auto-resolve',
      keep: lRank > rRank ? 'left' : 'right',
      reason: `来源权威不同（${left.source}=${lRank} vs ${right.source}=${rRank}），保留高权威`,
    };
  }

  // ===== 4. 互斥信号 =====
  // 先判否定（F1m=98%，最可靠）
  if (hasNegationOpposition(left.content, right.content)) {
    return {
      kind: 'ask-human',
      signal: 'negation',
      reason: '一侧要求「必须/应当」，另一侧禁止「不要/禁止」——同一件事结论相反',
    };
  }

  // 再判数值（同单位不同值）
  if (hasNumericConflict(left.content, right.content)) {
    return {
      kind: 'ask-human',
      signal: 'numeric',
      reason: '同一单位上出现不同数值——可能是同一条目的不同版本',
    };
  }

  // 最后判方向（最弱，要求相似度已经很高）
  if (similarity >= CONFLICT_CORE_SIMILARITY && hasDirectionalConflict(left.content, right.content)) {
    return {
      kind: 'ask-human',
      signal: 'direction',
      reason: '两侧都在说「保留/改成 X」但指向不同对象',
    };
  }

  // ===== 4.5 极高相似度 =====
  // 没有否定/数值/方向词，但内容几乎一样又确实不同——
  // 典型是「同一实体的两个取值」（发布窗口周三 vs 周五）。
  // 实测这类相似度 0.80~0.88，同主题不同规定只有 0.20，分离很干净。
  if (similarity >= CONFLICT_VERY_HIGH_SIMILARITY) {
    return {
      kind: 'ask-human',
      signal: 'similarity',
      reason: `内容高度相似（${similarity.toFixed(2)}）但不完全相同——可能是同一条目的不同取值`,
    };
  }

  // ===== 5. 默认不是冲突 =====
  return {
    kind: 'not-conflict',
    reason: `相似度 ${similarity.toFixed(2)} 但没命中任何互斥信号（否定/数值/方向）——只是同主题的两条不同规定`,
  };
}

/** 给审计/日志用的信号中文名。 */
export function signalLabel(signal: ConflictSignal): string {
  switch (signal) {
    case 'negation':
      return '否定对（必须 vs 禁止）';
    case 'numeric':
      return '数值对（同单位不同值）';
    case 'direction':
      return '方向对（保留/改成不同对象）';
      case 'similarity':
        return '高度相似但不同（同一条目的不同取值）';
    default:
      return '未知信号';
  }
}
