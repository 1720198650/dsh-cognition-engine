import { timeOffsetEntropy } from './intent_entropy.ts';
/**
 * src/repeat_pattern.ts — 重复工作模式检测（LRN-18）
 *
 * ## 这是什么
 *
 * 从历史用户消息里找「反复做同一件事」的模式，产出一份**候选清单**：
 * 「这件事你做过 5 次，可以考虑固化/自动化」。
 *
 * ## 依据
 *
 * **Deep Personalization（Coco）**：四类隐式信号里，`repeated work patterns`
 * （反复做同一件事）→ **该自动化**。原文把隐式信号分四类：
 * engagement（用了）/ dismissal（没理）/ explicit requests（直接要）/
 * **repeated work patterns（反复做）**。
 * 论文数字：`macro F1 from 0.12-0.19 under direct prompting to 0.35-0.48
 * after adaptation`，一周用户研究 `0.199 → 0.515`。
 *
 * **门槛「3」不是拍脑袋**，有四个独立来源：
 *
 * | 来源 | 判据 |
 * |---|---|
 * | **AceClaw Issue #15 PatternDetector** | `Threshold: same 3+ tool sequence appears 3+ times → emit PatternInsight` |
 * | **memorylane discover-patterns** | `For each candidate with 3+ occurrences` |
 * | **专利 JP5928165B2**（頻出系列パターンマイニング） | パターンのサイズ **3**、頻度閾値 **δ=3** |
 * | **ServiceNow 流程挖掘** | `Finds simple patterns such has repetitions... number of repetitions` |
 *
 * **pi-session-pattern-miner（npm 包）** 的做法跟我们一致：
 * `Mine repeated work, corrections, and manual procedures from past sessions,
 * then **identify** the smallest deterministic script or reusable skill that would
 * prevent repeating them`——是「找出来给人看」，不是自动执行。
 *
 * ## 硬约束：只记录，不执行
 *
 * **绝不自动建技能、绝不自动改准则、绝不自动跑任何东西。**
 * 理由：
 * 1. Huang et al. 2024——没有外部反馈的自学越改越差
 * 2. 重复 3 次不等于「该自动化」：可能是每次都要人判断的事（比如发版）。
 *    判断「哪些该自动化」需要人来做，机器只负责**把重复指出来**。
 *
 * 所以本模块的输出是**纯信息**：一份清单 + 每条的理由。没有任何副作用。
 */

import { textSimilarity, tokenize } from './memory.ts';
import { isRealUserText } from './user_text.ts';

/** 一条重复模式候选。 */
export interface RepeatedPattern {
  /** 稳定的 id（由共同关键词的 hash 派生，便于「我看过了」去重）。 */
  id: string;
  /** 模式名：从共同关键词提，给人看。 */
  name: string;
  /** 出现次数。 */
  occurrences: number;
  /** 证据：每次出现的时间与原话（截断）。 */
  evidence: Array<{ at: number; excerpt: string }>;
  /** 第一次 / 最后一次。 */
  firstAt: number;
  lastAt: number;
  /** 建议：可以固化/自动化成什么。**只是建议，不会自动做。** */
  suggestion: string;
  /** 共同关键词（判据，让人能核对「凭什么说这是同一件事」）。 */
  sharedKeywords: string[];
  /** 时间偏移熵 0..1（越低越像例行）——S3，来自 intent_entropy。 */
  timeEntropy?: number;
}

export interface RepeatDetectOptions {
  /**
   * 至少出现几次才算「重复」。
   *
   * **默认 3**：AceClaw / memorylane / 专利 JP5928165B2 三处独立都用 3。
   * 2 次是偶然，3 次才是模式。
   */
  minOccurrences?: number;
  /**
   * 两条消息算「同一件事」的最低相似度。默认 0.82。
   *
   * E3：0.82 比记忆去重阈值（0.85）略低——因为这里是「粗分类」，
   * 分错了代价只是多一条候选让人看一眼，不像去重那样会吞数据。
   */
  similarity?: number;
  /** 只看最近多少条（默认 500，避免 O(n²) 在几千条上变慢）。 */
  maxMessages?: number;
  /** 最多返回几条候选（默认 10）。 */
  maxPatterns?: number;
}

