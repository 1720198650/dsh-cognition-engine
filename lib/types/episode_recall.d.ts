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
import { type Episode } from './episode.ts';
/** 注入预算（字符）。**E3：200 是我定的**，准则本 700 的约 1/3，避免挤占。 */
export declare const EPISODE_RECALL_BUDGET_CHARS = 200;
/** 最多注入几条。 */
export declare const EPISODE_RECALL_MAX_ITEMS = 3;
/**
 * 相似度下限。低于这个不算「同类任务」——防止把无关经验硬塞进来。
 * **E3：0.15 与 event_memory 的种子阈值同口径**，未单独网格搜索。
 */
export declare const EPISODE_RECALL_MIN_SIM = 0.15;
export interface EpisodeRecallInput {
    episodes: readonly Episode[];
    query: string;
    scope?: {
        topicIds?: readonly string[];
    };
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
export declare function recallEpisodesForWork(input: EpisodeRecallInput): EpisodeRecallResult;
