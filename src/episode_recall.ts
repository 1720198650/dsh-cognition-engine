/**
 * src/episode_recall.ts — 经验召回（E3）：开工前按 scope + 相似度取经验，渲染成注入片段
 *
 * ## 依据
 *
 * - **HELM（EMNLP 2026, 2026.emnlp-main.721）**：`semantically relevant recalls can be
 *   epistemically invalid — stale observations, failed tool traces, or claims contradicted by
 *   newer verified evidence — yet are retrieved and treated as support.` 它的解法是
 *   `Epistemic governance filters and re-ranks recalls by status, freshness, consistency, recency`。
 *   → 我们**只召回 verified + active（非 stale）** 的经验，按权重（含新鲜度）重排；
 *     失败经验只作「别这样」的警示，不当正面依据。
 * - **Agent-Playbook（四层记忆）**：通用闭环 `Retrieve → Inject → Act → Record`，注入要
 *   `明确来源/置信度/时间戳`。→ 每条带 id；只在有空间时附可信标记。
 * - **Generative Agents（Uist'23）**：检索分 = recency + importance + relevance。
 *   → `episodeWeight` 已含 新鲜度×胜率×可信度，这里再乘相似度当 relevance。
 * - **Diagnosing Retrieval vs Utilization（arXiv:2603.02473）**：`retrieval method is the
 *   dominant factor`——检索质量最关键，别只堆库。
 *
 * ## 不该做什么（写死）
 *
 * - 不注入未验证经验（credibility !== 'verified'）；那些只能手动 cognition_recall 查。
 * - 不注入 stale / pruned。
 * - 失败经验只用来提醒「别这样」，不冒充「成功经验」。
 * - 预算极小（默认 200 字，≤3 条）——经验是补充，不能挤掉准则本（准则 700 字）。
 */

import { textSimilarity } from './memory.ts';
import { episodeWeight, type Episode } from './episode.ts';

/** 注入预算（字符）。**E3：200 是我定的**，准则本 700 的约 1/3，避免挤占。 */
export const EPISODE_RECALL_BUDGET_CHARS = 200;
/** 最多注入几条。 */
export const EPISODE_RECALL_MAX_ITEMS = 3;
/**
 * 相似度下限。低于这个不算「同类任务」——防止把无关经验硬塞进来。
 * **E3：0.15 与 event_memory 的种子阈值同口径**，未单独网格搜索。
 */
export const EPISODE_RECALL_MIN_SIM = 0.15;

export interface EpisodeRecallInput {
  episodes: readonly Episode[];
  query: string;
  scope?: { topicIds?: readonly string[] };
  now: number;
  budgetChars?: number;
  maxItems?: number;
  minSim?: number;
}

export interface EpisodeRecallResult {
  text: string;
  refs: string[];
}

/**
 * 召回并渲染。返回空串表示「没有可注入的」——调用方据此不追加任何东西。
 *
 * 排序分 = 相似度（relevance）× episodeWeight（可信度×胜率×新鲜度）。
 * 只用**相似度**做闸门（≥minSim），用**权重**做排序（HELM：按 status/freshness 重排）。
 */
export function recallEpisodesForWork(input: EpisodeRecallInput): EpisodeRecallResult {
  const query = input.query.trim();
  if (query.length === 0) return { text: '', refs: [] };
  const budget = Math.max(60, input.budgetChars ?? EPISODE_RECALL_BUDGET_CHARS);
  const maxItems = Math.max(1, Math.min(10, input.maxItems ?? EPISODE_RECALL_MAX_ITEMS));
  const minSim = Math.max(0, Math.min(1, input.minSim ?? EPISODE_RECALL_MIN_SIM));
  const wantedTopics = new Set((input.scope?.topicIds ?? []).map((t) => t.trim()).filter((t) => t.length > 0));

  const scored: Array<{ ep: Episode; score: number }> = [];
  for (const ep of input.episodes) {
    // 只认 verified + active（HELM：epistemically valid）
    if (ep.credibility !== 'verified') continue;
    if (ep.lifecycle !== 'active') continue;
    const sim = textSimilarity(query, ep.problem);
    if (sim < minSim) continue;
    // scope：有主题要求时，跨主题的经验降权（不直接排除——全局经验仍有参考价；
    // 但要低于同主题的，避免「窄示例外溢」，ACL 2026 1770）。
    const sharesTopic = ep.scope.topicIds.some((t) => wantedTopics.has(t));
    const isGlobal = ep.scope.topicIds.length === 0;
    const scopeFactor = wantedTopics.size === 0 ? 1 : sharesTopic ? 1 : isGlobal ? 0.6 : 0.3;
    const score = sim * episodeWeight(ep, input.now) * scopeFactor;
    if (score <= 0) continue;
    scored.push({ ep, score });
  }
  if (scored.length === 0) return { text: '', refs: [] };

  // 权重高的排前面；同分按 id 稳定
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.ep.id < b.ep.id ? -1 : 1));

  const lines: string[] = [];
  const refs: string[] = [];
  let used = 0;
  const header = '【同类任务的经验（已验证）】';
  let headerUsed = false;
  for (const { ep } of scored) {
    if (lines.length >= maxItems) break;
    const verdict = ep.outcome === 'fail' ? '别这样：' : '';
    // 每条 ≤70 字，带 id（来源可追，Agent-Playbook 要求）
    const body = ep.problem.length > 50 ? `${ep.problem.slice(0, 49)}…` : ep.problem;
    const line = `- ${verdict}${body}（${ep.id}）`;
    const addLen = line.length + (headerUsed ? 0 : header.length + 1) + 1;
    if (used + addLen > budget) break;
    if (!headerUsed) {
      lines.push(header);
      headerUsed = true;
      used += header.length + 1;
    }
    lines.push(line);
    refs.push(ep.id);
    used += line.length + 1;
  }
  return { text: lines.length === 0 ? '' : lines.join('\n'), refs };
}
