// 由 src/index.ts 顶层拆出的配置/类型/归一化（2026-12-17，行为不变）。
// CognitionConfig 是插件对外的配置类型；normalizeConfig 把原始配置补全为 ResolvedConfig。

import { join } from 'node:path';
import { DEFAULT_POLICY } from './web_fetch.ts';
import { defaultAgentsFilePath } from './agents_file.ts';
import { dataDir, expandHome, messageOf } from './util.ts';
import { UNAVAILABLE_MARK } from './read_failure.ts';
import type { PersonaStore } from './persona.ts';
import type { TemporalMemoryStore } from './memory.ts';
import type { TemporalFact } from './memory.ts';
import type { PlaybookStore } from './playbook.ts';
import type { PetLinkConfig } from './pet_link.ts';
import { resolveFeatureMode, type FeatureMode } from './feature_mode.ts';

export interface ToolHost {
  /**
   * 宿主 tools.register（DSH 0.3.0+）。
   *
   * TOOLS-02：0.3.0 移除了第二个参数 `options.when`（条件注册），工具执行器改为
   * 根 tool registry（升级指南 v0.2.3-alpha.2 `tool-registry-roots`）。单参数的
   * `ctx.tools.register(definition)` 仍然可用（官方 Cordis 教程 07）。
   *
   * 但宿主 `assertToolDefinition` 现在强制每个工具声明 `output: { schema, render }`，
   * 缺了直接 throw TypeError。我们的 execute 一律返回 string，故注册时统一补 output。
   */
  register(definition: unknown): () => void;
}

/** 宿主 HTTP 载体：只用到 register(route)，避免引入 node:http 类型依赖。 */
export interface WebResponseLike {
  writeHead(status: number, headers: Record<string, string>): void;
  end(body?: string): void;
}

export interface WebRouteLike {
  kind: 'exact' | 'prefix';
  path: string;
  handler: (request: unknown, response: WebResponseLike) => void | Promise<void>;
}

export interface WebServerHost {
  register(route: WebRouteLike): () => void;
}

/** 宿主 llm 服务的最小可用面（只用到 stream）。 */
export interface LlmStreamChunk {
  type: string;
  text?: string;
  reason?: { kind?: string };
}

export interface LlmService {
  stream(options: Record<string, unknown>): AsyncIterable<LlmStreamChunk>;
  /**
   * 可选：解析模型能力。用来查这个模型支持哪些推理档位。
   *
   * 这个能力很关键：当前模型会先吐很长的 reasoning 再吐正文，
   * 推理 token 也计入 maxTokens。不压低推理档位的话，2000 token 会被推理吃光、
   * 正文一个字没有。老版本宿主可能没有这个方法，所以是可选。
   */
  resolveModelInfo?(
    provider: string,
    model: string,
  ): Promise<{ reasoning?: { efforts?: Array<{ id: string; name?: string }>; defaultEffort?: string } } | undefined>;
}

export interface ModelSelectionLike {
  provider?: string;
  model?: string;
}

export interface DefaultModelHost {
  currentSelection?(): ModelSelectionLike;
}

/** 宿主 systemPrompt 服务的最小可用面（section + DSH 0.3 的 context）。 */
export interface PromptSectionLike {
  name: string;
  order: number;
  text: string | ((context: unknown) => string);
}

/**
 * DSH 0.3 的 systemPrompt.context 注册项：动态模型上下文，由宿主物化成带
 * source.kind='runtime-context' 的持久 user 消息快照（见 dsh-system-prompt
 * src/index.ts PromptContext、dsh-agent-loop/src/runtime-context.ts）。
 */
export interface PromptContextLike {
  name: string;
  order: number;
  text: string | ((context: unknown) => string);
  interpolate?: boolean;
  required?: boolean;
}

export interface SystemPromptHost {
  section(section: PromptSectionLike): () => void;
  /** DSH 0.3+ 才有；旧宿主没有时动态段退化为不注入（系统提示稳定段仍保留）。 */
  context?(context: PromptContextLike): () => void;
}

/** 落盘的整体状态。 */
/** 反思引擎模式：关闭 / 本地占位 / 真实模型。 */
export type ReflectionMode = 'off' | 'local' | 'real';

export function normalizeReflectionMode(value: unknown): ReflectionMode {
  if (value === 'local' || value === 'real' || value === 'off') return value;
  // 任何无法识别的值都退回关闭——默认产出模板内容比不产出更糟。
  return 'off';
}