/** 太短的消息不参与检测（「好」「继续」不构成工作模式）。 */
const MIN_TEXT_CHARS = 8;

/**
 * 从用户消息历史里检测重复工作模式。
 *
 * ## 算法（单遍贪心聚类）
 *
 * 1. 过滤：太短、纯应答的不要
 * 2. 逐条和已存在的簇比相似度，够像就并入，否则开新簇
 * 3. 簇大小 ≥ minOccurrences → 一条候选
 *
 * **为什么用贪心而不是全量聚类**：O(n²) 在 500 条上是 12.5 万次比较，
 * 可接受；但真做层次聚类或 K-means 要引库，违反零依赖。
 * 贪心的问题是会受输入顺序影响——所以**先按时间正序**，
 * 让「早期定型的簇」代表它最初的样子。
 *
 * @returns 按出现次数降序的候选清单；**不修改任何东西**
 */
export function detectRepeatedPatterns(
  messages: ReadonlyArray<{ at: number; text: string }>,
  options: RepeatDetectOptions = {},
): RepeatedPattern[] {
  const minOccurrences = Math.max(2, Math.trunc(options.minOccurrences ?? 3));
  const similarity = Math.min(1, Math.max(0, options.similarity ?? 0.82));
  const maxMessages = Math.max(10, Math.trunc(options.maxMessages ?? 500));
  const maxPatterns = Math.max(1, Math.trunc(options.maxPatterns ?? 10));

  // 取最近 N 条，再按时间正序（贪心需要稳定顺序）
  const pool = [...messages]
    // ⚠️ 必须先过「真是用户说的吗」这一层。
    //
    // 实测：939 条 register 消息里检出 10 个「重复模式」，前 4 名全是噪声——
    // 「工作准则·索引」被统计成用户说了 93 次，`Background subagent finished` 32 次。
    // 病根是这些管道都监听 user/message，而注入块/系统通知也走同一事件。
    .filter((m) => typeof m.text === 'string' && isRealUserText(m.text))
    .filter((m) => m.text.trim().length >= MIN_TEXT_CHARS)
    .sort((a, b) => a.at - b.at)
    .slice(-maxMessages);

  if (pool.length < minOccurrences) return [];

  interface Cluster {
    representative: string;
    items: Array<{ at: number; text: string }>;
  }
  const clusters: Cluster[] = [];

  for (const msg of pool) {
    const text = msg.text.replace(/\s+/g, ' ').trim();
    let best: Cluster | undefined;
    let bestScore = 0;
    for (const cluster of clusters) {
      const score = textSimilarity(cluster.representative, text);
      if (score > bestScore) {
        bestScore = score;
        best = cluster;
      }
    }
    if (best !== undefined && bestScore >= similarity) {
      best.items.push({ at: msg.at, text });
    } else {
      clusters.push({ representative: text, items: [{ at: msg.at, text }] });
    }
  }

  const patterns: RepeatedPattern[] = [];
  for (const cluster of clusters) {
    if (cluster.items.length < minOccurrences) continue;
    const shared = sharedKeywordsOf(cluster.items.map((i) => i.text));
    // 没有共同关键词的簇不可解释——宁可丢掉，也不要出一条「我看出你在重复但说不清是什么」
    if (shared.length === 0) continue;
    const first = cluster.items[0]!;
    const last = cluster.items[cluster.items.length - 1]!;
    const name = shared.slice(0, 4).join(' + ');
    patterns.push({
      id: `rep-${hashOf(shared.join('|'))}`,
      name,
      occurrences: cluster.items.length,
      evidence: cluster.items.slice(0, 5).map((i) => ({
        at: i.at,
        excerpt: i.text.length > 80 ? `${i.text.slice(0, 79)}…` : i.text,
      })),
      firstAt: first.at,
      lastAt: last.at,
      suggestion:
        `这类任务已重复 ${cluster.items.length} 次（「${name}」）。` +
        '可以考虑固化成技能（cognition_skill add）或一条准则。' +
        '**这只是建议，我没有自动做任何事。**',
      sharedKeywords: shared,
      timeEntropy: timeOffsetEntropy(cluster.items.map((i) => i.at)),
    });
  }

  // 第二层：按共同关键词合并「分数没到阈值但其实是同一件事」的簇。
  //
  // 实测撞到过：「继续，记得论文和项目支撑」12 次 和「继续，记得查项目、论文支撑」4 次
  // 被分成两簇——分词把「目支」和「项目」切成了不同的原子词，
  // textSimilarity 过不了 0.82，但它们显然是一件事。
  // 合并成 16 次才有说服力，分成两条反而像噪音。
  return mergeBySharedKeywords(patterns).sort((a, b) => b.occurrences - a.occurrences).slice(0, maxPatterns);
}

