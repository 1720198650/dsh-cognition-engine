/**
 * src/pet_link.ts — 跟 dsh-pet 的联动（LINK-PET）
 *
 * # 三个能力
 *
 * 1. **观察桌面**：读活动窗口标题，知道你在干什么
 * 2. **主动吐槽**：把这句话写进自建的 WPF 桌面对话窗（原来走 dsh-pet 的气泡，已废弃）
 * 3. **联动机记忆/人格**：`memory.register({ recall, capture })`
 *
 * # 为什么门控必须可配
 *
 * **When Should the Agent Speak?（TMLR）**：
 * > `intervene iff the **expected benefit of acting exceeds the expected cost of
 * > interrupting**`
 * >
 * > `**Proactivity relocates a decision.** A system that chooses when to speak
 * > **exercises judgment over the user's attention**, and a **miscalibrated one
 * > imposes interruptions the user never solicited**.`
 *
 * 同一篇还指出：**`Liu et al. (2026a)` 是唯一实现了「每用户时间阈值」的系统**，
 * 而且它还把这个阈值消融测过。
 *
 * **所以阈值不能由我定，必须你能改。** 本模块只提供默认值和判定函数，
 * 所有阈值走 `PetLinkConfig`。
 *
 * # 架构照 Coco（arXiv:2611.13457）
 *
 * > `**Observer Agent** that monitors desktop activity` →
 * > `transforms **high-frequency desktop observations** into **compact structured
 * > representations**` → `predict whether **proactive assistance would be valuable**`
 *
 * 对应到本模块：**观察窗口标题 → 压成哈希/短名 → 门控判定 → 说或不说**。
 * **不截图**（贵一个数量级，且涉隐私）。
 */
/**
 * 联动配置。**每一项都可以改**，默认值只是起点。
 *
 * 依据 TMLR：阈值是「对用户注意力的判断」，校准错了就是强加打断，
 * 所以没有理由把它写死在我的代码里。
 */
