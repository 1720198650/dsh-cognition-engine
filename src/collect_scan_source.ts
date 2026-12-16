// 由 src/index.ts 的 apply() 拆出（collectScanSource → collectScanSourceImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。

import type { ScanSource } from './proactive_scan.ts';

export function collectScanSourceImpl(api: any): ScanSource {
{
    // 用 withAge() 而不是 check_due_tasks()：后者的 overdueMs 只对**逾期**任务有意义，
    // 这里要的是「所有未完成任务的真实年龄」，口径和 /detail 完全一致。
    const due = api.taskManager
      .withAge()
      .filter((task: any) => task.status !== 'COMPLETED' && task.overdue)
      .map((task: any) => ({
        id: task.id,
        description: task.description,
        overdueHours: Math.max(0, Math.round(task.ageMs / 3_600_000)),
      }));
    const openGaps = api.gaps.open().map((gap: any) => ({ id: gap.id, text: gap.text }));
    const active = api.playbook.all().filter((entry: any) => entry.status === 'active');
    const brokenRules = active
      .filter((entry: any) => entry.evidence?.status === 'orphaned')
      .map((entry: any) => ({ id: entry.id, content: entry.content }));
    const expiredRules = active
      .filter((entry: any) => api.playbook.isExpired(entry))
      .map((entry: any) => ({ id: entry.id, content: entry.content }));
    return { dueTasks: due, gaps: openGaps, brokenRules, expiredRules };
  }
}