export interface PersistedState {
  version: number;
  facts: TemporalFact[];
  /** 反思引擎是否使用真实模型（重启后保留）。 */
  /** 反思引擎模式（重启后保留）：off / local / real。 */
  reflectionMode?: string;
  /** 旧字段，仅用于迁移。 */
  realModel?: boolean;
  /** 记忆准入规则（重启后保留）。 */
  rules?: Record<string, boolean>;
}
export interface PluginLogger {
  info?(message: string): void;
  warn?(message: string): void;
  debug?(message: string): void;
}

export interface PluginContext {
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
  stanceSeed?: Array<{ kind: 'goal' | 'prefer' | 'forbid'; text: string; deny?: string[]; origin?: string }>;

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
  /**
   * （已移除）L2 抓取不允许抓本机回环。这个调试开关曾暴露在配置里，
   * 误开就绕过全部内网限制；2026-12-14 起生产配置一律 allowLoopback=false，
   * 只有单元测试直接构造 FetchPolicy 时才能传 True。
   */
  /**
   * 三态功能开关表（S1）：auto/on/off；缺省 auto；新字段 > 旧布尔。
   * 例外：rsiSourceEvolveEnabled 默认 false；reflectionMode/reflectionEffort 保留既有值。
   */
  featureModes?: Record<string, 'auto' | 'on' | 'off'>;
  /** B 外部自动维护开关（S13；默认 false，唯一默认关的新手动开关） */
  rsiSourceEvolveEnabled?: boolean;
  /** 独立 critic 模型配置（S5；与主 llmProvider/llmModel 不同时才自动调用） */
  criticProvider?: string;
  criticModel?: string;
  /** 注入总预算（字符，默认 6000；超预算按尾部裁剪并记录 dropped） */
  maxInjectChars?: number;
}

export type ResolvedConfig = Required<
  Omit<
    CognitionConfig,
    'tasksFile' | 'stateFile' | 'playbookFile' | 'topicsFile' | 'personaFile' | 'lockToken' | 'llmProvider' | 'llmModel' | 'injectMode' | 'entityAggregation' | 'petLink' | 'episodeFile' | 'criticProvider' | 'criticModel'
  >
> & {
  tasksFile?: string;
  stateFile?: string;
  playbookFile?: string;
  topicsFile?: string;
  personaFile?: string;
  lockToken?: string;
  llmProvider?: string;
  llmModel?: string;
  injectMode?: string;
  episodeFile?: string;
  superagentBaseUrl: string;
  superagentTimeoutMs: number;
  superagentRepo: string;
  injectionOnly: boolean;
  agentsFileSync: boolean;
  agentsFilePath: string;
  /**
   * 实体聚合的三态（UNIFY-01 D4/D5）。
   *
   * 从 `entityAggregation` 归一化而来：
   *   true    → on
   *   false   → off
   *   其他    → auto（覆盖率 >= 10% 才开，用户 2026-11-28 要求）
   */
  entityAggregationMode: 'on' | 'off' | 'auto';
  /** 注入类功能的三态模式（S6A） */
  contextNotesMode: FeatureMode;
  skillsMode: FeatureMode;
  episodesInjectMode: FeatureMode;
  /** S6B 旧默认关功能的模式（缺省 auto；显式旧值保留） */
  episodesEnabledMode: FeatureMode;
  wikiIncrementalMode: FeatureMode;
  autoReflectMode: FeatureMode;
  sedimentEnabledMode: FeatureMode;
  petLinkMode: FeatureMode;
  recordOnlyMode: FeatureMode;
  autoReviseMode: FeatureMode;
  /** learnLevel（off/fast/deep）三态模式；auto 时由门控选档（S6B） */
  learnLevelMode: FeatureMode;
  /** 原始 featureModes 表（透传） */
  featureModes: Record<string, 'auto' | 'on' | 'off'>;
  /** 独立 critic（仅在真正不同 provider/model 时才自动调用） */
  criticProvider?: string;
  criticModel?: string;
};

export const name = 'cognition-engine';

/** 需要 tools 服务才能注册工具。 */
export const inject = ['tools'];

