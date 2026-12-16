// 由 src/index.ts 的 apply() 拆出（importFromSearch → importFromSearchImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。

import type { AutoLearnRecord } from './autolearn.ts';

export async function importFromSearchImpl(api: any, text: string, reason: AutoLearnRecord['reason']): Promise<{
    queries: string[];
    imported: AutoLearnRecord['imported'];
    failed: AutoLearnRecord['failed'];
    provider: string | null;
    /** LRN-11：这次的检索路由（local 用本地 / web 联网 / ask 问人）。 */
    route?: 'local' | 'web' | 'ask';
    routeReason?: string;
    localAnswer?: { id: string; content: string; similarity: number };
    hint?: string;
  }> {
{
    const web = api.ctx.get?.('web') as
      | {
          search?: (request: { query: string; maxResults?: number; llmProvider?: string }, signal?: AbortSignal) => Promise<{ sources: Array<{ url: string; title?: string; snippet?: string; summary?: string }> }>;
          fetch?: (request: { url: string }, signal?: AbortSignal) => Promise<{ statusCode: number; body: { kind: 'html' | 'text'; content: string } }>;
        }
      | undefined;
    if (web === undefined || typeof web.search !== 'function' || typeof web.fetch !== 'function') {
      throw new Error('宿主没有提供 web 服务（搜索/抓取），自动学习不可用');
    }
    const queries = api.buildSearchQueries(text);

    // ── LRN-11：先查自己，再决定要不要联网 ──────────────────────────────
    //
    // DiscoBench（arXiv:2606.27669）：SearchThenAsk 93.4% 远高于 DirectGuess 56.5%
    // 与 SearchHeavyGuess 51.9%；附录里 DirectAsk 只有 0.7——不搜就问人最差，
    // 该问时一直搜也差。三档都要按情况选。
    // Self-RAG（arXiv:2310.11511）的 ISREL：先判「本地这条 d 对问题 x 是否 relevant」。
    try {
      const localHits = api.memory.recall(text, { mode: 'strict', limit: 5 });
      const decision = api.decideLookupRoute(
        text,
        localHits.map((hit: any) => ({ score: hit.similarity, content: hit.fact.content, validFrom: hit.fact.validFrom })),
      );
      if (decision.route === 'ask') {
        return {
          queries,
          imported: [],
          failed: [],
          provider: null,
          route: 'ask',
          routeReason: decision.reason,
          hint: '这句只有用户自己知道，不要联网猜——直接问用户。',
        };
      }
      if (decision.route === 'local' && decision.hitIndex !== undefined) {
        const chosen = localHits[decision.hitIndex];
        if (chosen !== undefined) {
          return {
            queries,
            imported: [],
            failed: [],
            provider: null,
            route: 'local',
            routeReason: decision.reason,
            localAnswer: {
              id: chosen.fact.id,
              content: chosen.fact.content,
              similarity: Number(chosen.similarity.toFixed(4)),
            },
            hint: '本地已有足够新且够像的记忆，没有联网。需要最新版本再明确要求联网。',
          };
        }
      }
      // route === web：继续走下面的联网流程（原有行为）
    } catch {
      /* 本地预检失败就照常联网，不让优化挡路 */
    }

    if (queries.length === 0) throw new Error('没有可检索的内容');
    const imported: AutoLearnRecord['imported'] = [];
    const failed: AutoLearnRecord['failed'] = [];
    for (const query of queries) {
      const { provider, model } = api.resolveModel();
      const result = await web.search({ query, maxResults: 5, ...(provider === '' ? {} : { llmProvider: provider }) });
      const picked = api.pickSources(result.sources ?? [], 2);
      if (picked.length === 0) {
        failed.push({ url: '(无结果)', reason: '这个检索词没搜到可用页面' });
        continue;
      }
      for (const source of picked) {
        try {
          const page = await web.fetch({ url: source.url });
          if (page.statusCode >= 400) {
            failed.push({ url: source.url, reason: 'HTTP ' + page.statusCode });
            continue;
          }
          const extracted = api.extractText(page.body.content, { maxChars: 20000 });
          if (extracted.text.trim().length === 0) {
            failed.push({ url: source.url, reason: '抽不出正文' });
            continue;
          }
          const record = api.sources.append({
            kind: 'web',
            title: source.title ?? source.url,
            content: extracted.text,
            locator: source.url,
          });
          api.ingestSource(record);
          imported.push({ sourceId: record.id, url: source.url, chars: extracted.text.length });
        } catch (error) {
          failed.push({ url: source.url, reason: api.messageOf(error) });
        }
      }
      void model;
      if (imported.length > 0) break; // 一个问题学到东西就停，别把检索词都跑一遍烧钱
    }
    api.recordAutoLearn({ at: Date.now(), reason, query: queries[0] ?? text.slice(0, 60), imported, failed });
    return { queries, imported, failed, provider: null };
  }
}
