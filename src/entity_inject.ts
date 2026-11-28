/**
 * 按实体聚合注入段（UNIFY-01 / D4）。
 *
 * ## ⚠️ 默认关，而且必须能一键回退
 *
 * **feature-flags（项目）**：
 * > `**Safe rollout - Default off.** A new flag's default is the old behavior. Shipping the
 * > code does nothing until you deliberately turn it on.`
 * >
 * > `**Ops / kill switch** — long-lived, lets you disable an expensive or risky subsystem`
 *
 * **GitLab Feature Flags**：
 * > `**Data corruption, stability degradation, performance degradation, and security issues
 * > may occur if you enable a feature that's disabled by default.**`
 *
 * 本模块改的是**每轮注入**——改错了所有对话都受影响。所以：
 * - 默认关（`entityAggregation: false`）
 * - 关掉就完全走原路径，不产生任何差异
 *
 * ## 为什么「可能更差」是真实风险
 *
 * **EventSocraticKG（ACL 2026）**：
 * > `The same 15k tokens are enough to answer more often when they hold **events** than when
 * > they hold **entity summaries** (8.1% refusals against 14.8%)`
 *
 * **「事件」比「实体摘要」有效。** 我们的 `TemporalFact` 更像事件/命题，不是实体摘要。
 *
 * 所以按实体聚合**可能反而把不相关的凑一起**。设计文档里第 4 天要求 A/B 对比，
 * 就是为了验这件事——**不能只看「看起来整齐」**。
 *
 * ## 支持它的依据（也要说清）
 *
 * **VLDB Workshop 2026《How Much Structure Should Agentic Graph Memory Build》**：
 * > `**lightweight entity-centric memory often dominate richer construction on the
 * > quality-cost frontier**.`
 *
 * **但关键词是 lightweight**——不要搞重的图结构，只是「把同一个东西的信息放一起」。
 *
 * **SpectRAG（arXiv:2610.36991）**：
 * > `diversity-aware selection under a **token-budget constraint**`
 *
 * **聚合要考虑多样性**，不能全塞同一个实体——所以本模块**最多聚 2 个实体**，
 * 且给其他信息留 30% 预算（借 Microsoft 培训材料的「70% 头部 + 30% 新近」分档思路，E2）。
 */

import type { TemporalFact } from './memory.ts';

/** 一个实体的聚合块。 */
export interface EntityGroup {
  entityId: string;
  /** 实体名（人看的） */
  name: string;
  /** 挂在这个实体下的记忆 */
  facts: TemporalFact[];
}

/** 最多聚几个实体（多样性约束）。 */
export const MAX_ENTITY_GROUPS = 2;

/** 每条记忆最多渲染多少字。 */
export const FACT_PREVIEW_CHARS = 60;

/** 每个实体组最多列几条记忆。 */
export const FACTS_PER_GROUP = 3;

/**
 * 渲染一个实体聚合段。
 *
 * **返回空字符串表示不渲染**（没有实体 / 没有记忆时），调用方直接跳过。
 *
 * @param groups 要渲染的实体组
 * @param maxChars 整段的字数上限
 */
export function renderEntityGroups(groups: readonly EntityGroup[], maxChars = 350): string {
  if (groups.length === 0) return '';
  const lines: string[] = [];
  let used = 0;

  for (const group of groups.slice(0, MAX_ENTITY_GROUPS)) {
    const head = `【关于「${group.name}」】`;
    if (used + head.length + 1 > maxChars) break;
    lines.push(head);
    used += head.length + 1;

    for (const fact of group.facts.slice(0, FACTS_PER_GROUP)) {
      const text = fact.content.replace(/\s+/g, ' ').trim();
      const preview = text.length > FACT_PREVIEW_CHARS ? text.slice(0, FACT_PREVIEW_CHARS) + '…' : text;
      const line = `· ${preview}`;
      if (used + line.length + 1 > maxChars) break;
      lines.push(line);
      used += line.length + 1;
    }
    if (used >= maxChars) break;
  }

  // 只有标题没有内容的不算有效段
  return lines.length <= 1 ? '' : lines.join('\n');
}