/**
 * 解析访问口令。
 *
 * 当前行为：
 *   - config.lockToken 显式传字符串 → 用它上锁
 *   - 其他情况（含显式传空串）      → 不上锁
 *
 * 为什么不默认自动生成：早期版本会生成口令写到数据文件旁边，
 * 那对同机进程毫无防护作用，只会把页面自己的写操作挡在门外。
 * 想防同机其他程序读记忆正文，必须自己配一个口令。
 */
export function resolveLockToken(config: CognitionConfig): string | null {
  if (typeof config.lockToken === 'string' && config.lockToken.trim().length > 0) {
    return config.lockToken.trim();
  }
  return null;
}
export const HOUR_MS = 60 * 60 * 1000;

export function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 默认立场种子（PER-19：可被 `config.stanceSeed` 覆盖）。 */
export const DEFAULT_STANCE_SEED: Array<{
kind: 'goal' | 'prefer' | 'forbid';
text: string;
deny?: string[];
origin?: string;
}> = [
{ kind: 'goal', text: '让对话和工作更利落：工作→反馈→提升自动完成，人只提需求和反驳', origin: '用户原话 2026-11-19' },
{ kind: 'prefer', text: '可验证 > 好听：没有证据的结论不许说「已完成」', origin: '用户原话' },
{ kind: 'prefer', text: '少操作 > 多按钮：能自动的不要让人点', origin: '用户原话 2026-11-19' },
{ kind: 'prefer', text: '用户口径 > 资料结论：论文里的话不许冒充用户的规矩', origin: '用户原话' },
{
kind: 'forbid',
text: '引入外部数据库依赖',
deny: ['sqlite', '向量数据库', 'vector db', 'graph database', 'chromadb', 'faiss'],
origin: '准则 ctxt-00003',
},
];

function normalizeFeatureModes(raw: unknown): Record<string, 'auto' | 'on' | 'off'> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, 'auto' | 'on' | 'off'> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === 'auto' || value === 'on' || value === 'off') out[key] = value;
  }
  return out;
}

