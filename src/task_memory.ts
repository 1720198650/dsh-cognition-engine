/**
 * src/task_memory.ts — LINK-06：任务 ↔ 记忆互连（SEU 选择性使用）。
 *
 * ## 依据（PATH-Bench, arXiv:2608.01149）
 *
 * 摘要原文三条结论：
 * - `experience utility depends jointly on how experience is represented and on the
 *   task's interaction structure`
 * - `strong transfer does not ensure retention`
 * - `later experience can reshape gains acquired earlier in the learning path`
 *
 * 它提出的 **SEU（Selective Experience Use）**：
 * `regulates how path-accumulated experience influences each new task,
 * **admitting helpful items while filtering out potential interference**`。
 *
 * ## 所以这里**不做**「任务完成 → 自动写一条记忆」
 *
 * 那是被这篇论文否掉的简单做法。正确做法是两段：
 *
 * ```
 * 任务完成 → 提炼候选（不直接写）
 *          → 过滤：与已有高度重复的不写、与本任务结论冲突的不写
 *          → 只写「新增的、可复用的」那部分
 * 任务创建 → 只取 helpful 的历史经验（不是全塞）
 * ```
 *
 * ## 硬约束
 *
 * 1. **过滤在插件侧，不靠模型自觉。** 模型说「这条值得记」只进候选，能不能落库由这里判。
 * 2. **冲突不写。** 与本任务证据矛盾的候选直接丢弃——否则会把错误结论写进长期记忆，
 *    再被后续推理反复引用（WikiTrace 的「错误在记忆中传播」）。
 * 3. **重复不写。** 已有近似记忆就跳过，不制造第二条（这也是 MEM-18 的同一条道理）。
 * 4. **只取 helpful。** 任务创建时按需给历史经验，且只给「同类任务 + 高相似」的少量几条。
 */

import { cosine, textSimilarity, tokenize } from './memory.ts';

/** 一条待沉淀的候选记忆（还没落库）。 */
export interface TaskMemoryCandidate {
  /** 候选正文。 */
  text: string;
  /** 候选来源任务 id。 */
  taskId: string;
}

/** 过滤结果。 */
export interface FilterOutcome {
  /** 通过过滤、可以落库的候选。 */
  accepted: TaskMemoryCandidate[];
  /** 被丢掉的原因，逐条可审计。 */
  rejected: Array<{ text: string; reason: 'duplicate' | 'too-short' | 'conflicting'; detail: string }>;
}

/** 与已有记忆的余弦超过这个值就判为重复（与 MEM-18 的近似去重同源）。 */
export const TASK_MEMORY_DUP_THRESHOLD = 0.85;
/** 短于这个长度的候选没有复用价值，直接丢。 */
export const TASK_MEMORY_MIN_CHARS = 12;

/**
 * 过滤候选记忆（SEU 的 `filtering out potential interference`）。
 *
 * @param candidates 模型提炼出的候选
 * @param existing 已有记忆正文（只用来判重复，不改它们）
 * @param evidence 本任务的完成证据/结论；候选与它矛盾则丢弃
 *
 * 返回通过的候选 + 逐条拒绝原因。**拒绝原因要能给人看**，不能默默丢。
 */
export function filterCandidates(
  candidates: readonly TaskMemoryCandidate[],
  existing: readonly string[],
  evidence: string,
): FilterOutcome {
  const accepted: TaskMemoryCandidate[] = [];
  const rejected: FilterOutcome['rejected'] = [];
  // 已选中的也要参与查重，避免两个候选互相重复
  const pool = existing.map((text) => tokenize(text));

  for (const candidate of candidates) {
    const text = candidate.text.trim();
    if (text.length < TASK_MEMORY_MIN_CHARS) {
      rejected.push({ text, reason: 'too-short', detail: `短于 ${TASK_MEMORY_MIN_CHARS} 字，没有复用价值` });
      continue;
    }
    // 与已有记忆查重
    const tk = tokenize(text);
    let maxSim = 0;
    let maxIndex = -1;
    for (let i = 0; i < pool.length; i += 1) {
      const sim = cosine(tk, pool[i]!);
      if (sim > maxSim) {
        maxSim = sim;
        maxIndex = i;
      }
    }
    if (maxSim > TASK_MEMORY_DUP_THRESHOLD) {
      rejected.push({
        text,
        reason: 'duplicate',
        detail: `与已有记忆相似度 ${maxSim.toFixed(2)} > ${TASK_MEMORY_DUP_THRESHOLD}${maxIndex >= 0 ? `（第 ${maxIndex + 1} 条）` : ''}`,
      });
      continue;
    }
    // 与本任务证据冲突：字面相似但明确否定，判为冲突
    if (contradictsEvidence(text, evidence)) {
      rejected.push({ text, reason: 'conflicting', detail: '与本任务完成证据矛盾' });
      continue;
    }
    accepted.push({ ...candidate, text });
    pool.push(tk);
  }
  return { accepted, rejected };
}

