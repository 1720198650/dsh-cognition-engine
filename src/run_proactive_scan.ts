// 由 src/index.ts 的 apply() 拆出（runProactiveScan → runProactiveScanImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。


export function runProactiveScanImpl(api: any): {
    score: number;
    parts: Record<string, number>;
    items: unknown[];
    canSpeak: { speak: boolean; reason: string };
    phase: string;
  } {
{
    const source = api.collectScanSource();
    const scored = api.scoreScan({
      pendingDue: source.dueTasks.length,
      unresolvedGaps: source.gaps.length,
      brokenEvidence: source.brokenRules.length,
      expiredRules: source.expiredRules.length,
      silenceMs: Math.max(0, Date.now() - api.lastTurnAtMs),
    });
    const items = api.proactiveStore.recordScan(source, scored.score);
    return {
      score: scored.score,
      parts: scored.parts,
      items,
      canSpeak: api.proactiveStore.canSpeak(scored.score),
      phase: api.proactiveStore.phase,
    };
  }
}
