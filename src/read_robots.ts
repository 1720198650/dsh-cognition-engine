// 由 src/index.ts 的 apply() 拆出（readRobots → readRobotsImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。

import type { FetchPolicy, RobotsRules } from './web_fetch.ts';

export async function readRobotsImpl(api: any, origin: string, host: string, policy: FetchPolicy): Promise<RobotsRules> {
{
    const cached = api.robotsCache.get(host);
    if (cached !== undefined) return cached;
    const result = await api.fetchOnce(`${origin}/robots.txt`, { ...policy, maxBytes: 512 * 1024 });
    const allowed = { crawlDelayMs: 0, matched: 'none' as const, allow: () => true };
    const denied = {
      crawlDelayMs: 0,
      matched: 'none' as const,
      allow: () => false,
    };
    let rules: RobotsRules;
    if (result.status >= 400 && result.status < 500) {
      // RFC 9309 §2.3.1.3：4xx 视为"没有限制"
      rules = allowed;
    } else if (!result.ok) {
      // §2.3.1.4：服务端错误（5xx / 超时 / 网络失败）是 MUST 假定"整站不可抓"
      rules = denied;
    } else {
      rules = api.parseRobots(result.text, policy.userAgent);
    }
    api.robotsCache.set(host, rules);
    return rules;
  }
}
