/**
 * src/session_watch.ts — 会话活动观察 + 说话频率调度（2026-12-01）
 *
 * ## 为什么换数据源
 *
 * 原来 `petObserveOnce` 读的是**活动窗口标题**。它只能知道「你在用微信」，
 * 不知道你在干什么——所以吐槽只能是「你在弄 DSH 插件」这种废话，
 * 而且窗口标题变化快、噪音大，门控再准也没东西可说。
 *
 * DSH 的 `session/event` 是**真实工作内容**：哪一轮跑了多久、调了几个工具、
 * 是不是失败了、你问了什么。这些才是「有得聊」的素材。
 *
 * ## 说话频率怎么模拟人
 *
 * 人不会对每件事都发表评论。真实聊天的三个特征：
 *
 * 1. **突发**：说一句，然后安静一阵（不应期）；
 * 2. **受上限约束**：一小时最多说几句，说多了讨人嫌；
 * 3. **看事情轻重**：正常干活不说话，出事/等太久才开口。
 *
 * 所以这里用**漏桶累积 + 阈值触发**，而不是「每个事件都判断一次说/不说」：
 *
 *     notability += 事件的权重
 *     notability *= 时间衰减（半衰期 10 分钟）
 *     当 notability ≥ 1.0 且过了不应期且没超小时上限 → 说，然后清零
 *
 * 好处：
 *   - 平静时期自然不说话（权重低，攒不到阈值）；
 *   - 出事时很快开口（一次失败就 +0.5）；
 *   - 攒着的事会「发酵」——如果一直有事但不紧急，累积到阈值也会说；
 *   - 天然防刷屏（清零 + 不应期）。
 *
 * ## 与 ProAct 的关系
 *
 * 阈值触发相当于 ProAct（arXiv:2605.25971）式 3.2 的 value gate `S(z) ≥ θ`，
 * 但这里把「价值」做成**随时间累积**的量，而不是对单个候选打一次分——
 * 因为会话活动是连续流，不是离散候选。
 */
/** 一次会话活动。 */
export interface ActivityEvent {
    at: number;
    kind: 'turn-start' | 'turn-end' | 'tool-call' | 'user-message';
    /** 工具名 / 结束原因（abort、error、ok 等）。 */
    detail?: string;
    /** 这一轮已经持续多久（毫秒）。 */
    turnMs?: number;
    /** 本轮累计工具调用次数。 */
    toolCalls?: number;
    /** 是否异常结束。 */
    failed?: boolean;
}
export interface SpeakDecision {
    /** 该不该开口。 */
    speak: boolean;
    /** 累积的可说度（0 起，触发时约等于阈值）。 */
    notability: number;
    /** 为什么（可直接给用户看，不是黑盒）。 */
    reason: string;
    /** 给模型看的现场摘要；不说话时为空串。 */
    context: string;
}
export interface SessionWatchOptions {
    now?: () => number;
    /** 触发阈值。 */
    threshold?: number;
    /** 两句话之间至少隔多久。 */
    minIntervalMs?: number;
    /** 一小时内最多说几句。 */
    maxPerHour?: number;
    /** 可说度的半衰期。 */
    halfLifeMs?: number;
}
/** 各类事件的权重。数值经手调，见下方逐条说明。 */
export declare const ACTIVITY_WEIGHTS: {
    /** 正常结束一轮：干活本身不值得评论，只给一点底噪（永远攒不到阈值）。 */
    readonly turnEndOk: 0.05;
    /** 异常结束（error / abort）：最值得说，**单次就过线**。 */
    readonly turnEndFailed: 0.55;
    /** 一轮跑了很久（超过 LONG_TURN_MS）：等得久，人也想问一句。 */
    readonly turnEndLong: 0.45;
    /**
     * 工具调用特别多：翻了一堆东西。
     *
     * **0.42 而不是 0.35**：实测 0.35 + 0.05 底噪，经 10 秒衰减后是 0.3958，
     * 差 0.004 没过 0.4 的线——翻 15 个文件一句话不说，不合理。
     */
    readonly toolCallBurst: 0.42;
    /** 长时间没动静后又有活动：人会「哟你回来了」。 */
    readonly resumeAfterIdle: 0.45;
};
/** 一轮超过这么久算「久」。 */
export declare const LONG_TURN_MS: number;
/** 一轮里工具调用超过这么多次算「翻了一堆」。 */
export declare const TOOL_CALL_BURST = 10;
/** 多久没活动算「离开过」。 */
export declare const IDLE_GAP_MS: number;
/**
 * 触发阈值。
 *
 * **为什么是 0.4 而不是 1.0**：1.0 时实测单次失败（0.55）、单次长任务（0.5）、
 * 「离开一小时回来」（0.45）全都攒不到线，2 小时正常干活说 0 句、崩一次也不说话——
 * 那不是「像人」，那是哑巴。0.4 让这几类**单一事件就能开口**，
 * 而正常干活（每轮 0.05）仍然要连干 8 轮才勉强到线，配合衰减基本不会开口。
 *
 * 防刷屏不靠高阈值，靠 minInterval + maxPerHour 两道闸。
 */