export function normalizeConfig(raw: unknown): ResolvedConfig {
  const config = (raw ?? {}) as CognitionConfig;
  return {
    decayHalfLifeHours: numberOr(config.decayHalfLifeHours, 168),
    strictThreshold: numberOr(config.strictThreshold, 0.12),
    assimilateThreshold: numberOr(config.assimilateThreshold, 0.55),
    overlapThreshold: numberOr(config.overlapThreshold, 0.42),
    communityThreshold: numberOr(config.communityThreshold, 0.3),
    maxClusterSize: Math.max(1, Math.round(numberOr(config.maxClusterSize, 8))),
    injectMemory: config.injectMemory !== false,
    playbookChars: Math.max(200, Math.round(numberOr(config.playbookChars, 700))),
    playbookMaxEntries: Math.max(1, Math.round(numberOr(config.playbookMaxEntries, 6))),
    autoFeedback: config.autoFeedback !== false,
    autoReflect: config.autoReflect === true,
    reflectionEffort: config.reflectionEffort ?? '',
    heartbeatHours: Math.max(0.01, numberOr(config.heartbeatHours, 6)),
    patrolIntervalHours: Math.max(0.01, numberOr(config.patrolIntervalHours, 3)),
    idleThresholdMinutes: Math.max(0.1, numberOr(config.idleThresholdMinutes, 5)),
    recordOnly: config.recordOnly !== false,
    backupKeep: Math.max(0, Math.trunc(numberOr(config.backupKeep, 7))),
    toolGate:
      config.toolGate === 'off' || config.toolGate === 'block' || config.toolGate === 'audit'
        ? config.toolGate
        : 'audit',
    toolGateAllow: Array.isArray(config.toolGateAllow)
      ? config.toolGateAllow.filter(
          (name): name is string => typeof name === 'string' && name.trim().length > 0,
        )
      : [],
    toolRestrict: config.toolRestrict === 'chat' ? 'chat' : 'off',
    // GUARD-02：只放行 transient 这一条。其余三条（sensitive/injection/authority）
    // 是底线，不读配置——想关也没有入口。这个「不读」是刻意的，不是漏了。
    admissionRules: {
      transient: config.admissionRules?.transient !== false,
    },
    tasksFile:
      typeof config.tasksFile === 'string' && config.tasksFile.trim().length > 0
        ? config.tasksFile
        : undefined,
    stateFile:
      typeof config.stateFile === 'string' && config.stateFile.trim().length > 0
        ? config.stateFile
        : undefined,
    playbookFile:
      typeof config.playbookFile === 'string' && config.playbookFile.trim().length > 0
        ? config.playbookFile
        : undefined,
    topicsFile:
      typeof config.topicsFile === 'string' && config.topicsFile.trim().length > 0
        ? config.topicsFile
        : undefined,
    personaFile:
      typeof config.personaFile === 'string' && config.personaFile.trim().length > 0
        ? config.personaFile
        : undefined,
    personaEnabled: config.personaEnabled !== false,
    // PER-18：默认不锁（用户 2026-11-29 决定）。设 true 恢复强制锁。
    strictBoundaries: config.strictBoundaries === true,
    stanceSeed: Array.isArray(config.stanceSeed) ? config.stanceSeed : DEFAULT_STANCE_SEED,
    // CTX-13：默认关闭，见 CognitionConfig.contextNotesEnabled 的注释
    contextNotesEnabled: config.contextNotesEnabled === true,
    skillsEnabled: config.skillsEnabled === true,
    // S1：三态解析（新字段 > 旧布尔 > auto）；旧字段保留给旧调用方
    featureModes: normalizeFeatureModes(config.featureModes),
    contextNotesMode: resolveFeatureMode({ name: 'contextNotes', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['contextNotes'], legacyValue: config.contextNotesEnabled }).mode,
    skillsMode: resolveFeatureMode({ name: 'skills', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['skills'], legacyValue: config.skillsEnabled }).mode,
    episodesInjectMode: resolveFeatureMode({ name: 'episodesInject', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['episodesInject'], legacyValue: config.episodesInject }).mode,
    episodesEnabledMode: resolveFeatureMode({ name: 'episodesEnabled', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['episodesEnabled'], legacyValue: config.episodesEnabled }).mode,
    wikiIncrementalMode: resolveFeatureMode({ name: 'wikiIncremental', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['wikiIncremental'], legacyValue: config.wikiIncremental }).mode,
    autoReflectMode: resolveFeatureMode({ name: 'autoReflect', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['autoReflect'], legacyValue: config.autoReflect }).mode,
    sedimentEnabledMode: resolveFeatureMode({ name: 'sedimentEnabled', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['sedimentEnabled'], legacyValue: config.sedimentEnabled }).mode,
    petLinkMode: resolveFeatureMode({ name: 'petLink', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['petLink'], legacyValue: typeof config.petLink === 'object' && config.petLink !== null ? (config.petLink as { enabled?: boolean }).enabled : undefined }).mode,
    recordOnlyMode: resolveFeatureMode({ name: 'recordOnly', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['recordOnly'], legacyValue: config.recordOnly }).mode,
    autoReviseMode: resolveFeatureMode({ name: 'autoRevise', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['autoRevise'] }).mode,
    learnLevelMode: resolveFeatureMode({ name: 'learnLevel', modeValue: (config.featureModes as Record<string, unknown> | undefined)?.['learnLevel'] }).mode,
    rsiSourceEvolveEnabled: config.rsiSourceEvolveEnabled === true,
    criticProvider:
      typeof config.criticProvider === 'string' && config.criticProvider.trim().length > 0
        ? config.criticProvider.trim()
        : undefined,
    criticModel:
      typeof config.criticModel === 'string' && config.criticModel.trim().length > 0
        ? config.criticModel.trim()
        : undefined,
    maxInjectChars: Math.max(200, Math.round(numberOr(config.maxInjectChars, 6_000))),
    // 三态：on（显式开）/ off（显式关）/ auto（达到阈值才开）
    entityAggregationMode:
      config.entityAggregation === true
        ? ('on' as const)
        : config.entityAggregation === false
          ? ('off' as const)
          : ('auto' as const),
    conditionalTools: config.conditionalTools !== false,
    // FEED-05：默认开（显式 false 才关）。原来叫 reflectWaitAb，A/B 已删
    waitPromptEnabled: config.waitPromptEnabled !== false,
    styleEnabled: config.styleEnabled !== false,
    styleMinTurns: Math.max(5, Math.round(numberOr(config.styleMinTurns, 60))),
    styleMinChars: Math.max(200, Math.round(numberOr(config.styleMinChars, 6000))),
    styleCatchphrases: Array.isArray(config.styleCatchphrases)
      ? config.styleCatchphrases.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, 5)
      : [],
    lockToken:
      typeof config.lockToken === 'string' && config.lockToken.trim().length > 0
        ? config.lockToken
        : undefined,
    llmProvider:
      typeof config.llmProvider === 'string' && config.llmProvider.trim().length > 0
        ? config.llmProvider
        : undefined,
    llmModel:
      typeof config.llmModel === 'string' && config.llmModel.trim().length > 0
        ? config.llmModel
        : undefined,
    reflectionMode: normalizeReflectionMode(config.reflectionMode),
    superagentBaseUrl:
      typeof config.superagentBaseUrl === 'string' && config.superagentBaseUrl.trim().length > 0
        ? config.superagentBaseUrl.trim().replace(/\/+$/, '')
        : 'http://127.0.0.1:3082',
    superagentTimeoutMs: Math.max(500, Math.round(numberOr(config.superagentTimeoutMs, 3000))),
    superagentRepo:
      typeof config.superagentRepo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(config.superagentRepo.trim())
        ? config.superagentRepo.trim()
        : '',
    injectionOnly: config.injectionOnly === true,
    agentsFileSync: config.agentsFileSync === true,
    reflectionFailClosed: config.reflectionFailClosed !== false,
    cpeStrictGate: config.cpeStrictGate !== false,
    conflictHintThreshold: Math.min(
      0.99,
      Math.max(0.05, numberOr(config.conflictHintThreshold, 0.55)),
    ),
    injectMaxInstances: Math.min(20, Math.max(1, Math.round(numberOr(config.injectMaxInstances, 8)))),
    injectBoundaryNotice: config.injectBoundaryNotice !== false,
    injectTopicScoped: config.injectTopicScoped !== false,
    // 默认索引模式：注入只给 id + 标题，省 60-70% 注入 token；细节走 recall（零模型成本）
    injectIndexOnly: config.injectIndexOnly !== false,
    sedimentFile:
      typeof config.sedimentFile === 'string' && config.sedimentFile.trim().length > 0
        ? expandHome(config.sedimentFile.trim())
        : join(dataDir(), 'cognition-sediment.jsonl'),
    sedimentEta: Math.min(0.1, Math.max(0.001, numberOr(config.sedimentEta, 0.02))),
    episodesEnabled: config.episodesEnabled === true,
    episodesInject: config.episodesInject === true,
    autoArchive: config.autoArchive !== false,
    episodeFile:
      typeof config.episodeFile === 'string' && config.episodeFile.trim().length > 0
        ? expandHome(config.episodeFile.trim())
        : join(dataDir(), 'cognition-episodes.jsonl'),
    wikiIncremental: config.wikiIncremental === true,
    wikiIncrementalMinChanges: Math.max(1, numberOr(config.wikiIncrementalMinChanges, 3)),
    pricePerMTokens: numberOr(config.pricePerMTokens, 2),
    fetchTimeoutMs: Math.max(1000, numberOr(config.fetchTimeoutMs, DEFAULT_POLICY.timeoutMs)),
    fetchMaxBytes: Math.max(64 * 1024, numberOr(config.fetchMaxBytes, DEFAULT_POLICY.maxBytes)),
    probeMaxTurns: Math.max(10, Math.round(numberOr(config.probeMaxTurns, 60))),
    probeMinOverlap: Math.min(0.9, Math.max(0.1, numberOr(config.probeMinOverlap, 0.3))),
    probeMaxCounter: Math.max(1, Math.round(numberOr(config.probeMaxCounter, 2))),
    anchorStrictCoverage: Math.min(1, Math.max(0.6, numberOr(config.anchorStrictCoverage, 0.9))),
    anchorLooseCoverage: Math.min(0.95, Math.max(0.3, numberOr(config.anchorLooseCoverage, 0.6))),
    briefMinRelevance: Math.min(0.9, Math.max(0, numberOr(config.briefMinRelevance, 0.15))),
    reviseCooldownHours: Math.max(0, numberOr(config.reviseCooldownHours, 24)),
    reviseMaxPerDay: Math.max(1, Math.round(numberOr(config.reviseMaxPerDay, 5))),
    conflictRatio: Math.max(1, numberOr(config.conflictRatio, 1.2)),
    // 语感预算：默认 120 字，上限 240（再多就会挤掉事实）
    voiceMaxChars: Math.min(240, Math.max(0, numberOr(config.voiceMaxChars, 120))),
    inboxFile:
      typeof config.inboxFile === 'string' && config.inboxFile.trim().length > 0
        ? expandHome(config.inboxFile.trim())
        : join(dataDir(), 'cognition-inbox.json'),
    wikiDir:
      typeof config.wikiDir === 'string' && config.wikiDir.trim().length > 0
        ? expandHome(config.wikiDir.trim())
        : join(dataDir(), 'wiki'),
    sedimentShadow: config.sedimentShadow !== false,
    // 沉积层默认关（弱支撑 + 观察期大概率不达标，见 docs/audit-evidence.md）
    sedimentEnabled: config.sedimentEnabled === true,
    // 默认走 LLM 五分类（只在真实取代时触发，成本极低）；不可用时 fail-closed
    sedimentJudge: config.sedimentJudge === 'rules' ? 'rules' : 'llm',
    agentsFilePath:
      typeof config.agentsFilePath === 'string' && config.agentsFilePath.trim().length > 0
        ? expandHome(config.agentsFilePath.trim())
        : defaultAgentsFilePath(),
  };
}

