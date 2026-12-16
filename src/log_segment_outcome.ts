// 由 src/index.ts 的 apply() 拆出（logSegmentOutcome → logSegmentOutcomeImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。


export function logSegmentOutcomeImpl(api: any, rec: {
    sessionId: string;
    turnFrom: number;
    turnTo: number;
    texts: number;
    outcome:
      | 'ok'
      | 'skip-short'
      | 'skip-range'
      | 'skip-transcript'
      | 'llm-error'
      | 'parse-failed'
      | 'ingest-error';
    reason?: string;
    rawHead?: string;
  }): void {
{
    try {
      const file = api.join(api.dataDir(), 'cognition-segment-outcomes.jsonl');
      api.mkdirSync(api.dirname(file), { recursive: true });
      api.appendFileSync(file, `${JSON.stringify({ at: Date.now(), ...rec })}\n`, 'utf8');
    } catch {
      /* 落盘失败不影响摘要主流程 */
    }
  }
}