export declare const DEFAULT_THRESHOLD = 0.4;
export declare const DEFAULT_MIN_INTERVAL_MS: number;
export declare const DEFAULT_MAX_PER_HOUR = 4;
export declare const DEFAULT_HALF_LIFE_MS: number;
/**
 * 会话观察器。
 *
 * 只做两件事：**累积可说度**、**判断该不该开口**。
 * 生成什么话不归它管（那是模型的事），它只回答「现在该不该说」。
 */
export declare class SessionWatcher {
    #private;
    private readonly clock;
    private readonly threshold;
    private readonly minIntervalMs;
    private readonly maxPerHour;
    private readonly halfLifeMs;
    /** 当前累积的可说度。 */
    private notability;
    /** 上次更新 notability 的时刻（用于按时间衰减）。 */
    private lastDecayAt;
    /** 上次开口的时刻。 */
    private lastSpokeAt;
    /** 最近一小时内的开口时刻。 */
    private spokeAt;
    /** 上一轮开始时刻（算这一轮跑了多久）。 */
    private turnStartedAt;
    /** 本轮工具调用次数。 */
    private toolCallsThisTurn;
    /** 上次有活动的时刻（判断「离开过」）。 */
    private lastActivityAt;
    /** 最近若干条活动，供生成上下文。 */
    private recent;
    constructor(options?: SessionWatchOptions);
    /** 当前可说度（已按时间衰减到此刻）。 */
    get currentNotability(): number;
    /**
     * 记一次活动。
     *
     * 返回值是这次活动带来的权重增量，便于测试和排查「为什么说了/没说」。
     */
    record(event: ActivityEvent): number;
    /**
     * 现在该不该开口。
     *
     * 三道闸按顺序：① 可说度够 ② 过了不应期 ③ 没超小时上限。
     * **顺序是有意的**：先判断「值不值得说」，再说「现在能不能说」——
     * 反过来会让「刚好过了冷却」这种无关理由触发发言。
     */
    shouldSpeak(): SpeakDecision;
    /**
     * 看一眼现在的活动摘要，**不消耗可说度、不占发言配额**。
     *
     * 用途：用户主动问「你在干嘛 / 看得到吗」时，需要如实回答当前状态。
     * 这跟「该不该主动开口」是两件事——回答提问不该吃掉攒着的可说度，
     * 也不该占用每小时发言次数。
     */
    peekContext(): string;
    /** 最近是否有活动（用于回答「你看得到吗」）。 */
    get hasActivity(): boolean;
    /** 手动重置（比如用户刚关了窗口，不想被追着说）。 */
    reset(): void;
}
