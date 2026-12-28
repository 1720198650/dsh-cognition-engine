/**
 * src/persona.ts — 轻人格块（S3）
 *
 * 定位：**轻人格，不是角色扮演**。
 *
 * 研究结论（docs/persona-research.md）：
 *   - Assistant Axis：模型越远离默认助手越容易漂向戏剧化人格 → 表达要轻；
 *   - Anchor 倒 U 形（Rahman & Desai 2025）：中等强度的人格表达在
 *     Trust / Likeability / Intention to Adopt 六个维度上优于两端。
 * 所以这里不写「你是一个热情开朗的少女」这种设定，只写：
 *   身份 1 句 / 风格 3 条 if-then / 价值观 3 条 trade-off / 边界 3 条。
 *
 * 四条硬规则（对应 upgrade-plan-v3 §4.3）：
 *   1. `traits` 只做审计、**不注入**——BFI-2 不是文本分类器，光写 trait 没用；
 *   2. `lockedPhrases` 被删或改写 → **拒绝保存**，边界不能被悄悄改；
 *   3. agent 只能 `propose`，用户 `confirm` 才生效；`human` 块 agent 永远不能改；
 *   4. `persona.value` 四段式，总规则 ≤ 5 条。
 *
 * 为什么要有 propose/confirm：人格是最容易被「顺手优化」改坏的东西。
 * 记忆写错了可以删，人格漂了用户只会觉得「它变了」却说不出哪里变了。
 */
import { type BoundaryReport } from './boundary.ts';
import { type DriftReport, type PersonaSnapshot } from './persona_drift.ts';
/** 单块历史记录（revision 之外的第二条追溯线）。 */
export interface PersonaHistoryEntry {
    at: number;
    by: 'user' | 'agent' | 'system' | 'auto';
    op: 'create' | 'replace' | 'reset';
    beforeHash?: string;
    afterHash: string;
    /**
     * 改动前的**原文快照**。
     *
     * 只有 hash 是回滚不了的——上一版只存 hash，用户说「刚才那次改坏了」时无从恢复。
     * 这里存快照，`undo()` 才有东西可退。上限 2000 字符足够覆盖 800 的块预算。
     */
    before?: string;
    reason?: string;
}
/** human 块的结构化画像条目（Memobase 式 profile slot，只审计不注入）。 */
export interface PersonaFact {
    key: string;
    value: string;
    confidence?: number;
    /**
     * **场合**（LRN-09 修正）：这条经验在什么情境下适用。
     *
     * ## 依据：CBR 的「概括性情节」
     *
     * **IJCAI 1985《A Process Model of Case-Based Reasoning》**：
     * > `A previous experience can thus be "**remembered**" if it is **organized in the
     * > same generalized episode** a new case is being integrated into`
     *
     * 「概括性情节」就是场合。**没有场合，经验就找不回来**。
     *
     * **Gero & Fujii（situated design）**：
     * > `a framework for a **situated concept formation agent** that develops knowledge
     * > from its sensory experience`
     *
     * 知识跟情境绑定，不能脱离场合单独成立。
     *
     * 例：`变电站照片配对` / `批处理类脚本` / `闲聊`
     */
    scene?: string;
    /**
     * 条目类型（LRN-09）。
     *
     * - `pattern`：从纠正里学的「场景 → 错法 → 对法」（CBR 的 case）
     * - `preference`：偏好
     * - `fact`：关于用户的稳定事实
     * - `constraint`：软约束
     *
     * 依据 Memobase（项目）：`the schema becomes a **persona_fact/preference/
     * soft_constraint taxonomy**`——人格层是结构化的，不是散记忆。
     */
    kind?: 'pattern' | 'preference' | 'fact' | 'constraint';
    /** pattern 专用：错的做法的（CBR 的 failed case） */
    wrongMove?: string;
    /** pattern 专用：对的做法的（CBR 的 adapted solution） */
    rightMove?: string;
}
/** 一个块（人格 / 用户画像）。 */
export interface PersonaBlockRecord {
    label: 'persona' | 'human';
    displayName?: string;
    /** 这个块最多注入多少字符。 */
    limit: number;
    /** true 时 agent 连 propose 都不允许。 */
    readOnly?: boolean;
    value: string;
    examples?: string[];
    /** 只做审计，**不注入**。0.2 / 0.5 / 0.8 三档，不写伪精度。 */
    traits?: Record<string, number>;
    /** 删掉或改写即拒绝保存。 */
    lockedPhrases?: string[];
    /** human 块的结构化画像（Memobase 式 slot），**不注入**，留给检索用。 */
    slots?: Record<string, unknown>;
    /** 结构化画像条目（与 slots 并存：schema 早先定的名字是 facts）。 */
    facts?: PersonaFact[];
    /** 交互风格数值（只审计，**不注入**）。 */
    interactionStyle?: Record<string, number>;
    narrative?: Record<string, string>;
    history: PersonaHistoryEntry[];
}
/** persona 文件整体。 */
export interface PersonaDocument {
    schema: 'cognition.persona';
    version: 1;
    revision: number;
    updatedAt: number;
    /** 上一次 revision 的内容 hash，串成可回溯的修订链。 */
    parentHash?: string;
    budget: {
        persona: number;
        human: number;
        total: number;
    };
    meta?: {
        notes?: string;
        tags?: string[];
    };
    blocks: {
        persona: PersonaBlockRecord;
        human: PersonaBlockRecord;
    };
}
/** 待确认的修改提案。 */
/**
 * confirm 的返回结果。
 *
 * ## `warnings` 是什么
 *
 * 有些改动**允许生效**，但必须让调用方看见——比如「删掉锁定的边界短语」。
 *
 * ## 为什么不用 `ok: false`
 *
 * 用户 2026-11-29 明确要求 `lockedPhrases` **默认不锁**。所以删掉边界短语
 * 不再是被拒绝的非法操作，而是**合法但值得记录**的操作。
 *
 * ## 但「不拒绝」不等于「静默」
 *
 * **Silent Inversion（Zenodo）**：
 * > `at the typical operating range of compression tools, **92 to 100 percent of
 * > negation instructions were executed with the prohibition silently removed**`
 *
 * **禁令在编辑过程中被静默删除，是实测 92%~100% 的事。**
 * 所以哪怕默认不锁，也必须留下痕迹——`warnings` + audit + history（可 undo）。
 */
