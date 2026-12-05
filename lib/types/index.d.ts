/**
 * src/index.ts — cognition-engine 的 DSH（Cordis）插件总入口
 *
 * 导出形式：`export function apply(ctx, config)` + `export const inject = ['tools']`。
 * 插件在 apply 里用 ctx.effect 注册四个工具，并返回清理函数，符合 DSH 插件生命周期约定。
 *
 * 四个工具：
 *   cognition_remember  写入一条双时态记忆（可指定 validFrom / supersedes）
 *   cognition_recall    按 strict / historical / belief 三种时间口径召回
 *   cognition_reflect   三段式辩证反思（thesis → antithesis → synthesis，串行三次）
 *   cognition_state     记忆与图式网络统计
 */
import { TemporalMemoryStore } from './memory.ts';
import type { TemporalFact } from './memory.ts';
import { type PetLinkConfig } from './pet_link.ts';
interface ToolHost {
    /**
     * 宿主 tools.register。
     *
     * TOOLS-01：第二个参数 `options.when` 是宿主 `ToolRegistrationOptions` 的条件注册契约
     * （已用 cordis_inspect_query 查证：`register(definition, options = {})`，
     * `ToolRegistrationOptions { when?: (context: ToolActivationContext) => boolean | Promise<boolean> }`，
     * `ToolActivationContext { agent, modelSelection, signal }`）。
     * 这里只声明我们用到的最小形状，避免引入宿主类型依赖。
     */
    register(definition: unknown, options?: {
        when?: (context: {
            agent: {
                id: string;
            };
        }) => boolean | Promise<boolean>;
    }): () => void;
}
/** 落盘的整体状态。 */
/** 反思引擎模式：关闭 / 本地占位 / 真实模型。 */
export type ReflectionMode = 'off' | 'local' | 'real';
export declare function normalizeReflectionMode(value: unknown): ReflectionMode;
interface PluginLogger {
    info?(message: string): void;
    warn?(message: string): void;
    debug?(message: string): void;
}
interface PluginContext {
    tools?: ToolHost;
    get?(name: string): unknown;
    effect?(callback: () => () => void): unknown;
    /** 事件订阅（agent/pre-step 等）。 */
    on?(event: string, listener: (...args: any[]) => unknown): () => void;
    logger?: PluginLogger;
}
/** 插件配置（来自 cordis.patch.yml 的 config，全部可选）。 */
export interface CognitionConfig {
    decayHalfLifeHours?: number;
    strictThreshold?: number;
    assimilateThreshold?: number;
    overlapThreshold?: number;
    communityThreshold?: number;
    maxClusterSize?: number;
    /** 是否把跨会话摘要注入系统提示。默认 true；false 时只能靠 cognition_context 手动取。 */
    injectMemory?: boolean;
    /** 准则本注入预算（字符），默认 700。 */
    playbookChars?: number;
    /** 准则本条目上限，默认 12。 */
    playbookMaxEntries?: number;
    /**
     * 是否开启自动反馈闭环：用宿主的真实轮次（session/event）记录每轮注入了哪些准则，
     * 并在下一轮用「用户这句话是纠正还是确认」回写 appliedBad / appliedGood。
     *
     * 默认开启。关掉后注入快照与自动回写都停止，只剩手动 `/cognition-engine/feedback`。
     * 关掉的理由只有一个：怀疑正则误判在污染准则证据时，先停下来观察。
     */
    autoFeedback?: boolean;
    /**
     * 巡逻发现逾期任务时，是否自动调用模型做一次三段式复盘。
     *
     * 默认关闭：一次完整复盘 = 3 次模型调用 ≈ 3100 tokens，每 3 小时可能触发一次。
     * 关掉后巡逻仍会写「已超期 N 小时」的提示，只是不烧 token。
     */
    autoReflect?: boolean;
    /**
     * 反思/蒸馏的推理档位。留空 = 自动（选模型声明的最低档）。
     *
     * 设成别的值是省 token / 求质量之间的手动权衡：当前模型默认档位会先吐上万字推理，
     * 且推理 token 与正文共用 maxTokens，档位过高会把正文挤没。
     */
    reflectionEffort?: string;
    /** 多久没更新就算需要催办（小时）。 */
    heartbeatHours?: number;
    /** 后台巡视间隔（小时）。 */
    patrolIntervalHours?: number;
    /** 冷场判定阈值（分钟）。 */
    idleThresholdMinutes?: number;
    /** 主动发言默认只记录不发送。 */
    recordOnly?: boolean;
    /**
     * 备份保留份数（OPS-01）。默认 7，传 0 表示不自动清理。
     * 备份目录固定为数据目录的上一级 `~/.dsh/cognition-backups`。
     */
    backupKeep?: number;
    /**
     * 工具调用分级（GUARD-03）。默认 `audit`。
     *
     * DSH 的 `approval.setPolicy` 只有 `'ask' | 'never'` 两档——全审批会变成
     * 橡皮图章，全放行会幻觉式成功。所以这里补中间的地带：
     * - `off`：完全不介入
     * - `audit`：只把 safe/write/destructive/unknown 判级写进 audit，不拦
     * - `block`：拦住 destructive 与 unknown（**fail-closed**）
     *
     * 默认 `audit` 而不是 `block`：用户要的是「解放能力」，默认拦会挡活；
     * 但完全不判又等于没这道闸。先只留痕，看清真实调用分布再决定拦不拦。
     */
    toolGate?: 'off' | 'audit' | 'block';
    /**
     * 记忆准入规则（GUARD-02）。
     *
     * **只有 `transient` 在这里。** 其余三条（`sensitive` / `injection` /
     * `authority`）故意不暴露——它们不是「偏好」，是底线：
     * - `sensitive`：关了等于把密钥明文写进记忆文件
     * - `injection`：关了等于让注入句被提炼成「结论」，
     *   用我们自己的可信度给攻击者背书（docs/l2-security.md 第四节）
     * - `authority`：语义冲突不可修复，没有关掉的理由
     *
     * 依据 SafeHarbor（arXiv:2605.05704）：静态规则会 `over-refusal of benign
     * user requests`，正解是 `context-aware defense rules` 而不是「给用户一个
     * 全关的开关」；而 CACM 那篇说 `removing safeguards only creates
     * hallucinated success`。
     */
    admissionRules?: {
        /**
         * 寒暄/心跳拦截。默认 true。
         *
         * 这条**可以关**：它只是「省 token」，不是安全——关掉的后果是
         * 「好的」「收到」「ping」也会被写成记忆。影响的是整洁度，不是安全。
         */
        transient?: boolean;
    };
    /**
     * `block` 模式下的放行名单（按工具名，精确匹配）。
     *
     * 用途：某个工具名字被启发式误判成高危、但实际安全时，加进来跳过拦截。
     * **只能放行，不能加严**——加严请用准则本（playbook）的 enforce。
     */
    toolGateAllow?: string[];
    /**
     * 按场合限制工具（GUARD-04）。默认 `off`。
     *
     * `chat`：判定为闲聊时，拒掉「写记忆 / 拉资料 / 建任务」这类干活工具，
     * 只留读的（`cognition_recall` / `cognition_context` / `cognition_state`）——
     * 闲聊时想回忆点什么还是合理的。
     *
     * ## 依据
     *
     * **Unique AI 的 tool overload 评测**：`Adding just four tools that overlapped
     * with ones already there cost up to 27 points of accuracy on a single tool
     * choice and more than halved the correct answers on whole tasks.`
     * —— 但注意它说的是 **overlapped（重叠）**，不是「多」本身。
     *
     * **NeurIPS 2026《Route, Don't Overload》**：`for a capable model a large tool
     * space is a cost problem, not an accuracy problem`。
     *
     * 两篇合起来的意思是：**该去掉的是场合无关的工具，不是简单砍数量。**
     * 所以这里只按「闲聊用不上」这一条判据砍，不按「工具太多」砍。
     *
     * ## 为什么默认 off
     *
     * CTX-12 的场合判定是启发式（正则认明确闲聊词），判错就会把干活判成闲聊，
     * 然后工作工具全被拒——那是把活卡死。先让用户自己决定要不要开。
     */
    toolRestrict?: 'off' | 'chat';
    /**
     * tasks.json 路径。默认 `~/.dsh/cognition-engine/tasks.json`。
     *
     * 支持 `~`（展开到用户主目录）；相对路径按进程 cwd 解析，跨工作区/跨机器不可靠，
     * 不建议在配置里用相对路径。
     */
    tasksFile?: string;
    /** 记忆的落盘路径，默认 `~/.dsh/cognition-engine/cognition-state.json`。 */
    stateFile?: string;
    /** 准则本的落盘路径，默认 `~/.dsh/cognition-engine/cognition-playbook.json`。 */
    playbookFile?: string;
    /** 主题注册表的落盘路径，默认 `~/.dsh/cognition-engine/cognition-topics.json`。 */
    topicsFile?: string;
    /**
     * 人格块文件路径，默认 `~/.dsh/cognition-engine/cognition-persona.json`。
     *
     * 文件不存在 = 没有人格，注入段不占 token。要启用人格就把 schema 示例拷过去。
     */
    personaFile?: string;
    /** 是否注入人格块（文件存在才生效），默认 true。 */
    personaEnabled?: boolean;
    /**
     * 是否**强制**锁住人格里的边界短语（`lockedPhrases`）。**默认 false（不锁）**。
     *
     * ## 用户 2026-11-29 的决定
     *
     * 「默认不锁」——删掉边界短语不再被拒绝，只记 warning + 审计 + 可 undo。
     *
     * ## 这个默认值有风险，证据在
     *
     * **Silent Inversion（Zenodo）**：
     * > `92 to 100 percent of negation instructions were executed with the
     * > prohibition **silently removed**`
     *
     * **Persona Adherence Jailbreak**：人格层是攻击面——
     * > `the model's **optimization for role fidelity frequently overrides its
     * > foundational safety alignment**`
     *
     * **Mind the GAP（arXiv:2602.16943）**：加强约束确实有效——
     * > `Safety-reinforced prompts improve all six models substantially:
     * > Claude reaches 95% [93, 97] and GPT-5.2 rises from 31% to 73%`
     *
     * 所以：**默认不锁是用户的选择，但每一条保护措施都不能省**
     * （warnings + 审计 + undo）。要恢复保护就把这项设成 true。
     */
    strictBoundaries?: boolean;
    /**
     * 立场种子（PER-19）。不传就用 `DEFAULT_STANCE_SEED`。
     *
     * **只种没种过的**——用户删掉的种子不会因为重启而复活。
     * 依据 ASP.NET Core 的做法：种子要有稳定标识，只判断「这个在不在」。
     * 我们用种子文本当标识。
     */
    stanceSeed?: Array<{
        kind: 'goal' | 'prefer' | 'forbid';
        text: string;
        deny?: string[];
        origin?: string;
    }>;
    /**
     * 跟 dsh-pet 的联动（LINK-PET）。**默认关**。
     *
     * ## 门控为什么全可配
     *
     * **When Should the Agent Speak?（TMLR）**：
     * > `intervene iff the **expected benefit of acting exceeds the expected cost of
     * > interrupting**`
     * >
     * > `a **miscalibrated one imposes interruptions the user never solicited**`
     *
     * 同一篇指出 `Liu et al. (2026a)` 是唯一实现「每用户时间阈值」的系统，
     * 而且消融测过。**所以阈值不该写死在我代码里。**
     */
    petLink?: PetLinkConfig;
    /**
     * 是否开启「模型自己的 context 注记」（CTX-13）。**默认关闭**。
     *
     * 开了之后模型可以调 `cognition_context action=note` 往自己的 hidden note 里
     * 追加「这段该保留 / 这段可以丢」这类自我提醒。
     *
     * **为什么默认关闭**（Self-Managed Context 的实测提醒）：
     * `Self-management delegates a decision, so gains scale with the model's ability
     * to make it. A smaller model edited less often, skipped editing entirely on many
     * tasks`——能力弱的模型根本不会用这个工具，那时它只是个占位。
     *
     * 开了也不增加系统提示长度（注记走 hidden note，见 CTX-02）。
     */
    contextNotesEnabled?: boolean;
    /**
     * 是否开启技能层（LRN-12a）。默认 **false**。
     *
     * 依据 Voyager（arXiv:2305.16291）：`an ever-growing skill library ... for storing
     * and retrieving complex behaviors`，3.3x 物品 / 15.3x 更快。
     *
     * **为什么默认关**：Voyager 的技能是**可执行代码**，能验证、能报错；
     * 我们只能存自然语言步骤，没有「执行错误」这个反馈通道，
     * 技能的可靠性只能靠用户认可/纠正推断。在没有攒够使用数据前，
     * 开着容易把一次偶然的动作当成标准流程。
     *
     * 开了之后：匹配到技能就把它渲染进 hidden note（动态段，不毁 system prompt 缓存）。
     */
    skillsEnabled?: boolean;
    /**
     * 注入时按实体聚合（UNIFY-01 / D4）。**默认 `'auto'`**：实体覆盖率达到 10% 时自动打开（用户 2026-11-28 要求）。
     *
     * ## 为什么默认关
     *
     * **feature-flags（项目）**：`**Safe rollout - Default off.** A new flag's default
     * is the old behavior. Shipping the code does nothing until you deliberately turn it on.`
     *
     * 本项改的是**每轮注入**——改错了所有对话都受影响。所以：
     * 关闭时完全走原路径，**不产生任何差异**；`'auto'` 只在覆盖率达到阈值时才启用。
     *
     * ## 为什么「可能更差」是真实风险
     *
     * **EventSocraticKG（ACL 2026）**：`The same 15k tokens are enough to answer more
     * often when they hold **events** than when they hold **entity summaries**
     * (8.1% refusals against 14.8%)`。
     *
     * 我们的 `TemporalFact` 更像事件/命题，不是实体摘要。所以按实体聚合
     * **可能反而把不相关的凑一起**。开之前应该先 A/B 对比，不能只看「看起来整齐」。
     */
    entityAggregation?: boolean | 'auto';
    /**
     * 是否开启工具条件注册（TOOLS-01）。默认 true。
     *
     * 开了之后，只在该用的场景才暴露某些工具——目前只影响 `cognition_clarify`：
     * 用户消息看起来没歧义时就不出现（消息清楚时调它只会返回 ambiguous=false，是浪费）。
     *
     * ⚠️ 依据是「30-50+ 工具会掉选择准确率」（Anthropic / Zenodo 21274521），
     * 我们只有 7 个工具，**远低于阈值**，所以这里不是修准确率问题，只是省一次废调用。
     * 判据默认保守：拿不到消息 / 消息太短 / 含歧义信号 → 一律保留可见。
     * 想彻底不隐藏任何工具，设 false。
     */
    conditionalTools?: boolean;
    /**
     * 纠正反思时是否加「核对清单」段（`waitPrompt`）。**默认 true**。
     *
     * ## 原来这是 A/B 实验开关，为什么改成默认开
     *
     * 原来叫 `reflectWaitAb`，50/50 分流 + `/usage/ab` 对比。问题是：
     * **从加进去到现在 0 条记录**，而且 n=10 在统计上无意义——
     * 检测 5%→5.5% 需要每组几十万样本，`n=10 的 power 约 33%`
     * （Power and Sample Size Lab：`Most A/B tests in industry fail because the
     * sample is too small to detect anything`）。
     *
     * 参见 Flag Debt 的判据：`Stale flags < 10% of total` / `Unowned flags: 0`——
     * **挂着不用的开关是债，不是选项**。
     *
     * ## 为什么清单本身可以默认开
     *
     * 它是**三条可核对的具体问题**（把「不喜欢」当「错误」、reject 理由不可核对、
     * trigger 太宽），不是「再想想」。Mirage 罚的是 thinking tokens 变多，
     * **约束检查 ≠ 增加思考量**。
     */
    waitPromptEnabled?: boolean;
    /**
     * 是否开启风格指纹（S4）。
     *
     * 默认开启，但**只落统计量、不落原文**：记录的是平均句长、语气词频率这类数字，
     * 翻不出「当时说了什么」。要复现原文只能去 session 日志。
     */
    styleEnabled?: boolean;
    /** 风格样本下限（轮数），少于它一律报 insufficient，不给假分数。默认 60。 */
    styleMinTurns?: number;
    /** 风格样本下限（字符数），默认 6000。 */
    styleMinChars?: number;
    /** 自定义口癖（3–5 个），用于算 catchphrasePerK。默认空。 */
    styleCatchphrases?: string[];
    /**
     * dsh-superagent 的 HTTP 地址。默认 `http://127.0.0.1:3082`（WSL 里那个）。
     *
     * 面板的「超级代理」页签靠它做只读镜像。**不可达只是显示未连接，不影响本插件任何功能**。
     */
    superagentBaseUrl?: string;
    /** 请求 superagent 的超时（毫秒），默认 3000——对面在 WSL，不能把面板拖住。 */
    superagentTimeoutMs?: number;
    /**
     * 派活用的仓库 `owner/name`。设了之后面板能直接生成「新建 Issue」链接；
     * 不设就只生成可复制的派单文本。**不存任何 GitHub 凭据**——派活走你自己已登录的浏览器。
     */
    superagentRepo?: string;
    /**
     * **只读注入模式**：只把「准则本 + 人格」注册成提示段，别的一概不做。
     *
     * 为什么需要：dsh-superagent 的 preset 会话（执行器）**不继承 host 级 `systemPrompt.section`**，
     * 实测确认（同一个 profile 里标准预设会话有注入、执行器预设没有）。要让它吃到注入，
     * 必须把插件再挂进那个 preset。但挂完整插件会在同一个数据目录上产生第二个实例、
     * 两份内存快照互相覆盖——所以挂的是这个只读模式：
     * **不注册工具、不注册 HTTP 路由、不启动巡视、不写任何文件**，只出提示段。
     */
    injectionOnly?: boolean;
    /**
     * 是否把「人格 + 准则本」同步进 `$DSH_HOME/AGENTS.md` 的受控块。**默认 false**。
     *
     * 为什么需要：superagent 的 worker 会话用 preset 作用域，`systemPrompt.section` 到不了它；
     * 而 `@deepseek-ai/dsh-agent-instructions` 会把 `$DSH_HOME/AGENTS.md` 读进每一个 agent。
     * 为什么默认关：那是用户的全局指令文件，得用户点头才写。只替换
     * `<!-- cognition-engine:begin -->…<!-- cognition-engine:end -->` 之间的内容。
     */
    agentsFileSync?: boolean;
    /** 受控块目标文件；默认 `$DSH_HOME/AGENTS.md`（DSH_HOME 缺省 `~/.dsh`）。 */
    agentsFilePath?: string;
    /** 上锁时使用的固定口令；不设则每次上锁随机生成。 */
    lockToken?: string;
    /** 真模型：显式指定 provider / model，不设则跟随当前默认模型。 */
    llmProvider?: string;
    llmModel?: string;
    /** 启动时是否直接启用真模型。 */
    /** 反思引擎初始模式，默认 off（不开启，避免默认产出误导性输出）。 */
    reflectionMode?: string;
    /**
     * 反题没给出任何 CONTRADICTION/EVIDENCE 对时是否跳过合题。**默认 true（fail-closed）**。
     *
     * 「没找到矛盾」不等于「没问题」：模型自洽地走过场是最常见的失效模式，
     * 而零矛盾的结果什么都证明不了。关掉它 = 允许把「结构走完」当成「认知发生」。
     */
    reflectionFailClosed?: boolean;
    /**
     * CPE 回归闸门严格模式。**默认 true**。
     *
     * 打开时：回归集样本不足（status=insufficient）**不放行**，新准则转 shadow 观察，
     * 等有足够用例再启用。关掉时退回旧行为（insufficient 直接放行）。
     *
     * 为什么默认严：一个测不出来的闸门，通过它等于没有闸门。
     */
    cpeStrictGate?: boolean;
    /**
     * 写入记忆时，同主题下相似度超过这个值就作为「候选冲突」提示出来（0~1，默认 0.55）。
     * 只提示、不改数据。依据：Mem0 先检索候选再让模型选操作（arXiv:2504.19413）。
     */
    conflictHintThreshold?: number;
    /**
     * 每轮注入的**实例数**上限（准则条目 + 缺口行合计的软上限）。默认 8。
     *
     * 依据：ACL 2026《Understanding LLM Performance Degradation in Multi-Instance Processing》
     * （aclanthology 2026.acl-long.1470）——多实例处理在 20~100 条开始退化、更大规模崩塌，
     * 且**实例数的影响大于上下文长度**。所以超限时优先减少条数、把余下的折叠成一行。
     */
    injectMaxInstances?: number;
    /** 是否在注入末尾加一句「这只是本任务约定，不改变身份与安全边界」。默认 true。 */
    injectBoundaryNotice?: boolean;
    /** 是否按当前任务主题隔离注入（只注入相关主题 + 未归类）。默认 true。 */
    injectTopicScoped?: boolean;
    /** 注入只给索引（id+摘要），正文靠 recall 取。默认 false。 */
    injectIndexOnly?: boolean;
    /** 注入方式：off（不注入）/ index（只给 id+标题，默认）/ full（全文）。 */
    injectMode?: string;
    /** P4-2 试跑：最多看多少个历史回合，默认 60。 */
    probeMaxTurns?: number;
    /** P4-2 试跑：文本重叠阈值，默认 0.3。 */
    probeMinOverlap?: number;
    /** P4-2 试跑：反证达到多少条就拒收，默认 2。 */
    probeMaxCounter?: number;
    /**
     * 锚校验的两个覆盖率阈值（默认 0.9 / 0.6）。
     *
     * **经验值，未经标定**：audit-evidence.md 判为弱支撑。要调就改这里，别改 learning.ts 的常量。
     */
    anchorStrictCoverage?: number;
    anchorLooseCoverage?: number;
    /** 任务简报的事实相关性下限（默认 0.15，经验值）。 */
    briefMinRelevance?: number;
    /** 自动修订冷却小时（默认 24）与每日上限（默认 5）——经验值。 */
    reviseCooldownHours?: number;
    reviseMaxPerDay?: number;
    /** 准则冲突裁决倍率（默认 1.2）——经验值。 */
    conflictRatio?: number;
    /** 语感注入预算（字符，默认 120）。语感是调味，别让它挤掉事实和准则。 */
    voiceMaxChars?: number;
    /** 沉积层数据文件；默认 ~/.dsh/cognition-engine/cognition-sediment.jsonl。 */
    sedimentFile?: string;
    /** 沉积层单次位移系数 η，默认 0.02。 */
    sedimentEta?: number;
    /** 跨会话经验台账数据文件；默认 ~/.dsh/cognition-engine/cognition-episodes.jsonl。 */
    episodeFile?: string;
    /** 是否开启事件驱动的经验采集（默认 false：先只开诊断/手动，自动采集验证过再开）。 */
    episodesEnabled?: boolean;
    /** 是否把已验证经验召回注入 hidden note（默认 false，避免挤准则本；与采集分开）。 */
    episodesInject?: boolean;
    /**
     * 是否把 web_fetch 抓到的原文自动收进资料库（默认 true）。
     *
     * 用户 2026-12-06 的明确要求：落库必须是插件行为，不能靠人喊一句落一次。
     * 只收 web_fetch 不收 web_search——后者返回的是摘要片段，存进去会毁掉
     * 资料库「原文可追溯」这个承诺。
     */
    autoArchive?: boolean;
    /** 主题 wiki 目录；默认 ~/.dsh/cognition-engine/wiki。 */
    wikiDir?: string;
    /** 候选收件箱文件；默认 ~/.dsh/cognition-engine/cognition-inbox.json。 */
    inboxFile?: string;
    /** 估算用的模型单价（元 / 百万 tokens），默认 2。只影响看板，不影响实际计费。 */
    pricePerMTokens?: number;
    /** 增量维护开关：默认关（空数据上自动刷只会制造噪声）。 */
    wikiIncremental?: boolean;
    /** 一个主题变化多少条事实才值得增量刷新，默认 3。 */
    wikiIncrementalMinChanges?: number;
    /** 影子模式：只记录不生效，默认 true（Step 3）。 */
    sedimentShadow?: boolean;
    /**
     * 沉积层总开关，**默认关**（2026-11-19 定）。
     *
     * 依据 docs/audit-evidence.md：四维划分与五分类是自造概念，检索不到同构工作，
     * 判为弱支撑；且观察期到 11-25 时按 ≥20 条门槛大概率不达标。
     * 关掉只停"写新事件"，已有链不删（哈希链要留证）。
     */
    sedimentEnabled?: boolean;
    /** 语义判定通道：'rules' 规则兜底（默认）/ 'llm' 走真实模型五分类。 */
    sedimentJudge?: 'rules' | 'llm';
    /** L2 抓取超时毫秒，默认 15000。 */
    fetchTimeoutMs?: number;
    /** L2 单页最大字节，默认 2MB。 */
    fetchMaxBytes?: number;
    /** L2 允许抓本机回环（只给本地自测用），默认 false。 */
    fetchAllowLoopback?: boolean;
}
export declare const name = "cognition-engine";
/** 需要 tools 服务才能注册工具。 */
export declare const inject: string[];
/**
 * 反思回写记忆（Generative Agents 的闭环）：把 synthesis 存成一条可召回的记忆，
 * 并让结论也进图式网络，这样以后 expand 能把相关结论带出来。
 */
export declare function persistReflection(memory: TemporalMemoryStore, result: {
    query: string;
    synthesis: string;
}): TemporalFact;
export declare function apply(ctx: PluginContext, rawConfig?: unknown): (() => void) | undefined;
export {};