/**
 * 按共同关键词合并模式。
 *
 * 判据：两簇的共同关键词**交集 ≥ 2** 就算同一件事。
 * 为什么是 2 而不是 1：只重叠 1 个词太容易误合（比如所有任务都有「文档」这个词）。
 */
function mergeBySharedKeywords(patterns: RepeatedPattern[]): RepeatedPattern[] {
  const merged: RepeatedPattern[] = [];
  for (const current of patterns) {
    const currentKeywords = new Set(current.sharedKeywords);
    const hitIndex = merged.findIndex((existing) => {
      const overlap = existing.sharedKeywords.filter((k) => currentKeywords.has(k)).length;
      return overlap >= 2;
    });
    if (hitIndex < 0) {
      merged.push(current);
      continue;
    }
    const base = merged[hitIndex]!;
    const allEvidence = [...base.evidence, ...current.evidence]
      .sort((a, b) => a.at - b.at)
      .slice(0, 5);
    const occurrences = base.occurrences + current.occurrences;
    const keywords = [...new Set([...base.sharedKeywords, ...current.sharedKeywords])];
    const name = keywords.slice(0, 4).join(' + ');
    merged[hitIndex] = {
      ...base,
      id: `rep-${hashOf(keywords.join('|'))}`,
      name,
      occurrences,
      evidence: allEvidence,
      firstAt: Math.min(base.firstAt, current.firstAt),
      lastAt: Math.max(base.lastAt, current.lastAt),
      suggestion:
        `这类任务已重复 ${occurrences} 次（「${name}」）。` +
        '可以考虑固化成技能（cognition_skill add）或一条准则。' +
        '**这只是建议，我没有自动做任何事。**',
      sharedKeywords: keywords,
    };
  }
  return merged;
}

/**
 * 一组文本的「共同关键词」。
 *
 * 判据：出现在**至少一半**样本里的词（长度 ≥ 2）。
 * 用一半而不是全部：完全共同往往只有虚词，一半能抓到主题词。
 */
export function sharedKeywordsOf(texts: readonly string[]): string[] {
  if (texts.length === 0) return [];
  const counter = new Map<string, number>();
  for (const text of texts) {
    // 同一条里重复的词只算一次
    const seen = new Set([...tokenize(text).keys()].filter((t) => t.length >= 2));
    for (const token of seen) counter.set(token, (counter.get(token) ?? 0) + 1);
  }
  const need = Math.max(2, Math.ceil(texts.length / 2));
  return [...counter.entries()]
    .filter(([, n]) => n >= need)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([token]) => token);
}

/** 稳定短 hash（不引 crypto，避免依赖）。 */
function hashOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