/**
 * 候选与本任务证据矛盾吗？
 *
 * 只做**保守的表面判断**：两边都提到同一主体，但一边带否定词、另一边不带。
 * 判不出来的（大多数情况）一律**不判冲突**——宁可漏掉一次冲突，
 * 也不能把正常候选误杀。
 */
export function contradictsEvidence(candidate: string, evidence: string): boolean {
  const e = evidence.trim();
  if (e.length === 0) return false;
  const NEG = /不|没|无|未|别|勿|禁止|不能|不可|不要|不应|避免/;
  const cNeg = NEG.test(candidate);
  const eNeg = NEG.test(e);
  // 一边有否定一边没有，才值得进一步看；两边同极性不判冲突
  if (cNeg === eNeg) return false;
  // 再看是否在说同一件事：相似度太低说明无关，不判冲突
  return textSimilarity(candidate, e) > 0.35;
}

/**
 * 给新任务挑「值得看的历史经验」（SEU 的 `admitting helpful items`）。
 *
 * 只挑**同类任务**（topicIds 有交集）里**与本任务描述相似**的少量几条。
 * 不把所有历史任务的经验都倒进来——PATH-Bench 明确说全塞会有干扰。
 *
 * @param description 新任务描述
 * @param history 历史任务（需含 description / topicIds / 完成证据线索）
 * @param newTopicIds 新任务的主题
 * @param limit 最多给几条（默认 3）
 */
export function pickHelpfulHistory(
  description: string,
  history: ReadonlyArray<{ id: string; description: string; topicIds?: readonly string[]; context?: readonly string[] }>,
  newTopicIds: readonly string[] = [],
  limit = 3,
): Array<{ id: string; description: string; score: number; clues: string[] }> {
  const cap = Math.min(5, Math.max(1, limit));
  const newTopics = new Set(newTopicIds);
  const scored: Array<{ id: string; description: string; score: number; clues: string[] }> = [];
  const newTokens = tokenize(description);
  for (const task of history) {
    const sameTopic = (task.topicIds ?? []).some((id) => newTopics.has(id));
    // ⚠️ 不用余弦做主判据。
    //
    // Singhal 等《Pivoted Document Length Normalization》：
    // `retrieval using cosine normalization tends to retrieve shorter documents more
    // often and longer documents less often than the distribution of lengths of
    // relevant documents tends to suggest`——余弦**过度惩罚长文档**。
    //
    // 实测就撞上了：历史任务描述 274 字、新任务 65 字，讲的是同一件事，
    // 余弦只有 0.2911，被 0.3 的阈值挡掉。BM25 用 b 参数做长度归一化正是为此。
    //
    // 所以主判据换成**共享关键词覆盖率**：新描述里的实词有多少比例在历史描述里出现。
    // 这个量不受长度差影响（分母是「新描述」而不是两者之和）。
    const historyTokens = tokenize(task.description);
    let shared = 0;
    let total = 0;
    for (const token of newTokens.keys()) {
      // 单字/标点级碎片不算（中文分词的边缘产物），只看 2 字以上的词
      if (token.length < 2) continue;
      total += 1;
      if (historyTokens.has(token)) shared += 1;
    }
    const coverage = total === 0 ? 0 : shared / total;
    // 同类主题 + 覆盖率高，两者都不沾的不要
    if (!sameTopic && coverage < 0.2) continue;
    scored.push({
      id: task.id,
      description: task.description,
      // 覆盖率为主，同主题给加成；余弦只作为极小的参考项（不再当门槛）
      score: Number((coverage + (sameTopic ? 0.15 : 0) + 0.05 * textSimilarity(description, task.description)).toFixed(4)),
      // 只带「完成证据」类线索，不带全部 context（避免噪音）
      clues: (task.context ?? []).filter((line) => line.startsWith('完成证据：')).slice(-2),
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, cap);
}
