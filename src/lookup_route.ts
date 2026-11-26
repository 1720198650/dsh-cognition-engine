/**
 * src/lookup_route.ts — LRN-11：先查自己，再决定联网还是问人。
 *
 * ## 问题
 *
 * `importFromSearch` 一上来就联网。可我们本地有记忆库 + 资料库——很多问题
 * 本地就有答案，联网既慢又可能拿到不一致的版本。
 *
 * ## 支撑
 *
 * **DiscoBench（arXiv:2606.27669）**《When Search Agents Should Ask》：
 * 摘要与实验给出四种策略的对比——
 * `SearchThenAsk ... of **93.4%**, substantially ... DirectGuess (**56.5%**) and
 * SearchHeavyGuess (**51.9%**)`；`The gap remains stable within every model`。
 * 附录表里更狠：`DirectAsk 0.7` vs `SearchThenAsk 22.6`（Hunyuan-3.0-Preview）——
 * **不搜就直接问人，比乱搜还差。**
 * 论文的表述：`repeatedly searching instead of asking for clarification often performs
 * worse than direct guessing`——反过来也成立：**该问的时候一直搜，是最差的一档。**
 *
 * **Self-RAG（arXiv:2310.11511，ICLR 2024）**：
 * 用 `ISREL`（检索到的 d 对 x 是否 relevant）与 `ISSUP`（y 是否被 d 支撑）这类
 * 反思 token 决定「要不要检索 / 检索到的是否够用」，而不是每次都检索。
 * 原文：`ISREL: {relevant, irrelevant} — d provides useful information to solve x`。
 * 也就是说：**先判「本地有没有可用的」，再决定要不要往外找。**
 *
 * ## 三选一的判据
 *
 * ```
 * 本地检索 → 高相似 + 新鲜        → local（直接用，不联网）
 *          → 有命中但低相似/过时  → web（联网找新的）
 *          → 0 命中               → 再分：
 *              「能搜到的事实」    → web
 *              「只有用户知道」    → ask（问人，别猜也别乱搜）
 * ```
 *
 * **「只有用户知道」怎么判**：只做保守的表面判断——问的是偏好/意愿/私人事实/
 * 本机环境这类外部检索拿不到的东西。判不出来一律走 web（宁可多搜一次，
 * 也别在能查到的时候去烦用户）。
 */

import { tokenize } from './memory.ts';

/** 本地命中是否够用。 */
export interface LocalHitLike {
  /**
   * 相似度。**注意：这是 BM25 量纲，不是 0-1。**
   * 实测同一库里「发版六步」能到 14.95，无关查询 0.00，但乱码查询也有 4.53——
   * 所以**不能拿绝对值当门槛**，见 decideLookupRoute 里的相对判据。
   */
  score: number;
  /** 命中正文（算查询词覆盖率要用）。 */
  content?: string;
  /** 事实的有效起始时间（毫秒）；没有就当未知。 */
  validFrom?: number;
}

/** 决策结果。 */
export type LookupRoute = 'local' | 'web' | 'ask';

export interface RouteDecision {
  route: LookupRoute;
  /** 为什么这么定（要能给人看，不能是个黑盒）。 */
  reason: string;
  /** 给 local 用：选中的本地命中下标。 */
  hitIndex?: number;
}

/**
 * 本地命中「够用」的绝对下限（BM25 量纲）。
 *
 * ⚠️ **单靠这个判不出来**。实测 217 条记忆的库里：
 *   相关查询 top = 2.84 ~ 22.64（跨 8 倍）
 *   无关查询 top = 0.00 ~ 7.81（含乱码 4.53、戚风蛋糕 7.81）
 * **重叠区 2.84~7.81，无解。**
 *
 * 所以这里只用来排除「几乎没分」的情况，真正的判据是下面的双条件。
 */
export const LOCAL_MIN_SCORE = 1.0;

/**
 * 判「够用」的双门槛：绝对分数 + 查询词覆盖率。
 *
 * 为什么是两个都要：实测两个指标各自都有重叠区，只有**同时很高**才可信。
 * - 绝对分数 8.0：实测无关查询最高 7.81（戚风蛋糕），8.0 以上基本只有真命中
 * - 覆盖率 30%：实测无关查询最高 14%，相关查询里高的能到 50%
 *
 * **这是保守门槛，不是最优门槛。** 代价是「记忆衰减倍率」这类真实问题
 * （top=3.97, cov=13%）会被判 web——多搜一次，但不会漏信息。
 * 反过来如果门槛放宽到能覆盖它，无关查询也会被误判成 local，那更糟。
 *
 * **E3：这两个数是我按实测分布定的，没有论文给这两个阈值。**
 * 论文（Self-RAG 的 ISREL）只说了「要判 relevant」，没给数值。
 */
export const LOCAL_ENOUGH_SCORE = 8.0;
export const LOCAL_ENOUGH_COVERAGE = 0.3;

/** 多久算「过时」（默认 30 天）。E3：与 decay 的基准半衰期同量级偏长。 */
export const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * 查询里的实词有多少比例出现在命中正文里。
 *
 * 这就是 Self-RAG `ISREL`（`d provides useful information to solve x`）的字面近似：
 * 查询要的词，答案里得真的有。
 */