export interface PetLinkConfig {
    /** 观察源：session = 看 DSH 会话活动（默认）；window = 看活动窗口标题。 */
    source?: 'session' | 'window';
    /** 会话观察的触发阈值（可说度）。默认 0.4：单次失败/长任务就能开口。 */
    sourceThreshold?: number;
    /** 会话观察的最短间隔（毫秒）。默认 8 分钟。 */
    sourceMinIntervalMs?: number;
    /** 会话观察每小时最多说几句。默认 4。 */
    sourceMaxPerHour?: number;
    /** 总开关。关掉 = 完全不碰桌面也不注册 provider。 */
    enabled?: boolean;
    /** 允许**主动**吐槽（`/broadcast`）。关掉后仍然能被动对话。 */
    broadcastEnabled?: boolean;
    /** 一天最多主动说几次。0 = 不主动说。 */
    maxPerDay?: number;
    /** 活动窗口要停多久才「值得说」（毫秒）。 */
    minIdleMs?: number;
    /** 同一窗口冷却多久之后才可能再说（毫秒）。 */
    sameWindowCooldownMs?: number;
    /**
     * 静默时段 `[起, 止)`，24 小时制。
     *
     * 跨零点写法：`[23, 8]` = 23:00 到次日 08:00。
     * `undefined` = 没有静默时段。
     */
    quietHours?: [number, number];
    /** 观察窗口的间隔（毫秒）。 */
    observeIntervalMs?: number;
    /** 允许通过 `capture` 收语料。 */
    captureEnabled?: boolean;
    /** 允许通过 `recall` 向宠物人设注入语感。 */
    injectVoice?: boolean;
    /**
     * 要联动的宠物 id。默认 `'main'`。
     *
     * 从 `~/.dsh/dsh-pet/memory.json` 的结构 `{ "<entry>": { "<petId>": {...} } }`
     * 实测确认：默认那只是 `main.main`。多开宠物时改这里。
     */
    petId?: string;
}
/** 配置解析后的形状（全部必填）。 */
export interface ResolvedPetLinkConfig {
    enabled: boolean;
    /**
     * 观察源（2026-12-01 新增）。
     *
     * - `session`：看 DSH 会话活动（轮次时长、工具调用、失败）——**默认**。
     *   这是真实工作内容，比窗口标题有信息量得多。
     * - `window`：看活动窗口标题（旧行为）。只知道你在用哪个软件，
     *   吐槽容易变成「你在弄 DSH 插件」这种废话。
     */
    source: 'session' | 'window';
    /** 会话观察的触发阈值。 */
    sourceThreshold: number;
    /** 会话观察的最短间隔（毫秒）。 */
    sourceMinIntervalMs: number;
    /** 会话观察每小时最多说几句。 */
    sourceMaxPerHour: number;
    broadcastEnabled: boolean;
    maxPerDay: number;
    minIdleMs: number;
    sameWindowCooldownMs: number;
    quietHours: [number, number] | undefined;
    observeIntervalMs: number;
    captureEnabled: boolean;
    injectVoice: boolean;
    petId: string;
}
/** 默认值。**保守**：宁可少说，不要烦人。 */
export declare const PET_LINK_DEFAULTS: {
    readonly enabled: false;
    readonly broadcastEnabled: false;
    readonly maxPerDay: 3;
    readonly minIdleMs: number;
    readonly sameWindowCooldownMs: number;
    readonly quietHours: [number, number];
    readonly observeIntervalMs: 60000;
    readonly captureEnabled: true;
    readonly injectVoice: true;
    readonly petId: "main";
    readonly source: "session" | "window";
    readonly sourceThreshold: 0.4;
    readonly sourceMinIntervalMs: number;
    readonly sourceMaxPerHour: 4;
};
/** 把用户配置归一化成全部必填的形状。非法值回落默认。 */
export declare function resolvePetLinkConfig(raw: PetLinkConfig | undefined): ResolvedPetLinkConfig;
/** 门控输入。 */
export interface GateInput {
    /** 当前时间（毫秒） */
    now: number;
    /** 当前活动窗口标题（已裁剪） */
    window: string;
    /** 上一次看到的活动窗口 */
    lastWindow: string;
    /** 上次窗口变化的时刻 */
    windowChangedAt: number;
    /** 上次主动说话的时刻（0 = 从没说过） */
    lastBroadcastAt: number;
    /** 今天已经说了几次 */
    broadcastsToday: number;
    config: ResolvedPetLinkConfig;
}
/** 门控判定结果。 */
export interface GateDecision {
    /** 说还是不说 */
    ok: boolean;
    /**
     * 不说的原因（人话）。
     *
     * **这个是给用户看的**——不解释的门控等于黑箱，
     * 用户会怀疑「它怎么不说话了」或者「它怎么又说话」。
     */
    reason: string;
}
/**
 * 判断「现在该不该主动说一句」。
 *
 * **纯函数**：只算，不动状态。调用方负责更新 `lastBroadcastAt` 等。
 *
 * 判定顺序（先到先拒）：
 * 1. 总开关 → 2. 主动开关 → 3. 静默时段 → 4. 窗口为空 → 5. 窗口刚变（还在动）
 * → 6. 停够久了吗 → 7. 同窗口冷却 → 8. 今日配额
 */
export declare function shouldBroadcast(input: GateInput): GateDecision;
/** 标题最长留多少字（喂给模型用，太长没用）。 */
export declare const WINDOW_TITLE_CAP = 80;
/**
 * 把活动窗口标题清洗成「能给人看的短名」。
 *
 * **为什么需要**：Windows 标题里常带文档路径、用户名、未保存标记，
 * 例如 `项目计划.xlsx - Excel`、`C:\Users\某某\项目计划.xlsx - 记事本`。
 * 原样喂给模型会泄露路径，也没必要。
 *
 * 规则（顺序不能乱）：
 * 1. 路径 → **只留文件名**（不是整段删掉）
 * 2. 去 ` - 应用名` 后缀
 * 3. 去扩展名（只去最后一个 `.xxx`）
 * 4. 压空白、截断
 *
 * **第 1 步为什么是「留文件名」而不是「删整段」**（2026-11-29 实测踩的）：
 * 早期写法把 `<home>\项目计划.xlsx` 整段删掉，剩下 ` - Excel`，
 * 而后缀匹配要找 ` - `（带前导空格），`- Excel` 匹配不上，最后输出 `- Excel`。
 */
export declare function cleanWindowTitle(raw: string): string;
/**
 * 把语感段拼进宠物的人设。
 *
 * **依据 `dsh-pet` 的 `recall` 契约**：返回 `{ system }` 会覆盖原人设，
 * 不返回就保持原样。**只在有语感时才返回**，否则返回 `undefined`
 * 让原路径继续。
 */