export interface PersonaWarning {
    /**
     * 警告类型。
     *
     * - `locked-phrases-removed`：删掉了锁定的边界短语
     * - `no-boundary-declared`：改完之后人格里不再声明任何「边界：」
     */
    kind: 'locked-phrases-removed' | 'no-boundary-declared' | 'boundary-inconsistent';
    /** 涉及的短语（`no-boundary-declared` 时为空） */
    phrases: string[];
    /** 人话说明 */
    message: string;
    /** `boundary-inconsistent` 时附上完整报告（含免责声明） */
    boundary?: BoundaryReport;
}
export interface PersonaProposal {
    id: string;
    at: number;
    by: 'agent' | 'user';
    label: 'persona' | 'human';
    value: string;
    reason?: string;
}
export interface PersonaStoreOptions {
    filePath?: string;
    proposalPath?: string;
    now?: () => number;
    /**
     * 是否**强制**锁住边界短语（`lockedPhrases`）。**默认 false（不锁）**。
     *
     * ## 用户 2026-11-29 的决定
     *
     * 「默认不锁」——删掉边界短语不再被拒绝，只记警告 + 审计 + 可 undo。
     *
     * ## 为什么这个默认值有风险（证据在，不是我感觉）
     *
     * **Silent Inversion（Zenodo）**：`92 to 100 percent of negation instructions
     * were executed with the prohibition **silently removed**`。
     *
     * **Persona Adherence Jailbreak**：人格层是攻击面——
     * `the model's **optimization for role fidelity frequently overrides its
     * foundational safety alignment**`。
     *
     * **Mind the GAP（arXiv:2602.16943）**：加强约束确实有效——
     * `Safety-reinforced prompts improve all six models substantially:
     * Claude reaches 95% [93, 97] and GPT-5.2 rises from 31% to 73%`。
     *
     * 所以：**默认不锁是用户的选择，但每一条保护措施都不能省**
     * （warnings + audit + history）。
     */
    strictBoundaries?: boolean;
    /** 快照文件路径；默认跟人格文件同目录的 cognition-persona-snapshots.json。 */
    snapshotPath?: string;
}
/**
 * 人格块存储。
 *
 * 零依赖：就是一个 JSON 文件 + 一个提案文件。
 * 文件不存在 = 没有启用人格，`render()` 返回空串，注入段完全不占 token。
 */
