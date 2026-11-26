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
export declare const LOCAL_MIN_SCORE = 1;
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
export declare const LOCAL_ENOUGH_SCORE = 8;
export declare const LOCAL_ENOUGH_COVERAGE = 0.3;
/** 多久算「过时」（默认 30 天）。E3：与 decay 的基准半衰期同量级偏长。 */
export declare const STALE_AFTER_MS: number;
/**
 * 查询里的实词有多少比例出现在命中正文里。
 *
 * 这就是 Self-RAG `ISREL`（`d provides useful information to solve x`）的字面近似：
 * 查询要的词，答案里得真的有。
 */
export declare function queryCoverage(query: string, content: string): number;
/**
 * 这句话问的是「只有用户知道的事」吗？
 *
 * 判不出来一律 false —— 走 web。宁可多搜一次，也别在能查到的时候去烦用户。
 */
export declare function onlyUserKnows(text: string): boolean;
/**
 * 三选一决策。
 *
 * @param query 用户/模型的问题
 * @param hits 本地检索结果（已按分数排序）
 * @param now 当前时间（毫秒）
 */
export declare function decideLookupRoute(query: string, hits: readonly LocalHitLike[], now?: number): RouteDecision;