export declare function buildVoiceOverlay(system: string, voice: string): {
    system: string;
} | undefined;
/**
 * 构造「看一眼桌面说句话」的提示词。
 *
 * ## 关键：这句吐槽必须是「我」说的，不能是通用助手腔
 *
 * 用户 2026-11-29 明确要求：**「真实吐槽不能是预设，要是你说出来的，弹在桌宠对话框」**。
 *
 * 所以两件事都要做：
 * 1. **不能有预设文案**——这句话必须每次现生成（插件里失败就闭嘴，不回落模板）
 * 2. **必须带人格和语感**——否则生成的是通用助手腔，不是「我」
 *
 * 人格放**最前面并标明「这是你的身份，不是要加工的材料」**，
 * 因为模型很容易把输入里的指令当成资料去总结。
 *
 * 约束写死在提示词里：
 * - 一句话，不超过 40 字（气泡显示不下）
 * - 说人话，不要「检测到您正在」这种机器腔
 * - 不确定就不要编（TMLR 的「校准」要求）
 * - **只输出那句话**，不要引号、不要解释、不要 markdown
 */
export declare function buildChitchatPrompt(window: string, options?: {
    persona?: string;
    voice?: string;
}): string;
/**
 * 把消息历史压成「用户：… / 你：…」的行（2026-12-01）。
 *
 * ## 为什么要有这个
 *
 * 用户指出「是不是没有上下文呀」——原来 petReply 只把当前这一句喂给模型，
 * 前面聊过的全丢，所以它只能答「我哪知道你问啥」。
 *
 * ## 两个容易错的点
 *
 * 1. **必须丢掉最后一条**：调用前 petWindowOnce 已把本次用户消息写进历史，
 *    不切掉就会和下面单独拼的「用户随口对你说」重复，模型会以为用户在自言自语。
 * 2. **单条要截断**：历史是背景不是正文，一条几百字会把上下文吃光。
 *
 * @param messages 完整消息历史（按时间升序）
 * @param currentText 本次要回复的用户消息
 * @param maxEntries 最多取几条（默认 8 = 4 轮）
 */
export declare function buildHistoryLines(messages: ReadonlyArray<{
    role: string;
    text: string;
}>, currentText: string, maxEntries?: number): string[];
/**
 * 生成「看着你干活」的吐槽提示词（2026-12-01，会话观察模式）。
 *
 * ## 与 buildChitchatPrompt 的区别
 *
 * 窗口模式只知道标题，所以提示词里反复强调「不确定就别猜」。
 * 会话模式拿到的是**真实工作内容**：一轮跑了多久、调了什么工具、是不是挂了。
 * 这时反而要它**具体说事**——不许再讲「你在弄 DSH 插件」那种废话。
 *
 * ## 为什么单独一个函数而不是加参数
 *
 * 两种模式的约束是相反的（一个要克制、一个要具体），塞进同一个函数
 * 会让提示词变成一堆 if，模型也分不清当前该走哪套。
 *
 * @param context SessionWatcher 生成的现场摘要（多行）
 */
export declare function buildSessionCommentPrompt(context: string, options?: {
    persona?: string;
    voice?: string;
}): string;
/**
 * 判断生成的回复是不是「元话术」而不是真吐槽。
 *
 * **为什么要这层**（2026-11-29）：提示词里已经写了「只输出那句话、不要说好的」，
 * 但模型不一定听。一旦它回「好的，我看到你正在打开 Excel」，这句话会原样弹到气泡里，
 * 比不说还糟——用户一眼就看出这是机器在复述任务。
 *
 * **宁可丢掉也不发**：返回空串就是不说话，门控下次还会再判断。
 *
 * 这个判断是工程取舍（E3），不是论文结论。
 */
export declare function looksLikeMeta(reply: string): boolean;
/**
 * 判断回复是不是在「报工具次数」而不是真吐槽（2026-12-04）。
 *
 * 为什么单列：用户明确说不要「19 次 run_code，这轮真能磨」这种机器日志。
 * 提示词改了也可能漏，加一道确定性拦截兜底——命中即丢（不弹日志）。
 *
 * 只拦「工具/机制 + 次数」，不拦「用户行为 + 次数」：
 *   「又改方案了，今天第三回了吧」是**好吐槽**（谈用户行为），必须放行；
 *   「连调十次工具」才是要拦的。
 */
export declare function looksLikeActivityMetrics(reply: string): boolean;