export declare class PersonaStore {
    #private;
    private readonly filePath;
    private readonly proposalPath;
    private readonly clock;
    private doc;
    private proposals;
    private loaded;
    /** 最近一次写盘失败原因；成功写盘后清空。 */
    private saveError;
    /**
     * 是否强制锁边界短语。**默认 false（不锁）**——用户 2026-11-29 的决定。
     *
     * 只在 `confirm()` 的守门处用：true 时拒绝删锁定短语，false 时放行但记 warning。
     */
    private readonly strictBoundaries;
    /** PER-16：人格快照文件路径。 */
    private readonly snapshotPath;
    constructor(options?: PersonaStoreOptions);
    /** 读文件。文件不存在或格式不对都当作「没有人格」，不抛错。 */
    loadSync(): boolean;
    /**
     * 强制重新读盘（2026-11-29 加）。
     *
     * `loadSync()` 是 `if (this.loaded) return true` —— **只读一次**。
     * 所以手工改 `cognition-persona.json` 之后不重启 DSH 就看不到。
     * **改一次人格就要重启一次，不合理。**
     *
     * @returns 重新读盘成功没有
     */
    reload(): boolean;
    get path(): string;
    get present(): boolean;
    get document(): PersonaDocument | undefined;
    /**
     * 渲染要注入的人格段。
     *
     * **traits / slots / history 一律不注入**——它们进上下文只会稀释信号，
     * 还可能变成模型拿来「表演人格」的素材（Anchor 倒 U 形说的就是这件事）。
     */
    render(): string;
    /** 预算占用（页面显示用）。 */
    usage(): {
        persona: {
            chars: number;
            limit: number;
        };
        human: {
            chars: number;
            limit: number;
        };
        total: {
            chars: number;
            budget: number;
        };
        rendered: number;
    };
    /** 硬规则 4 的体检：不合格只给警告，不阻止保存（写作风格不该被程序卡死）。 */
    lint(value: string): string[];
    /**
     * 提交一次修改提案。
     *
     * agent 永远不能直接改：硬规则 3。`human` 块对 agent 完全关闭。
     */
    propose(input: {
        label: 'persona' | 'human';
        value: string;
        by: 'agent' | 'user';
        reason?: string;
    }): {
        proposal?: PersonaProposal;
        rejected?: string;
    };
    pending(): PersonaProposal[];
    /** 用户确认提案 → 真正写入。硬规则 2 在这里守门：lockedPhrases 不许丢。 */
    confirm(id: string, by?: 'user' | 'system'): {
        ok: boolean;
        reason?: string;
        warnings?: PersonaWarning[];
        revision?: number;
    };
    /**
    /**
    /**
    /**
     * 往人格块里写一条结构化条目（LRN-09）。
     *
     * ## 为什么 pattern 该存这里
     *
     * 设计文档 `persona-as-crosscutting-dimension.md` 4.4 说得很直白：
     * > `纠正 → 反思 → pattern`
     * > `应该进人格层（按场合存）`
     * > `现在进普通记忆 ← 错`
     *
     * ## 依据 CBR（Case-Based Reasoning）
     *
     * **IEEE Expert 1992**：
     * > `Case-based reasoning "**remembers**" previous problems and either **adapts
     * > their solutions** or uses their outcomes to **evaluate new cases**.`
     *
     * **UNB 技术报告**：
     * > `The basic cycle of a case-based reasoner is to **input a problem, find a
     * > relevant old solution, and adapt it**.`
     *
     * pattern 的 `trigger` 就是「找相关」的索引，`wrongMove`/`rightMove` 就是
     * 「失败案例 / 适配后的方案」。它天生是**案例**，不是**规则**。
     *
     * @param label 写哪个块（默认 persona）
     * @param fact  条目；同 `key` 的会被替换（updatedAt 更新）
     */
    upsertFact(label: 'persona' | 'human', fact: PersonaFact): PersonaFact | undefined;
    /**
     * 按场合找 pattern（LRN-09）。
     *
     * 依据 CBR 的检索步：`input a problem, find a relevant old solution`。
     * 场合匹配用**子串包含**（宽松）——精确匹配需要语义理解，零依赖做不了。
     */
    findPatterns(scene?: string): PersonaFact[];
    /**
     * **`at` 时刻的人格是什么样**（UNIFY-02 双时态 / as-of 查询）。
     *
     * ## 依据
     *
     * **BiTemporal RDF（MDPI）**：
     * > `It supports both **valid time and transaction time** to enable operators
     * > analogous to **temporal as-of and change-oriented queries**.`
     *
     * **Zenodo（双时态定义）**：
     * > `a **valid-time interval** (when the assertion **held in the world**) and a
     * > **transaction-time interval** (when the **system knew** it)`
     *
     * **TSUBASA（arXiv:2604.07894）** 说清了这个能力的产品价值：
     * > `"The user **previously preferred X, but as of [Date], prefers Y**"`
     *
     * ## 实现方式（只有一个时间轴，说清楚）
     *
     * 我们**只有 transaction time**（`history[].at`，什么时候改的），
     * 没有独立的 valid time——人格的「什么时候生效」就是「什么时候被记录」。
     * **两者合一是简化，不是双时态的全部**。真双时态要能表达
     * 「这条规则从 11-20 起生效、但 11-25 才知道」这种错位，我们做不到。
     *
     * ## 怎么算
     *
     * `history` 每条存的是**改动前**的快照（`before`）。所以：
     * - 找 `at > 查询时刻` 的**第一条**改动，它的 `before` 就是查询时刻的状态
     * - 找不到（查询时刻在最后一次改动之后）→ 当前值
     *
     * @param at 毫秒时间戳
     * @returns 两个块的正文；没有人格文件时返回 undefined
     */
    asOf(at: number): {
        persona: string;
        human: string;
    } | undefined;
    /**
     * 列出「人格变过哪些次」（UNIFY-02：change-oriented 查询）。
     *
     * 跟 `asOf` 配套——一个回答「那一刻是什么」，一个回答「有哪些刻值得问」。
     *
     * 依据同上（BiTemporal RDF 的 `change-oriented queries`）。
     */
    changePoints(): Array<{
        at: number;
        label: 'persona' | 'human';
        by: string;
        reason?: string;
    }>;
    /**
     * 拍一份人格快照（PER-16）。
     *
     * ## 为什么要用户主动拍，而不是自动
     *
     * `history[].before` 已经存了每次改动的快照——但那是**自动记录**，
     * 语义是「这次改动之前是什么」。
     *
     * `snapshot()` 是**用户主动说「现在这个状态是对的，记下来」**。
     * 以后 `driftCheck()` 就跟这个基准比，而不是跟「上一次改动」比。
     *
     * ## 存什么
     *
     * 只存**跟注入相关**的字段（`value` / `limit` / `lockedPhrases`）——
     * `slots` / `traits` 那类不注入的东西不占快照空间。
     *
     * @param label 备注（为什么拍这个快照），可选
     */
    snapshot(label?: string): PersonaSnapshot;
    /** 列全部快照（旧→新）。 */
    listSnapshots(): PersonaSnapshot[];
    /**
     * 从快照恢复。
     *
     * **走正常的 history 通道**——恢复也是一次改动，要能再 undo 回去。
     * 否则「恢复到旧快照」本身就成了不可逆操作。
     */
    restoreSnapshot(id: string): {
        ok: boolean;
        reason?: string;
        revision?: number;
    };
    /**
     * 偏移检测（PER-16）。
     *
     * ## 三类检查
     *
     * 1. **global**：跟快照比，正文和边界短语变了没有
     * 2. **链式·边界 vs 正文**：边界声明的短语在正文里还在不在（复用 `auditBoundaries`）
     * 3. **链式·边界之间冲突**：两条边界互相矛盾（**PICON：三条以上才看得出来**）
     *
     * ## local 永远是 `available: false`
     *
     * Runtime Priors 说 local drift 需要任务的中间输出——宿主不给，做不了。
     * 假装能做就是自欺。
     *
     * @param baseId 跟哪份快照比；不传就跟**最新一份**比
     */
    driftCheck(baseId?: string): DriftReport;
    /**
     * 撤销一次改动，恢复到它的 `before` 快照。
     *
     * 不传 `hash` 就撤销最近一次；传了就撤销那一次（按 `afterHash` 定位）。
     * 可以连续撤：每次都退一格，history 里会追加一条 `reason: 'undo'` 的记录。
     */
    undo(hash?: string): {
        ok: boolean;
        reason?: string;
        revision?: number;
        restoredFrom?: string;
    };
    reject(id: string): boolean;
    /** 直接用文件内容覆盖（迁移/初始化用；不经过提案，调用方必须是用户侧入口）。 */
    replaceDocument(doc: PersonaDocument): void;
    /**
     * 从零创建人格文件（**只能由用户侧调用**）。
     *
     * 已存在时拒绝——创建不该变成「覆盖旧人格」的后门。
     * `lockedPhrases` 从 `边界：a；b；c。` 这一行自动派生：
     * 用户亲手写下的边界，本来就是他最想守住的东西，创建时就该被锁住。
     */
    create(input: {
        persona: string;
        human: string;
    }): {
        ok: boolean;
        reason?: string;
        revision?: number;
    };
    /** 最近一次落盘失败的原因（null = 一切正常）。页面与路由用它暴露「改了但没存下」。 */
    get lastSaveError(): string | undefined;
}
/**
 * 从 `边界：a；b；c。` 这一行派生锁定短语。
 *
 * 用户亲手写下的边界就是他最想守住的约束，创建时自动锁住，
 * 之后任何提案想删掉它都会被 confirm 拒绝。找不到边界行就返回空数组
 * （不强行猜，也不假装有保护）。
 *
 * **只按分号断句，不按顿号。** 顿号是句内并列：
 * 「发版、推送、删数据这类不可逆的事」是一句完整的边界，按顿号切会得到
 * 「发版」「推送」两个两字碎片 —— 锁住它们等于锁了两个没意义的词，
 * 之后任何正常改写都会报「缺了锁定短语 发版」，是纯粹的误伤。
 */
export declare function deriveLockedPhrases(value: string): string[];
