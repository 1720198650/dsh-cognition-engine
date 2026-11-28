/**
 * 从记忆内容里**粗抽**实体名（UNIFY-01 / D3）。
 *
 * ## 为什么是「粗抽」而不是「实体识别」
 *
 * 主流做法都靠语言模型：
 *
 * **Mem++（arXiv:2610.02002）**：
 * > `At ingest, Mem++ extracts entity-relation triples **with a language model**`
 *
 * **dsh-mneme（同生态项目）**：
 * > `LLM 抽取器（JSON 抽取 + resolveEntity 去重 + ...）`
 *
 * **我们零依赖，用不了。** 所以这里只做**模式匹配**，覆盖中文场景里
 * 「长得像实体」的几类词——覆盖率有限，但比不抽强。
 *
 * ## 为什么不抽也行（关键判断）
 *
 * **openclaw-hybrid-memory 的 Issue #154** 说明了现状的问题：
 * > `**Currently, graph edges are only created when the agent explicitly calls memory_link.**`
 *
 * 也就是「指望模型主动挂」在实践中不可靠——**它不会主动调**。
 *
 * 所以必须在写入时自动抽。**抽错比不抽的代价小**：
 * - 抽错 → 产生一个没人引用的垃圾实体，**不影响判断**
 * - 不抽 → 这条记忆永远挂不上实体，**实体层等于没有数据**
 *
 * ## 一条硬约束：只抽「明显是实体」的模式
 *
 * 宁可少抽，不要乱抽。所以只认这几类**有明确后缀/结构**的：
 *
 * | 类型 | 模式 | 例子 |
 * |---|---|---|
 * | 变电站 | `{中文}{数字}kV变` | 创业110kV变 |
 * | 房间/场所 | `{中文}楼` / `室` / `层` / `沟` / `门` | 主控楼、10kV高压室 |
 * | 编号设备 | `#?{数字}号{主变/开关/刀闸/电容器}` | #2主变 |
 * | 英文型号 | `{大写2+}{-数字}` | PM-170、MD-600A |
 *
 * **不抽**：普通名词、动词短语、一句话里随便抓的片段。
 */

import { normalizeEntityName, type EntityKind } from './entity.ts';

/** 抽出来的一个实体提及。 */
export interface EntityMention {
  /** 原始写法（保留给人看） */
  name: string;
  /** 初步类型（`unknown` 表示没判出来） */
  kind: EntityKind;
  /** 命中哪种模式（审计/调试用） */
  pattern: string;
}

/**
 * 变电站：`{中文 2~6 字}{数字}kV变`
 *
 * 例：`创业110kV变`、`梧岗220kV变`、`梦山500kV变`
 *
 * 也接受 `变电站` 后缀（`创业110kV变电站`）。
 */
const STATION = /[\u4e00-\u9fa5]{2,6}\s*\d{2,4}\s*(?:kV|KV|kv|千伏)\s*(?:变电站|变)/g;

/**
 * ## 为什么不抽「场所」（楼 / 室 / 站）—— 2026-11-28 实测五轮后放弃
 *
 * 试过五个版本，**没有一个能同时做到「不漏」和「不误」**：
 *
 * | 版本 | 正则 | 结果（246 条真实记忆）|
 * |---|---|---|
 * | v1 | `{2,6}字{楼\|室\|层\|沟\|站\|厅}` | 8 条里 5 条垃圾：`输入框上方浮层`、`事实层`、`记忆按四层`、`任务的常用表层`、`变电站站` |
 * | v2 | `{2,4}字{楼\|室\|站}` | 3 条垃圾：`变电站站`、`下变电站`、`当给变电站` |
 * | v3 | `{2,4}字{楼\|室}` | 1 条垃圾：`维站主控楼`（贪婪吞了「维站」）|
 * | v4 | `{2,4}?字{楼\|室}`（懒惰）| **还是** `维站主控楼`——懒惰只在同一位置内有效，位置 1 照样匹配 |
 * | **v5** | **不抽** | ✅ 准确率 100% |
 *
 * **根因**：没有分词器，正则不知道词边界。「运维站主控楼」里「主控楼」是词，
 * 但正则会从位置 1 开始匹配成「维站主控楼」。**零依赖做不了分词。**
 *
 * **按「宁可不抽」的代价**：`主控楼`、`开关柜室` 这类场所抓不到。
 * 但它们在标题里**几乎总跟站名一起出现**（「梧岗220kV变主控楼…」），
 * 所以**站名抓到了就够了**——命题挂到站上，比挂到一个切坏的假实体上好。
 *
 * **这也符合 EventSocraticKG（ACL 2026）的发现**：
 * `answer more often when they hold **events** than when they hold **entity summaries**`——
 * 实体层的价值在「精确」，不在「多」。
 */

/**
 * 编号设备：`#?{数字}号{主变|开关|刀闸|电容器|站用变}`
 *
 * 例：`#2主变`、`2号主变`、`102开关`、`1021刀闸`
 */
const DEVICE = /#?\s*\d{1,4}\s*号?\s*(?:主变|开关|刀闸|电容器|站用变|避雷器)/g;

/**
 * 我们的**任务编号前缀**（不是实体）。
 *
 * `MEM-20` / `TOOLS-01` / `LRN-11` 这种长得像型号，但它们是升级计划里的任务 id。
 * dry-run 实测（2026-11-28）：它们各抽到 2 条，把不相关的记忆聚到一起。
 */