export function queryCoverage(query: string, content: string): number {
  const qTokens = [...tokenize(query).keys()].filter((t) => t.length >= 2);
  if (qTokens.length === 0) return 0;
  const cTokens = tokenize(content);
  let hit = 0;
  for (const t of qTokens) if (cTokens.has(t)) hit += 1;
  return hit / qTokens.length;
}

/**
 * 只有用户自己知道的事（外部检索查不到）。
 *
 * 保守：只认明确的「偏好 / 意愿 / 私人 / 本机」信号。
 */
const ONLY_USER_KNOWS: readonly RegExp[] = [
  /我(?:想|要|希望|喜欢|讨厌|习惯|觉得|认为)/, // 意愿/偏好
  /你(?:觉得|认为|建议|推荐|选)/, // 征询判断
  /(?:哪个|哪种|哪个方案)(?:更)?(?:好|合适|对)/, // 选项取舍
  /(?:我的|我这边|我这里|我家|我单位|我司)/, // 私人/本机事实
  /(?:密码|口令|密钥|token|账号|用户名)/i, // 凭据（绝不该去搜）
  /(?:今天|明天|昨天|现在|刚才)(?:我|要|该)/, // 只有当下上下文知道
];

/**
 * 这句话问的是「只有用户知道的事」吗？
 *
 * 判不出来一律 false —— 走 web。宁可多搜一次，也别在能查到的时候去烦用户。
 */
export function onlyUserKnows(text: string): boolean {
  const t = text.trim();
  if (t.length === 0) return false;
  return ONLY_USER_KNOWS.some((re) => re.test(t));
}

/**
 * 三选一决策。
 *
 * @param query 用户/模型的问题
 * @param hits 本地检索结果（已按分数排序）
 * @param now 当前时间（毫秒）
 */
export function decideLookupRoute(
  query: string,
  hits: readonly LocalHitLike[],
  now: number = Date.now(),
): RouteDecision {
  const top = hits[0];
  if (top === undefined || top.score < LOCAL_MIN_SCORE) {
    // 0 命中（或几乎没分）：才轮到「搜还是问」这个判断
    if (onlyUserKnows(query)) {
      return {
        route: 'ask',
        reason: '本地没有命中，且这句问的是偏好/意愿/私人或本机事实——外部搜不到，直接问用户',
      };
    }
    return {
      route: 'web',
      reason:
        top === undefined
          ? '本地没有命中，这句问的是可检索的事实——联网找'
          : `本地最高分只有 ${top.score.toFixed(2)}（低于 ${LOCAL_MIN_SCORE}），等于没命中——联网找`,
    };
  }

  // 双条件：绝对分数 + 查询词覆盖率。两个都过才算够用。
  //
  // 为什么不用 dominance（第一名占前几名总分的比例）：实测反了——
  // 「量子纠缠」（无关）52% 判 local，「发版六步」（相关）28% 判 web。
  // 原因是记忆库有大量同质条目（几十条「反思:发布流程」），相关查询会同时命中
  // 多条同分项，反而把 dominance 拉低。所以这个指标在这里不可用。
  const coverage = queryCoverage(query, top.content ?? '');
  const fresh = typeof top.validFrom !== 'number' ? true : now - top.validFrom <= STALE_AFTER_MS;

  if (top.score >= LOCAL_ENOUGH_SCORE && coverage >= LOCAL_ENOUGH_COVERAGE && fresh) {
    return {
      route: 'local',
      reason:
        `本地命中够用（分数 ${top.score.toFixed(2)} ≥ ${LOCAL_ENOUGH_SCORE}，` +
        `查询词覆盖 ${(coverage * 100).toFixed(0)}% ≥ ${(LOCAL_ENOUGH_COVERAGE * 100).toFixed(0)}%，` +
        `且未超过 ${Math.round(STALE_AFTER_MS / 86400000)} 天）——不必联网`,
      hitIndex: 0,
    };
  }
  const why: string[] = [];
  if (top.score < LOCAL_ENOUGH_SCORE) why.push(`分数 ${top.score.toFixed(2)} < ${LOCAL_ENOUGH_SCORE}`);
  if (coverage < LOCAL_ENOUGH_COVERAGE) why.push(`查询词覆盖只有 ${(coverage * 100).toFixed(0)}%`);
  if (!fresh) why.push(`已超过 ${Math.round(STALE_AFTER_MS / 86400000)} 天`);

  // 本地不够可信时，先看这句是不是「只有用户知道」——那联网也查不到，
  // 该问人（DiscoBench：DirectAsk 虽差，但「查不到还硬搜」更差）。
  //
  // ⚠️ 这一条只在「本地不够可信」时才生效。本地够可信时走 local（见上），
  // 所以「我喜欢哪种排版」这种既有本地记忆又像偏好的问题，仍会走 local。
  if (onlyUserKnows(query)) {
    return {
      route: 'ask',
      reason: `本地不够可信（${why.join('，')}），且这句问的是偏好/意愿/私人或本机事实——外部也查不到，直接问用户`,
    };
  }
  return {
    route: 'web',
    reason: `本地有命中但不够可信（${why.join('，')}）——联网找更准的`,
  };
}

