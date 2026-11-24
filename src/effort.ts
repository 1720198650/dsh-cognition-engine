/**
 * src/effort.ts — 按用途挑推理档位（BUDGET-03）。
 *
 * 为什么单独成文件：这段逻辑要能被单测覆盖。原来它内联在 `callRealModel` 边上，
 * 只能靠「跑一次真实调用看结果」来验证，太贵。
 *
 * ## 背景：我们原来把所有调用压到最低档
 *
 * 旧实现：
 * ```ts
 * return efforts.find((id) => /minimal|none|off|low|fast|light/i.test(id)) ?? efforts[0];
 * ```
 * 对 `["off","low","high","max"]` 它命中 **`off`**——**等于所有模型调用都不推理**。
 *
 * ## 三条论文依据
 *
 * **SABER（AAAI）**：
 * `directly disabling the reasoning component in a long-thought model without any targeted
 * adaptation often leads to a severe drop in performance`
 *
 * **Thinking Inertia（NeurIPS 2026 poster）**：
 * `disabled-thinking condition … reduces mean accuracy by about 15 percentage points
 * on Open-ended tasks`
 *
 * **What Effort Level Should I Choose? On the Economics of Reasoning Effort in LLM Agents**
 * （arXiv:2610.34491）——三个发现，决定了「不拉满」：
 * 1. `higher effort can raise accuracy in aggregate, it frequently fails on tasks that
 *    lower effort solved`（**非单调**）
 * 2. `the highest effort level costing up to 42x as much as the lowest`
 * 3. `at higher effort, agents verify their own work more heavily and more often search
 *    for solutions than work through problems directly, both of which lengthen
 *    trajectories without necessarily altering the outcome`
 *
 * **第 3 条是分档的核心依据**：更高的 effort 让模型**更多自我验证**——
 * 这对「判断是不是同一个意思」「用户的反驳是否成立」有用，
 * 对「从原文里抠出结构化结果」只是让轨迹变长。
 */

/** 需要自我验证的任务：判断语义、判断反驳是否成立。 */
const JUDGEMENT_PURPOSES = new Set(['judge', 'correction']);

/**
 * 按用途挑一个档位。
 *
 * 返回 `undefined` 表示「不指定，用模型默认」——只在档位列表为空时发生。
 *
 * 退化序列刻意写成「先精确匹配、再放宽」，因为不同 provider 的档位命名不统一
 * （我们本地配置是 `off`/`low`/`high`/`max`，别的 provider 可能是 `minimal`/`medium`）。
 */
export function pickEffort(purpose: string, efforts: readonly string[]): string | undefined {
  if (efforts.length === 0) return undefined;
  const pick = (pattern: RegExp): string | undefined => efforts.find((id) => pattern.test(id));

  if (JUDGEMENT_PURPOSES.has(purpose)) {
    // 判定类：优先 high；没有就退到 medium/low；再没有就用第一个
    return pick(/^high$/i) ?? pick(/high/i) ?? pick(/medium|low/i) ?? efforts[0];
  }
  // 抽取类：low 够；没有就退到 medium；再没有就用第一个
  return pick(/^low$/i) ?? pick(/medium|low/i) ?? pick(/high/i) ?? efforts[0];
}

/** 这个用途算不算「需要自我验证」。导出供测试和文档引用。 */
export function isJudgementPurpose(purpose: string): boolean {
  return JUDGEMENT_PURPOSES.has(purpose);
}
