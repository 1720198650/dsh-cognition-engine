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
 * 房间/场所：`{中文 2~6 字}{楼|室|层|沟|门|站|厅}`
 *
 * 例：`主控楼`、`高压室`、`电缆层`、`电缆沟`、`集控站`
 *
 * ⚠️ 这个模式**容易多抽**（「这层楼」里的「层楼」也会命中），
 * 所以下面有 `isPlausibleName` 过滤。
 */
const PLACE = /[\u4e00-\u9fa5]{2,6}(?:楼|室|层|沟|站|厅)/g;

/**
 * 编号设备：`#?{数字}号{主变|开关|刀闸|电容器|站用变}`
 *
 * 例：`#2主变`、`2号主变`、`102开关`、`1021刀闸`
 */
const DEVICE = /#?\s*\d{1,4}\s*号?\s*(?:主变|开关|刀闸|电容器|站用变|避雷器)/g;

/**
 * 英文型号：`{大写 2+}{-数字/字母}`
 *
 * 例：`PM-170`、`MD-600A`、`ALCANO`
 */
const MODEL = /[A-Z]{2,}[A-Z0-9]*(?:-\d+[A-Z]?)?/g;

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
  // 场所最后抽（最容易误抽）
  dig(PLACE, 'place', 'PLACE');

  return out.slice(0, Math.max(1, limit));
}

/** 一条记忆最多挂几个实体。 */
export const MAX_MENTIONS_PER_TEXT = 3;