const TASK_ID_PREFIXES = [
  'MEM', 'TOOLS', 'LRN', 'PER', 'MAGE', 'OPS', 'FEED', 'CTX', 'REF', 'LINK',
  'MOD', 'GUARD', 'CONF', 'ROAM', 'UNIFY', 'BUDGET', 'RET', 'CLN', 'CASA',
  'ARPM', 'AZ', 'JEV', 'ACK', 'PRISM', 'DISCO', 'PII', 'ROAM', 'RUL', 'UX',
  'PROMPT', 'MEM', 'SELF', 'GOAL', 'ANCHOR', 'CLM', 'MAB', 'SAL', 'OPS',
];

/**
 * 英文型号：**必须带数字**，且**不是任务编号**。
 *
 * 例：`PM-170`、`MD-600A`
 *
 * 排除：`MEM-20`（任务 id）、`README`（术语，没数字所以本来就不匹配）
 */
const MODEL = /[A-Z]{2,}[A-Z0-9]*-[0-9]+[A-Z]?/g;

/**
 * 明显不是实体的片段（黑名单）。
 *
 * **为什么需要**：`PLACE` 模式会把「这层楼」「一层门」这种普通说法抽出来。
 */
const NOT_ENTITY = new Set([
  '这层楼',
  '那层楼',
  '一层楼',
  '两层楼',
  '这栋楼',
  '每层楼',
  '楼中楼',
  '门口',
  '车门',
  '大门',
  '小门',
  '每层',
  '下一层',
  // ⚠️ **通用房间名不算独立实体**（2026-11-28 实测发现）：
  // 每个站都有「高压室」「主控室」，把它们当实体会让所有站的高压室**合并成一个**，
  // 这比不抽更糟。它们是**类型**，不是**实例**——只有带站名前缀（「创业变高压室」）
  // 才算实体。
    '高压室',
    '主控室',
    '安全工具室',
    '电缆层',
    '电缆沟',
    '集控站',
    '配电室',
    '继保室',
    '蓄电池室',
    '电容器室',
    '消弧线圈室',
    // ⚠️ **常见英文缩写不算实体**（2026-11-28 dry-run 实测）：
    // 这些是**术语**，出现在几乎每条记忆里，抽出来会把不相关的记忆聚成一堆。
      'readme',
      'http',
      'https',
      'json',
      'jsonl',
      'api',
      'url',
      'uri',
      'sql',
      'ui',
      'ux',
      'id',
      'dsh',
      'npm',
      'git',
      'pr',
      'ci',
      'cli',
      'sdk',
      'llm',
      'rag',
      'token',
      'prompt',
      'cache',
      'json',
      'yaml',
      'yml',
      'pdf',
      'docx',
      'csv',
      'html',
      'css',
  '上一层',
]);

/** 名字是否像实体（黑名单 + 长度 + 不含纯数字）。 */
function isPlausibleName(name: string): boolean {
  const n = normalizeEntityName(name);
  if (n.length < 2) return false;
  if (NOT_ENTITY.has(n)) return false;
  // 全是数字/标点的不要
  if (/^[\d\s\-_#./]+$/.test(n)) return false;
  return true;
}

/**
 * 从一段文本里抽实体提及。
 *
 * 返回按**出现顺序**去重后的列表（同名只留第一次）。
 *
 * **上限 {@link MAX_MENTIONS_PER_TEXT}**：一条记忆里抽太多实体会让关联变得没意义
 * （什么都挂等于什么都没挂）。
 */
export function extractEntityMentions(text: string, limit = MAX_MENTIONS_PER_TEXT): EntityMention[] {
  if (text.trim().length === 0) return [];
  const out: EntityMention[] = [];
  const seen = new Set<string>();

  const push = (raw: string, kind: EntityKind, pattern: string): void => {
    // MODEL 命中时，排除任务编号（`MEM-20` 长得像型号但不是实体）
    if (pattern === 'MODEL') {
      const m = /^([A-Z]{2,})-[0-9]+[A-Z]?$/.exec(raw.trim());
      if (m !== null && TASK_ID_PREFIXES.includes(m[1] ?? '')) return;
    }
    const name = raw.trim();
    if (!isPlausibleName(name)) return;
    const key = normalizeEntityName(name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, kind, pattern });
  };

  // 按优先级：站名 > 设备 > 场所 > 型号。
  //
  // **每抽到一类，就把命中的文本挖掉**（换成空格）——
  // 否则「创业110kV变电动大门」会被 STATION 抽到「创业110kV变」之后，
  // PLACE 又从**剩余文本**里抽出「变电动大门」这种垃圾（2026-11-28 实测踩到）。
  let remaining = text;
  const dig = (pattern: RegExp, kind: EntityKind, label: string): void => {
    for (const m of remaining.matchAll(pattern)) {
      push(m[0], kind, label);
      remaining = remaining.replace(m[0], ' '.repeat(m[0].length));
    }
  };

  dig(STATION, 'place', 'STATION');
  // 设备名里常带站名或型号，所以排在场所前面抽
  dig(DEVICE, 'thing', 'DEVICE');
  dig(MODEL, 'thing', 'MODEL');
  // 场所（楼/室/站）不抽——见上面 PLACE 的注释，五轮实测后放弃。
  // 站名已经在 STATION 里抽到了，场所名跟站名一起出现时挂到站上更稳。

  return out.slice(0, Math.max(1, limit));
}

/** 一条记忆最多挂几个实体。 */
export const MAX_MENTIONS_PER_TEXT = 3;