/**
 * 反思回写记忆（Generative Agents 的闭环）：把 synthesis 存成一条可召回的记忆，
 * 并让结论也进图式网络，这样以后 expand 能把相关结论带出来。
 */
export function persistReflection(
  memory: TemporalMemoryStore,
  result: { query: string; synthesis: string },
): TemporalFact {
  const subject = `结论:${result.query}`.slice(0, 60);
  const fact = memory.ingest({
    content: result.synthesis,
    subject,
    tags: ['reflection'],
    // 用独立来源标记，便于一次性清理：cognition_forget({ source: 'reflection' })
    source: 'reflection',
    importance: 0.6,
  });
  return fact;
}


/* ------------------------------------------------------------------ */
/* 插件入口                                                            */
/* ------------------------------------------------------------------ */

/**
 * `injectionOnly` 模式：只把「准则本 + 人格」注册成提示段。
 *
 * 用途：dsh-superagent 的 preset 会话不继承 host 级 section，要在 preset 里再挂一份。
 * 挂完整插件会在同一数据目录上多一个实例、两份内存快照互相覆盖，所以这里**只读**：
 * 不注册工具、不注册 HTTP 路由、不启动巡视、不写任何文件。
 */
export function installInjectionOnlySections(
  ctx: PluginContext,
  deps: { playbook: PlaybookStore; persona: PersonaStore },
): () => void {
  const systemPrompt = ctx.get?.('systemPrompt') as SystemPromptHost | undefined;
  if (systemPrompt === undefined || typeof systemPrompt.section !== 'function') {
    ctx.logger?.warn?.('cognition-engine: injectionOnly 模式需要 systemPrompt 服务，未找到，跳过');
    return () => {};
  }
  const disposers: Array<() => void> = [];
  try {
    disposers.push(
      systemPrompt.section({
        name: 'cognition-engine-memory',
        order: 900,
        // text() 必须纯：只读文件、不改状态。每次装配都会被调用。
        text: () => {
          try {
            deps.playbook.loadSync();
            return deps.playbook.renderSection();
          } catch {
            // OPS-03：读失败要说。这里只能放固定文本——带时间戳会每轮毁掉 prompt cache。
            return `【准则本】${UNAVAILABLE_MARK}`;
          }
        },
      }),
    );
  } catch (error) {
    ctx.logger?.warn?.(`cognition-engine: injectionOnly 记忆段注册失败: ${messageOf(error)}`);
  }
  try {
    disposers.push(
      systemPrompt.section({
        name: 'cognition-engine-persona',
        order: 100,
        text: () => {
          try {
            return deps.persona.render();
          } catch {
            // OPS-03：人格读不出来不能静默消失——否则模型会用默认风格，
            // 而用户以为人格还在生效。固定文本，不毁 cache。
            return `【人格】${UNAVAILABLE_MARK}`;
          }
        },
      }),
    );
  } catch (error) {
    ctx.logger?.warn?.(`cognition-engine: injectionOnly 人格段注册失败: ${messageOf(error)}`);
  }
  // 临时诊断：注册完成后回报实际注册了几段（正常应为 2）。
  ctx.logger?.info?.(`cognition-engine: injectionOnly 已注册 ${disposers.length} 段提示`);
  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* 忽略 */
      }
    }
  };
}
