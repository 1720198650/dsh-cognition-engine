export interface VoiceSample {
    id: string;
    text: string;
    /** 来源平台与外链，便于回查 */
    from: string;
    url?: string;
    /** 点赞数：只作为"有人认可这个说法"的弱信号，不当质量标准 */
    likes: number;
    chars: number;
    addedAt: number;
}
/** 语感样本的字数区间：太短没内容，太长不像说话。 */
export declare const VOICE_MIN_CHARS = 12;
export declare const VOICE_MAX_CHARS = 100;
/** 点赞门槛：0 赞的样本大概率是灌水。 */
export declare const VOICE_MIN_LIKES = 20;
/** 样本总数上限：调味料不是资料库，但也别只有几百条（2026-11-30 由 200 提到 600）。 */
export declare const VOICE_SAMPLE_CAP = 600;
/**
 * 收样前的质量筛。
 *
 * @param text 候选句子
 * @param likes 点赞数（弹幕来源才有意义）
 * @param trusted 一手语料（如用户本人说话）。**为真时跳过点赞门槛**，
 *   其余质量检查照旧。
 *
 * **为什么要 trusted**（2026-11-29，LINK-PET）：`VOICE_MIN_LIKES = 20` 是按弹幕设计的
 * ——从别人嘴里挑样本，得靠点赞数证明「这话值得学」。但用户自己跟宠物聊天说的话
 * 是**一手语料**，它没有点赞数，也不该被弹幕的门槛卡。
 *
 * 早先的写法是硬塞 `likes: 20` 蒙过门槛，**那是往数据里写假值**，
 * 以后统计「样本怎么来的」全是错的。改成显式标记来源可信度，`likes` 就诚实存 0。
 *
 * 这个判断是工程取舍（E3），不是论文结论。
 */
export declare function isVoiceWorthy(text: string, likes: number, trusted?: boolean): {
    ok: boolean;
    reason?: string;
};
export declare class VoiceStore {
    readonly filePath: string;
    private readonly clock;
    private data;
    constructor(options: {
        filePath: string;
        now?: () => number;
    });
    private load;
    private persist;
    /**
     * 收一条样本：先用 isVoiceWorthy 筛，再和已有样本去重（Dice ≥ 0.7 视为重复）。
     *
     * 返回是否收录与原因——被拒的原因要能说出来，不然用户不知道漏掉了什么。
     *
     * `trusted` 见 `isVoiceWorthy` 的说明：一手语料跳过点赞门槛，但 `likes` 原样存
     * （用户的话就存 0，不伪造）。
     */
    add(input: {
        text: string;
        from: string;
        url?: string;
        likes: number;
        trusted?: boolean;
    }): {
        added: boolean;
        reason?: string;
    };
    list(limit?: number): VoiceSample[];
    remove(id: string): boolean;
    stats(): {
        total: number;
        sources: number;
    };
    /**
     * 挑注入样本：赞高优先，但**保证长度和来源有差异**。
     *
     * 全挑长句会让我说话变啰嗦，全挑同一个视频会变成那个圈子的腔调。
     */
    pick(count?: number, isBlocked?: (text: string) => boolean): VoiceSample[];
    /**
     * 渲染注入段：只给样本，不给"规则"。
     *
     * 写成规则（"说话要短"）就是套话，等于没说；给真句子才是锚。
     */
    render(maxChars?: number, count?: number): string;
    /**
     * 带**立场过滤**的渲染（LINK-07）。
     *
     * ## 为什么要过滤
     *
     * 语感样本是从外部语料抓的（漫游线），可能包含违反 {@link StanceItem.kind} 为
     * `forbid` 的内容。**注入前必须拦掉**，否则等于引擎自己在教模型违规。
     *
     * ## 依据：sepia（项目）的做法
     *
     * > `a direct conflict between a persona move and the venue register is **surfaced**...`
     * >
     * > `name both rules in the report and **leave the choice to the user**`
     * >
     * > `the conflict is reported as **Persona cost:**`
     *
     * **关键不是「过滤掉就算」，是「说清因为哪条规则丢了什么」。**
     * 静默丢弃会让人以为语料不够，实际是被规则挡了。
     *
     * ## 为什么不改 render 的签名
     *
     * 已有调用方拿的是 `string`。加参数改返回类型会破坏它们。
     * 所以新增这个方法，老的 `render()` 转调它、只取 `.text`。
     *
     * @param maxChars 注入上限
     * @param count 最多给几条
     * @param isBlocked 返回 `{ blocked, reason }`。不传就不过滤。
     */
    renderFiltered(maxChars?: number, count?: number, isBlocked?: (text: string) => {
        blocked: boolean;
        reason?: string;
    }): {
        text: string;
        dropped: Array<{
            text: string;
            reason: string;
        }>;
    };
}
