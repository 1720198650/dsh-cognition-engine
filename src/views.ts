/**
 * src/views.ts — 页面用的只读视图
 *
 * 从插件入口里拆出来的纯展示逻辑：给定当前状态，算出给页面看的 JSON。
 * 不持有状态、不改任何东西，方便单独测。
 */

import { isCurrent } from './memory.ts';
import type { TemporalMemoryStore } from './memory.ts';
import type { LongHorizonTaskManager } from './task_manager.ts';
// 记忆仓库治理（2026-12-17）：反思上下文不进每轮都注入的跨会话摘要（strict 召回仍可命中）。
import { isReflectionContextFact } from './memory_governance.ts';

export interface DetailDeps {
  memory: TemporalMemoryStore;
  taskManager: LongHorizonTaskManager;
}

/** 核心记忆摘要的字数上限（≈150 tokens）。 */
export const CORE_DIGEST_CHARS = 400;

/**
 * 跨会话「核心记忆块」（Letta memory block 的最小实现）。
 *
 * 取全局作用域下按 重要度 × 时近性 排序的前 N 条，压成一段有字数上限的纯文本。
 * 返回空串表示没有可注入的内容。
 */
export function buildCoreDigest(
  memory: TemporalMemoryStore,
  options: { limit?: number; chars?: number; now?: number } = {},
): string {
  const now = options.now ?? Date.now();
  const limit = options.limit ?? 8;
  const maxChars = options.chars ?? CORE_DIGEST_CHARS;

  // 只取全局、未被取代、未归档、且不是 test 来源的记忆——
  // 调试数据（source: 'test'）不该被注入到每个会话的系统提示里。
  const sorted = memory
    .all()
    .filter(
      (fact) =>
        fact.scope === 'global' &&
        fact.supersededAt === null &&
        !fact.archived &&
        fact.source !== 'test' &&
        // 反思上下文（「错在/错因」）是踩坑记录，不是当前真值：不进每轮注入的摘要。
        // 依据：conflict.ts 早已把「反思:」排除在冲突判定外；实测一个主题积到 32 条。
        !isReflectionContextFact(fact),
    )
    .map((fact) => {
      const ageDays = Math.max(0, now - fact.recordedAt) / 86_400_000;
      const freshness = 1 / (1 + ageDays / 30);
      // 纠正记录是「经验教训」，跨会话价值最高，加权置顶（A-MEM 式的重要性分层）
      const weight = fact.tags.includes('correction') ? 1.4 : 0.7;
      return { fact, score: fact.importance * weight + freshness * 0.3 };
    })
    .sort((a, b) => b.score - a.score);

  // 同一主题只保留得分最高的一条：否则两代规则会重复占用摘要名额，
  // 把「工作区结构」「文档规范」这些真正不同的信息挤出去。
  const seenSubjects = new Set<string>();
  const candidates = sorted.filter((entry) => {
    if (seenSubjects.has(entry.fact.subject)) return false;
    seenSubjects.add(entry.fact.subject);
    return true;
  }).slice(0, limit);

  if (candidates.length === 0) return '';

  const lines: string[] = ['【跨会话记忆】'];
  for (const { fact } of candidates) {
    const line = `- ${fact.content}`;
    if (lines.join('\n').length + line.length > maxChars) break;
    lines.push(line);
  }
  return lines.length > 1 ? lines.join('\n') : '';
}

/** 面板展开时按需拉取的明细（不走模型上下文，只给页面看）。 */
export function buildDetail({ memory, taskManager }: DetailDeps): Record<string, unknown> {
  const now = Date.now();

  const allFacts = memory.all().filter((fact) => fact.deletedAt === undefined);
  /**
   * 反向取代链：这条记忆取代了谁。
   *
   * 事实只存 supersededBy（谁取代了我），没有 supersedes（我取代了谁）。
   * 但界面上"这条替换了旧的那条"比"旧的那条说它被替换了"更有用——
   * Mem0 的变更链就是这么展示的（旧值 → 新值，同屏可见）。
   */
  const replacedByMap = new Map<string, string[]>();
  for (const fact of allFacts) {
    if (fact.supersededBy === null) continue;
    const list = replacedByMap.get(fact.supersededBy) ?? [];
    list.push(fact.id);
    replacedByMap.set(fact.supersededBy, list);
  }

  const memories = allFacts
    .slice()
    .sort((a, b) => b.recordedAt - a.recordedAt)
    .slice(0, 50)
    .map((fact) => ({
      id: fact.id,
      subject: fact.subject,
      source: fact.source,
      // 主题归属必须透传到页面，否则界面上看不到、也没法判断该挂哪
      topicIds: fact.topicIds,
      content: fact.content.length > 200 ? `${fact.content.slice(0, 200)}…` : fact.content,
      chars: fact.content.length,
      validFrom: fact.validFrom,
      validTo: fact.validTo,
      supersededBy: fact.supersededBy,
      supersedeReason: fact.supersedeReason,
      /** 这条取代了哪些旧记忆（可能多条） */
      replaces: replacedByMap.get(fact.id) ?? [],
      tags: fact.tags,
      importance: fact.importance,
      activation: Number(fact.activation.toFixed(2)),
      current: isCurrent(fact, now) && fact.mergedInto === undefined,
      mergedInto: fact.mergedInto,
      recordedAt: fact.recordedAt,
      revisedAt: fact.revisedAt,
    }));

  // 用 withAge() 统一算逾期：列表页和主动扫描必须同一个口径，
  // 否则会出现「页面说 32 小时、提醒说 29 小时」这种自相矛盾。
  const tasks = taskManager
    .withAge(now)
    .slice()
    .sort((a, b) => {
      const rank = (status: string): number => (status === 'COMPLETED' ? 2 : status === 'IN_PROGRESS' ? 0 : 1);
      return rank(a.status) - rank(b.status) || b.lastUpdatedAt - a.lastUpdatedAt;
    })
    .map((task) => ({
      id: task.id,
      description: task.description,
      status: task.status,
      createdAt: task.createdAt,
      lastUpdatedAt: task.lastUpdatedAt,
      overdueMs: task.ageMs,
      overdue: task.overdue,
      context: task.context.slice(-5),
    }));

  return {
    tasks,
    memories,
    counts: {
      tasks: tasks.filter((task) => task.status !== 'COMPLETED').length,
      memories: memories.length,
    },
    updatedAt: now,
  };
}

/**
 * 记忆的置信度分档。
 *
 * 依据：EMNLP 2026《Popular but Wrong》(2505.17537)——置信度与「答案有多流行」强相关，
 * 而流行不等于正确；不做分档，模型会把「听起来顺」当成「确定」。
 * 我们没有 logits，只能用**证据强度**做代理：
 *
 * - `verified`：用户亲口说过 / 人工修正过 —— 可以当事实用
 * - `reported`：从外部导入（文件/导入工具）—— 需要复核来源
 * - `inferred`：模型自己写的 —— 只能当线索，不能当结论
 */
export type MemoryConfidence = 'verified' | 'reported' | 'inferred';

export function memoryConfidence(fact: {
  source: string;
  origin?: string;
  revisedAt?: number;
}): MemoryConfidence {
  if (fact.revisedAt !== undefined) return 'verified';
  if (fact.origin === 'human' || fact.source === 'user') return 'verified';
  if (fact.origin === 'imported' || fact.source === 'imported' || fact.source === 'file') return 'reported';
  return 'inferred';
}
