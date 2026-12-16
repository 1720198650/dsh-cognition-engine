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

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
// 插件是 ESM（package.json type: module），没有全局 require。
// 用 createRequire 从 import.meta.url 造一个，才能拿到 electron 这类 CJS 内置模块。
import { createRequire } from 'node:module';
import { homedir } from 'node:os';

import { GapStore } from './gaps.ts';
import { PlaybookEventLog } from './events.ts';
import { InjectionLog, TurnFeedbackTracker, classifyFeedback, extractUserText } from './injection_log.ts';
import type { FeedbackKind } from './injection_log.ts';
import { PersonaStore } from './persona.ts';
import { CpeStore, blocksAcceptance } from './cpe.ts';
import { BudgetStore } from './budget.ts';
import { ShadowStore } from './shadow.ts';
import { shouldReject, summarize } from './notlearn.ts';
import { StyleStore } from './style.ts';
import { RegisterLog, judgeRegister, isRuntimeContext, THRESHOLD, AMBIGUITY_THRESHOLD } from './register.ts';
import { SuperagentClient } from './superagent.ts';
import { AssumptionLedger } from './assumptions.ts';
import { runDreaming } from './dreaming.ts';
import { SedimentStore, observeSupersedeFrom } from './sediment.ts';
import { WikiStore, buildWiki } from './wiki.ts';
import { CandidateInbox } from './inbox.ts';
import { SourceStore } from './sources.ts';
import { SourceLibrary, type SourceNote } from './source_library.ts';
import { LearningQueue, candidatesFromPoints, checkAnchor } from './learning.ts';
import { RevisionLog, markAuto, shouldAutoRevise, unmarkAuto } from './autorevise.ts';
import { normalizeLinks, validateLinks, type StanceLink, StanceStore } from './stance.ts';
import { ContextNoteStore } from './context_note.ts';
import { MAX_TRACES, SuccessTraceStore } from './success_trace.ts';
import { EpisodeStore } from './episode_store.ts';
import { mayAutoInject, episodeWeight, episodeFromFeedback } from './episode.ts';
import { recallEpisodesForWork } from './episode_recall.ts';
import { ToolSignalBuffer, signalFromToolResult } from './tool_signals.ts';
import { SkillStore, dualMatch } from './skill.ts';
import { detectRepeatedPatterns } from './repeat_pattern.ts';
import { isRealUserText } from './user_text.ts';
import { buildContrast, CONTRAST_MAX_TURN_GAP } from './contrast.ts';

import { shouldExposeClarify } from './tool_when.ts';
// TOOLS-02：shouldExposeClarify 暂时不用于注册（0.3.0 移除了 { when } 条件注册），
// 但判据模块与单测保留，避免 dead-code 清理误删；此处显式 void 引用保持 import 有效。
void shouldExposeClarify;
import { decideLookupRoute } from './lookup_route.ts';
import { VoiceStore } from './voice.ts';
import { fetchComments, resolveAid } from './voice_source.ts';
import { mergeAnswers, toClaimTable, researchStatus, buildAnswerPrompt, buildTriagePrompt, parseAnswer, parseTriage, SAME_THRESHOLD, type AnswerRecord, type ResearchRecord } from './deepresearch.ts';
import { buildCorrectionPrompt, classifyCorrection, detectCorrection, parseCorrectionResult } from './correction.ts';

import { buildSearchQueries, pickSources, type AutoLearnRecord } from './autolearn.ts';
import { buildSourceNotePrompt, distillSkipReason, parseSourceNote, fallbackNote } from './source_note.ts';
import {
  DEFAULT_POLICY,
  FetchThrottle,
  WhitelistStore,
  checkUrl,
  fetchOnce,
  parseRobots,
  type FetchPolicy,
  type RobotsRules,
} from './web_fetch.ts';
import { judgeBudget, recordUsage, summarizeUsage } from './usage.ts';
import { SettingsStore, resolveInjectMode, isInjectMode, resolveLearnLevel, type InjectMode, type LearnLevel } from './settings.ts';
import { runPracticeProbes, type ProbeTurn } from './probes.ts';
import { extractText, scanFlags, wrapAsData } from './extract.ts';
import { buildTaskBrief } from './brief.ts';
import { updateWikiIncrementally } from './wiki_incremental.ts';
import { buildJudgePrompt, parseJudgeResponse } from './sediment_judge.ts';
import { AgentsFileSync, defaultAgentsFilePath } from './agents_file.ts';

import { TemporalMemoryStore, textSimilarity } from './memory.ts';
import type { TemporalFact } from './memory.ts';
import { JsonStateStore } from './persist.ts';
import { buildDetail, buildCoreDigest } from './views.ts';
import {
  buildCrossEventContext,
  buildConsolidationPrompt,
  buildEventIndex,
  eventIdOf,
  parseConsolidation,
  reconstructCrossEvents,
  selectSeeds,
  shouldConsolidate,
  CONSOLIDATION_SEED_K,
  CONSOLIDATION_MAX_BUFFER,
} from './event_memory.ts';
import { DialecticalReflectionEngine, MockDialecticalLLM, ReflectionWorker, tryParseJson } from './reflection.ts';
import { assertObjectSchema, asRecord, bodyString, dataDir, decodeTextBuffer, expandHome, messageOf, migrateLegacyData, parseMoment, readBodyJson, requireString, textOutput } from './util.ts';import { createTools } from './tools.ts';
import { ProactiveGate } from './proactive.ts';
import { ProactiveStore, scoreScan } from './proactive_scan.ts';
import type { ScanSource } from './proactive_scan.ts';
import { RecallLog, RetrievalEvalStore } from './retrieval.ts';
import { LongHorizonTaskManager } from './task_manager.ts';
import { AuditLog } from './audit.ts';
import { AutoScheduler } from './auto_scheduler.ts';
import { PlaybookStore } from './playbook.ts';
import { findConflict, parseSkillMarkdown } from './skill_index.ts';
import { TopicStore } from './topics.ts';
import { buildDistillPrompt, parseDistillResult } from './distill.ts';
import { createBackup, listBackups, pruneBackups, restoreBackup } from './backup.ts';
import { VerbatimStore, renderVerbatimCitation } from './verbatim.ts';
import { backupFileBeside, purgeJsonlBySession, redactJsonlFile, validateSessionId, verifyNoSecrets, verifySessionGone } from './purge.ts';
import { LOG_SECRET_PATTERNS } from './purge.ts';
import { buildSegmentPrompt, isTaskBoundary, parseSegmentDigest, renderSegment } from './segment.ts';
import { pickEffort } from './effort.ts';
import { READ_FAILURE_OP, UNAVAILABLE_MARK, unavailableLine } from './read_failure.ts';
import { classifyToolCall, denialReason, isChatText, shouldBlock } from './tool_risk.ts';
import type { ToolCallKind } from './tool_risk.ts';
import { emptySpend, addSpend, judgeRoundBudget, describeSpend, DEFAULT_ROUND_BUDGET } from './round_budget.ts';
import { EntityStore } from './entity.ts';
import { extractEntityMentions } from './entity_extract.ts';
import { renderEntityGroups, type EntityGroup } from './entity_inject.ts';
import {
  countHits,
  summarize as summarizeAb,
  buildPrompt,
  formatAbReport,
  AB_DISCLAIMER,
  } from './ab_test.ts';
import { checkTurn, renderViolationNotice, type Violation } from './self_check.ts';
import {
  resolvePetLinkConfig,
  shouldBroadcast,
  cleanWindowTitle,
  buildVoiceOverlay,
  buildChitchatPrompt, buildHistoryLines, buildSessionCommentPrompt,
  looksLikeMeta,
  looksLikeActivityMetrics,
  type PetLinkConfig,
} from './pet_link.ts';
import { PET_WINDOW_PS1 } from './pet_window_script.ts';
import { SessionWatcher } from './session_watch.ts';
import {
  PET_WINDOW_MAIN_JS,
  PET_WINDOW_PRELOAD_JS,
  PET_WINDOW_HTML,
} from './pet_window_electron.ts';
import {
  buildMirrorCases,
  computeGaps,
  formatReport,
  normalizeScores,
  BIAS_DISCLAIMER,
  DIMENSIONS,
  } from './bias_audit.ts';
import { installTurnTrackingImpl } from './turn_tracking.ts';
import { registerRoutes } from './routes.ts';

/* ------------------------------------------------------------------ */
/* 宿主最小接口（不引入任何运行时依赖）                                 */
/* ------------------------------------------------------------------ */

interface ToolHost {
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

interface WebRouteLike {
  kind: 'exact' | 'prefix';
  path: string;
  handler: (request: unknown, response: WebResponseLike) => void | Promise<void>;
}

export interface WebServerHost {
  register(route: WebRouteLike): () => void;
}

/** 宿主 llm 服务的最小可用面（只用到 stream）。 */
interface LlmStreamChunk {
  type: string;
  text?: string;
  reason?: { kind?: string };
}

interface LlmService {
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

interface ModelSelectionLike {
  provider?: string;
  model?: string;
}

interface DefaultModelHost {
  currentSelection?(): ModelSelectionLike;
}

/** 宿主 systemPrompt 服务的最小可用面（section + DSH 0.3 的 context）。 */
interface PromptSectionLike {
  name: string;
  order: number;
  text: string | ((context: unknown) => string);
}

/**
 * DSH 0.3 的 systemPrompt.context 注册项：动态模型上下文，由宿主物化成带
 * source.kind='runtime-context' 的持久 user 消息快照（见 dsh-system-prompt
 * src/index.ts PromptContext、dsh-agent-loop/src/runtime-context.ts）。
 */
interface PromptContextLike {
  name: string;
  order: number;
  text: string | ((context: unknown) => string);
  interpolate?: boolean;
  required?: boolean;
}

interface SystemPromptHost {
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

interface PersistedState {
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
}

type ResolvedConfig = Required<
  Omit<
    CognitionConfig,
    'tasksFile' | 'stateFile' | 'playbookFile' | 'topicsFile' | 'personaFile' | 'lockToken' | 'llmProvider' | 'llmModel' | 'injectMode' | 'entityAggregation' | 'petLink' | 'episodeFile'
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
function resolveLockToken(config: CognitionConfig): string | null {
  if (typeof config.lockToken === 'string' && config.lockToken.trim().length > 0) {
    return config.lockToken.trim();
  }
  return null;
}
const HOUR_MS = 60 * 60 * 1000;

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 默认立场种子（PER-19：可被 `config.stanceSeed` 覆盖）。 */
const DEFAULT_STANCE_SEED: Array<{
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

function normalizeConfig(raw: unknown): ResolvedConfig {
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
function installInjectionOnlySections(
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

export function apply(ctx: PluginContext, rawConfig?: unknown): (() => void) | undefined {
  const config = normalizeConfig(rawConfig);

  const audit = new AuditLog();
  const playbook = new PlaybookStore({
    ...(config.playbookFile === undefined ? {} : { filePath: config.playbookFile }),
    maxChars: config.playbookChars,
    maxEntries: config.playbookMaxEntries,
    // 冲突裁决倍率（默认 1.2，经验值，可配）
    conflictRatio: config.conflictRatio,
    // P3-1：运行时强制「没有边界不许生效」，无边界的手工/候选准则会被打回
    requireBoundary: true,
    // P4-1：改准则必须写诊断
    requireRevisionDiagnosis: true,
    // 来源校验：sourceIds 必须真实存在，防止模型臆造出处
    validateSourceIds: (ids) => ids.filter((id) => memory.get(id) !== undefined),
    // 证据链：源记忆必须仍然「活着」——未被取代、未删除、未归档。
    // 只要它变了，依赖它的准则就该知道自己失去了支撑（Doyle TMS）。
    isSourceAlive: (id) => {
      const fact = memory.get(id);
      if (fact === undefined) return false;
      if (fact.deletedAt !== undefined) return false;
      if (fact.supersededAt !== null) return false;
      if (fact.archived) return false;
      return true;
    },
  });
  const topics = new TopicStore({
    ...(config.topicsFile === undefined ? {} : { filePath: config.topicsFile }),
  });
  // 候选收件箱（L0，不联网）：外部材料先落候选，人工采用后才进记忆
  const inbox = new CandidateInbox({ filePath: config.inboxFile });
  // 不可变来源账本（SoMem 的 Source 层）：只追加，内容哈希 + 链
  const sources = new SourceStore({ filePath: join(dataDir(), 'cognition-sources.jsonl') });
  // 资料库（资料层）：来源切块索引 + 自动摘要。
  // 长文只走这条路，不进记忆事实——否则几十条同主题事实会把用户真实口径挤出检索窗口。
  const library = new SourceLibrary({
    blocksFile: join(dataDir(), 'cognition-source-blocks.jsonl'),
    notesFile: join(dataDir(), 'cognition-source-notes.json'),
  });
  // L3 学习候选队列（事实/准则/技能，全部带外部锚）
  const learning = new LearningQueue({ filePath: join(dataDir(), 'cognition-learning.json') });
  // 自动修订存档（append-only，改之前必须先写进去）
  const revisionLog = new RevisionLog({ filePath: join(dataDir(), 'cognition-revisions.jsonl') });
  /**
   * 立场层：项目目标 + 判据（2026-11-19 用户定，宪章同步修订）。
   *
   * 首次启动种入几条用户自己的话，省得他从空白开始加；每条都能删。
   */

  const stance = new StanceStore({ filePath: join(dataDir(), 'cognition-stance.json') });

  // —— MEM-19：原文封存 ——
  //
  // 依据 BPMA（Zenodo）：把记忆当可变事实缓存会让 `provenance is destroyed at
  // write time`。存了原文才能回查「当时到底怎么说的」，也才能核对摘要有没有写歪。
  //
  // 依据 Verbatim（项目）：`stores verbatim source text, derives claims with
  // pointers to exact spans`——本模块就是那个「指针」的落点。
  const verbatimStore = new VerbatimStore({ filePath: join(dataDir(), 'cognition-verbatim.jsonl') });
  /**
   * 语感层：从公开讨论学「怎么说」，不学「说什么」。
   *
   * 只读公开接口（B站），不登录、不互动、不发内容。
   * 注入预算极小（≤120 字），是调味不是主菜。
   */
  const voice = new VoiceStore({ filePath: join(dataDir(), 'cognition-voice.json') });
  /**
   * CTX-13：模型自己的 context 注记本。
   *
   * 即使配置关闭也创建实例——关掉只是不传给工具层（deps.contextNotes 不传），
   * 这样已有的注记不会因为关一次就丢，重新打开还能读到。
   */
  const contextNotes = new ContextNoteStore({
    filePath: join(dataDir(), 'cognition-context-notes.json'),
  });

  /**
   * 校验立场/人格的结构化链接（UNIFY-02）。
   *
   * **sci-rag-kit ADR（项目）**：
   * > `A reference to a paper nobody ingested is **not a graph edge, it is a
   * > dangling pointer**, and **the corpus should not carry pointers it cannot
   * > resolve**.`
   *
   * 所以这里问的是「目标还在不在」，不是「目标好不好」。
   * **Provenance-Carrying Retrieval**：`Provenance must be a gate, never a score`。
   */
  const resolveStanceLink = (kind: StanceLink['kind'], id: string): boolean => {
    try {
      switch (kind) {
        case 'fact':
          return memory.get(id) !== undefined;
        case 'rule':
          return playbook.get(id) !== undefined;
        case 'source':
          return sources.get(id) !== undefined;
        case 'persona':
          // 人格块是整块文本，**没有条目 id** —— 校验不了。
          // 这里返回 true 是「无法证伪」，不是「确认有效」。要诚实：
          // 用了 persona 这类链接时，报告里不会有 dangling，但也不代表它存在。
          return true;
        default:
          return false;
      }
    } catch {
      return false;
    }
  };


  /**
   * MAGE-02：成功轨迹库。用户明确认可时记一条「任务 + 那次输出 + 生效准则」。
   *
   * 为什么单独存：它是**参照样本**，不是事实。混进记忆库会让检索变脏
   * （一条「这次配对对了」被当事实召回没意义）。
   */
  /**
   * 本轮 / 上一轮的工具名序列。
   *
   * 为什么要它（2026-12-06 实测）：success_trace 原来只从**回复文本**抽步骤，
   * 抽到的是 /result、/prefer/forbid 这类正则误匹配，拿去固化技能就是废技能。
   * 工具序列是「这类活怎么做的」最硬的证据，且不受文本写法影响。
   */
  const turnToolSeq = new Map<string, string[]>();
  /** 上一轮用户说的话（turn/end 时存）——applyFeedback 记轨迹用它，避免拿到上上轮。 */
  const lastTurnUserText = new Map<string, string>();
  const lastTurnToolSeq = new Map<string, string[]>();
  const successTraces = new SuccessTraceStore();
  /**
   * 跨会话经验台账（E1）：只追加事件日志 + 确定性重放。
   * 依据见 docs/upgrade-plan-experience-v3.md 与 src/episode_store.ts 头注释。
   * 默认只开诊断/手动；自动采集由 config.episodesEnabled 控制。
   */
  /** E2：最近工具结果的环形缓冲（按会话，纯内存），给 episode 提供「环境验证」信号。 */
  const toolSignals = new ToolSignalBuffer();
  const episodeStore = new EpisodeStore({
    filePath: config.episodeFile ?? join(dataDir(), 'cognition-episodes.jsonl'),
    now: () => Date.now(),
  });

  /**
   * LRN-12a：技能库（多步骤流程）。
   *
   * 依据 Voyager（2305.16291）：`an ever-growing skill library ... for storing and
   * retrieving complex behaviors`，效果 3.3x 物品 / 15.3x 更快。
   * **但 Voyager 存的是可执行代码，我们只能存自然语言步骤**（没有代码执行沙箱）。
   */
  const skills = new SkillStore();
  /**
   * 自动调度器：把 skills.proposeFromTraces 的「提议」自动落库，
   * 并接上 repeat_pattern（找重复任务）/ bandit（选最该固化）/ admission（脱敏）。
   * 用户 2026-12-06：「不能有全手动的死模块」。
   */
  const autoScheduler = new AutoScheduler({
    traces: successTraces,
    skills,
    now: () => Date.now(),
    // 模型版 Reflector（Trace2Skill arXiv:2603.25158 / Zep Agent Skills arXiv:2611.01386）：
    // 把同一簇的多条成功轨迹「归纳」成一个技能，而不是复述单条或拼接工具名。
    // 走宿主 LLM；失败/超时/解析不了都返回 null，调度器自动回退规则版。
    semanticize: async (input) => {
      const prompt = [
        '你在把多条「成功的任务轨迹」归纳成一个可复用技能。归纳，不要复述单条；看不清就别编。',
        '',
        '用户的任务（原话）：',
        ...input.tasks.slice(0, 5).map((x, i) => i + 1 + '. ' + String(x).slice(0, 120)),
        '',
        '每次做了什么（模型回复节选）：',
        ...input.answers.slice(0, 5).map((x, i) => i + 1 + '. ' + String(x).slice(0, 400)),
        '',
        '用过的工具序列：' + (input.toolSequence.length > 0 ? input.toolSequence.join(' → ') : '(未知)'),
        '',
        '规则版草稿（可参考，也可改写）：',
        '  名字：' + input.fallback.name,
        '  步骤：' + input.fallback.steps.join(' / '),
        '',
        '只输出严格 JSON，不要 Markdown 代码块：',
        '{"name":"这个技能做什么，动词开头，≤20字","steps":["第1步做什么","第2步做什么"],"doneWhen":"做到什么算完成，必须可判定（具体产物或检查项）"}',
        '要求：steps 写「做什么」不要只写工具名；doneWhen 不要写「可固化成技能」这类生成理由。',
      ].join('\n');
      const raw = await callRealModel(prompt, 1200, 'extract');
      const obj = tryParseJson(raw) as { name?: unknown; steps?: unknown; doneWhen?: unknown } | null;
      if (obj === null || typeof obj !== 'object') return null;
      const steps = Array.isArray(obj.steps)
        ? obj.steps.map((s) => String(s)).filter((s) => s.trim().length > 0)
        : undefined;
      return {
        ...(typeof obj.name === 'string' ? { name: obj.name } : {}),
        ...(steps === undefined ? {} : { steps }),
        ...(typeof obj.doneWhen === 'string' ? { doneWhen: obj.doneWhen } : {}),
      };
    },
  });
  // PER-19：种子只种一次（修「删光后重启又长回来」的 bug）。
  //
  // **原来的逻辑**：`if (stance.list().length === 0) { 种五条 }`。
  // 用户把立场全删光后重启 → length === 0 → **又长回来**。
  //
  // **这不是我们独有的问题**——腾讯云上有人问同一个：
  // `当他删除测试数据（由 Seed 方法引入）时，下次他登录到应用程序时，它仍然存在`
  //
  // 修法：`seedIfNeeded()` 记「种过哪些文本」，种过的不再种。
  // 用户手动删掉的也算「种过」——种子不会再覆盖用户的操作。
  try {
    const seedResult = stance.seedIfNeeded(config.stanceSeed);
    if (seedResult.seeded > 0) {
      ctx.logger?.info?.(`cognition-engine: 种了 ${seedResult.seeded} 条立场种子`);
    }
  } catch (error) {
    ctx.logger?.warn?.(`cognition-engine: 立场初始化失败 ${messageOf(error)}`);
  }
  // 运行时设置（面板可改）：注入方式
  /**
   * 练习样本：把「用户纠正/确认」的回合和当时的原话拼起来。
   * 原话只取 register 日志里的 excerpt（本来就只存片段），不额外保存对话正文。
   */
  const buildProbeTurns = (limit = 60): ProbeTurn[] => {
    const readJsonl = (path: string): Record<string, unknown>[] => {
      try {
        return readFileSync(path, 'utf8')
          .replace(/^\uFEFF/, '')
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .map((line) => {
            try {
              return JSON.parse(line.replace(/^\uFEFF/, '')) as Record<string, unknown>;
            } catch {
              return undefined;
            }
          })
          .filter((row): row is Record<string, unknown> => row !== undefined);
      } catch {
        return [];
      }
    };
    const inject = readJsonl(join(dataDir(), 'cognition-injection.jsonl'));
    const register = readJsonl(join(dataDir(), 'cognition-register.jsonl'));
    const excerptOf = new Map<string, string>();
    for (const row of register) {
      const key = `${String(row.sessionId ?? '')}#${String(row.turn ?? '')}`;
      if (typeof row.excerpt === 'string' && row.excerpt.trim().length > 0) excerptOf.set(key, row.excerpt.trim());
    }
    const turns: ProbeTurn[] = [];
    for (const row of inject) {
      const verdict = String(row.verdict ?? '');
      if (verdict !== 'correction' && verdict !== 'confirmation') continue;
      const key = `${String(row.sessionId ?? '')}#${String(row.turn ?? '')}`;
      const excerpt = excerptOf.get(key);
      if (excerpt === undefined) continue;
      turns.push({
        sessionId: String(row.sessionId ?? ''),
        turn: Number(row.turn ?? 0),
        excerpt,
        verdict,
        ...(typeof row.at === 'number' ? { at: row.at } : {}),
      });
    }
    return turns.slice(-limit);
  };
  const settings = new SettingsStore(join(dataDir(), 'cognition-settings.json'));
  let injectMode: InjectMode = resolveInjectMode({
    ...(config.injectMode === undefined ? {} : { configured: config.injectMode }),
    ...(settings.read().injectMode === undefined ? {} : { saved: settings.read().injectMode }),
    injectMemory: config.injectMemory,
    injectIndexOnly: config.injectIndexOnly,
  });

  // 知识缺口：模型卡壳时登记，下次针对性补（P6 学习闭环）
  const gaps = new GapStore();

  // 人格块（S3）：轻人格，文件不存在就等于没启用，注入段不占 token
  const persona = new PersonaStore({
    ...(config.personaFile === undefined ? {} : { filePath: config.personaFile }),
    strictBoundaries: config.strictBoundaries === true,
  });

  // 风格指纹（S4）：只落统计量，不落原文
  const styleStore = new StyleStore({
    ...(config.styleMinTurns === undefined ? {} : { minTurns: config.styleMinTurns }),
    ...(config.styleMinChars === undefined ? {} : { minChars: config.styleMinChars }),
  });

  // CPE 回归闸门（S5）：冻结回归集 + 变更闸门
  const cpe = new CpeStore();

  // 学习预算（S6）：每周名额 + 五条停止信号
  const budget = new BudgetStore();
  // shadow 试运行（S6）：先进 shadow 不进注入，够格再转正
  const shadow = new ShadowStore();
  // 主动闸门（S7）：默认 P1 record-only，只记录「本来会提醒什么」
  const proactiveStore = new ProactiveStore();
  // 检索度量（S8）：真实召回日志 + 人工标注的 Top-1/Top-3
  const recallLog = new RecallLog();
  const retrievalEval = new RetrievalEvalStore();

  // 准则事件日志（轻量事件溯源）：只追加，不改主存储
  const ruleEvents = new PlaybookEventLog();
  // 注入快照：记录每轮注入了哪些准则，用于把用户反馈回写到准则。
  // v2 起只由真实轮次（session/event）写入——渲染函数已纯化，面板轮询不再产生任何一行。
  const injectionLog = new InjectionLog();
  // 场合判定（干活 / 闲聊）：**当前只记录，不改任何注入内容**。
  // 没有标注数据之前先攒样本，等用户标出判错的再调阈值（同 CPE / 检索标注的纪律）。
  const registerLog = new RegisterLog();
  // 与 dsh-superagent 的只读对接。对面是另一个进程（默认 WSL 3082），
  // 不可达时只让面板显示「未连接」，不影响本插件任何功能。
  const superagent = new SuperagentClient({
    baseUrl: config.superagentBaseUrl,
    timeoutMs: config.superagentTimeoutMs,
  });
  // 把「人格 + 准则本」同步进 $DSH_HOME/AGENTS.md 的受控块（默认关闭，用户开启才写）。
  const agentsSync = new AgentsFileSync({ filePath: config.agentsFilePath });
  /** 受控块的正文：人格在前，准则本在后。都为空则不写块。 */
  const agentsBody = (): string => {
    const parts: string[] = [];
    try {
      const personaText = persona.render();
      if (personaText.trim().length > 0) parts.push(personaText.trim());
    } catch {
      /* 人格读失败不影响准则 */
    }
    try {
      playbook.loadSync();
      const rules = playbook.renderSection();
      if (rules.trim().length > 0) parts.push(rules.trim());
    } catch {
      /* 准则读失败就只写人格 */
    }
    return parts.join('\n\n');
  };
  // —— UNIFY-01：实体层 ——
  //
  // 放在 memory 之前创建，因为 memory 的 onExtractEntities 要用它。
  //
  // 文件放 dataDir()（`~/.dsh/cognition-engine/`），跟代码目录分开——
  // 这是 v0.9.1 / v0.10.0 两次「清理临时产物误删用户数据」换来的规矩。
  const entityStore = new EntityStore({ filePath: join(dataDir(), 'cognition-entities.json') });

  /**
   * 把一段内容里的实体提及解析成实体 id。
   *
   * **fail-safe**：任何异常都返回空数组——依据 dsh-mneme 的 `fail-safe`，
   * 抽实体失败绝不能挡住记忆写入。
   */
  const extractEntityIds = (content: string): string[] => {
    try {
      const mentions = extractEntityMentions(content);
      const ids: string[] = [];
      for (const m of mentions) {
        const { entity } = entityStore.resolve({ name: m.name, kind: m.kind });
        if (!ids.includes(entity.id)) ids.push(entity.id);
      }
      return ids;
    } catch {
      return [];
    }
  };

  /** 实体覆盖率达到这个比例，`auto` 模式才启用聚合（用户 2026-11-28 要求）。 */
  const ENTITY_AGGREGATION_THRESHOLD = 0.1;

  // 覆盖率缓存：`entityCoverage()` 要遍历所有记忆，每轮算太浪费。
  // 5 分钟一次够了——覆盖率不会急剧变化。
  let coverageCache: { at: number; ratio: number } | undefined;
  const getEntityCoverageRatio = (): number => {
    const now = Date.now();
    if (coverageCache !== undefined && now - coverageCache.at < 5 * 60_000) {
      return coverageCache.ratio;
    }
    try {
      const ratio = memory.entityCoverage().ratio;
      coverageCache = { at: now, ratio };
      return ratio;
    } catch {
      return 0;
    }
  };

  /**
   * 聚合到底开不开。
   *
   * - `on`：显式开
   * - `off`：显式关
   * - `auto`：覆盖率 >= 阈值才开（用户 2026-11-28 要求）
   *
   * **自动打开时写日志**——依据 feature-flags 的 `kill switch` 思路：
   * 自动生效的东西必须可观测，否则出问题没人知道它什么时候开的。
   */
  const shouldAggregateEntities = (): boolean => {
    const mode = config.entityAggregationMode;
    if (mode === 'off') return false;
    if (mode === 'on') return true;
    const ratio = getEntityCoverageRatio();
    if (ratio >= ENTITY_AGGREGATION_THRESHOLD) {
      // 只在**第一次**跨过阈值时记一次，不要每轮刷屏
      if (autoAggregationLogged === false) {
        autoAggregationLogged = true;
        ctx.logger?.info?.(
          `cognition-engine: 实体覆盖率达到 ${(ratio * 100).toFixed(1)}% ` +
            `(>= ${(ENTITY_AGGREGATION_THRESHOLD * 100).toFixed(0)}%)，` +
            `自动启用 entityAggregation。要关掉请配 entityAggregation: false`
        );
      }
      return true;
    }
    return false;
  };
  let autoAggregationLogged = false;

  /**
   * 自查：最近一轮的硬违规（下一轮注入时提醒）。
   *
   * **要在这里声明**（不能放在订阅附近）——注入代码在本文件前面，
   * 订阅在后面。踩过一次：`Cannot find name 'lastHardViolations'`。
   */
  let lastHardViolations: Violation[] = [];
  /**
   * CTX-08 的「上次的项目认知索引」：只在 startsRequestSeries 的第一步临时挂进
   * 动态段，下一次 pre-step 开头清空。它走 systemPrompt.context，不再自己造消息。
   */
  let pendingSegmentIndexText = '';
  /**
   * 本步的「冻结动态段」：pre-step 提交时把宿主随后 refreshContext 会读到的文本
   * 固定为**提交前那一次渲染**的结果（含即将被消费的自查提醒、含提交前的
   * ruleIds）。不然提交把提醒清掉之后，宿主 refreshContext 再调 provider
   * 就看不到提醒了——「注入一次」变成「一次都不注入」。
   * 每次 pre-step 开头清空，回到实时渲染。
   */
  let stagedDynamicContext: string | null = null;


  const memory = new TemporalMemoryStore({
    halfLifeMs: config.decayHalfLifeHours * HOUR_MS,
    onEvent: (event) => audit.append(event),
    // UNIFY-01 D3：写入时自动抽实体（fail-safe）
    onExtractEntities: extractEntityIds,
  });
  /**
   * GUARD-02：把 `admissionRules.transient` 落到 memory。
   *
   * **只在存档里没有 rules 时用配置当初始值**，不覆盖存档里的值。
   * 原因：`/cognition-engine/rules` 路由允许运行时改，存档持久化那个结果；
   * 如果每次启动都用配置覆盖，用户改的东西一重启就没了。
   * 而配置本身是「初始默认」，不是「强制约束」。
   *
   * 先设进去，等存档 restore 时如果带了 rules 会再盖一次（第 942 行），
   * 于是「存档优先、配置兜底」自然成立。
   */
  memory.setRules({ transient: config.admissionRules.transient });
  /**
   * injectionOnly：只注册提示段就返回。
   *
   * 位置很关键——必须放在 `migrateLegacyData`（会写盘）、工具注册、HTTP 路由、巡视之前，
   * 这样这个实例**一个字节都不会写**，也就不会和 host 那份实例抢同一个数据文件。
   */
  if (config.injectionOnly) {
    return installInjectionOnlySections(ctx, { playbook, persona });
  }
  /** 从存档恢复出来的模式（在 reflectionMode 声明前捕获）。 */
  let restoredReflectionMode: ReflectionMode | undefined;

  // —— 落盘：记忆 ——
  const stateStore = new JsonStateStore<PersistedState>({
    ...(config.stateFile === undefined ? {} : { filePath: config.stateFile }),
    serialize: () => ({ version: 1, facts: memory.serialize(), reflectionMode, rules: { ...memory.getRules() } as Record<string, boolean> }),
    restore: (data) => {
      if (Array.isArray(data.facts)) memory.restore(data.facts);
      if (typeof data.reflectionMode === 'string') restoredReflectionMode = normalizeReflectionMode(data.reflectionMode);
      // 兼容旧存档：realModel: true 等价于 real
      else if (data.realModel === true) restoredReflectionMode = 'real';
      if (data.rules !== undefined) memory.setRules(data.rules as never);
    },
  });
  try {
    // 先把旧位置（插件包根目录）的数据搬到独立数据目录，再加载。
  // 用户数据放代码目录里，任何「清理仓库」都会误伤——这个坑踩过两次。
  const migrated = migrateLegacyData();
  if (migrated.length > 0) {
    ctx.logger?.info?.(
      `cognition-engine: 已将 ${migrated.length} 个数据文件迁到 ${dataDir()}（${migrated.join(', ')}）`,
    );
  }

  playbook.loadSync();
  topics.loadSync();
  gaps.loadSync();
  episodeStore.load();
    if (stateStore.loadSync()) {
      ctx.logger?.info?.(`cognition-engine: 已从磁盘恢复 ${memory.size} 条记忆`);
    }
  } catch (error) {
    ctx.logger?.warn?.(`cognition-engine: 状态恢复失败 ${messageOf(error)}`);
  }
  /** 任何写入之后调用一次，合并延迟落盘。 */
  const touch = (): void => stateStore.schedule();

  // —— 真模型开关 ——
  const mockLLM = new MockDialecticalLLM();
  let reflectionMode: ReflectionMode = restoredReflectionMode ?? normalizeReflectionMode(config.reflectionMode);
  /**
   * 巡逻发现逾期任务时是否自动跑模型复盘。
   *
   * 默认关闭：一次完整三段式复盘 = 3 次模型调用 ≈ 3100 tokens，
   * 每 patrolIntervalHours（默认 3 小时）就可能触发一次，一天最多 8 次。
   * 关掉后巡逻仍会写「已超期 N 小时」的提示，只是不烧 token。
   */
  let autoReflect = config.autoReflect === true;
  /** 反思/蒸馏用的推理档位；空串表示「自动（最低）」。 */
  let reflectionEffort: string = config.reflectionEffort ?? '';
  /** 当前模型声明的档位，启动后异步填充，供页面显示。 */
  let availableEfforts: string[] = [];
  /** 探测一次模型能力，失败就当宿主不支持，不影响主流程。 */
  const refreshEfforts = async (): Promise<void> => {
    const service = ctx.get?.('llm') as LlmService | undefined;
    const { provider, model } = resolveModel();
    if (service === undefined || provider === '' || model === '') return;
    const efforts = await probeEfforts(service, provider, model);
    if (efforts !== null) availableEfforts = efforts;
  };
  /** 上锁口令；null 表示未上锁。 */
  let lockToken: string | null = resolveLockToken(config);
  /** 用户是否显式配置了口令（决定 /detail 是否要鉴权）。 */
  const explicitLock = typeof config.lockToken === 'string' && config.lockToken.trim().length > 0;

  const resolveModel = (): { provider: string; model: string } => {
    if (config.llmProvider !== undefined && config.llmModel !== undefined) {
      return { provider: config.llmProvider, model: config.llmModel };
    }
    const host = ctx.get?.('agentDefaultModel') as DefaultModelHost | undefined;
    const selection = host?.currentSelection?.();
    return { provider: selection?.provider ?? '', model: selection?.model ?? '' };
  };


  /**
   * 查询当前模型声明的推理档位，并缓存。
   *
   * 返回 null 表示宿主不提供能力查询（老版本），调用方按默认档位走。
   */
  const probeEfforts = async (
    llm: LlmService,
    provider: string,
    model: string,
  ): Promise<string[] | null> => {
    try {
      if (typeof llm.resolveModelInfo !== 'function') return null;
      const info = await llm.resolveModelInfo(provider, model);
      return (info?.reasoning?.efforts ?? []).map((effort) => effort.id);
    } catch {
      return null;
    }
  };

  /**
   * 按用途挑推理档位（BUDGET-03）。
   *
   * **原来的做法是把所有调用压到最低档**（匹配 `/minimal|none|off|low/`，
   * 对 `["off","low","high","max"]` 命中 `off`）——**等于所有模型调用都不推理**。
   *
   * 三条依据说明那是错的：
   * - **SABER（AAAI）**：`directly disabling the reasoning component … often leads to a
   *   severe drop in performance`
   * - **Thinking Inertia（NeurIPS 2026）**：`disabled-thinking condition … reduces mean
   *   accuracy by about 15 percentage points on Open-ended tasks`
   * - **What Effort Level Should I Choose?（arXiv:2610.34491）**：更高的 effort 会让
   *   模型**更多自我验证、更多搜索**——`both lengthen trajectories without necessarily
   *   altering the outcome`。同时它也说 `the highest effort level costing up to 42x as
   *   much as the lowest`，而且 `higher effort … frequently fails on tasks that lower
   *   effort solved`。
   *
   * 所以既不压 `off`，也不拉满 `max`，而是按任务性质分：
   * - **判定类**（judge / correction）：要判断「是不是同一个意思」「用户的反驳是否成立」，
   *   正需要自我验证 → 给 `high`
   * - **抽取类**（source / distill / deepresearch）：从已有原文里抠结构化结果，
   *   推理只会让轨迹变长 → 给 `low`
   */

  /**
   * 决定这次调用用哪个推理档位。
   *
   * `reflectionEffort` 非空时是用户显式指定，优先。
   * 空表示「自动」——按 `purpose` 走 `pickEffort`（BUDGET-03）。
   */
  const resolveEffort = async (
    llm: LlmService,
    provider: string,
    model: string,
    purpose = 'other',
  ): Promise<string | undefined> => {
    if (reflectionEffort !== undefined && reflectionEffort !== '') return reflectionEffort;
    const efforts = await probeEfforts(llm, provider, model);
    if (efforts === null || efforts.length === 0) return undefined;
    return pickEffort(purpose, efforts);
  };

  const usageFile = join(dataDir(), 'cognition-usage.jsonl');

  const callRealModel = async (
    prompt: string,
    maxTokens = 4000,
    purpose = 'other',
  ): Promise<string> => {
    const llm = ctx.get?.('llm') as LlmService | undefined;
    if (llm === undefined || typeof llm.stream !== 'function') throw new Error('llm 服务不可用');
    const { provider, model } = resolveModel();
    if (provider === '' || model === '') {
      throw new Error('未找到可用模型：请在 cordis.patch.yml 设 llmProvider / llmModel');
    }

    // BUDGET-03：按用途挑推理档位（判定类 high / 抽取类 low），不再一律压到 off。
    // 依据见 src/effort.ts 的注释：SABER 说直接禁用推理会 severe drop，
    // 而「What Effort Level Should I Choose?」说拉满 max 会 42x 成本且「frequently fails
    // on tasks that lower effort solved」。
    const reasoningEffort = await resolveEffort(llm, provider, model, purpose);

    let text = '';
    let reasoning = '';
    let hitMaxTokens = false;
    // 诊断用：记录收到过哪些 chunk 类型，空内容时能说清是模型没吐字还是字段名对不上。
    const seen = new Map<string, number>();
    for await (const chunk of llm.stream({
      provider,
      model,
      maxTokens,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      // 单段最多等 90 秒，避免模型卡住把整个反思流程挂死
      signal: AbortSignal.timeout(90_000),
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    })) {
      const type = String((chunk as { type?: unknown }).type ?? 'unknown');
      seen.set(type, (seen.get(type) ?? 0) + 1);
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') reasoning += chunk.text;
      if (chunk.type === 'finish') {
        if (chunk.reason?.kind === 'error') {
          // 把 failure 里的 code / status / message 带出来。
          // 原来只写「模型返回错误」，等于把唯一的诊断线索丢了——
          // 实测就是这样：蒸馏失败时只看到这四个字，查不出是档位不支持、限流还是别的。
          const failure = (chunk.reason as { failure?: { code?: string; status?: number; message?: string } })
            .failure;
          const detail = [
            failure?.code,
            failure?.status === undefined ? '' : `HTTP ${failure.status}`,
            failure?.message,
          ]
            .filter((part): part is string => typeof part === 'string' && part.length > 0)
            .join(' ');
          throw new Error(detail.length > 0 ? `模型返回错误：${detail}` : '模型返回错误');
        }
        if (chunk.reason?.kind === 'max-tokens') hitMaxTokens = true;
      }
    }
    if (text.trim().length === 0) {
      // 只出推理不出正文 = 预算被思考过程吃光，不是模型故障。
      if (reasoning.length > 0 || hitMaxTokens) {
        throw new Error(
          `模型只输出了推理过程（${reasoning.length} 字${hitMaxTokens ? '，已触及 maxTokens 上限' : ''}），` +
            `正文被 token 预算截断。已尝试推理档位 ${reasoningEffort ?? '默认'}；调大 maxTokens（当前 ${maxTokens}）后重试。`,
        );
      }
      const shapes = [...seen.entries()].map(([type, count]) => `${type}×${count}`).join(', ');
      throw new Error(`模型返回空内容（收到 chunk：${shapes.length > 0 ? shapes : '无'}）`);
    }
    recordUsage(usageFile, {
      at: Date.now(),
      purpose,
      promptChars: prompt.length,
      outputChars: text.length,
      // 用 resolveModel() 解析后的实际值。原来写的是 config.llmProvider ?? ''——
      // 配置没设时就记成 ":"，等于把「哪个模型跑的」这个信息丢了。
      model: `${provider}:${model}`,
      // BUDGET-03：记下这次实际用的档位，否则「有没有按用途分档」无法事后核对。
      effort: reasoningEffort ?? 'default',
      // BUDGET-01：记下本次预算和是否触顶。
      //
      // 为什么必须记这个：判断「某用途的 maxTokens 够不够」只有两种可靠办法——
      // ① 看输出是否触顶（hitMaxTokens）；② 看输出长度分布离上限多远。
      // 没有这个字段，讨论「judge 该给 700 还是 3000」就只能靠猜。
      //
      // 依据 Mirage（arXiv:2506.04210, NeurIPS 2025）：
      // `while extended thinking initially improves accuracy, continued reasoning beyond
      // a threshold degrades performance—a phenomenon we term overthinking`；
      // `these early gains are often illusory, stemming from increased response variance
      // rather than genuine reasoning improvements`。
      // **所以不是「预算越大越好」，而是「刚好够用」——必须先能量出来。**
      maxTokens,
      hitMaxTokens,
    });
    return text;
  };

  /**
   * 「放什么就自动学什么」的实现：切块（同步、确定性）+ 提炼摘要（异步、要模型）。
   *
   * 两件事必须拆开：切块不依赖模型，模型不可用时检索照样能用；
   * 摘要失败只是少了一段导读，不能连带把资料弄丢。
   */
  const indexSourceNow = (record: { id: string; title: string; content: string }): void => {
    try {
      library.indexSource(record);
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 来源切块失败 ${record.id}: ${messageOf(error)}`);
    }
  };

  const distillSourceNote = async (record: { id: string; title: string; content: string }): Promise<SourceNote> => {
    const reason = distillSkipReason(record.content);
    if (reason !== null) {
      return library.saveNote({
        sourceId: record.id,
        at: Date.now(),
        status: 'skipped',
        title: record.title,
        summary: record.content.trim().slice(0, 200),
        points: [],
        error: reason,
      });
    }
    library.setPending(record.id, record.title);
    const failed = (error: string): SourceNote =>
      library.saveNote(fallbackNote({ sourceId: record.id, title: record.title, text: record.content, at: Date.now(), error }));
    if (reflectionMode !== 'real') {
      return failed('未开启真实模型：切块已建好，可检索；把设置页切到「真实模型」后可在收件页重新提炼');
    }
    try {
      const built = buildSourceNotePrompt({
        title: record.title,
        text: record.content,
        topics: topics.all().map((topic) => topic.name),
        maxPoints: 5,
      });
      const raw = await callRealModel(built.prompt, 2000, 'source');
      const parsed = parseSourceNote(raw);
      /**
       * 摘要洗白防护：模型写出来的 summary/points 也要再过一遍可疑句式扫描。
       *
       * 否则注入句会被"提炼"成结论，之后以「已提炼结论」的身份被检索返回，
       * 相当于用我们自己的可信度给攻击者背书（docs/l2-security.md 第四节）。
       */
      const derived = scanFlags([parsed.summary, ...parsed.points].join('\n'));
      const risky = derived.filter((flag) =>
        ['instruction-override', 'summary-injection', 'wrapper-spoof', 'role-marker', 'tool-nl', 'tool-json', 'exfil-md', 'exfil-url', 'chat-template'].includes(flag),
      );
      return library.saveNote({
        sourceId: record.id,
        at: Date.now(),
        status: risky.length === 0 ? 'ready' : 'suspicious',
        title: record.title,
        summary: parsed.summary,
        points: parsed.points,
        ...(parsed.quotes.some((quote) => quote.length > 0) ? { quotes: parsed.quotes } : {}),
        ...(parsed.topic === undefined ? {} : { topic: parsed.topic }),
        ...(risky.length === 0 ? {} : { flags: risky }),
      });
    } catch (error) {
      return failed(messageOf(error));
    }
  };

  /** 导入一处来源后统一走这里：先建块索引，再后台提炼。 */
  const ingestSource = (record: { id: string; title: string; content: string }): void => {
    indexSourceNow(record);
    void distillSourceNote(record)
      // 提炼完自动进学习流水线：生成候选 → 自动采用。人不点任何按钮。
      .then(() => learningPipelineRef?.(record.id))
      .catch((error: unknown) => {
        ctx.logger?.warn?.(`cognition-engine: 来源提炼失败 ${record.id}: ${messageOf(error)}`);
      });
  };

  // —— 自动学习：走宿主 web 服务（DeepSeek 官方搜索），不需要自己维护白名单 ——
  const autoLearnLogFile = join(dataDir(), 'cognition-autolearn.jsonl');
  const readAutoLearn = (limit = 20): AutoLearnRecord[] => {
    if (!existsSync(autoLearnLogFile)) return [];
    const rows: AutoLearnRecord[] = [];
    for (const line of readFileSync(autoLearnLogFile, 'utf8').replace(/^\uFEFF/, '').split('\n')) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        rows.push(JSON.parse(trimmed) as AutoLearnRecord);
      } catch {
        continue;
      }
    }
    return rows.slice(-Math.max(1, limit)).reverse();
  };
  const recordAutoLearn = (record: AutoLearnRecord): void => {
    try {
      mkdirSync(dirname(autoLearnLogFile), { recursive: true });
      appendFileSync(autoLearnLogFile, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 自动学习日志写入失败 ${messageOf(error)}`);
    }
  };
  const autoToggles = (): { autoLearn: boolean; autoRevise: boolean; autoAccept: boolean; deepResearch: boolean; learnLevel: LearnLevel } => {
    const saved = settings.read();
    // 三档是唯一真相：老的 autoLearn/deepResearch 由它推出来
    const level = resolveLearnLevel(saved);
    return {
      autoLearn: level !== 'off',
      autoRevise: saved.autoRevise === true,
      // 自动采用默认开：用户 2026-11-19「学习应完全自动化，人只提需求和反驳」
      autoAccept: saved.autoAccept !== false,
      deepResearch: level === 'deep',
      learnLevel: level,
    };
  };

  /**
   * 自动联网学习：一句话 → 检索 → 抓正文 → 进资料层（切块+提炼+候选）。
   *
   * 用宿主的 ctx.web（DeepSeek 官方搜索）而不是我们自己抓：不维护白名单、
   * 也不用担心 robots——provider 层已经处理。默认关闭，只在开关打开时被调用。
   */
  const importFromSearch = async (
    text: string,
    reason: AutoLearnRecord['reason'],
  ): Promise<{
    queries: string[];
    imported: AutoLearnRecord['imported'];
    failed: AutoLearnRecord['failed'];
    provider: string | null;
    /** LRN-11：这次的检索路由（local 用本地 / web 联网 / ask 问人）。 */
    route?: 'local' | 'web' | 'ask';
    routeReason?: string;
    localAnswer?: { id: string; content: string; similarity: number };
    hint?: string;
  }> => {
    const web = ctx.get?.('web') as
      | {
          search?: (request: { query: string; maxResults?: number; llmProvider?: string }, signal?: AbortSignal) => Promise<{ sources: Array<{ url: string; title?: string; snippet?: string; summary?: string }> }>;
          fetch?: (request: { url: string }, signal?: AbortSignal) => Promise<{ statusCode: number; body: { kind: 'html' | 'text'; content: string } }>;
        }
      | undefined;
    if (web === undefined || typeof web.search !== 'function' || typeof web.fetch !== 'function') {
      throw new Error('宿主没有提供 web 服务（搜索/抓取），自动学习不可用');
    }
    const queries = buildSearchQueries(text);

    // ── LRN-11：先查自己，再决定要不要联网 ──────────────────────────────
    //
    // DiscoBench（arXiv:2606.27669）：SearchThenAsk 93.4% 远高于 DirectGuess 56.5%
    // 与 SearchHeavyGuess 51.9%；附录里 DirectAsk 只有 0.7——不搜就问人最差，
    // 该问时一直搜也差。三档都要按情况选。
    // Self-RAG（arXiv:2310.11511）的 ISREL：先判「本地这条 d 对问题 x 是否 relevant」。
    try {
      const localHits = memory.recall(text, { mode: 'strict', limit: 5 });
      const decision = decideLookupRoute(
        text,
        localHits.map((hit) => ({ score: hit.similarity, content: hit.fact.content, validFrom: hit.fact.validFrom })),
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
      const { provider, model } = resolveModel();
      const result = await web.search({ query, maxResults: 5, ...(provider === '' ? {} : { llmProvider: provider }) });
      const picked = pickSources(result.sources ?? [], 2);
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
          const extracted = extractText(page.body.content, { maxChars: 20000 });
          if (extracted.text.trim().length === 0) {
            failed.push({ url: source.url, reason: '抽不出正文' });
            continue;
          }
          const record = sources.append({
            kind: 'web',
            title: source.title ?? source.url,
            content: extracted.text,
            locator: source.url,
          });
          ingestSource(record);
          imported.push({ sourceId: record.id, url: source.url, chars: extracted.text.length });
        } catch (error) {
          failed.push({ url: source.url, reason: messageOf(error) });
        }
      }
      void model;
      if (imported.length > 0) break; // 一个问题学到东西就停，别把检索词都跑一遍烧钱
    }
    recordAutoLearn({ at: Date.now(), reason, query: queries[0] ?? text.slice(0, 60), imported, failed });
    return { queries, imported, failed, provider: null };
  };

  /**
   * 深研：带着一个问题去查多源，交叉核对后才留下结论。
   *
   * 和快学的差别就一条硬规则：**只有 1 个独立来源的结论标 unverified**，
   * 不许拿单篇资料冒充"多源印证过的知识"。
   * 代价：一次 3 检索 + 3 抓取 + 3 次模型调用（约快学的 5~10 倍）。
   */
  const runDeepResearch = async (question: string): Promise<ResearchRecord> => {
    const web = ctx.get?.('web') as
      | {
          search?: (request: { query: string; maxResults?: number; llmProvider?: string }, signal?: AbortSignal) => Promise<{ sources: Array<{ url: string; title?: string; snippet?: string; summary?: string }> }>;
          fetch?: (request: { url: string }, signal?: AbortSignal) => Promise<{ statusCode: number; body: { kind: 'html' | 'text'; content: string } }>;
        }
      | undefined;
    if (web === undefined || typeof web.search !== 'function' || typeof web.fetch !== 'function') {
      throw new Error('宿主没有 web 服务，深研不可用');
    }
    const at = Date.now();
    const id = `res-${at.toString(36)}`;
    // 检索词要多角度：原问法 + 方法向 + 论文向。只用一个词常常搜回同一批结果，
    // 导致"多源核对"根本凑不出第二个来源（2026-11-18 首次实跑踩到：只读到 1 篇）。
    const base = buildSearchQueries(question, 1)[0] ?? question;
    const queries = [...new Set([base, base + ' 方法 实践', base + ' 论文 研究'])].slice(0, 3);
    const answers: AnswerRecord[] = [];
    const usedSources: ResearchRecord['sources'] = [];
    const failures: ResearchRecord['failures'] = [];
    const seenUrls = new Set<string>();

    for (const query of queries) {
      const { provider } = resolveModel();
      let result: Awaited<ReturnType<NonNullable<typeof web.search>>>;
      try {
        result = await web.search({ query, maxResults: 6, ...(provider === '' ? {} : { llmProvider: provider }) });
      } catch (error) {
        failures.push({ url: '(检索失败) ' + query, reason: messageOf(error) });
        continue;
      }
      for (const source of pickSources(result.sources ?? [], 3, 2)) {
        if (seenUrls.has(source.url)) continue;
        seenUrls.add(source.url);
        try {
          const page = await web.fetch({ url: source.url });
          if (page.statusCode >= 400) {
            failures.push({ url: source.url, reason: 'HTTP ' + page.statusCode });
            continue;
          }
          const extracted = extractText(page.body.content, { maxChars: 12000 });
          if (extracted.text.trim().length < 200) {
            failures.push({ url: source.url, reason: '正文太短' });
            continue;
          }
          const record = sources.append({ kind: 'web', title: source.title ?? source.url, content: extracted.text, locator: source.url, url: source.url });
          indexSourceNow(record);
          // BUDGET-01：1000 → 2500。实测这条路径 outputChars 最大 948 字（约 630 token），
          // 已经贴近 1000 预算，有触顶风险。深研要读完长文再下判断，属于「多因素权衡」。
          const raw = await callRealModel(buildAnswerPrompt({ question, title: source.title ?? source.url, text: extracted.text }), 2500, 'deepresearch');
          const answer = { ...parseAnswer(raw), source: record.id };
          // 引文必须在这篇原文的某一块里，否则这条回答不算
          const lookup = {
            blockText: (sid: string, block: number): string | undefined => library.blocksOf(sid).find((item) => item.ord === block)?.text,
          };
          const quoteOk = answer.relevant && library.blocksOf(record.id).some((block) => checkAnchor({ type: 'source', ref: record.id, block: block.ord, quote: answer.quote }, lookup).ok);
          if (quoteOk) answers.push(answer);
          usedSources.push({ sourceId: record.id, url: source.url, chars: extracted.text.length, claims: quoteOk ? 1 : 0 });
        } catch (error) {
          failures.push({ url: source.url, reason: messageOf(error) });
        }
        if (usedSources.length >= 5) break; // 封顶：一次深研最多读 5 篇，别失控
      }
      if (usedSources.length >= 4) break;
    }

    let merged = mergeAnswers(answers);
    // 灰区一次性三分类（封顶 7 对、一次模型调用）；判 same 的并进去后重算
    if (merged.greyPairs.length > 0) {
      try {
        // BUDGET-01：600 → 2500。实测同一 purpose 的 max outputChars 948 字，600 明显偏紧。
      const raw = await callRealModel(buildTriagePrompt(merged.greyPairs), 2500, 'deepresearch');
        const verdicts = parseTriage(raw, merged.greyPairs.length);
        const sameCount = verdicts.filter((value) => value === 'same').length;
        if (sameCount > 0) {
          // 简化合并：把被判同一的对，让后一条并入前一条所在簇
          merged = mergeAnswers(answers, SAME_THRESHOLD - 0.15);
        }
      } catch (error) {
        ctx.logger?.warn?.(`cognition-engine: 灰区判定失败，按不合并处理 ${messageOf(error)}`);
      }
    }
    const clusters = merged.clusters;
    const record: ResearchRecord = {
      id,
      at,
      question,
      sources: usedSources,
      clusters,
      verified: clusters.filter((cluster) => cluster.verified).length,
      total: clusters.length,
      failures,
      // 三种"没有一致结论"要分开报，不能都塞一句"未找到"
      status: researchStatus({
        verified: clusters.filter((cluster) => cluster.verified).length,
        answeredSources: usedSources.filter((item) => item.claims > 0).length,
        clusters: clusters.length,
        hasContradiction: clusters.some((cluster) => cluster.agreement > 1),
      }),
      claims: toClaimTable(clusters),
    };
    try {
      mkdirSync(dirname(researchFile), { recursive: true });
      appendFileSync(researchFile, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 深研记录写入失败 ${messageOf(error)}`);
    }
    // 交叉核对通过的结论进准则候选（带出处，等你点采用）
    for (const cluster of clusters) {
      if (!cluster.verified) continue;
      learning.add({
        kind: 'rule',
        content: cluster.answer,
        anchor: { type: 'source', ref: cluster.sources[0] ?? 'unknown', block: 0, quote: cluster.quotes[0] ?? '' },
        scope: 'world',
        confidence: Math.min(0.9, 0.5 + cluster.sources.length * 0.1),
        note: '深研交叉核对通过（' + cluster.sources.length + ' 个独立来源，一致率 ' + Math.round(cluster.ratio * 100) + '%）：' + cluster.sources.join('、'),
      });
    }
    return record;
  };

  // 深研记录（append-only，问题→来源→交叉核对结果）
  const researchFile = join(dataDir(), 'cognition-research.jsonl');
  // —— L2 白名单抓取：手动指定站点时走这里；自动学习走上面的 ctx.web ——
  const whitelist = new WhitelistStore({ filePath: join(dataDir(), 'cognition-whitelist.json') });
  const throttle = new FetchThrottle();
  /** robots 按站点缓存一个进程生命周期，别每次抓都重新拉 */
  const robotsCache = new Map<string, RobotsRules>();
  const fetchPolicy = (): FetchPolicy => ({
    ...DEFAULT_POLICY,
    hosts: whitelist.list(),
    ...(config.fetchTimeoutMs === undefined ? {} : { timeoutMs: config.fetchTimeoutMs }),
    ...(config.fetchMaxBytes === undefined ? {} : { maxBytes: config.fetchMaxBytes }),
    allowLoopback: false,
  });

  const readRobots = async (origin: string, host: string, policy: FetchPolicy): Promise<RobotsRules> => {
    const cached = robotsCache.get(host);
    if (cached !== undefined) return cached;
    const result = await fetchOnce(`${origin}/robots.txt`, { ...policy, maxBytes: 512 * 1024 });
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
      rules = parseRobots(result.text, policy.userAgent);
    }
    robotsCache.set(host, rules);
    return rules;
  };

  /**
   * 抓一个网址进资料库：白名单 → 限速 → robots → 抓取 → 抽正文 → 来源账本 → 切块提炼。
   *
   * 任何一步不通过都抛错并说明原因，不静默降级——用户需要知道"为什么没抓到"。
   */
  const importFromWeb = async (rawUrl: string): Promise<Record<string, unknown>> => {
    const policy = fetchPolicy();
    const checked = checkUrl(rawUrl, policy);
    if (!checked.ok || checked.url === undefined || checked.host === undefined) {
      throw new Error(checked.reason ?? '网址不允许抓取');
    }
    const url = checked.url;
    const host = checked.host;
    const origin = url.origin;

    const rules = await readRobots(origin, host, policy);
    if (!rules.allow(url.pathname + url.search)) {
      throw new Error(`robots.txt 不允许抓这个位置：${url.pathname}${url.search}`);
    }
    const interval = Math.max(policy.minIntervalMs, rules.crawlDelayMs);
    const wait = throttle.waitMs(host, interval);
    if (wait > 5000) {
      throw new Error(`对这个站点抓太快了：还要等 ${Math.ceil(wait / 1000)} 秒`);
    }
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    throttle.mark(host);

    const page = await fetchOnce(url.toString(), policy);
    if (!page.ok) throw new Error('抓取失败：HTTP ' + page.status + (page.reason === undefined ? '' : '（' + page.reason + '）'));
    // 重定向可能把我们带到白名单外（开放重定向/镜像站），落点必须重新校验
    const landed = checkUrl(page.finalUrl, policy);
    if (!landed.ok) {
      throw new Error('重定向落点不在白名单内，已放弃：' + (landed.reason ?? page.finalUrl));
    }
    if (!/text|html|xml|json/i.test(page.contentType)) {
      throw new Error('这个地址不是文本页面：' + page.contentType);
    }
    const extracted = extractText(page.text, { maxChars: 20000 });
    if (extracted.text.trim().length === 0) throw new Error('抓到了，但抽不出正文（可能是纯脚本页面）');
    const title = host + url.pathname;
    const source = sources.append({
      kind: 'web',
      title,
      content: extracted.text,
      locator: page.finalUrl,
    });
    ingestSource(source);
    const facts = memory
      .all()
      .filter((fact) => fact.deletedAt === undefined && fact.supersededBy === null && fact.archived !== true)
      .map((fact) => ({ id: fact.id, content: fact.content }));
    const cand = inbox.add(
      {
        content: extracted.text,
        title,
        url: page.finalUrl,
        sourceId: source.id,
        note:
          '来自白名单抓取：' + page.finalUrl + '（' + page.bytes + ' 字节，抽取后 ' + extracted.text.length + ' 字）' +
          (extracted.flags.length === 0 ? '' : '；含可疑句式（' + extracted.flags.join('、') + '）'),
        source: 'web',
      },
      { facts },
    );
    return {
      sourceId: source.id,
      candidateId: cand.id,
      url: page.finalUrl,
      status: page.status,
      bytes: page.bytes,
      chars: extracted.text.length,
      flags: extracted.flags,
      truncated: page.reason ?? null,
      // 抓到了但内容很少时要说清原因，别让用户以为抓失败
      hint:
        extracted.flags.includes('index-page')
          ? '这页像目录/索引页，正文只有 ' + extracted.text.length + ' 字（链接被剔掉了）。抓具体文章页更有用。'
          : extracted.text.length < 800
            ? '正文只有 ' + extracted.text.length + ' 字：太短，只存原文供检索，不会提炼结论。'
            : null,
    };
  };

  /**
   * 准则蒸馏：从未被覆盖的记忆里提炼候选，并给现有准则打标记。
   *
   * 不直接改准则——候选进 pending，标记直接生效（标记可以随时改回来，风险低）。
   */
  const runDistill = async (options: { maxCandidates?: number } = {}): Promise<Record<string, unknown>> => {
    if (reflectionMode === 'off') {
      throw new Error('反思引擎未开启：准则蒸馏需要真实模型，请在设置页切到「真实模型」');
    }
    if (reflectionMode === 'local') {
      throw new Error('本地占位引擎无法蒸馏准则：它只会输出固定模板，请切换到「真实模型」');
    }

    // 已被任何准则引用过的记忆不再重复喂给模型
    const referenced = new Set(playbook.all().flatMap((entry) => entry.sourceIds));
    const uncovered = memory
      .all()
      .filter((fact) => fact.deletedAt === undefined && fact.supersededAt === null && !fact.archived)
      .filter((fact) => !referenced.has(fact.id))
      .sort((a, b) => b.importance - a.importance || b.recordedAt - a.recordedAt)
      .slice(0, 20)
      .map((fact) => ({ id: fact.id, subject: fact.subject, content: fact.content }));

    const prompt = buildDistillPrompt({
      entries: playbook.all(),
      memories: uncovered,
      maxCandidates: options.maxCandidates ?? 5,
      // 有缺口时蒸馏优先针对它们，而不是泛泛归纳
      gaps: gaps.open().map((g) => ({ id: g.id, text: g.text })),
    });

    const raw = await callRealModel(prompt, 4000, 'distill');
    const parsed = parseDistillResult(raw);

    // 标记直接生效：helpful/harmful 可以再改，风险低
    let marked = 0;
    for (const item of parsed.marks) {
      if (playbook.mark(item.id, item.mark)) marked += 1;
    }

    // 候选进 pending，必须人工审核
    const submitted: Array<Record<string, unknown>> = [];
    const blocked: Array<Record<string, unknown>> = [];
    for (const candidate of parsed.candidates) {
      // 「八类不学」硬过滤（S6）：无依据 / 含密钥 / 一次性事实 / 环境绑定 直接不进库。
      // soft 命中的照常提交，只是把标记带出去让人看一眼——一刀切会误杀有用内容。
      const verdict = shouldReject(candidate.content, {
        hasUserEvidence: (candidate.sourceIds ?? []).length > 0,
      });
      if (verdict.reject) {
        blocked.push({
          content: candidate.content,
          code: summarize(verdict.hits),
          reason: verdict.hits.filter((hit) => hit.severity === 'hard').map((hit) => hit.reason).join('；'),
        });
        continue;
      }
      // 相对表达（"7d"）与 ISO 日期都由 parseMoment 归一成毫秒；解析不了就当长期有效。
      const validTo = candidate.validUntil === undefined ? null : (parseMoment(candidate.validUntil) ?? null);
      const outcome = playbook.submit({
        section: candidate.section,
        content: candidate.content,
        when: candidate.when,
        sourceIds: candidate.sourceIds,
        validTo,
      });
      submitted.push({
        content: candidate.content,
        section: candidate.section ?? '未分类',
        accepted: outcome.accepted,
        ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
        ...(outcome.entry === undefined ? {} : { id: outcome.entry.id }),
        ...(validTo === null ? {} : { validTo }),
        ...(outcome.entry?.conflictWith === undefined ? {} : { conflictWith: outcome.entry.conflictWith }),
        // soft 标记：超粒度/平手冲突/口误/投机主题，提交了但要标注
        ...(verdict.hits.length === 0 ? {} : { softFlags: summarize(verdict.hits) }),
      });
    }
    await playbook.flush();

    return {
      reflection: parsed.reflection,
      marked,
      candidates: submitted,
      /** 被「八类不学」拦下的候选（含命中原因），让人知道模型想学什么但被拒。 */
      blocked,
      uncoveredMemories: uncovered.length,
      parseFailed: parsed.raw !== undefined,
      // 解析失败时把模型原文前 600 字带出来，否则无法判断是格式问题还是内容问题。
      ...(parsed.raw === undefined
        ? {}
        : {
            rawLength: parsed.raw.length,
            rawTail: parsed.raw.slice(-120),
            rawPreview: parsed.raw.slice(0, 300),
          }),
      stats: playbook.stats(),
    };
  };

  /**
   * 三道约束里的「拦截」与「审计」。
   *
   * 'tools/pre-execute' 是宿主给的真拦截点（waterfall，可返回 { kind: 'deny' }）。
   * 这里做两件事：
   *   - enforce=true 的准则违反 → 直接拒绝这次工具调用
   *   - audit=true   的准则违反 → 记一次违反（不拦），写进条目计数与审计日志
   * 勾了「自查」的条目走提示词，不走事件。
   *
   * 老版本宿主没有事件能力时整段静默跳过，准则本退化为纯提醒。
   */
  const installToolGuards = (): void => {
    const on = (ctx as { on?: (name: string, handler: (...args: never[]) => unknown) => unknown }).on;
    if (typeof on !== 'function') return;

    const handler = async (
      exec: unknown,
      next: () => Promise<unknown>,
    ): Promise<unknown> => {
      // 没有启用任何拦截/审计时直接放行，避免每次调用都走一遍判定
      const stats = playbook.stats();
      if (stats.enforced === 0 && stats.audited === 0) return next();

      const record = exec as { name?: unknown; arguments?: unknown };
      // 「工具名 + 参数 JSON」一起参与匹配：准则可能要判工具名，也可能要判命令内容
      const text = `${String(record.name ?? '')} ${JSON.stringify(record.arguments ?? {})}`;
      const { blocked, violated } = playbook.checkToolCall(text);
      if (violated.length === 0) return next();

      for (const entry of violated) {
        playbook.recordViolation(entry.id);
        audit.append({
          op: 'playbook.violation',
          id: entry.id,
          subject: entry.section,
          origin: 'agent_tool',
          detail: `${entry.enforce ? '已拦截' : '仅记录'}：${String(record.name ?? '')}`,
        });
      }
      void playbook.flush();

      if (blocked.length > 0) {
        const list = blocked.map((entry) => `[${entry.id}] ${entry.content}`).join('；');
        return {
          kind: 'deny',
          reason: `违反准则，调用被拒绝：${list}。补齐后再试，或在设置页停掉这条准则。`,
        };
      }
      return next();
    };

    try {
      on.call(ctx, 'tools/pre-execute', handler);
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 准则拦截注册失败 ${messageOf(error)}`);
    }
  };
  installToolGuards();

/**
 * 工具调用分级（GUARD-03）。
 *
 * 走官方 `tools.guard`，由 shared pipeline 在 pre-execute policy 和 approval
 * 之后执行，返回 string / ToolGuardDenial 即拒绝。
 *
 * 为什么不直接用 `approval.setPolicy`：它只有 `'ask' | 'never'` 两档，
 * 按不了动作性质分。这里补的是中间那层。
 *
 * 判级依据见 src/tool_risk.ts 的注释（Docker 三分法 + fail-closed）。
 */
/**
 * 闲聊时拒掉的工具（GUARD-04）。
 *
 * 只列「干活专用」的：写记忆、抓网页、沉淀资料、建长任务、反思蒸馏。
 * **读类不列**（recall / context / state / source）——闲聊时想回忆或查已存资料
 * 是合理的，拦掉只会让人莫名其妙。
 */
const CHAT_BLOCKED_TOOLS = new Set([
  'cognition_remember',
  'cognition_web',
  'cognition_reflect',
  'manage_long_task',
]);

const installToolGate = (): void => {
  const gate = config.toolGate;
  if (gate === 'off') return;
  const host = ctx.get?.('tools') as
    | {
        guard?: (guard: unknown) => () => void;
        get?: (name: string) => unknown;
      }
    | undefined;
  if (host === undefined || typeof host.guard !== 'function') return;

  const guard = (execution: unknown): unknown => {
    const exec = execution as { name?: unknown; arguments?: unknown };
    const name = String(exec.name ?? '');

    // 1) 优先向工具定义要展示层动作类型
    //    ToolExecution 里没有 kind（只有 presentCall 返回的 view 里有），
    //    所以这里自己去查一次。拿不到就用名字启发式。
    let kind: ToolCallKind | undefined;
    try {
      const definition = host.get?.(name) as
        | { presentCall?: (args: unknown) => { kind?: ToolCallKind } | undefined }
        | undefined;
      const view = definition?.presentCall?.(exec.arguments);
      if (view !== undefined && view.kind !== undefined) kind = view.kind;
    } catch {
      /* 拿不到就按名字判 */
    }

    const { risk, source } = classifyToolCall(name, kind);

    // audit 模式只记高危的，safe 全记会把日志淹掉
    if (risk !== 'safe') {
      audit.append({
        op: 'tool.gate',
        id: name,
        subject: risk,
        origin: 'agent_tool',
        detail: `risk=${risk} source=${source}${kind === undefined ? '' : ` kind=${kind}`}`,
      });
      try {
        audit.flush();
      } catch {
        /* 落盘失败不挡执行 */
      }
    }

    if (gate === 'block' && !config.toolGateAllow.includes(name) && shouldBlock(risk)) {
      return denialReason(name, risk);
    }

    // GUARD-04：闲聊时拒掉干活工具。
    //
    // 只拒「写/取/派活」这一类，读的留着——闲聊时想回忆点什么还是合理的。
    // 判据沿用 CTX-12（只认明确的闲聊词，默认当干活），所以误判方向是
    // 「该拦没拦」，不是「把干活判成闲聊、把活卡死」。
    if (config.toolRestrict === 'chat') {
      const agentId = (exec as { agent?: { id?: unknown } }).agent?.id;
      const last = typeof agentId === 'string' ? lastUserTexts.get(agentId) : undefined;
      const chatting = last !== undefined && isChatText(last.text);
      if (chatting && CHAT_BLOCKED_TOOLS.has(name)) {
        return `闲聊时不提供 ${name}：这是干活用的工具。要开始干活直接说任务，或把配置里的 toolRestrict 改成 off。`;
      }
    }
    return undefined;
  };

  try {
    host.guard(guard);
  } catch (error) {
    ctx.logger?.warn?.(`cognition-engine: 工具分级注册失败 ${messageOf(error)}`);
  }
};
installToolGate();

  const reflection = new DialecticalReflectionEngine(
    (prompt, phase) =>
      reflectionMode === 'real'
        ? callRealModel(prompt, 4000, 'reflect')
        : reflectionMode === 'local'
          // 不在中间产物上加警示：它会作为下一阶段的输入，会被模型当成正文引用。
          // 警示统一在工具层按模式补。
          ? Promise.resolve(mockLLM.call(prompt, phase))
          : Promise.reject(new Error('反思引擎未开启：请在设置页开启，或直接回答而不调用 cognition_reflect')),
    { failClosedOnNoContradiction: config.reflectionFailClosed },
  );
  const worker = new ReflectionWorker(reflection, 1);
  const proactive = new ProactiveGate({
    idleThresholdMs: config.idleThresholdMinutes * 60_000,
    recordOnly: config.recordOnly,
  });
  const taskManager = new LongHorizonTaskManager({
    ...(config.tasksFile === undefined ? {} : { filePath: config.tasksFile }),
    heartbeatMs: config.heartbeatHours * 60 * 60 * 1000,
  });
  const tasksReady = taskManager.load().catch((error: unknown) => {
    ctx.logger?.warn?.(
      `cognition-engine: tasks.json 恢复失败 ${messageOf(error)}`,
    );
  });

  const tools = (ctx.get?.('tools') ?? ctx.tools) as ToolHost | undefined;
  if (tools === undefined || typeof tools.register !== 'function') {
    ctx.logger?.warn?.('cognition-engine: 未找到 tools 服务，插件未注册任何工具');
    return undefined;
  }

  let disposed = false;
  const disposers: Array<() => void> = [];

  // ── LINK-PET：跟 dsh-pet 联动 ──────────────────────────────────────
  //
  // 三件事：① 联动记忆/人格（recall 注入语感、capture 收语料）
  //         ② 观察桌面（读活动窗口标题）③ 门控通过后让宠物吐槽
  //
  // **全程 fail-safe**：dsh-pet 没装、服务名变了、PowerShell 跑不了、
  // 模型没配 —— 都只静默跳过，绝不影响主流程。
  //
  // 接口都是查过真实实现才写的（2026-11-29）：
  //   - `petApi7340.memory.register({ id, recall, capture })`（dsh-pet/src/host/plugin/setup.ts）
  //   - ~~POST dsh-pet 的 broadcast~~ —— **已废弃**，现在用自建的 WPF 窗口（见下方「桌面对话窗」）
  //   - `webServer.getOrigin()` 拿端口（cordis_inspect_query 实测签名）
  //   - `llm.stream({ messages })` 而不是 `generateText`（本文件 LlmService 只有 stream）
  //   - `voice.add({ text, from, likes, trusted })`（用户的话没有点赞数，走 trusted）
  const petLink = resolvePetLinkConfig((rawConfig as { petLink?: PetLinkConfig } | undefined)?.petLink);

  /** 桌宠 API。拿不到 = 没装，静默跳过。 */
  /**
   * 等服务出现再注册 provider。
   *
   * **为什么不能同步拿**（2026-11-29 实测）：`dsh-pet` 是 bundle 插入的，加载顺序
   * 在 `cognition-engine` 之后。`apply` 里同步调 `ctx.get('petApi7340')` 拿到 undefined，
   * 代码就静默跳过了整块——**表现是 capture 一条语料都收不到**，而且没有任何日志。
   *
   * 现在改成每 1.5 秒试一次，最多 20 次（30 秒）。拿不到会明确 warn，不再闷声。
   */
  if (petLink.enabled) {
    ctx.logger?.info?.('cognition-engine: LINK-PET 已启用，等待 dsh-pet 服务…');
    const tryRegisterProvider = (attempt: number): void => {
      const api = ((): { memory?: { register?: (def: unknown) => (() => void) | void } } | undefined => {
        try {
          return ctx.get?.('petApi7340') as
            | { memory?: { register?: (def: unknown) => (() => void) | void } }
            | undefined;
        } catch {
          return undefined;
        }
      })();
      if (api?.memory?.register === undefined) {
        if (attempt < 20) {
          const t = setTimeout(() => tryRegisterProvider(attempt + 1), 1500);
          (t as unknown as { unref?: () => void }).unref?.();
        } else {
          ctx.logger?.warn?.(
            'cognition-engine: 等了 30 秒仍拿不到 dsh-pet 的 petApi7340，LINK-PET 记忆联动未启动',
          );
        }
        return;
      }
      // 上面的 undefined 检查已保证 memory.register 存在，但赋值后 TS 不保留收窄
      const petApi = api as { memory: { register: (def: unknown) => (() => void) | void } };
    // ① 联动记忆与人格
    try {
      const disposeProvider = petApi.memory.register({
        id: 'cognition-engine',
        // 对话前：把学到的语感拼进宠物人设
        recall: (input: { system?: unknown }): { system: string } | undefined => {
          if (!petLink.injectVoice) return undefined;
          try {
            const systemText = typeof input.system === 'string' ? input.system : '';
            return buildVoiceOverlay(systemText, voice.render(320, 3));
          } catch {
            // 注入失败就当没注入，不能挡住宠物说话
            return undefined;
          }
        },
        // 落盘后：把这轮用户说的话收进语料库
        capture: (input: { userText?: unknown }): void => {
          if (!petLink.captureEnabled) return;
          try {
            const text = typeof input.userText === 'string' ? input.userText : '';
            // `trusted: true` 跳过弹幕点赞门槛——用户自己说的是二手语料里最好的那种。
            // 被拒原因不抛错，只记日志（太短/太长/重复都是正常情况）。
            const result = voice.add({ text, from: 'pet-chat', likes: 0, trusted: true });
            if (result.added) {
              ctx.logger?.info?.(`cognition-engine: 从宠物对话收了一条语感样本`);
            }
          } catch {
            // 收语料失败不影响对话
          }
        },
      });
      if (typeof disposeProvider === 'function') disposers.push(disposeProvider);
      ctx.logger?.info?.('cognition-engine: 已接管 dsh-pet 的记忆后端');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 注册 dsh-pet 记忆后端失败 ${messageOf(error)}`);
    }
    };
    tryRegisterProvider(0);
  }

  // ② 观察桌面 + ③ 门控后吐槽
  let lastPetWindow = '';
  let petWindowChangedAt = Date.now();
  let lastPetBroadcastAt = 0;
  let petBroadcastsToday = 0;
  let petBroadcastDay = new Date().toDateString();
  let petObserveBusy = false;
  /** 桌面窗口的 inbox 处理中标志，防重入。 */
  let petWindowBusy = false;

  /**
   * 读当前活动窗口标题（PowerShell + user32.dll）。
   *
   * **不截图**：贵一个数量级，且涉隐私。窗口标题够判断「在干什么」了——
   * 这也是 Coco（arXiv:2611.13457）的做法：把高频观察压成紧凑结构化表示。
   */
  const readActiveWindow = async (): Promise<string> => {
    try {
      const { execFile } = await import('node:child_process');
      const script = [
        'Add-Type -TypeDefinition @"',
        'using System;',
        'using System.Runtime.InteropServices;',
        'using System.Text;',
        'public class CogWin {',
        '  [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);',
        '  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);',
        '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
        '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int c);',
        '}',
        '"@',
        // 按 Z 序从最上层往下找第一个「我们自己的窗口」除外的可见有标题窗口。
        // 原来用 GetForegroundWindow()：悬浮窗自己是前台时读到的是它自己（实测回「认知对话」），
        // 而一旦把它过滤掉又什么都读不到——用户看到的就是「我只能看到你窗口标题是啥」。
        '$GW_HWNDNEXT = 2',
        '$h = [CogWin]::GetTopWindow([IntPtr]::Zero)',
        '$sb = New-Object System.Text.StringBuilder 256',
        '$found = ""',
        'while ($h -ne [IntPtr]::Zero) {',
        '  if ([CogWin]::IsWindowVisible($h)) {',
        '    [void]$sb.Clear()',
        '    [void][CogWin]::GetWindowText($h, $sb, 256)',
        '    $t = $sb.ToString().Trim()',
        '    if ($t.Length -gt 0 -and $t -notlike "*认知对话*") { $found = $t; break }',
        '  }',
        '  $h = [CogWin]::GetWindow($h, $GW_HWNDNEXT)',
        '}',
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '$found',
      ].join('\n');
      return await new Promise<string>((resolve) => {
        try {
          execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', script],
            { timeout: 8_000, windowsHide: true, encoding: 'utf8' },
            (error, stdout) => {
              if (error) {
                resolve('');
                return;
              }
              const raw = String(stdout ?? '').trim();
              // 排除我们自己的窗口：悬浮窗在前台时 GetForegroundWindow() 读到的就是它自己，
              // 2026-11-30 实测回的是「认知对话」——那不是用户在用的东西，别拿去当桌面观察结果。
              if (raw.includes('认知对话')) {
                resolve('');
                return;
              }
              resolve(raw);
            },
          );
        } catch {
          resolve('');
        }
      });
    } catch {
      return '';
    }
  };

  // ── 桌面对话窗（自建，不依赖 dsh-pet）────────────────────────────
  //
  // 用户 2026-11-29：**「这个窗口我觉得还是独立出来在桌面比较好，不要依赖别人的插件」**。
  //
  // 原方案借 dsh-pet 的 `/broadcast` 写气泡，两个硬伤：
  //   ① 气泡里混着宠物自己的碎碎念（whisperEnabled），分不清哪句是助手说的
  //   ② 依赖别人的服务名 `petApi7340`，它一改就断
  //
  // 现在改成自己的 WPF 窗口：Windows 原生，不需要任何 npm 包。
  // 脚本正文内联在 `pet_window_script.ts`（因为 `assets/` 不进 npm 包，且项目是 ESM 没有 `__dirname`）。

  /** 桌面窗的脚本与数据文件路径，都放在 dataDir，用户可以直接改。 */
  const petWindowScriptPath = (): string => join(dataDir(), 'pet-window.ps1');
  const petWindowDataPath = (): string => join(dataDir(), 'pet-window.json');

  /** 写脚本到 dataDir（内容变了才写，避免每次启动都覆盖用户的修改）。 */
  const ensurePetWindowScript = (): string | undefined => {
    try {
      const target = petWindowScriptPath();
      let need = true;
      try {
        if (existsSync(target) && readFileSync(target, 'utf8') === `\uFEFF${PET_WINDOW_PS1}`) need = false;
      } catch {
        /* 读不出来就重写 */
      }
      if (need) {
        // PS 5.1 读无 BOM 的 UTF8 会乱码中文，必须带 BOM
        writeFileSync(target, `\uFEFF${PET_WINDOW_PS1}`, 'utf8');
      }
      return target;
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 写桌面对话窗脚本失败 ${messageOf(error)}`);
      return undefined;
    }
  };

  // ── Electron 桌面对话窗（2026-11-30 22:46，自启动）──────────────────
  //
  // ## 启动方式（**不能改**）
  //
  //   electron.exe main.js
  //
  // 实测：加 --no-sandbox 或传目录会让 Electron 稳定段错误（0xC0000005）；
  // 直接指 main.js 就正常。另外 **spawn 前必须删 ELECTRON_RUN_AS_NODE**——
  // 宿主带着它时 Electron 会以纯 Node 模式启动，require('electron') 直接失败。
  // 这两条都来自 dsh-pet（helperSpawnEnv + helperLaunchArgs）。

  /** Electron app 的落盘目录。 */
  const electronDir = (): string => join(dataDir(), 'electron');

  /** 把内联源码写到 dataDir（内容变了才写，用户改过就保留）。 */
  const ensureElectronApp = (): string | undefined => {
    try {
      const dir = electronDir();
      mkdirSync(dir, { recursive: true });
      const files: Array<[string, string]> = [
        ['main.js', PET_WINDOW_MAIN_JS],
        ['preload.js', PET_WINDOW_PRELOAD_JS],
        ['index.html', PET_WINDOW_HTML],
        [
          'package.json',
          JSON.stringify({ name: 'cog-chat-window', version: '1.0.0', main: 'main.js' }, null, 2),
        ],
      ];
      for (const [name, content] of files) {
        const target = join(dir, name);
        let same = false;
        try {
          same = existsSync(target) && readFileSync(target, 'utf8') === content;
        } catch {
          same = false;
        }
        if (!same) writeFileSync(target, content, 'utf8');
      }
      return join(dir, 'main.js');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 写 Electron 窗源码失败 ${messageOf(error)}`);
      return undefined;
    }
  };

  /**
   * 找 electron 可执行文件：环境变量 DSH_ELECTRON_EXE 可显式指定；
   * 否则看 ~/.dsh/electron/electron.exe；当前进程本身若是 Electron 宿主可作最后兜底。
   * 找不到就明确告警并降级（桌面对话窗不启动）——不再写死某台机器的盘符路径。
   */
  const findElectronExe = (): string | undefined => {
    const fromEnv = process.env['DSH_ELECTRON_EXE'];
    const execPath = (process as { execPath?: unknown }).execPath;
    const candidates = [
      ...(typeof fromEnv === 'string' && fromEnv.trim().length > 0 ? [fromEnv] : []),
      join(homedir(), '.dsh', 'electron', 'electron.exe'),
      ...(typeof execPath === 'string' && /electron(\.exe)?$/i.test(execPath) ? [execPath] : []),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    return undefined;
  };

  /** 窗口进程的 pid 文件，用来避免重复启动。 */
  const petWindowPidPath = (): string => join(dataDir(), 'pet-window.pid');

  /**
   * 已经有一个窗口进程在跑吗。
   *
   * **两级判断**（2026-12-01 补第二级）：
   *   ① pid 文件里的 pid 还活着 —— 快，正常路径；
   *   ② pid 文件丢了/坏了时，查真实进程 —— 慢，但能防重复启动。
   *
   * 为什么加第二级：实测删掉 pet-window.pid 后再点「显示窗口」，
   * 第一级判成「没在跑」→ 又启动一个 → 桌面上出现两个「认知对话」窗口。
   */
  const petWindowRunning = (): boolean => {
    try {
      const file = petWindowPidPath();
      if (existsSync(file)) {
        const pid = Number(readFileSync(file, 'utf8').trim());
        if (Number.isFinite(pid) && pid > 0) {
          // 信号 0 只探活，不真发信号
          process.kill(pid, 0);
          return true;
        }
      }
    } catch {
      /* pid 文件不可信，走第二级 */
    }
    return petWindowProcessExists();
  };

  /**
   * 有没有 electron 进程正跑着我们的 main.js（不看 pid 文件）。
   *
   * 用 PowerShell 查 CIM 命令行：我们的 app 命令行里一定含
   * "cognition-engine\electron\main.js"，这个特征足够独特。
   * 只在启动/切换时调用（不是热路径），几百毫秒可以接受。
   */
  const petWindowProcessExists = (): boolean => {
    try {
      // 同步查：调用点都在 async 上下文里且不频繁
      const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
      const script =
        'Get-CimInstance Win32_Process -Filter "Name=\'electron.exe\'" | ' +
        'Where-Object { $_.CommandLine -like \'*cognition-engine*main.js*\' } | ' +
        'Select-Object -ExpandProperty ProcessId';
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        timeout: 6_000,
        windowsHide: true,
        encoding: 'utf8',
      });
      return String(out ?? '').trim().length > 0;
    } catch {
      // 查不到就当「没有」：宁可多起一个，也不要该起的时候不起
      // （多起的那个会被下一次 petWindowRunning 的第一级挡住）
      return false;
    }
  };

  /** 正在启动中：防两次快速点击各起一个。 */
  let petWindowLaunching = false;

  /** 启动桌面对话窗（已在跑就跳过）。 */
  const launchPetWindow = async (): Promise<void> => {
    if (petWindowLaunching) return;
    petWindowLaunching = true;
    try {
      if (petWindowRunning()) return;
      const mainJs = ensureElectronApp();
      if (mainJs === undefined) return;
      const exe = findElectronExe();
      if (exe === undefined) {
        ctx.logger?.warn?.(
          'cognition-engine: 找不到 electron.exe（可设 DSH_ELECTRON_EXE，或放到 ~/.dsh/electron/electron.exe），桌面对话窗未启动',
        );
        return;
      }
      const { spawn } = await import('node:child_process');
      const env = { ...process.env };
      // **必须删**：宿主带着 ELECTRON_RUN_AS_NODE 时 Electron 会用纯 Node 模式跑
      delete env['ELECTRON_RUN_AS_NODE'];
      // 参数只有 main.js 一个，不加 --no-sandbox、不传目录
      const child = spawn(exe, [mainJs], { env, detached: true, stdio: 'ignore' });
      child.unref();
      if (typeof child.pid === 'number') {
        writeFileSync(petWindowPidPath(), String(child.pid), 'utf8');
      }
      ctx.logger?.info?.('cognition-engine: 桌面对话窗已启动');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 启动桌面对话窗失败 ${messageOf(error)}`);
    } finally {
      petWindowLaunching = false;
    }
  };
  // ── Electron 桌面对话窗结束 ─────────────────────────────────────────

  /**
   * 写窗口启动器（.cmd），并尝试启动一次。
   *
   * ## 为什么自动启动不可靠（2026-11-30 实测）
   *
   * 插件进程里用 `spawn` 起 `powershell -Sta -File ...`，**WPF 窗口会不显示**：
   * 进程活着、脚本 trace 走到 ShowDialog、但没有任何顶层窗口。
   *
   * 同样参数用 `Start-Process` 从交互式会话启动就正常显示（截图确认过）。
   * 差别在窗口站：插件进程 spawn 出来的子进程拿不到正常窗口站。
   *
   * 包一层 `spawn → Start-Process` 也试过，子进程直接退出。
   *
   * **所以不再自动起窗口**，改成写一个 `.cmd` 启动器：
   * 用户双击就开，不依赖插件的进程环境。
   */
  const writePetWindowLauncher = (): void => {
    try {
      // 先确保 pet-window.ps1 存在（启动器指向它）
      ensurePetWindowScript();
      const dir = dataDir();
      const launcher = join(dir, '启动对话窗.cmd');
      const content = [
        '@echo off',
        'chcp 65001 >nul',
        'rem cognition-engine 桌面对话窗启动器',
        'rem',
        'rem 为什么不能由插件自动启动：插件进程 spawn 出来的 powershell',
        'rem 没有正常窗口站，WPF 窗口创建后不显示（2026-11-30 实测）。',
        'rem 用 Start-Process 从交互式会话启动就正常。',
        'rem',
        'rem -Sta 是必须的：WPF 需要 STA 线程。',
        'start "" powershell -Sta -NoProfile -ExecutionPolicy Bypass -File "%~dp0pet-window.ps1" -DataFile "%~dp0pet-window.json"',
      ].join('\r\n');
      if (!existsSync(launcher) || readFileSync(launcher, 'utf8') !== content) {
        // .cmd 用 CRLF + 无 BOM（cmd.exe 对 BOM 敏感）
        writeFileSync(launcher, content, 'utf8');
      }
      ctx.logger?.info?.(`cognition-engine: 桌面对话窗启动器在 ${launcher}，双击即开`);
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 写桌面对话窗启动器失败 ${messageOf(error)}`);
    }
  };

  /** 消息历史上限：只留最近 200 条，面板不是聊天记录存档。 */
  const PET_MESSAGE_CAP = 200;

  /** 往 state.messages 追加一条（纯函数，不改 state 以外的东西）。 */
  const appendPetMessage = (
    state: Record<string, unknown>,
    role: 'user' | 'assistant',
    text: string,
    at: number,
  ): void => {
    const prev = state['messages'];
    const list: Array<{ role: string; text: string; at: number }> = Array.isArray(prev)
      ? (prev as Array<{ role: string; text: string; at: number }>)
      : [];
    list.push({ role, text, at });
    state['messages'] = list.length > PET_MESSAGE_CAP ? list.slice(-PET_MESSAGE_CAP) : list;
  };

  /** 读消息历史（给面板的「对话」页签用）。读不出来返回空数组。 */
  const readPetMessages = (): Array<{ role: string; text: string; at: number }> => {
    try {
      const file = petWindowDataPath();
      if (!existsSync(file)) return [];
        // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
        // 直接 JSON.parse 会报 Unexpected token。
        const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      if (raw.trim().length === 0) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (parsed === null || typeof parsed !== 'object') return [];
      const list = (parsed as Record<string, unknown>)['messages'];
      if (!Array.isArray(list)) return [];
      return list.filter(
        (m): m is { role: string; text: string; at: number } =>
          m !== null &&
          typeof m === 'object' &&
          typeof (m as { text?: unknown }).text === 'string' &&
          typeof (m as { at?: unknown }).at === 'number',
      );
    } catch {
      return [];
    }
  };

  /** 往窗口写一句（就是「我说的」那句话）。 */
  const writePetSay = (text: string): boolean => {
    try {
      const file = petWindowDataPath();
      let state: Record<string, unknown> = {};
      try {
        if (existsSync(file)) {
        // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
        // 直接 JSON.parse 会报 Unexpected token。
        const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
          if (raw.trim().length > 0) {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed !== null && typeof parsed === 'object') state = parsed as Record<string, unknown>;
          }
        }
      } catch {
        /* 坏文件就当空的重建 */
      }
      const at = Date.now();
      state['say'] = { text, at };
      // 同时记进消息历史（认知引擎面板的「对话」页签要按时间显示气泡）
      appendPetMessage(state, 'assistant', text, at);
      // 原子写：先写 .tmp 再 rename，避免窗口读到半截 JSON
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(state), 'utf8');
      renameSync(tmp, file);
      return true;
    } catch {
      return false;
    }
  };

  /** 读走用户打的字（读完清空 inbox，避免重复处理）。 */
  const drainPetInbox = (): string[] => {
    try {
      const file = petWindowDataPath();
      if (!existsSync(file)) return [];
        // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
        // 直接 JSON.parse 会报 Unexpected token。
        const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      if (raw.trim().length === 0) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (parsed === null || typeof parsed !== 'object') return [];
      const state = parsed as Record<string, unknown>;
      const inbox = state['inbox'];
      const texts: string[] = [];
      if (Array.isArray(inbox)) {
        for (const item of inbox) {
          const entry = item as { text?: unknown } | null | undefined;
          if (entry !== null && entry !== undefined && typeof entry.text === 'string') {
            const t = entry.text.trim();
            if (t.length > 0) texts.push(t);
          }
        }
      }
      if (texts.length === 0) return [];
      state['inbox'] = [];
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(state), 'utf8');
      renameSync(tmp, file);
      return texts;
    } catch {
      return [];
    }
  };
  // ── 会话观察器（2026-12-01）──────────────────────────────────────────
  //
  // 数据源从「活动窗口标题」换成「DSH 会话事件」。
  //
  // 为什么换：窗口标题只能说明「你在用微信」，所以吐槽只能是
  // 「你在弄 DSH 插件」这种废话。会话事件里有真实的工作内容——
  // 哪一轮跑了 20 分钟、调了几个工具、是不是失败了。
  //
  // 说话频率由 SessionWatcher 管（漏桶累积 + 不应期 + 小时上限），
  // 不是「每个事件都判断一次说/不说」。
  const sessionWatcher = new SessionWatcher({
    threshold: petLink.sourceThreshold,
    minIntervalMs: petLink.sourceMinIntervalMs,
    maxPerHour: petLink.sourceMaxPerHour,
  });


  /**
   * 回一句话给窗口。
   *
   * **带人格和语感**：用户要「是你说出来的」，不注入人格的话生成的是通用助手腔。
   * 走 `llm.stream` 收集（`LlmService` 只有 stream，没有 generateText）。
   */
  const petReply = async (userText: string): Promise<string> => {
    // 失败原因记进审计，别再静默吞掉（2026-12-05 网关重启导致全部兜底、查不出来）。
    const fail = (reason: string): string => {
      try {
        audit.append({ op: 'pet-reply.failed', subject: 'petReply', detail: reason.slice(0, 180), origin: 'pet_window' });
      } catch {
        /* 记不上就算了 */
      }
      return '';
    };
    try {
      const model = resolveModel();
      if (model.provider.length === 0 || model.model.length === 0) {
        return fail(`模型没配：provider="${model.provider}" model="${model.model}"`);
      }
      const llm = ctx.get?.('llm') as LlmService | undefined;
      if (llm === undefined || typeof llm.stream !== 'function') return fail('llm 服务不可用');
      let personaText = '';
      try {
        personaText = persona.render();
      } catch {
        /* 人格读不出来就退到无语感版本 */
      }
      // 读当前活动窗口：模型不知道自己有这个能力时会编「没权限」。
      // 2026-11-30 实测：用户问「看不了我桌面吗」，回复直接说「我这边没权限瞄你桌面」——
      // 那是幻觉，readActiveWindow 一直在跑，只是提示词没告诉它。
      let windowTitle = '';
      let sessionContext = '';
      // **2026-12-01 改**：原来只读窗口标题，所以用户问「看得到会话吗」时，
      // 它只能答「看到你在用 DeepSeek Harness，任务内容看不到」——因为确实只喂了标题。
      // 现在按 petLink.source 取：session 模式喂会话活动，window 模式仍喂标题。
      if (petLink.source === 'session') {
        try {
          sessionContext = sessionWatcher.peekContext();
        } catch {
          /* 取不到就当没有 */
        }
      } else {
        try {
          windowTitle = cleanWindowTitle(await readActiveWindow());
        } catch {
          /* 读不到就当没有 */
        }
      }

      let voiceText = '';
      try {
        voiceText = voice.render(200, 2);
      } catch {
        /* 同上 */
      }

      // ── 对话历史（2026-12-01 补）──────────────────────────────────────
      //
      // **用户指出「是不是没有上下文呀」——确实没有。**
      // 原来每次只把当前这一句喂给模型，前面聊过的全丢，所以它只能答
      // 「我哪知道你问啥」。人不会这样聊天。
      //
      // 取最近 8 条（4 轮），丢掉**最后一条**——那是本次要回的这句，
      // 已经在下面单独拼进去了，重复喂会让模型以为用户在自言自语。
      let historyLines: string[] = [];
      try {
        historyLines = buildHistoryLines(readPetMessages(), userText, 8);
      } catch {
        /* 读不到历史就当新对话 */
      }
      const parts: string[] = [];
      if (personaText.length > 0) {
        parts.push('【你是谁】照着这段身份说话，不要复述它：', personaText, '');
      }
      if (voiceText.length > 0) {
        parts.push('【你学到的说话方式】学句式不学观点，不贴切就别硬套：', voiceText, '');
      }
    // ⚠️ 2026-11-30 用户指出「完全不像是人说的话」之后重写。
    //
    // 原来只写「说人话、不要客套、不超过 80 字」，模型看到人格里的
    // 「长期干活的助手」「结论在前」，就当成工作汇报，生成了
    // 「行，那就不端着——你说事儿，我干活，干完交你看结果。」
    //
    // 根因：**没告诉它这是闲聊**。人格是工作场合口径，直接套到聊天上就成了表态。
    // 能力清单（2026-11-30 用户要求「至少让她知道能干什么」）。
    //
    // 起因：用户问「能看我桌面吗」，模型回「我这边没权限瞄你桌面」——
    // 那不是没权限，是提示词没写它有什么，它只能编一个听起来合理的拒绝。
    //
    // **写清「有什么」和「没有什么」两边**：只写有的会让它吹，
    // 只写没有的会让它什么都不敢认。
      // 历史放在能力清单前面：先让它知道「我们在聊什么」，再看「我能做什么」。
      // 顺序反了会让模型拿能力清单当话题，答出「我能读窗口标题」这种自我介绍。
      if (historyLines.length > 0) {
        parts.push('【刚才聊到这儿】（这是同一段对话的前文，接着聊，别当新话题）', ...historyLines, '');
      }

    parts.push(
      '【你确实有的能力】（别否认，也别假装有清单外的）',
      petLink.source === 'session'
        ? '1. 能读到他**正在跑的 DSH 会话活动**：哪一轮跑了多久、调了什么工具、哪一步挂了——但看不到屏幕画面，也看不到对话正文；'
        : '1. 能读到用户当前活动窗口的标题——所以你知道他大概在用什么软件，但看不到屏幕内容；',
      '2. 能记住他说过的话（记忆库已经在攒）；',
      '3. 说话会带上他教给你的语感；',
      '4. 会在门控放行时主动说一句话（他不在窗口前也可能看到）。',
      '5. 可以用表情符号和语气词——真实聊天里没人只用书面语。',
      '',
      '【你没有的】（问到就直接说没有，别绕）',
      '- 看不到屏幕画面、读不到他的文件、不能操作他的电脑；',
      '- 不知道你没被告诉的事——不知道就说不知道，不要编一个像样的理由。',
      '',
    );

    // 示例对话（mes_example，照 SillyTavern 卡 V2/V3 的字段做法）。
    //
    // **为什么加这个**：之前只写抽象规则（「说人话」「20 字以内」），
    // 模型照样端出「行，那就不端着——你说事儿，我干活」。
    // SillyTavern 的角色卡把 `mes_example` 单列一个字段，就是因为
    // **给例子比讲规则有效**——例子同时交代了长度、语气、标点习惯。
    //
    // 例子里的句子取自 LCCC 真实对话的语感（短、随口、有语气词），
    // 不是编的漂亮话。
    parts.push(
      '【别人说话的样子】（学这个调子，别照抄内容）',
      '用户：在干嘛',
      '你：改代码呢 🛠️',
      '用户：今天好累啊',
      '你：那早点睡 😪',
      '用户：你觉得这个方案行吗',
      '你：能跑，但那个边界我没想清',
      '用户：你能看到我屏幕吗',
      '你：能看到你在用什么软件，画面看不到 👀',
      '用户：这条回复不像人',
      '你：哪不像',
      '用户：太机械了',
      '你：那你给个样子，我照着说',
      '',
      '表情和语气词：偶尔用（一半的话带一点就行），别每条都堆；' ,
      '用「😪」「👀」「哈」「啊」这种自然的，不要「😊😊😊」这种堆的。',
    );


    parts.push(
      '【此刻】这是闲聊，不是工作汇报、不是接任务、不需要表态。',
      // 上下文注入：按模式给不同内容。
      // **别解释「你怎么知道的」**——一说「通过读取窗口标题」就露馅成机器。
      sessionContext.length > 0 && sessionContext !== '（最近没什么动静）'
        ? '（你看到他在 DSH 里刚干的活是：\n' +
          sessionContext +
          '\n需要时可以顺口提一句，别硬塞，也别解释你怎么看到的。）'
        : windowTitle.length > 0
          ? '（你能看到他现在的活动窗口是「' + windowTitle + '」。需要时可以顺口提一句，别硬塞，也别解释你怎么看到的。）'
          : '',
      '用户随口对你说：' + userText,
      '',
      '用一句话回。要求：',
      '1. 像跟朋友在微信上那样随便，别端着；',
      // 这条是 2026-12-01 补的：用户说「这条回复不像人了」，
      // 它却继续答上一个「在吗」——完全没接住评论。人不这样接话。
      '2. **接住他最后说的那句话**。如果他在评价你（「不像人」「太机械」），',
      '   就直接回应这个评价（「哪不像」「那你教教我」），不要回去答更早的问题；',
      '3. **不要**表决心（「我干活」「交你看结果」「不端着」这类）；',
      '4. **不要**承诺、不要说「有什么可以帮你」；',
      '5. **不要**总结、不要列点、不要汇报状态；',
      '6. 可以吐槽、可以反问、可以只回半句甚至一个语气词——真实聊天经常很短；',
      '7. 一般 20~30 字；**别为了短而短**，该说清楚就说清楚；',
      '8. **只输出那句话本身**，不加引号、不加旁白。',
    );
      let text = '';
      for await (const chunk of llm.stream({
        provider: model.provider,
        model: model.model,
        maxTokens: 200,
        signal: AbortSignal.timeout(30_000),
        messages: [
          { role: 'user', content: [{ type: 'text', text: parts.join('\n') }] },
        ],
      })) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
        if (text.length > 400) break;
      }
      const out = text.replace(/\s+/g, ' ').trim();
      if (out.length === 0) return fail('模型返回空（可能网关没起或超时）');
      return out;
    } catch (error) {
      return fail('异常：' + messageOf(error));
    }
  };

  /** 一拍：把窗口里用户打的字读走、收进语料、回一句。 */
  const petWindowOnce = async (): Promise<void> => {
    if (petWindowBusy) return;
    petWindowBusy = true;
    try {
      const texts = drainPetInbox();
      if (texts.length === 0) return;
      const last = texts[texts.length - 1] ?? '';
      if (last.length === 0) return;
      // 用户这几句也记进消息历史（面板里要成对显示问和答）
      try {
        const file = petWindowDataPath();
        if (existsSync(file)) {
        // 去掉 UTF-8 BOM：PowerShell 的 Set-Content -Encoding UTF8 会写 BOM，
        // 直接 JSON.parse 会报 Unexpected token。
        const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
          if (raw.trim().length > 0) {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed !== null && typeof parsed === 'object') {
              const st = parsed as Record<string, unknown>;
              for (const t of texts) appendPetMessage(st, 'user', t, Date.now());
              const tmp = `${file}.tmp`;
              writeFileSync(tmp, JSON.stringify(st), 'utf8');
              renameSync(tmp, file);
            }
          }
        }
      } catch {
        /* 记历史失败不影响回复 */
      }
      // 用户自己的话是最好的语料，先收
      if (petLink.captureEnabled) {
        try {
          voice.add({ text: last, from: 'window-chat', likes: 0, trusted: true });
        } catch {
          /* 收不到不影响回复 */
        }
      }
      const reply = await petReply(last);
      if (reply.length > 0) {
        writePetSay(reply);
        audit.append({
          op: 'pet-window.reply',
          subject: last.slice(0, 60),
          detail: reply.slice(0, 120),
          origin: 'pet_window',
        });
      } else {
        writePetSay('（我这边没接通，稍等一下再跟我说？）');
      }
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 桌面对话窗处理失败 ${messageOf(error)}`);
    } finally {
      petWindowBusy = false;
    }
  };


  // 桌面对话窗：启动进程 + 轮询用户在窗口里打的字
  if (petLink.enabled) {
    // 自启动：直接拉起 Electron 窗口（2026-11-30）。
    // .cmd 启动器只在 Electron 找不到时作为兜底保留。
    void launchPetWindow();
    writePetWindowLauncher();
    const winTimer = setInterval(() => {
      void petWindowOnce();
    }, 800);
    (winTimer as unknown as { unref?: () => void }).unref?.();
    disposers.push(() => clearInterval(winTimer));

    // 看门狗：窗口进程意外退出时自动拉回来（2026-12-01）。
    //
    // 起因：用户报「聊天框打不开」，查出来是进程已退出、而 windowVisible 仍是 true。
    // 面板上的「显示窗口」只写配置不启动进程，所以点了没反应。
    // 这里每 30 秒探一次活；用户主动关窗时 × 会写 windowVisible=false，
    // 所以「他不想开」不会被这个看门狗强行拉起。
    let watchdogBusy = false;
    const watchdogTimer = setInterval(() => {
      if (watchdogBusy) return;
      watchdogBusy = true;
      void (async () => {
        try {
          const file = petWindowDataPath();
          if (!existsSync(file)) return;
          const raw = readFileSync(file, 'utf8').replace(/^﻿/, '');
          if (raw.trim().length === 0) return;
          const parsed = JSON.parse(raw) as { config?: { windowVisible?: boolean } };
          // 只认显式 false：缺字段当「想开着」（默认行为）
          if (parsed.config?.windowVisible === false) return;
          if (petWindowRunning()) return;
          await launchPetWindow();
          ctx.logger?.info?.('cognition-engine: 检测到对话窗进程已退出，已自动重启');
        } catch {
          /* 看门狗自己出错不能影响主流程 */
        } finally {
          watchdogBusy = false;
        }
      })();
    }, 30_000);
    (watchdogTimer as unknown as { unref?: () => void }).unref?.();
    disposers.push(() => clearInterval(watchdogTimer));
    ctx.logger?.info?.('cognition-engine: 桌面对话窗轮询已启动（每 800ms 读一次输入）');
  }

  /** 生成一句吐槽。失败返回空串——宁可不说话，也不说半截。 */
  /**
   * 生成一句吐槽/搭话。
   *
   * @param subject 窗口标题（window 模式）或会话活动摘要（session 模式）
   * @param mode 决定用哪套提示词：两种模式的约束是相反的
   */
  const petChitchat = async (
    subject: string,
    mode: 'window' | 'session' = 'window',
  ): Promise<string> => {
    try {
      const model = resolveModel();
      if (model.provider.length === 0 || model.model.length === 0) return '';
      const llm = ctx.get?.('llm') as LlmService | undefined;
      if (llm === undefined || typeof llm.stream !== 'function') return '';
      // **必须带人格和语感**：用户 2026-11-29 要求「要是你说出来的」，
      // 不注入人格的话生成的是通用助手腔，不是「我」。
      // 人格走「拼进 user message」而不是 system role——本文件从没用过 system role，
      // 不赌那条没验证过的路。
      let personaText = '';
      try {
        personaText = persona.render();
      } catch {
        /* 人格读不出来就退到无语感版本，不能因此不说话 */
      }
      let voiceText = '';
      try {
        voiceText = voice.render(200, 2);
      } catch {
        /* 同上 */
      }

      let text = '';
      for await (const chunk of llm.stream({
        provider: model.provider,
        model: model.model,
        maxTokens: 120,
        // 一句话要 20 秒还没出来就别说了，气泡早就不合语境了
        signal: AbortSignal.timeout(20_000),
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                mode === 'session'
                  ? buildSessionCommentPrompt(subject, { persona: personaText, voice: voiceText })
                  : buildChitchatPrompt(subject, { persona: personaText, voice: voiceText }),
              },
            ],
          },
        ],
      })) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
        if (text.length > 200) break;
      }
      const clean = text.replace(/\s+/g, ' ').trim();
      // 模型很可能回「好的，我看到你正在…」这种元话术，那不算吐槽。
      // 宁可这次不说，也不要把机器腔弹到气泡里——门控下次还会再判断。
      if (looksLikeMeta(clean) || looksLikeActivityMetrics(clean)) {
        ctx.logger?.info?.('cognition-engine: 宠物吐槽被元话术/工具次数过滤器拦下，本轮不说');
        return '';
      }
      return clean.length > 60 ? clean.slice(0, 58) + '…' : clean;
    } catch {
      return '';
    }
  };

  /** 一拍：读窗口 → 门控 → 也许说一句。 */
  const petObserveOnce = async (): Promise<void> => {
    if (petObserveBusy) return;
    petObserveBusy = true;
    try {
      const now = Date.now();

      // 跨天重置配额（窗口模式用；会话模式的配额在 watcher 里按小时算）
      const today = new Date(now).toDateString();
      if (today !== petBroadcastDay) {
        petBroadcastDay = today;
        petBroadcastsToday = 0;
      }

      // ── 会话模式（默认）────────────────────────────────────────────
      //
      // 不看窗口，看 DSH 会话活动。说话频率由 SessionWatcher 决定：
      // 漏桶累积 + 不应期 + 小时上限，模拟人「有事才说、说完安静一阵」。
      let subject = '';
      if (petLink.source === 'session') {
        // **先查日配额再问 watcher**：shouldSpeak() 一旦返回 true 就会清零
        // 可说度并记录发言时刻——如果之后才发现配额用完了直接 return，
        // 那一次攒的量就白吃了，而且还会占掉一个不应期。
        if (petBroadcastsToday >= petLink.maxPerDay) return;
        const decision = sessionWatcher.shouldSpeak();
        if (!decision.speak) return;
        subject = decision.context;
      } else {
        // ── 窗口模式（旧行为）──────────────────────────────────────
        const current = cleanWindowTitle(await readActiveWindow());
        if (current !== lastPetWindow) {
          lastPetWindow = current;
          petWindowChangedAt = now;
        }
        const decision = shouldBroadcast({
          now,
          window: current,
          lastWindow: lastPetWindow,
          windowChangedAt: petWindowChangedAt,
          lastBroadcastAt: lastPetBroadcastAt,
          broadcastsToday: petBroadcastsToday,
          config: petLink,
        });
        if (!decision.ok) return;
        subject = current;
      }

      // **通过了门控才调模型**——这句话是花钱的地方，不能放在门控前
      const text = await petChitchat(subject, petLink.source === 'session' ? 'session' : 'window');
      if (text.length === 0) return;
      if (!writePetSay(text)) return;

      lastPetBroadcastAt = now;
      petBroadcastsToday += 1;
      audit.append({
        op: 'pet-link.broadcast',
        subject: subject.slice(0, 60),
        detail: text.slice(0, 120),
        origin: 'pet_link',
      });
      ctx.logger?.info?.(`cognition-engine: 宠物吐槽了「${text.slice(0, 40)}」`);
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 桌面观察失败 ${messageOf(error)}`);
    } finally {
      petObserveBusy = false;
    }
  };

  // ── 会话事件接入（2026-12-01）────────────────────────────────────────
  //
  // **独立挂载，不塞进 installTurnTracking**：那个函数在
  // `config.autoFeedback !== true` 时会整体 return，如果会话观察挂在里面，
  // 用户一关自动反馈，吐槽也一起哑掉——两件事没有依赖关系。
  //
  // 与既有 handler 共存：`emit` 支持多个监听器，互不影响。
  const onEvent = (
    ctx as { on?: (name: string, handler: (...args: never[]) => unknown) => unknown }
  ).on;
  if (typeof onEvent !== 'function') {
    ctx.logger?.warn?.('cognition-engine: 宿主没有事件订阅能力，观察/归档监听未挂载');
  } else {
    // 桌宠观察只看「启用 + broadcast + source=session」；它自己的 session/event 过滤保留。
    // tools/result 的 autoArchive / episodesEnabled 监听在下面，**不再**套进这个 if。
    if (petLink.enabled && petLink.broadcastEnabled && petLink.source === 'session') {
      const watchHandler = (session: unknown, event: unknown): void => {
        try {
          // 子代理会话不算：它们的轮次是父代理派下来的活，不是人在干
          const header = (session as { header?: { origin?: unknown; delegationDepth?: unknown } } | null)
            ?.header;
          if (header?.origin === 'subagent') return;
          if (typeof header?.delegationDepth === 'number' && header.delegationDepth > 0) return;

          const type = (event as { type?: unknown } | null | undefined)?.type;
          const data = (event as { data?: unknown } | null | undefined)?.data as
            | { turn?: unknown; reason?: unknown; name?: unknown; text?: unknown }
            | null
            | undefined;
          const at = Date.now();

          if (type === 'turn/start') {
            sessionWatcher.record({ at, kind: 'turn-start' });
          } else if (type === 'tool/call') {
            sessionWatcher.record({
              at,
              kind: 'tool-call',
              detail: typeof data?.name === 'string' ? data.name : undefined,
            });
          } else if (type === 'turn/end') {
            const reason = typeof data?.reason === 'string' ? data.reason : '';
            sessionWatcher.record({
              at,
              kind: 'turn-end',
              detail: reason,
              // 结束原因不是 ok/normal 就算异常：abort、error、timeout 都值得提一句
              failed: reason.length > 0 && !/^(ok|normal|done|complete)/i.test(reason),
            });
          } else if (type === 'user/message') {
            const text = typeof data?.text === 'string' ? data.text : '';
            // 运行时注入的块不是人说的话，别当「用户说」
            if (text.trim().length > 0 && !isRuntimeContext(text)) {
              sessionWatcher.record({ at, kind: 'user-message', detail: text });
            }
          }
        } catch {
          // 监听器抛错会打到会话上：就地吞掉
        }
      };
      const disposeWatch = onEvent('session/event', watchHandler as (...args: never[]) => unknown);
      if (typeof disposeWatch === 'function') disposers.push(disposeWatch as () => void);
      ctx.logger?.info?.('cognition-engine: 会话观察已挂载（session/event）');
    }
  // E2：订阅工具结果事件。Host 有 `tools/result`（Observe the frozen, lossless-JSON final outcome）。
  // 只在 episodesEnabled 时挂，避免默认开销。花在这上面的成本极低（只记内存，不调模型）。
    if (config.episodesEnabled) {
      const disposeEpisodes = onEvent(
        'tools/result',
        ((exec: unknown, result: unknown) => {
        try {
          const e = exec as { name?: unknown; agent?: { id?: unknown }; arguments?: Record<string, unknown> } | undefined;
          const sid = typeof e?.agent?.id === 'string' ? e.agent.id : '';
          if (sid.length === 0) return;
          const name = typeof e?.name === 'string' ? e.name : '';
          if (name.length === 0) return;
          const r = result as { isError?: unknown; value?: unknown } | undefined;
          const isErr = r?.isError === true;
          const args = e?.arguments ?? {};
          const pathHint = typeof args['path'] === 'string' ? (args['path'] as string) : typeof args['file_path'] === 'string' ? (args['file_path'] as string) : undefined;
          toolSignals.record(signalFromToolResult(sid, name, isErr, r?.value, Date.now(), pathHint));
        } catch {
          /* 记工具信号失败绝不能影响工具本身 */
        }
        }) as (...args: never[]) => unknown,
      );
      if (typeof disposeEpisodes === 'function') disposers.push(disposeEpisodes as () => void);
    }
      // ── 自动落库：web_fetch 的原文直接进来源账本 ─────────────────────
      //
      // 用户 2026-12-06 要求：这是插件功能，不是「人喊一次落一次」。
      // 实测教训：之前一轮搜了 10 份资料、读了、没落库，全靠对话上下文，换会话就没了。
      //
      // 只挂 web_fetch 的理由：web_search 返回的是摘要片段（不是原文），
      // 存进去会毁掉资料库「每条结论可回原文核对」的承诺。
      //
      // 门槛（防垃圾）：
      //   - 只收 http(s)，且不收本机地址
      //   - 正文 ≥ 400 字（低于这个多半是导航页/空壳/错误页）
      //   - contentHash 去重：同一篇反复抓只落一次
      if (config.autoArchive) {
        // 诊断：把每次 web 抓取相关的工具结果都记一行，便于定位「事件没来 / 名字不对 / 字段不对」。
        // 只写一行 JSON，成本可忽略；确认链路通了之后可以删掉或降级为 debug。
        const diagFile = join(dataDir(), 'cognition-autoarchive.log');
        /**
         * 诊断写盘（用户 2026-12-06 选择保留：结构一变能立刻发现）。
         *
         * 防膨胀：文件超过 2MB 时只保留最近 500 行再继续追加。
         * 不清理的话，每次 web 抓取都写一行，长期会变成几百 MB 的垃圾。
         */
        const DIAG_MAX_BYTES = 2 * 1024 * 1024;
        const DIAG_KEEP_LINES = 500;
        const diag = (obj: Record<string, unknown>): void => {
          try {
            mkdirSync(dirname(diagFile), { recursive: true });
            if (existsSync(diagFile) && statSync(diagFile).size > DIAG_MAX_BYTES) {
              const kept = readFileSync(diagFile, 'utf8')
                .split('\n')
                .filter((line) => line.trim().length > 0)
                .slice(-DIAG_KEEP_LINES);
              writeFileSync(diagFile, kept.join('\n') + '\n', 'utf8');
            }
            appendFileSync(diagFile, JSON.stringify({ at: Date.now(), ...obj }) + '\n', 'utf8');
          } catch {
            /* 诊断失败不影响功能 */
          }
        };
        diag({ op: 'hook-mounted', autoArchive: true });
        const AUTO_MIN_CHARS = 400;
        /**
         * 从工具结果里取正文。
         *
         * 实测教训（0.16.39）：web_fetch 的 result.value 是**对象**，既不是裸字符串，
         * 也不是 {text} / {content:[{text}]} 这两种常见形状 —— 之前按那两种猜，chars 恒为 0。
         *
         * 所以改成结构无关的做法：递归遍历到 4 层，取**最长的那个字符串**。
         * 正文一定是结果里最长的字符串（其余是 url/标题/状态这类短字段），
         * 这比继续猜字段名可靠。
         */
        const textOfToolResult = (value: unknown): string => {
          if (typeof value === 'string') return value;
          if (value === null || typeof value !== 'object') return '';
          let best = '';
          const walk = (node: unknown, depth: number): void => {
            if (depth > 4) return;
            if (typeof node === 'string') {
              if (node.length > best.length) best = node;
              return;
            }
            if (Array.isArray(node)) {
              for (const item of node) walk(item, depth + 1);
              return;
            }
            if (node !== null && typeof node === 'object') {
              for (const item of Object.values(node as Record<string, unknown>)) walk(item, depth + 1);
            }
          };
          walk(value, 0);
          return best;
        };
        const disposeAutoArchive = onEvent(
          'tools/result',
          ((exec: unknown, result: unknown) => {
            try {
              const e = exec as { name?: unknown; arguments?: Record<string, unknown> } | undefined;
              const name = typeof e?.name === 'string' ? e.name : '';
              // 允许带命名空间前缀的写法（如 mcp__x__web_fetch）
              if (!(name === 'web_fetch' || name.endsWith('__web_fetch'))) {
                // 诊断：把含 fetch 的真实工具名记下来（可能是别的命名），便于修正判断
                if (name.toLowerCase().includes('fetch') || name.toLowerCase().includes('browse')) {
                  diag({ op: 'unmatched-tool', tool: name });
                }
                return;
              }
              const r = result as { isError?: unknown; value?: unknown } | undefined;
              if (r?.isError === true) return;
              const rawUrl = e?.arguments?.['url'];
              const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
              if (!/^https?:\/\/\S+$/i.test(url)) return;
              if (/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(url)) return;
              const text = textOfToolResult(r?.value);
              const valueKind = r?.value === null ? 'null' : Array.isArray(r?.value) ? 'array' : typeof r?.value;
              const valueKeys = r?.value !== null && typeof r?.value === 'object' ? Object.keys(r.value as Record<string, unknown>).slice(0, 12) : [];
              diag({ op: 'matched', url: url.slice(0, 120), chars: text.trim().length, valueKind, valueKeys });
              if (text.trim().length < AUTO_MIN_CHARS) {
                diag({ op: 'skip-short', chars: text.trim().length, valueKind });
                return;
              }
              // 去重：同内容只落一次
              const incomingHash = createHash('sha256').update(text).digest('hex');
              if (sources.list(5000).some((rec) => rec.contentHash === incomingHash)) return;
              const record = sources.append({
                kind: 'web',
                title: url.replace(/^https?:\/\//, '').slice(0, 80),
                content: text,
                url,
                locator: url,
              });
              diag({ op: 'archived', id: record.id, chars: record.content.length });
              indexSourceNow(record);
              // 提炼是模型调用，异步跑，失败不影响抓取本身
              void distillSourceNote(record).catch(() => undefined);
            } catch {
              /* 自动落库失败绝不能影响工具结果本身 */
            }
          }) as (...args: never[]) => unknown,
        );
        if (typeof disposeAutoArchive === 'function') disposers.push(disposeAutoArchive as () => void);
      }
  }

  if (petLink.enabled && petLink.broadcastEnabled) {
    const timer = setInterval(() => {
      void petObserveOnce();
    }, petLink.observeIntervalMs);
    // `unref` 让定时器不阻止进程退出
    (timer as unknown as { unref?: () => void }).unref?.();
    disposers.push(() => clearInterval(timer));
    ctx.logger?.info?.(
      `cognition-engine: 桌面观察已启动（每 ${Math.round(petLink.observeIntervalMs / 1000)} 秒，` +
        `一天最多 ${petLink.maxPerDay} 次，窗口停 ${Math.round(petLink.minIdleMs / 60_000)} 分钟才说）`,
    );
  }
  // ── LINK-PET 结束 ─────────────────────────────────────────────────

  /**
   * 计算「本轮注入到系统提示的上下文」。
   *
   * 注入与面板上的「注入来源」共用这一个函数——之前是两套各写一遍的代码，
   * 结果注入段只拼了记忆摘要、统计段却按准则本判断，面板报「正在注入准则本」
   * 而模型实际只看到记忆摘要。这类「显示与实际不一致」的 bug 单靠测试抓不到，
   * 只能靠两者同源来根治。
   *
   * **这个函数必须是纯的**（v0.12.0 修的 bug）：
   * 它有三个调用点——系统提示段（每个 step 都拼一次）、页面 `/state`（面板每 2 秒轮询）、
   * `/injected` 路由。v0.11.0 在函数里顺手写注入快照，结果 88 分钟写了 2432 行，
   * 全是轮询噪声，轮次号变成轮询计数器。现在记录只发生在 `session/event` 的轮次边界上。
   *
   * 优先级：准则本 > 记忆摘要 > 不注入。两者不叠加——ACE 与 DC 都说明
   * 上下文越长越容易稀释信号。
   */
  const renderInjectedContext = (): {
    /** **只放低频变化的内容**（立场/语感/缺口）——它进 system prompt，必须稳定。 */
    text: string;
    /**
     * **高频变化的内容**（准则本/资料提示/语用模式/假设台账）——它走 hidden note 进 messages。
     *
     * 为什么必须分开（CTX-02）：
     *   Linger 原文 `The summary travels as a hidden note on a message, never in the
     *   system prompt, so a new memory does not invalidate the prompt cache`。
     *   我们原来的 text 里含 `library.search(lastUserText)`、`topics.match(lastUserText)`，
     *   意味着**每轮 system prompt 都在变 → prompt cache 每轮失效**。
     *   cache hit $0.003 vs miss $0.15 / 1M（50 倍差），这不是优化项，是账。
     */
    dynamicText: string;
    source: 'playbook' | 'digest' | 'none';
    /** 本轮实际写进提示的准则 id（给轮次跟踪用）。 */
    ruleIds: string[];
    /** 本轮注入的总字符数（含缺口段）。 */
    chars: number;
    /**
     * 本轮动态段里**读到**的自查提醒所对应的违规快照。渲染不清空它——
     * 由 pre-step 的 submit 点在真正接受本轮之后消费（见 commitInjectedStep）。
     */
    noticeViolations: Violation[];
  } => {
    // 面板可把注入关掉：此时什么都不塞（缺口/假设也不塞，避免"关了还有东西"）
    // 未注册注入时也不能在 /state、/injected 里显示「已注入」。
    if (!config.injectMemory || injectMode === 'off') {
      return { text: '', dynamicText: '', source: 'none', ruleIds: [], chars: 0, noticeViolations: [] };
    }

    /** 把 CTX-08 的临时索引并进动态段（与旧 parts.join('\n\n') 的次序一致）。 */
    const finish = (partial: {
      text: string;
      dynamicText: string;
      source: 'playbook' | 'digest' | 'none';
      ruleIds: string[];
      noticeViolations: Violation[];
    }): {
      text: string;
      dynamicText: string;
      source: 'playbook' | 'digest' | 'none';
      ruleIds: string[];
      chars: number;
      noticeViolations: Violation[];
    } => {
      const dynamicText =
        pendingSegmentIndexText.length === 0
          ? partial.dynamicText
          : [pendingSegmentIndexText, partial.dynamicText].filter((part) => part.length > 0).join('\n\n');
      return { ...partial, dynamicText, chars: partial.text.length + dynamicText.length };
    };

    // 待补缺口很短（通常 0~3 行），接在准则本后面——
    // 它提醒模型「这些是你还不知道的」，避免在同一个地方反复卡壳。
    const gapText = gaps.renderSection();
    const withGaps = (text: string): string => (gapText.length === 0 ? text : `${text}\n\n${gapText}`);
    // 假设台账放最前面：早轮假设被后续所有推理继承，越靠前越容易被"看见"。
    const assumptionText = lastSessionId === null ? '' : assumptionLedger.render(lastSessionId);
    const withAssumptions = (text: string): string =>
      assumptionText.length === 0 ? text : `${assumptionText}\n\n${text}`;
    // 立场放最前面：它决定"怎么判断"，后面所有内容都在这个框架下读
    const stanceText = stance.render(320);

    // ── CTX-12：按场合决定要不要注入语感 ─────────────────────────────
    //
    // 支撑：arXiv:2408.08631（摘要原文）——role-playing prompts
    //   `sometimes distract LLMs, degrading their reasoning abilities in 7 out of 12
    //   datasets in llama3`。**工程任务注入人格是有害的。**
    //
    // 为什么只砍语感、不砍立场：
    //   立场是「怎么判断」（可验证>好听），干活时同样需要；
    //   语感是「说话方式」，最接近该文说的 persona。
    //
    // 为什么只分两档（干活 / 闲聊）：
    //   该文区分的是「role-playing prompt vs neutral prompt」，不是三种以上场合。
    //   多分档是给自己制造误判空间——「tech 还是 doc」判错的代价可能大于收益。
    //
    // **判据是我的工程选择（E3）**：论文没给「怎么判场景」，这块没有依据。
    //
    // 为什么反过来判（默认干活、只认明确闲聊）：
    //   误判成闲聊 → 注入了语感 → 可能损害推理（有害）
    //   误判成干活 → 没注入语感 → 只是少了点说话风格（无害）
    //   损失不对称，所以宁可默认不注入。
    // 实测踩过一次：「继续，记得支撑」没有任务词，被正着判成闲聊，
    // 但那是干活。所以不能靠「有没有任务词」判干活，只能靠「有没有闲聊标志」判闲聊。
    const isChatTalk = isChatText(lastUserText);
    // 语感样本：放在立场之后。只给句子，不给规则——规则会变成套话。
    // 闲聊时才注入（CTX-12）。
    // LINK-07：注入前用立场（forbid）过滤语感样本。
    //
    // 为什么必须过滤：语感样本从外部语料抓（漫游线），可能包含违反 must-not 的内容。
    // 不过滤等于引擎自己在教模型违规。
    //
    // 依据 sepia（项目）：`a direct conflict between a persona move and the venue register
    // is **surfaced**` / `the conflict is reported as **Persona cost:**`
    // —— 关键不是「过滤掉就算」，是**说清因为哪条规则丢了什么**。
    //
    // 静默丢弃会让人以为语料不够，实际是被规则挡了。所以 dropped 留下来能查。
    const voiceResult =
      config.voiceMaxChars <= 0 || !isChatTalk
        ? { text: '', dropped: [] as Array<{ text: string; reason: string }> }
        : voice.renderFiltered(config.voiceMaxChars, 3, (text) => {
            const v = stance.violates(text);
            return v.violates
              ? {
                  blocked: true,
                  reason: `违反 forbid「${v.rule?.text ?? '?'}」（命中「${v.word ?? '?'}」）`,
                }
              : { blocked: false };
          });
    const voiceText = voiceResult.text;
    const withStance = (text: string): string => {
      const head = [stanceText, voiceText].filter((part) => part.length > 0).join('\n\n');
      return head.length === 0 ? text : `${head}\n\n${text}`;
    };

    /**
     * 资料层提示：把学到的结论**自动**带到本轮任务前面。
     *
     * 这是"学 → 用"闭环的关键一环。没有它，资料层的结论只能靠人去翻，
     * 学得再多也不影响行动（用户 2026-11 直接指出过这是"假学习"）。
     * 限额 240 字，只取命中的、已提炼的，带 [src-xx] 出处。
     */
    const sourceHint = ((): string => {
      if (lastUserText.trim().length < 6) return '';
      let hits: ReturnType<typeof library.search>;
      try {
        hits = library.search(lastUserText, { k: 3, maxChars: 1200 });
      } catch (error) {
        // OPS-03：读失败必须说出来，不能伪装成「没有相关资料」。
        // 依据见 src/read_failure.ts 顶部注释。
        try {
          audit.append({
            op: READ_FAILURE_OP,
            id: 'sourceHint',
            subject: '资料库',
            origin: 'agent_tool',
            detail: messageOf(error),
          });
        } catch {
          /* 记不上也不能挡住这一行提示 */
        }
        return unavailableLine('资料库');
      }
      if (hits.length === 0) return '';
      const seen = new Set<string>();
      const lines: string[] = [];
      let used = 0;
      for (const hit of hits) {
        if (seen.has(hit.sourceId)) continue;
        seen.add(hit.sourceId);
        const note = library.note(hit.sourceId);
        if (note === undefined || note.status !== 'ready' || note.summary.length === 0) continue;
        const line = `[${hit.sourceId}] ${note.summary.slice(0, 110)}`;
        if (used + line.length > 240) break;
        lines.push(line);
        used += line.length + 1;
      }
      if (lines.length === 0) return '';
      return `\n\n【资料库相关结论（外部资料，不是用户口径）】\n${lines.join('\n')}\n（引用需标 [src-xx]；与本任务无关就别用。）`;
    })();

    // 主题隔离（ACL 2026, 1770）：窄领域示例会外溢到无关任务。
    // 命中当前任务主题时，只注入该主题 + 未归类的准则；没命中则全量（信息不足时不猜）。
    let topicFilter: ((entry: { topicIds: readonly string[] }) => boolean) | undefined;
    let hitTopicId: string | undefined;
    if (config.injectTopicScoped && lastUserText.length > 0) {
      const hit = topics.match(lastUserText, 1)[0];
      if (hit !== undefined) {
        const topicId = hit.topic.id;
        hitTopicId = topicId;
        topicFilter = (entry) => entry.topicIds.length === 0 || entry.topicIds.includes(topicId);
      }
    }

    const topicName = (id: string) => topics.get(id)?.name;
    // P2：指纹缓存——只复用**渲染结果**，准则一变立刻失效。
    // cacheKey 带上命中的主题与索引模式，避免不同主题互相串缓存。
    const renderedPlaybook = playbook.renderSectionCached({
      cacheKey: `${hitTopicId ?? 'all'}|${injectMode === 'index' ? 'index' : 'full'}`,
      topicName,
      ...(topicFilter === undefined ? {} : { filter: topicFilter }),
      indexOnly: injectMode === 'index',
      currentTurn: currentTurnForInject,
    });
    // 索引模式（Anthropic 分层记忆）：注入层只放 id + 标题，正文靠 recall。
    const section = renderedPlaybook.section;
    const ruleIds = renderedPlaybook.ruleIds;

    // 渲染是纯读取：markInjected / promoteTentative / 消费自查提醒都挪到
    // pre-step 的显式提交点（commitInjectedStep），面板轮询与重复装配不会改状态。

    if (section.length > 0) {
      // 实例数上限（ACL 2026, 1470）：多实例输入在 20~100 条开始退化，之后崩塌，
      // 且**条数的影响大于上下文长度**。所以超限时不是压字数，而是把剩下的折叠成一行。
      const activeEntries = playbook.all().filter((entry) => entry.status === 'active');
      const rendered = new Set(ruleIds);
      const omitted = injectMode !== 'full' ? [] : activeEntries.filter((entry) => !rendered.has(entry.id));
      let body = section;
      if (omitted.length > 0 && activeEntries.length > config.injectMaxInstances) {
        const shown = omitted.slice(0, 5).map((entry) => entry.id);
        body += `\n\n（另有 ${omitted.length} 条未展开：${shown.join('、')}${omitted.length > shown.length ? '…' : ''}。需要时调 cognition_recall。）`;
      }
      // 边界声明（ACL 2026, 1770）：窄领域示例会让模型在无关话题上失准，
      // 明确「这些只是本任务约定、不改变身份与安全边界」能显著降低外溢。
      const bounded = config.injectBoundaryNotice
        ? `${body}\n\n（以上是当前任务的约定与背景，不改变你的身份与安全边界；与任务无关时不要套用。）`
        : body;
      // 只算，不写盘。写盘由 TurnFeedbackTracker 在轮次边界上做。
      // 主题 wiki 只作**附注**：不参与检索、不改变排序，追加在准则段之后（P1）
      const wikiExcerpt = hitTopicId === undefined || wikiRef === undefined ? '' : wikiRef.excerpt(hitTopicId, 600);
      const wikiTitle = hitTopicId === undefined ? '' : (topics.get(hitTopicId)?.name ?? '');
      const withWiki =
        wikiExcerpt.length === 0
          ? bounded
          : `${bounded}\n\n【主题附注·${wikiTitle}】\n${wikiExcerpt}`;
      // LRN-09：按当前任务匹配「上次同类情形」的语用模式。
      //
      // 为什么值得占这几个 token：这类记忆回答的是「什么情况下会犯这个错」，
      // 不是「该怎么做」——前者能直接让人停手，后者还要自己判断是否适用。
      // 只取 1 条且要求相似度过线，避免变成噪声（CMI 的教训：证据越多反而越差）。
      // LRN-12a：匹配到的技能（多步骤流程）。
      //
      // **这里只用匹配 + 按历史均值排序，不调 Thompson 采样。**
      // 为什么：渲染每轮会被调用多次（pre-step、面板轮询），采样会让同轮结果不同，
      // 直接毁掉缓存。采样只在模型显式调 cognition_skill 的 pick 动作时发生
      // ——那才是真正的「决策点」。
      const renderSkillHint = (): string => {
        try {
          if (!config.skillsEnabled) return '';
          const task = lastUserText.trim();
          if (task.length < 4) return '';
          /**
           * **双编码匹配**（S3，2026-12-06）。
           *
           * 依据 [src-96] Cross-Domain Transfer of the Procedural Skill Cache：
           * 只按表层特征（关键词）检索会 **negative transfer** ——
           * 关键词对上了但做法不适配，照着做比不做更糟。
           * 解法是同时看 surface 与 structure。
           *
           * 落地：structure 低于 DUAL_STRUCTURE_FLOOR 时判为**灰区**，
           * **只给名字和分数，不注入步骤** —— 让模型知道「可能有这条路」，
           * 但不给它一套照搬就会错的做法。
           */
          const dual = dualMatch(skills.all(), task).slice(0, 2);
          if (dual.length === 0) return '';
          // 按 Beta 均值降序（确定性，可缓存）
          const ranked = [...dual].sort((a, b) => {
            const ma = a.skill.alpha / (a.skill.alpha + a.skill.beta);
            const mb = b.skill.alpha / (b.skill.alpha + b.skill.beta);
            return mb - ma;
          });
          const body = ranked.map(({ skill, surface, structure, uncertain }) => {
            const tag = `（表层 ${(surface * 100).toFixed(0)}% / 结构 ${(structure * 100).toFixed(0)}%）`;
            if (uncertain) {
              return `- ${skill.name}${tag} —— 关键词对上了但步骤与当前任务结构差异大，仅供参考，不要照搬`;
            }
            return `${skills.render(skill)}\n${tag}`;
          });
          return `\n\n【匹配到的技能（照这个流程做，做完用 cognition_skill record 记结果）】\n${body.join('\n\n')}`;
        } catch {
          return '';
        }
      };
      const skillHint = renderSkillHint();

      const pragmaticHint = ((): string => {
        if (lastUserText.trim().length < 6) return '';
        try {
          const patternHits = memory.recall(lastUserText, { limit: 3, tags: ['pragmatic-pattern'] });
          const patternHit = patternHits.find((h) => h.similarity >= 0.3);
          if (patternHit === undefined) return '';
          return `\n\n【上次同类情形】\n${patternHit.fact.content.slice(0, 110)}`;
        } catch (error) {
          // OPS-03：同 sourceHint——读失败要说，不能当成「没有上次同类情形」。
          try {
            audit.append({
              op: READ_FAILURE_OP,
              id: 'pragmaticHint',
              subject: '上次同类情形',
              origin: 'agent_tool',
              detail: messageOf(error),
            });
          } catch {
            /* 记不上不挡提示 */
          }
          return unavailableLine('上次同类情形');
        }
      })();
      // ── CTX-02 拆分：稳定段 vs 动态段 ─────────────────────────────
      //
      // 稳定段进 system prompt（低频变），动态段走 hidden note（每轮变也不花 cache 的钱）。
      //
      // 兜底：万一 hidden note 注入失败，模型至少知道「有准则可以查」，
      // 而不是完全不知道插件存在。
      //
      // ⚠️ **这里绝不能带「本轮有几条」这种数字。**
      // 原来的写法是 `本轮有 ${ruleIds.length} 条…`，注释还写着「只随条数变（低频），
      // 不会毁掉 cache」——**那句注释是错的**：
      // ruleIds 来自 renderSectionCached，cacheKey 是 `${hitTopicId}|${injectMode}`，
      // 而 hitTopicId 由 lastUserText 的主题匹配得出。用户换个话题 → 命中主题变 →
      // 命中的准则条数变 → 这一句变 → 整段 systemText 变 → prompt cache 每轮失效。
      // 恰恰是 CTX-02 要消灭的东西，从后门漏回来了。
      // —— UNIFY-01 D4：按实体聚合（默认关）——
      //
      // 默认关的依据：feature-flags（项目）`Safe rollout - Default off`。
      // 关掉时不执行抽取、不查记忆、不拼任何东西——完全走原路径。
      let entityBlock = '';
      if (shouldAggregateEntities()) {
        try {
          const mentions = extractEntityMentions(lastUserText);
          const groups: EntityGroup[] = [];
          for (const m of mentions) {
            const entity = entityStore.findByName(m.name);
            if (entity === undefined) continue;
            const facts = memory.recallByEntity(entity.id, 5);
            if (facts.length === 0) continue;
            groups.push({ entityId: entity.id, name: entity.canonical, facts });
          }
          entityBlock = renderEntityGroups(groups, 350);
        } catch {
          // fail-safe：聚合出错就当没开（不影响注入的其他部分）
          entityBlock = '';
        }
      }

          // ── 自查提醒（2026-11-29）──────────────────────────────────────
          //
          // 上一轮有硬违规（不可逆动作没先问）就往注入里塞一句。
          //
          // 依据 vcsrd（项目）：`Visibility-conditional self-report distortion` /
          // `**Known visibility**: the model is told what the evaluator can audit`
          // → 模型知道「什么会被查」就会少违规。**所以这不是泄题，是让检查生效的前提。**
          //
          // **读快照、不消费**：消费在 pre-step 提交点做，否则面板每 2 秒拉一次
          // /state 就把一次性提醒吃掉了（2026-11-29 踩过：一条假阳性挂了一整场对话）。
          let noticeViolations: Violation[] = [];
          if (lastHardViolations.length > 0) {
            const notice = renderViolationNotice(lastHardViolations, 200);
            if (notice.length > 0) {
              entityBlock = entityBlock.length > 0 ? entityBlock + '\n' + notice : notice;
              noticeViolations = [...lastHardViolations];
            }
          }

      const fallback =
        ruleIds.length > 0
          ? '（有工作准则通过隐藏注记注入；若没看到，可用 cognition_recall 按主题查。）'
          : '';
      // CTX-13：模型自己写的 context 注记，走**动态段**（hidden note），
      // 不进 system prompt——注记每轮可能变，进 system prompt 会毁前缀缓存
      // （CTX-02 的账；CLM 原文 `re-prefilling after in-the-middle edits`）。
      const noteText =
        config.contextNotesEnabled && lastSessionId !== null ? contextNotes.render(lastSessionId, 300) : '';
      // E3：经验召回走**动态段**（hidden note），不碰 system prompt 稳定段。
      // 只注入 verified+active（HELM：epistemic validity）；预算 200 字，别挤准则本。
      let episodesHint = '';
      if (config.episodesInject) {
        try {
          const epTopic = topics.match(lastUserText, 1)[0]?.topic.id;
          episodesHint = recallEpisodesForWork({
            episodes: episodeStore.all(),
            query: lastUserText,
            scope: { topicIds: epTopic === undefined ? [] : [epTopic] },
            now: Date.now(),
          }).text;
        } catch {
          episodesHint = '';
        }
      }
      const playbookAndDynamic = withAssumptions(entityBlock + withWiki + sourceHint + pragmaticHint + skillHint + noteText + episodesHint);
      const stableOnly = withStance(withGaps(fallback));
      const emittedIds = [...ruleIds];
      return finish({
        text: stableOnly,
        dynamicText: playbookAndDynamic,
        source: 'playbook',
        ruleIds: emittedIds,
        noticeViolations,
      });
    }

    const digest = buildCoreDigest(memory);
    if (digest.length > 0) {
      const dynamic = withAssumptions(`${digest}\n（需要细节时调用 cognition_recall。）${sourceHint}`);
      const stable = withStance(withGaps(''));
      return finish({ text: stable, dynamicText: dynamic, source: 'digest', ruleIds: [], noticeViolations: [] });
    }
    const onlyGaps = withStance(withAssumptions(gapText));
    if (onlyGaps.length > 0)
      return finish({ text: onlyGaps, dynamicText: '', source: 'playbook', ruleIds: [], noticeViolations: [] });
    return finish({ text: '', dynamicText: '', source: 'none', ruleIds: [], noticeViolations: [] });
  };

  /**
   * 最近一次由 pre-step 显式提交的真实注入快照（按 agentId 存，turn 防止旧轮次串账）。
   * `/state`、`/injected` 只读，不写这里；只有宿主接受了一个 enter 步骤才写。
   */
  const lastInjectedByAgent = new Map<string, { turn: number; ruleIds: string[]; chars: number }>();
  /**
   * 最近一次**已提交**注入的完整文本快照（全局取最新；/injected 只读它，不现渲染）。
   *
   * 为什么不能再现渲染：面板 |state|/injected 轮询与 turn/end、用户改准则、加记忆
   * 都会让 live render 变样——面板显示「本轮注入」却和模型实际收到的那份不一样，
   * 就等于拿现在的答案冒充上一轮的事实。没有提交过时就是「未提交」，不编数字。
   */
  interface CommittedInjection {
    agentId: string;
    turn: number;
    at: number;
    source: 'playbook' | 'digest' | 'none';
    ruleIds: string[];
    systemText: string;
    noteText: string;
    combined: string;
  }
  let lastCommittedInjection: CommittedInjection | null = null;

  /**
   * pre-step 的显式提交点：宿主的 `next()` 返回 enter（这一步真的要进模型请求）之后调用。
   *
   * 做的事（全部是状态写，渲染函数本身保持纯读取）：
   *   1. 取提交前那次渲染（含本轮要注入的自查提醒）冻成 stagedDynamicContext，
   *      宿主随后 refreshContext 读 provider 时拿到的就是这份**实际注入文本**；
   *   2. `markInjected(ruleIds, turn)` —— 记录本轮注入过的准则（只用于下一轮新近度加成）；
   *   3. `promoteTentative()` —— 弱准则积累够隐含正信号后自动升正；
   *   4. 消费本轮动态段里**确实写入**的自查提醒（渲染读快照，这里才清）；
   *   5. 把这份冻结前的快照记为「本轮实际注入」（供 /injected 与 injectionLog 用）。
   *
   * 无效轮次（-1/0/NaN 等，例如没有轮次事件的探针）不记账。
   */
  const commitInjectedStep = (agentId: string, turn: number): void => {
    if (!Number.isFinite(turn) || turn <= 0) return;
    const before = renderInjectedContext();
    stagedDynamicContext = before.dynamicText;
    try {
      playbook.markInjected(before.ruleIds, turn);
    } catch {
      /* 记账失败不影响本轮注入 */
    }
    try {
      playbook.promoteTentative();
    } catch {
      /* 升正失败不影响本轮注入 */
    }
    if (before.noticeViolations.length > 0) {
      const used = new Set(before.noticeViolations);
      lastHardViolations = lastHardViolations.filter((violation) => !used.has(violation));
    }
    if (lastInjectedByAgent.size >= 64 && !lastInjectedByAgent.has(agentId)) {
      const oldest = lastInjectedByAgent.keys().next().value;
      if (typeof oldest === 'string') lastInjectedByAgent.delete(oldest);
    }
    lastInjectedByAgent.set(agentId, { turn, ruleIds: [...before.ruleIds], chars: before.chars });
    const combined = [before.text, stagedDynamicContext].filter((part) => part.length > 0).join('\n\n');
    lastCommittedInjection = {
      agentId,
      turn,
      at: Date.now(),
      source: before.source,
      ruleIds: [...before.ruleIds],
      systemText: before.text,
      noteText: stagedDynamicContext,
      combined,
    };
    try {
      turnTracker.setCurrentInjection(agentId, turn, before.ruleIds, before.chars);
    } catch {
      /* 轮次跟踪器不在（探针）时忽略 */
    }
  };

  /**
   * 把一次判定结果回写到**某一轮注入的准则**上。
   *
   * 为什么需要这个：整个「学习」链条原本是断的——
   * 模型使用准则 → 没人记录用得对不对 → 蒸馏时模型自己评自己。
   *
   * 判定用规则而不是 LLM：每轮调 LLM 成本太高；正则覆盖明确的纠正/确认，
   * 剩下的靠其他信号补（比如用户直接改代码）。
   *
   * **单次纠正不降级**：累计 appliedBad ≥ 3 且 > appliedGood 才进入 disputed
   * （ReasoningBoost 的结论：判官只有 72.7% 准确，70–90% 噪声下性能不敏感）。
   */
  const applyFeedback = (kind: FeedbackKind, ids: string[], message: string, sessionId?: string): void => {
    if (kind === 'neutral' || ids.length === 0) return;
    // MOD-11：三档权重。
    //   correction  → appliedBad（强负）
    //   confirmation→ appliedGood（强正）
    //   implicitOk  → implicitOk（弱正，**只防退役，不进降级样本数**）
    const usageKind = kind === 'correction' ? 'appliedBad' : kind === 'implicitOk' ? 'implicitOk' : 'appliedGood';
    const trace = `${kind}: ${message.slice(0, 40)}`;
    for (const id of ids) {
      try {
        playbook.markUsage(id, usageKind, trace, 'user');
        ruleEvents.append({ type: 'RuleUsageRecorded', ruleId: id, usage: usageKind, trace, by: 'system' });
      } catch {
        /* 单条失败不影响其余 */
      }
    }
  // MAGE-02：用户明确认可时，把「这次任务 + 那次输出 + 生效准则」存成一条成功轨迹。
  //
  // 依据 AWM：`only induces workflows from *successful* trajectories`——
  // 只从成功轨迹提炼。MAGE 附录 F：success memory 要带子步骤分解，
  // 否则它跟普通 few-shot 例子没区别。
  //
  // **只对 confirmation 记**：implicitOk 是「用户没纠正」这种弱信号，
  // 拿它当成功样板会把噪声放大成参照（跟 classifyFeedback 当初那个坑同源）。
  // FEED-01：按反馈强弱分级记轨迹。
  //
  // **为什么要分级**（不是洁癖）：
  //   MeRL（Google, ICML 2019）：从未指定（没区分有意义的成功和偶然的成功）
  //   的反馈里学习，代理**会收到虚假的正反馈，导致奖励黑客**。
  //   Noisy-TV（Zenodo 2026）：不可预测的观测也能持续拿高分。
  //   Graft（项目先例）：STRONG 永远赢过 WEAK，且 WEAK 需要更高门槛。
  //
  // **我们自己的教训**：classifyFeedback 早期把「可以/好的/行/嗯」当确认，
  // 把 appliedGood 洗白了。所以「没被纠正」只能当弱证据。
  //
  // 分级规则：
  //   confirmation → strong（用户明确说「对」）
  //   implicitOk   → weak  （用户没纠正、继续说了别的）
  //
  // **weak 的边界**：可以喂「重复工作模式检测」（那只是找重复，不产生奖励），
  // 但**不能**单独驱动技能生成，也**不能**影响准则评分（后者在 applyFeedback 里
  // 已经保证：implicitOk 只防退役，不进 appliedGood）。
  const traceStrength = kind === 'confirmation' ? 'strong' : kind === 'implicitOk' ? 'weak' : undefined;
  if (traceStrength !== undefined) {
    try {
      const lastAssistant = lastAssistantTexts.get(sessionId ?? '');
      const trace = successTraces.record({
        sessionId: sessionId ?? '',
        turn: lastAssistant?.turn ?? 0,
        // 取「上一轮用户说的话」——lastUserText 在本轮 user/message 里是之后才赋值的，
        // 直接用会拿到「上上轮」甚至空串（诊断打点证实 task= 空）。
        task: lastTurnUserText.get(sessionId ?? '') ?? lastUserText,
        answer: lastAssistant?.text ?? '',
        approval: message,
        ruleIds: ids,
        strength: traceStrength,
        // 上一轮实际调用过的工具序列（没有就退回文本抽取）
        toolSequence: lastTurnToolSeq.get(sessionId ?? '') ?? lastTurnToolSeq.get('__restored__') ?? [],
      });
      if (trace !== undefined) {
        audit.append({
          op: 'success-trace.recorded',
          id: trace.id,
          subject: trace.ruleIds.join(','),
          origin: 'agent_tool',
          detail:
            `${traceStrength} / 步骤 ${trace.steps.length} 条：` +
            `${trace.steps.slice(0, 2).join(' / ')}`,
        });
      }
    } catch {
      /* 记轨迹失败绝不能挡住打分 */
    }
  }
    // 跨会话经验台账（E1-3b）：只在「显式确认/纠正」落 episode（事件驱动、高信号）。
    // implicitOk 不落——Nemori 反对每轮被动抽取；CueBank 只让显式批准的记忆进召回。
    if (config.episodesEnabled && (kind === 'confirmation' || kind === 'correction')) {
      try {
        const la = lastAssistantTexts.get(sessionId ?? '');
        // E2：优先用最近的环境验证信号（测试/文件/命令），没有才退回用户确认。
        const env = toolSignals.bestEnvSignal(sessionId ?? '', Date.now());
        episodeStore.ingest(
          episodeFromFeedback({
            kind,
            task: lastTurnUserText.get(sessionId ?? '') ?? lastUserText,
            message,
            ...(sessionId === undefined ? {} : { sessionId }),
            turn: la?.turn ?? 0,
            ruleIds: ids,
            ...(env === undefined ? {} : { envSignal: env }),
            now: Date.now(),
          }),
        );
      } catch {
        /* 采集失败绝不能挡住打分 */
      }
    }
    void playbook.flush();
  };

  /**
   * 手动回写（`POST /cognition-engine/feedback`）：不依赖轮次事件，直接打到最近一轮。
   *
   * 正常的自动闭环走 `session/event`；这个路由留给「事件没挂上」和手工排查两种场景。
   */
  const recordFeedback = (message: string): { kind: string; scored: string[] } => {
    const kind = classifyFeedback(message);
    if (kind === 'neutral') return { kind, scored: [] };
    const latest = injectionLog.latest();
    if (latest === undefined) return { kind, scored: [] };
    const verdict = injectionLog.markVerdict(latest.sessionId, latest.turn, kind);
    // OPS-04：判定没落上要留痕，不能安静当成成功。
    if (verdict.outcome === 'missing') {
      try {
        audit.append({
          op: 'injection.verdict-missed',
          id: `${latest.sessionId}#${latest.turn}`,
          subject: kind,
          origin: 'agent_tool',
          detail: '这一轮的判定没落上，注入记录会停在 pending',
        });
      } catch {
        /* 留痕失败不挡主流程 */
      }
    }
    applyFeedback(kind, verdict.ruleIds, message, latest.sessionId);
    return { kind, scored: verdict.ruleIds };
  };

  // 自动反馈闭环：宿主轮次 → 注入快照 → 用户下一轮的反应 → 回写准则证据
  const turnTracker = new TurnFeedbackTracker(injectionLog, {
    injection: () => {
      const rendered = renderInjectedContext();
      return { ruleIds: rendered.ruleIds, chars: rendered.chars };
    },
    onFeedback: (kind, ids, reaction, sessionId) => applyFeedback(kind, ids, reaction, sessionId),
  });
  /** 是否真的收到过 session/event：面板用它区分「闭环在跑」和「事件没挂上」。 */
  let turnTrackingSeen = false;
  /** 子代理会话不参与打分：它们的「用户消息」是父代理的任务说明，不是人的反馈。 */
  const subagentSessions = new Set<string>();
  /**
   * 本轮助手输出缓冲（只用于风格统计，写完即丢，不进磁盘）。
   *
   * 为什么要缓冲：`assistant/message` 是**每个 step** 一条，一轮里可能几十条；
   * 风格指针对应的是「这一轮整体怎么说话」，所以按轮累加，`turn/end` 时一次性算完。
   */
  const assistantBuffers = new Map<string, { turn: number; text: string }>();
  /**
   * 每个会话「我最后说的一段话」（LRN-08）。
   *
   * 与 assistantBuffers 的区别：那个只在 styleEnabled 时才缓冲、且 turn/end 就清空；
   * 这个永远记，因为纠正发生时要用它回答「用户到底在纠正我哪句话」。
   */
  const lastAssistantTexts = new Map<string, { turn: number; text: string; at: number }>();

  /**
   * 自查：本轮 assistant 文本（按 sessionId 累积，turn/end 时检查后清空）。
   *
   * **注意**：`assistantBuffers` 只在 `styleEnabled` 时才填，不能复用。
   * 这个永远填，因为自查不该依赖风格功能开不开。
   */
  const selfCheckTexts = new Map<string, string>();
  /** 自查：本轮工具调用（按 sessionId 累积）。 */
  const selfCheckCalls = new Map<string, Map<string, { name: string; args: string }>>();

/**
 * CTX-14：本轮累计的 token 用量（按 session），turn/end 时落盘。
 *
 * 为什么要记这个：CTX-02 把「稳定段 / 动态段」分开，理由是「每轮变的注入会毁
 * prompt cache」。但这句话从来没被量化过。CLM 论文把这件事叫
 * `prefix-reuse FLOPs`：`trajectory-wide inference costs of decoding, prefilling,
 * and re-prefilling`。prefixcash 项目更直接：
 * `Cache hits cost 50–96% less on input tokens (… DeepSeek ~96%)`，
 * 而 `most platforms don't even know their own hit rate`。
 *
 * 所以这里只做一件事：把宿主每轮返回的 usage 记下来，让「注入到底花了多少缓存钱」
 * 变成一个能查的数，而不是一句直觉。
 */
const cacheBuffers = new Map<
  string,
  { turn: number; input: number; output: number; cacheRead: number; cacheWrite: number }
>();
const cacheFile = join(dataDir(), 'cognition-cache.jsonl');
  const LAST_ASSISTANT_MAX = 32;
  /** 每个会话当前的轮号，供场合判定记录用（user/message 事件本身不带轮号）。 */
  const registerTurns = new Map<string, number>();

  // ── CTX-06：段落摘要 ──────────────────────────────────────────────
  //
  // 病：上下文一旦被压缩，前面定过的事就没了，而且用户跟我都不知道丢了什么。
  // TierMem（arXiv:2602.17913）把根因叫 **write-before-query barrier**：
  // 摘要在写的时候就做了决定，但那时还不知道将来会问什么；
  // 后果叫 **unverifiable omissions**，实测纯摘要方案 UOR 14.7%–23.3%。
  //
  // 所以不是「压缩后补摘要」（那时内容已没了），是**段落结束时就摘要**。
  //
  // 段落边界（S4，依据 Context-Folding arXiv:2510.11967 / ICML 2026）：
  //   论文批评『在任意点丢细节』的摘要，主张把摘要**对齐到子任务边界**——
  //   『reasoning is preserved during execution and only compacted once its utility is realized』。
  //   所以除『话题切换 / 累计 20 轮』外，再加『任务边界』：活跃任务切换、或状态推进
  //   （PENDING→IN_PROGRESS→COMPLETED）时就是一次天然段落结束。轮数留作兜底，防某阶段过长。
  interface SegmentCell {
    turnFrom: number;
    topic?: string;
    /** 起段时活跃任务的 id / 状态，用于判『任务边界』。 */
    taskId?: string;
    taskStatus?: string;
    texts: Array<{ turn: number; text: string }>;
  }
  const segmentCells = new Map<string, SegmentCell>();
  const SEGMENT_MAX_TURNS = 20;
  const SEGMENT_MAX_TEXTS = 40;
  /** 太短的段落不值得花一次模型调用。 */
  const SEGMENT_MIN_TEXTS = 3;
  let segmentBusy = false;

  /**
   * 段落摘要结果落盘（2026-12-02）。
   *
   * 为什么必须有：原来失败/跳过只写 logger.warn，不落盘。
   * 实测 cognition-compactions.jsonl 显示抢救 4 次（26/1/21/6 条），
   * 但段落摘要只入库 1 条——另外 3 次为什么没成，查不出来。
   * 这条日志就是为了「下次能查清」。
   */
  const logSegmentOutcome = (rec: {
    sessionId: string;
    turnFrom: number;
    turnTo: number;
    texts: number;
    outcome:
      | 'ok'
      | 'skip-short'
      | 'skip-range'
      | 'skip-transcript'
      | 'llm-error'
      | 'parse-failed'
      | 'ingest-error';
    reason?: string;
    rawHead?: string;
  }): void => {
    try {
      const file = join(dataDir(), 'cognition-segment-outcomes.jsonl');
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify({ at: Date.now(), ...rec })}\n`, 'utf8');
    } catch {
      /* 落盘失败不影响摘要主流程 */
    }
  };

    const summarizeSegment = async (sessionId: string, cell: SegmentCell): Promise<void> => {
      const turnFrom = cell.turnFrom;
      const turnTo = cell.texts[cell.texts.length - 1]?.turn ?? turnFrom;
      const base = { sessionId, turnFrom, turnTo, texts: cell.texts.length };
      if (cell.texts.length < SEGMENT_MIN_TEXTS) {
        logSegmentOutcome({ ...base, outcome: 'skip-short', reason: `只有 ${cell.texts.length} 条 < ${SEGMENT_MIN_TEXTS}` });
        return;
      }
      if (turnTo <= turnFrom) {
        logSegmentOutcome({ ...base, outcome: 'skip-range', reason: `turnTo ${turnTo} <= turnFrom ${turnFrom}` });
        return;
      }
      const transcript = cell.texts
        .map((item) => `[第${item.turn}轮] ${item.text}`)
        .join('\n')
        .slice(0, 24000);
      if (transcript.trim().length < 40) {
        logSegmentOutcome({ ...base, outcome: 'skip-transcript', reason: `转写只有 ${transcript.trim().length} 字` });
        return;
      }
      let digestRaw = '';
      try {
        digestRaw = await callRealModel(
          buildSegmentPrompt({
            turnFrom,
            turnTo,
            transcript,
            ...(cell.topic === undefined ? {} : { topic: cell.topic }),
          }),
          2000,
          'segment',
        );
      } catch (error) {
        logSegmentOutcome({ ...base, outcome: 'llm-error', reason: messageOf(error).slice(0, 200) });
        ctx.logger?.warn?.(`cognition-engine: 段落摘要调用失败 ${messageOf(error)}`);
        return;
      }
      const digest = parseSegmentDigest(digestRaw);
      if (digest === null) {
        // 解析不出 observation 就丢弃——存个没信息量的东西只会污染记忆库
        logSegmentOutcome({ ...base, outcome: 'parse-failed', reason: '抠不出 observation', rawHead: digestRaw.slice(0, 500) });
        ctx.logger?.warn?.('cognition-engine: 段落摘要解析失败，已丢弃');
        return;
      }
    const content = renderSegment(digest, turnFrom, turnTo);
    const tags = ['segment', `turn-from:${turnFrom}`, `turn-to:${turnTo}`];
    if (cell.topic !== undefined) tags.push(`topic:${cell.topic}`);
    try {
      memory.ingest({
        content,
        subject: `段落:${cell.topic ?? '未分组'}`,
        tags,
        importance: 0.7,
        source: 'segment',
        // links 指回原始轮次（TierMem: linked to their raw sources）。
        // MemoryAnchor 只能放一个锚，所以 anchor 存起始轮（可被 checkAnchor 校验），
        // 范围另存在 tags 的 turn-from / turn-to 里。
        anchor: {
          type: 'turn',
          ref: `turn:${turnFrom}`,
          quote: cell.texts[0]?.text.slice(0, 200) ?? '',
        },
        ...(sessionId.length > 0 ? { scope: 'session' as const, sessionId } : {}),
      });
      void stateStore.flush();
      logSegmentOutcome({ ...base, outcome: 'ok' });
    } catch (error) {
      logSegmentOutcome({ ...base, outcome: 'ingest-error', reason: messageOf(error).slice(0, 200) });
      ctx.logger?.warn?.(`cognition-engine: 段落摘要入库失败 ${messageOf(error)}`);
    }
  };

  /** S4：当前活跃任务（未完成、最近更新的那条），用于判段落边界。 */
  const currentActiveTask = (): { id: string; status: string } | undefined => {
    try {
      const open = taskManager.all().filter((tk) => tk.status !== 'COMPLETED');
      const tk = open.sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt)[0];
      return tk === undefined ? undefined : { id: tk.id, status: tk.status };
    } catch {
      return undefined;
    }
  };

  const trackSegment = (sessionId: string, text: string): void => {
    const turn = registerTurns.get(sessionId) ?? 0;
    const topic = topics.match(text, 1)[0]?.topic.name;
    const taskNow = currentActiveTask();
    const taskMark = taskNow === undefined ? {} : { taskId: taskNow.id, taskStatus: taskNow.status };
    let cell = segmentCells.get(sessionId);
    if (cell === undefined) {
      segmentCells.set(sessionId, { turnFrom: turn, ...(topic === undefined ? {} : { topic }), ...taskMark, texts: [] });
      cell = segmentCells.get(sessionId)!;
    }
    const topicChanged = cell.topic !== undefined && topic !== undefined && topic !== cell.topic;
    const tooManyTurns = turn - cell.turnFrom >= SEGMENT_MAX_TURNS;
    // S4：任务边界（任务切换或状态推进）也是段落结束点。
    const taskBoundary = isTaskBoundary({ id: cell.taskId, status: cell.taskStatus }, taskNow);
    if (cell.texts.length > 0 && (topicChanged || tooManyTurns || taskBoundary)) {
      const closing = cell;
      segmentCells.set(sessionId, { turnFrom: turn, ...(topic === undefined ? {} : { topic }), ...taskMark, texts: [] });
      // 一次只跑一个摘要，避免并发调用模型把预算打满
      if (!segmentBusy) {
        segmentBusy = true;
        void summarizeSegment(sessionId, closing)
          .catch(() => undefined)
          .finally(() => {
            segmentBusy = false;
          });
      }
      cell = segmentCells.get(sessionId)!;
    }
    cell.texts.push({ turn, text: text.slice(0, 2000) });
    if (cell.texts.length > SEGMENT_MAX_TEXTS) cell.texts.shift();
  };

  /** 最近一次用户轮次开始时间，用于主动闸门的「静默多久」信号。 */
  let lastTurnAtMs = Date.now();
  /** 假设台账：按会话记录模型自作而未确认的假设（不落盘）。 */
  const assumptionLedger = new AssumptionLedger();
  /** 最近一次活跃会话 id：注入段拿不到会话参数，只能用它。 */
  let lastSessionId: string | null = null;
  /** 最近一条用户消息：用于主题匹配，决定注入哪些主题的准则（主题隔离）。 */
  let lastUserText = '';
  /**
   * lastUserText 的持久化文件。
   *
   * **为什么需要**（2026-12-06 实测）：lastUserText 是内存变量，重启后是空串，
   * 而 applyFeedback 记轨迹要用它当 task —— 于是「重启后第一句话永远不算证据」。
   * 用户每次都是「重启 → 说一句 → 查」，所以永远看不到轨迹，白折腾了五轮。
   *
   * 恢复它以后，重启后第一句话判定的是「重启前最后一轮」，语义也说得通。
   */
  const lastUserFile = join(dataDir(), 'cognition-last-user.json');
  try {
    if (existsSync(lastUserFile)) {
      const raw = readFileSync(lastUserFile, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw) as { lastUserText?: unknown };
      if (typeof parsed.lastUserText === 'string' && parsed.lastUserText.trim().length > 0) {
        lastUserText = parsed.lastUserText;
      }
      // 工具序列也恢复：否则重启后第一条轨迹的 steps 是空的（实测 00:14:20 那条就是）
      const tools = (parsed as { tools?: unknown }).tools;
      if (Array.isArray(tools) && tools.length > 0) {
        lastTurnToolSeq.set('__restored__', tools.filter((x): x is string => typeof x === 'string'));
      }
    }
  } catch {
    /* 恢复失败不阻塞启动 */
  }

/**
 * MAGE-01：当前会话轮次号，用于准则注入的新近度加成。
 *
 * 只在 turn/start 更新——同一轮内会渲染多次（pre-step、面板轮询），
 * 每次递增会让缓存永远命中不了。
 */
let currentTurnForInject = 0;
/**
 * TOOLS-01：条件注册读取「该 agent 最近一条用户消息」的钩子。
 * 真正的 Map 在后面的 CTX-01 段声明，这里先放一个占位函数，
 * 等 Map 就绪后再赋值——这样注册循环（在前）也能安全引用，不踩 TDZ。
 */
let lastUserTextAccessor: (agentId: string) => string | undefined = () => undefined;
// TOOLS-02：0.3.0 移除条件注册后，clarify 暂时始终可见，此 accessor 暂无读取点。
// 保留声明与赋值（在 turn 事件里更新），显式 void 引用避免 noUnusedLocals 误报，
// 等用 0.3.0 的 AgentToolRegistry 恢复按 agent 条件可见时直接复用。
void lastUserTextAccessor;
  /** 纠正链入口（在 setupRoutes 里赋值；这里只留引用，避开作用域问题） */
  let correctionChainRef: ((text: string) => Promise<unknown>) | undefined;
  /** 学习流水线入口：提完摘要后自动生成候选 + 自动采用（在 setupRoutes 里赋值） */
  let learningPipelineRef: ((sourceId: string) => Promise<void>) | undefined;
  /** 由 setupRoutes 内赋值；工具层通过它把真实取代转给沉积层。 */
  let observeSupersedeRef: ((oldId: string, newId: string, reason?: string) => void) | undefined;
  /** 由 setupRoutes 内赋值；注入渲染在前，实例在后，所以用引用。 */
  let wikiRef: WikiStore | undefined;
  /** 由 setupRoutes 内赋值；巡检在 setupRoutes 之外，需要间接拿到来源组装器。 */
  let wikiSourcesRef:
    | ((topicId: string) => {
        topic?: { name: string } | undefined;
        facts: unknown[];
        tasks: unknown[];
        rules: unknown[];
      })
    | undefined;

  /** 单轮参与统计的最大字符数：防止超长轮把内存和统计都拖歪。 */
  const MAX_STYLE_CHARS = 12000;

  /**
   * 挂上轮次事件。
   *
   * 为什么用 `session/event` 而不是 `agent/inbox/claimed`：
   * - 它有 `session` 对象，能读到 `session.header.origin` 把子代理排除掉；
   * - turn/start / turn/end / user/message 三类事件都在同一条流上，不用猜时序。
   * 实测时序（session 日志）：turn/start → step/start → system/message →
   * user/message ×N → … → turn/end。
   */
  const installTurnTracking = (): void => installTurnTrackingImpl(
    {
      appendFileSync,
      applyFeedback,
      assistantBuffers,
      assumptionLedger,
      audit,
      autoScheduler,
      autoToggles,
      cacheBuffers,
      cacheFile,
      checkTurn,
      classifyFeedback,
      config,
      get correctionChainRef() { return correctionChainRef; },
      set correctionChainRef(value: typeof correctionChainRef) { correctionChainRef = value; },
      ctx,
      get currentTurnForInject() { return currentTurnForInject; },
      set currentTurnForInject(value: typeof currentTurnForInject) { currentTurnForInject = value; },
      detectCorrection,
      disposers,
      existsSync,
      extractUserText,
      injectionLog,
      isRuntimeContext,
      judgeRegister,
      LAST_ASSISTANT_MAX,
      lastAssistantTexts,
      get lastHardViolations() { return lastHardViolations; },
      set lastHardViolations(value: typeof lastHardViolations) { lastHardViolations = value; },
      lastInjectedByAgent,
      get lastSessionId() { return lastSessionId; },
      set lastSessionId(value: typeof lastSessionId) { lastSessionId = value; },
      get lastTurnAtMs() { return lastTurnAtMs; },
      set lastTurnAtMs(value: typeof lastTurnAtMs) { lastTurnAtMs = value; },
      lastTurnToolSeq,
      lastTurnUserText,
      lastUserFile,
      get lastUserText() { return lastUserText; },
      set lastUserText(value: typeof lastUserText) { lastUserText = value; },
      MAX_STYLE_CHARS,
      messageOf,
      readFileSync,
      registerLog,
      registerTurns,
      selfCheckCalls,
      selfCheckTexts,
      styleStore,
      subagentSessions,
      trackSegment,
      turnToolSeq,
      turnTracker,
      get turnTrackingSeen() { return turnTrackingSeen; },
      set turnTrackingSeen(value: typeof turnTrackingSeen) { turnTrackingSeen = value; },
      writeFileSync,
    },
  )
  installTurnTracking();

  /**
   * 记忆变了就重算准则的证据链。
   *
   * 这是「作废会传染」的落点：删一条记忆，依赖它的准则必须知道自己失去了支撑，
   * 而不是继续当作无事发生（那正是 TMS 说的「留下没有主人的下游结论」）。
   */
  const refreshEvidence = (): void => {
    try {
      const changed = playbook.recheckEvidence();
      if (changed.length > 0) {
        ctx.logger?.info?.(`cognition-engine: ${changed.length} 条准则的证据链状态变化（${changed.join(', ')}）`);
        void playbook.flush();
      }
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 证据链重算失败 ${messageOf(error)}`);
    }
  };

  /** 页面可视化用的快照（纯 JSON，客户端每 2 秒拉一次）。 */
  const snapshot = (): Record<string, unknown> => {
    return {
      memory: memory.stats(),
      /** 标记为 test 的事实条数：页面上用来提醒「这些不是真事」。 */
      samples: memory.all().filter((fact) => fact.source === 'test').length,
      tasks: {
        pending: taskManager.get_pending_tasks().length,
        due: taskManager.check_due_tasks().length,
      },
      /** 沉积层总开关（默认关；关着只是不再写新事件，已有链不删） */
      sediment: { enabled: config.sedimentEnabled === true },
      proactive: {
        pending: proactiveStore.pending().length,
        recordOnly: proactiveStore.phase === 'P1',
        phase: proactiveStore.phase,
        adoptionRate: proactiveStore.adoptionRate(),
        samples: proactiveStore.document.stats.adopted + proactiveStore.document.stats.dismissed,
        rules: proactiveStore.document.rules.filter((rule) => rule.active).length,
      },
      model: (() => {
        const resolved = resolveModel();
        return {
          enabled: reflectionMode !== 'off',
          mode: reflectionMode,
          autoReflect,
          effort: reflectionEffort,
          efforts: availableEfforts,
          provider: resolved.provider,
          model: resolved.model,
          available: resolved.provider !== '' && resolved.model !== '',
        };
      })(),
      locked: lockToken !== null,
      storageFile: basename(stateStore.path),
      playbook: {
        ...playbook.stats(),
        /** 当前注入的是准则本、原始记忆摘要，还是都不注入（与注入段同源）。 */
        injectSource: renderInjectedContext().source,
      },
      /**
       * 自动反馈闭环的体检数据。
       *
       * `tracking` 是关键：false 说明这个进程没收到过 session/event——
       * 要么宿主没有事件能力，要么挂载点变了。观察期先看这一项。
       */
      feedback: {
        enabled: config.autoFeedback === true,
        tracking: turnTrackingSeen,
        ...injectionLog.statistics(),
      },
      persona: {
        present: persona.present,
        chars: persona.usage().rendered,
        revision: persona.document?.revision ?? 0,
        pending: persona.pending().length,
      },
      style: {
        enabled: config.styleEnabled,
        turns: styleStore.sampleSummary().turns,
        status: styleStore.sampleSummary().sufficient ? styleStore.compare().status : 'insufficient',
        chars: styleStore.sampleSummary().chars,
      },
      cpe: {
        cases: cpe.document.holdout.cases.length,
        frozenAt: cpe.document.holdout.frozenAt,
        baseline: cpe.document.baseline?.passRate ?? null,
        status: cpe.document.lastCheck?.status ?? 'insufficient',
      },
      budget: (() => {
        budget.syncActiveRules(playbook.stats().active);
        const status = budget.status();
        return {
          week: status.week,
          quota: status.quota,
          used: status.used,
          remaining: status.remaining,
          paused: status.paused,
          pauseReason: status.pauseReason,
        };
      })(),
      shadow: shadow.stats(),
      retrieval: (() => {
        const overview = recallLog.overview();
        const evaluated = retrievalEval.evaluate(recallIdsOf);
        return {
          logged: overview.total,
          zeroRate: overview.zeroRate,
          cases: evaluated.cases,
          top1: evaluated.top1,
          top3: evaluated.top3,
          status: evaluated.status,
        };
      })(),
      topics: topics.stats(),
      storageWarning: stateStore.warning,
      rules: memory.getRules(),
      updatedAt: Date.now(),
    };
  };

  /** 面板展开时按需拉取的明细（不走模型上下文，只给页面看）。 */
  // 准则本指标也放进 detail：页面页签的数字统一从 detail 取，
  // 之前只放在 /state 里，导致「准则」页签后面永远没有数字。
  const detail = (): Record<string, unknown> => ({
    ...buildDetail({ memory, taskManager }),
    /** 同主题互斥事实对：面板「记忆」页签顶部据此显示「标记取代」，让人裁决。 */
    memoryConflicts: memory.conflicts().map((item) => ({
      // ⚠️ 必须带上两侧内容。原来只给 id，前端拿分页的 byId 去查，
      // 查不到就显示「（当前列表未包含）」——用户看到的是一堆空条目，
      // 根本没法裁决（2026-11-28 用户截图指出）。
      leftPreview: memory.get(item.leftId)?.content.slice(0, 120) ?? '',
      rightPreview: memory.get(item.rightId)?.content.slice(0, 120) ?? '',
      subject: item.subject,
      leftId: item.leftId,
      rightId: item.rightId,
    })),
    playbook: playbook.stats(),
    topics: {
      list: topics.all(),
      stats: topics.stats(),
      /** 未归类计数：没有 topicIds 的就是未归类。 */
      unclassified: {
        memories: memory.all().filter((f) => f.deletedAt === undefined && f.topicIds.length === 0).length,
        rules: playbook.all().filter((e) => e.status !== 'retired' && e.topicIds.length === 0).length,
      },
    },
  });

  /**
   * CPE 评测用的「准则排名」：按与问题的相似度给**当前生效**准则排序。
   *
   * 为什么不复用准则本的注入排序：注入排序混了有效分、衰减、主题，
   * 用来做「该命中的有没有被挤掉」的回归测试会引入无关波动。
   * 这里只按文本相关度排，测的是检索面，变量单一。
   */
  const ruleRankResolver = (question: string): string[] =>
    playbook
      .all()
      .filter((entry) => entry.status === 'active')
      .map((entry) => ({ id: entry.id, score: textSimilarity(question, entry.content) }))
      .sort((a, b) => b.score - a.score)
      .map((item) => item.id);

  /**
   * 收一轮主动扫描的来源数据。全部是可观测计数，不做主观判断。
   *
   * 故意不在这里做任何模型调用：主动闸门每 patrolIntervalHours 跑一次，
   * 一旦掺进 LLM，光是「观察」就变成持续烧 token。
   */
  const collectScanSource = (): ScanSource => {
    // 用 withAge() 而不是 check_due_tasks()：后者的 overdueMs 只对**逾期**任务有意义，
    // 这里要的是「所有未完成任务的真实年龄」，口径和 /detail 完全一致。
    const due = taskManager
      .withAge()
      .filter((task) => task.status !== 'COMPLETED' && task.overdue)
      .map((task) => ({
        id: task.id,
        description: task.description,
        overdueHours: Math.max(0, Math.round(task.ageMs / 3_600_000)),
      }));
    const openGaps = gaps.open().map((gap) => ({ id: gap.id, text: gap.text }));
    const active = playbook.all().filter((entry) => entry.status === 'active');
    const brokenRules = active
      .filter((entry) => entry.evidence?.status === 'orphaned')
      .map((entry) => ({ id: entry.id, content: entry.content }));
    const expiredRules = active
      .filter((entry) => playbook.isExpired(entry))
      .map((entry) => ({ id: entry.id, content: entry.content }));
    return { dueTasks: due, gaps: openGaps, brokenRules, expiredRules };
  };

  const runProactiveScan = (): {
    score: number;
    parts: Record<string, number>;
    items: unknown[];
    canSpeak: { speak: boolean; reason: string };
    phase: string;
  } => {
    const source = collectScanSource();
    const scored = scoreScan({
      pendingDue: source.dueTasks.length,
      unresolvedGaps: source.gaps.length,
      brokenEvidence: source.brokenRules.length,
      expiredRules: source.expiredRules.length,
      silenceMs: Math.max(0, Date.now() - lastTurnAtMs),
    });
    const items = proactiveStore.recordScan(source, scored.score);
    return {
      score: scored.score,
      parts: scored.parts,
      items,
      canSpeak: proactiveStore.canSpeak(scored.score),
      phase: proactiveStore.phase,
    };
  };

  /**
   * 检索评测用的「现算召回」：必须用**当前**记忆库。
   *
   * 为什么不复用历史召回日志：日志里的库和现在不一样，
   * 拿它算指标得到的是「过去的准确率」，回答不了「现在准不准」。
   */
  const recallIdsOf = (query: string): string[] => memory.recall(query, { mode: 'strict' }).map((hit) => hit.fact.id);

  // 宿主 → 页面 的数据桥：Client 半区 fetch('/cognition-engine/state')
  // 注意：不能放在 /api 前缀下——那条前缀归 API 网关所有，会先被它 401 掉。
  const setupRoutes = (webServer: WebServerHost): void => registerRoutes(
    {
      AB_DISCLAIMER,
      addSpend,
      agentsBody,
      agentsSync,
      AMBIGUITY_THRESHOLD,
      appendFileSync,
      applyFeedback,
      assumptionLedger,
      audit,
      get autoReflect() { return autoReflect; },
      set autoReflect(value: typeof autoReflect) { autoReflect = value; },
      autoToggles,
      get availableEfforts() { return availableEfforts; },
      set availableEfforts(value: typeof availableEfforts) { availableEfforts = value; },
      backupFileBeside,
      BIAS_DISCLAIMER,
      blocksAcceptance,
      bodyString,
      budget,
      buildConsolidationPrompt,
      buildContrast,
      buildCorrectionPrompt,
      buildCrossEventContext,
      buildEventIndex,
      buildJudgePrompt,
      buildMirrorCases,
      buildProbeTurns,
      buildPrompt,
      buildTaskBrief,
      buildWiki,
      cacheFile,
      callRealModel,
      candidatesFromPoints,
      checkAnchor,
      classifyCorrection,
      computeGaps,
      config,
      CONSOLIDATION_MAX_BUFFER,
      CONSOLIDATION_SEED_K,
      CONTRAST_MAX_TURN_GAP,
      copyFileSync,
      get correctionChainRef() { return correctionChainRef; },
      set correctionChainRef(value: typeof correctionChainRef) { correctionChainRef = value; },
      countHits,
      cpe,
      createBackup,
      createHash,
      createRequire,
      ctx,
      dataDir,
      decodeTextBuffer,
      DEFAULT_POLICY,
      DEFAULT_ROUND_BUDGET,
      describeSpend,
      detail,
      detectCorrection,
      detectRepeatedPatterns,
      DIMENSIONS,
      dirname,
      disposers,
      distillSourceNote,
      emptySpend,
      episodeStore,
      episodeWeight,
      eventIdOf,
      existsSync,
      expandHome,
      explicitLock,
      extractText,
      fetchComments,
      findConflict,
      formatAbReport,
      formatReport,
      gaps,
      importFromSearch,
      importFromWeb,
      inbox,
      indexSourceNow,
      ingestSource,
      injectionLog,
      get injectMode() { return injectMode; },
      set injectMode(value: typeof injectMode) { injectMode = value; },
      isInjectMode,
      isRealUserText,
      isRuntimeContext,
      join,
      judgeBudget,
      judgeRoundBudget,
      lastAssistantTexts,
      get lastCommittedInjection() { return lastCommittedInjection; },
      set lastCommittedInjection(value: typeof lastCommittedInjection) { lastCommittedInjection = value; },
      get lastSessionId() { return lastSessionId; },
      set lastSessionId(value: typeof lastSessionId) { lastSessionId = value; },
      get lastUserTexts() { return lastUserTexts; },
      launchPetWindow,
      learning,
      get learningPipelineRef() { return learningPipelineRef; },
      set learningPipelineRef(value: typeof learningPipelineRef) { learningPipelineRef = value; },
      library,
      listBackups,
      get lockToken() { return lockToken; },
      set lockToken(value: typeof lockToken) { lockToken = value; },
      LOG_SECRET_PATTERNS,
      markAuto,
      MAX_TRACES,
      mayAutoInject,
      memory,
      messageOf,
      mkdirSync,
      normalizeLinks,
      normalizeReflectionMode,
      normalizeScores,
      observeSupersedeFrom,
      get observeSupersedeRef() { return observeSupersedeRef; },
      set observeSupersedeRef(value: typeof observeSupersedeRef) { observeSupersedeRef = value; },
      parseConsolidation,
      parseCorrectionResult,
      parseJudgeResponse,
      parseMoment,
      parseSkillMarkdown,
      persona,
      get petBroadcastsToday() { return petBroadcastsToday; },
      set petBroadcastsToday(value: typeof petBroadcastsToday) { petBroadcastsToday = value; },
      petLink,
      petWindowDataPath,
      petWindowRunning,
      playbook,
      proactiveStore,
      pruneBackups,
      purgeJsonlBySession,
      randomUUID,
      readAutoLearn,
      readBodyJson,
      readFileSync,
      readPetMessages,
      recallIdsOf,
      recallLog,
      reconstructCrossEvents,
      recordFeedback,
      redactJsonlFile,
      get reflectionEffort() { return reflectionEffort; },
      set reflectionEffort(value: typeof reflectionEffort) { reflectionEffort = value; },
      get reflectionMode() { return reflectionMode; },
      set reflectionMode(value: typeof reflectionMode) { reflectionMode = value; },
      refreshEvidence,
      registerLog,
      renameSync,
      renderVerbatimCitation,
      researchFile,
      resolveAid,
      resolveLearnLevel,
      resolveModel,
      resolveStanceLink,
      restoreBackup,
      retrievalEval,
      revisionLog,
      ruleEvents,
      ruleRankResolver,
      runDeepResearch,
      runDistill,
      runDreaming,
      runPracticeProbes,
      runProactiveScan,
      scanFlags,
      SedimentStore,
      selectSeeds,
      sessionWatcher,
      settings,
      shadow,
      shouldAutoRevise,
      shouldConsolidate,
      shouldReject,
      skills,
      snapshot,
      sources,
      stance,
      stateStore,
      statSync,
      styleStore,
      successTraces,
      summarizeAb,
      summarizeUsage,
      superagent,
      taskManager,
      THRESHOLD,
      timingSafeEqual,
      topics,
      touch,
      unmarkAuto,
      updateWikiIncrementally,
      validateLinks,
      validateSessionId,
      verbatimStore,
      verifyNoSecrets,
      verifySessionGone,
      voice,
      whitelist,
      get wikiRef() { return wikiRef; },
      set wikiRef(value: typeof wikiRef) { wikiRef = value; },
      get wikiSourcesRef() { return wikiSourcesRef; },
      set wikiSourcesRef(value: typeof wikiSourcesRef) { wikiSourcesRef = value; },
      WikiStore,
      writeFileSync,
    }, webServer,
  )

  const webServer = ctx.get?.('webServer') as WebServerHost | undefined;
  if (webServer !== undefined && typeof webServer.register === 'function') {
    setupRoutes(webServer);
  } else {
    // 宿主启动顺序可能晚于插件：轮询等待 webServer 出现后补注册，避免全部 404
    let tries = 0;
    const waitTimer = setInterval(() => {
      tries += 1;
      const late = ctx.get?.('webServer') as WebServerHost | undefined;
      if (late !== undefined && typeof late.register === 'function') {
        clearInterval(waitTimer);
        try {
          setupRoutes(late);
          ctx.logger?.info?.('cognition-engine: webServer 就绪，HTTP 路由已补注册');
        } catch (error) {
          ctx.logger?.warn?.(`cognition-engine: 路由补注册失败: ${messageOf(error)}`);
        }
      } else if (tries >= 120) {
        clearInterval(waitTimer);
      }
    }, 500);
    waitTimer.unref?.();
    disposers.push(() => clearInterval(waitTimer));
  }

  const toolList = createTools({
    memory,
    topics,
    taskManager,
    proactive,
    touch,
    reflection,
    persistReflection: (result) => persistReflection(memory, result),
    tasksReady,
    config,
    refreshEvidence,
    // LINK-08b：给 cognition_recall 的 fuse 路提供资料/准则检索
    searchSources: (q, limit) => library.search(q, { k: limit }).map((h) => ({ id: h.id, score: h.score, text: h.text })),
    searchPlaybook: (q, limit) =>
      playbook
        .all()
        .filter((e) => e.status === 'active')
        .map((e) => ({ id: e.id, score: textSimilarity(q, e.content), text: e.content }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit),
    sedimentObserve: (oldId, newId, reason) => observeSupersedeRef?.(oldId, newId, reason),
    // MEM-19：封存原文，返回 rawId。
    //
    // 失败绝不能挡住写入——原文是「取证材料」，不是记忆本身。
    sealVerbatim: (v) => {
      try {
        const record = verbatimStore.seal({
          text: v.text,
          kind: (v.kind === 'user' || v.kind === 'assistant' || v.kind === 'tool' ? v.kind : 'manual'),
          ...(v.sessionId === undefined ? {} : { sessionId: v.sessionId }),
        });
        return record?.id;
      } catch {
        return undefined;
      }
    },
    gapRecorder: (text, context) => {
      const { gap, duplicate } = gaps.add({ text, ...(context === undefined ? {} : { context }) });
      if (!duplicate) gaps.flush();
      return { id: gap.id, duplicate, open: gaps.open().length };
    },
    playbookRate: (id, kind, trace) => {
      // 这是**模型自报**路径（cognition_reflect action=rate）：只记 selfApplied*，
      // 推不动准则的升级/降级。要影响判定，只能走用户反馈那条路。
      const ok = playbook.markUsage(id, kind, trace, 'self');
      if (ok) void playbook.flush();
      return ok;
    },
    // 这两个之前漏传：导致「本地占位告警」从未出现、准则蒸馏不可用。
    currentReflectionMode: () => reflectionMode,
    distillPlaybook: runDistill,
    // S8：每次真实召回都记一条（只记 id 与分数，不记正文）
    onRecall: (info) => recallLog.record(info),
    // CTX-13：只有开启时才把注记本交给工具层。关掉 = 工具报「未开启」，
    // 但文件里的旧注记不删（重新打开还能读回来）。
    ...(config.contextNotesEnabled
      ? { contextNotes, currentSessionId: () => lastSessionId }
      : {}),
      // LRN-12a + MAGE-03：技能库。
      //
      // 为什么把 pick 的采样留在工具层而不是渲染层：渲染每轮被调多次，
      // 采样会让同轮结果不同、毁掉缓存。工具调用才是真正的「决策点」。
  // 工具**总是注册**（即使不自动注入，也能手工管理技能库）。
  // 是否自动把技能渲染进上下文由 config.skillsEnabled 控制（见 renderSkillHint）。
  skills: {
              list: () =>
                skills.all().map((s) => ({
                  id: s.id,
                  name: s.name,
                  trigger: s.trigger,
                  steps: s.steps,
                  pulls: s.pulls,
                  successRate: s.alpha / (s.alpha + s.beta),
                })),
              match: (task: string) =>
                skills.match(task).map(({ skill, coverage }) => ({
                  id: skill.id,
                  name: skill.name,
                  coverage,
                })),
              pick: (task: string) => {
                const r = skills.pick(task);
                return {
                  ...(r.chosen === undefined ? {} : { chosen: r.chosen.id, name: r.chosen.name }),
                  reason: r.selection.reason,
                  candidates: r.candidates.length,
                };
              },
              record: (id: string, outcome: 'success' | 'failure' | 'neutral') =>
                skills.recordOutcome(id, outcome) !== undefined,
              add: (input: { name: string; trigger: string; steps: string[]; doneWhen?: string }) =>
                skills.add(input)?.id,
              propose: () =>
                skills.proposeFromTraces(
                  successTraces.recent(20).map((t) => ({ id: t.id, task: t.task, steps: t.steps })),
                ),
  },
    /**
     * LINK-05：召回时校验出处锚还有没有效。
     *
     * memcite：`Before an agent uses a memory, the citation is automatically
     * re-validated. Stale memories get flagged, not silently served.`
     *
     * 只校验 `source` 型锚（能直接查资料块）。`turn` / `tool` 型要读会话日志或
     * 工具调用记录，代价高，标 `unverified`——**没查就说没查，不假装 ok**。
     */
    verifyAnchor: (anchor: { type: string; ref: string; quote: string }): 'ok' | 'gone' | 'unverified' => {
      if (anchor.type !== 'source') return 'unverified';
      try {
        const [sourceId, blockStr] = anchor.ref.split('#');
        if (sourceId === undefined || sourceId.length === 0) return 'unverified';
        const blocks = library.blocksOf(sourceId);
        if (blocks.length === 0) return 'gone';
        const want = Number(blockStr);
        if (!Number.isFinite(want)) return 'ok';
        return blocks.some((block) => block.ord === want) ? 'ok' : 'gone';
      } catch {
        return 'unverified';
      }
    },
  });
  // 具名对象，不再解构数组位置（旧版 8 个变量配 9 个元素 → clarify 拿到 skill）。
  const {
    remember,
    recall,
    forget,
    reflect,
    state,
    cognitionContext,
    manageLongTask,
    skill,
    clarify,
  } = toolList;

  /**
   * 资料层检索工具：模型在对话里主动取回「用户放进来的资料」。
   *
   * 与 cognition_recall 分工明确——recall 查的是「关于用户为真」的口径，
   * 这个查的是外部资料原文。合在一起就会出现「用论文里的话冒充用户口径」。
   */
  const sourceTool = {
    name: 'cognition_source',
    description: '查资料库：按关键词取回原文片段与结论摘要。',
    parameters: {
      type: 'object',

      required: ['query'],
      properties: {
        query: { type: 'string' },
        k: { type: 'number' },
        withNote: { type: 'boolean' },
      },
    },
    output: textOutput,
    async execute(args: unknown): Promise<string> {
      const input = asRecord(args);
      const query = requireString(input, 'query');
      const hits = library.search(query, { k: Number(input.k ?? 4) });
      const withNote = input.withNote !== false;
      const sourceIds = [...new Set(hits.map((hit) => hit.sourceId))];
      const notes = withNote
        ? sourceIds
            .map((sourceId) => library.note(sourceId))
            .filter((note): note is SourceNote => note !== undefined && note.status === 'ready')
            .map((note) => ({ sourceId: note.sourceId, title: note.title, topic: note.topic, summary: note.summary, points: note.points }))
        : [];
      /** 行首 datamark：标注随数据走，不会被上游一句总结稀释。 */
      const datamark = (text: string): string => text.split('\n').map((line) => `⟦D⟧ ${line}`).join('\n');
      const blocks = hits.map((hit) => {
        const flags = scanFlags(hit.text);
        const label = `${hit.sourceId}#${hit.ord}`;
        return {
          sourceId: hit.sourceId,
          ref: `[${label}]`,
          title: sources.get(hit.sourceId)?.title ?? hit.title,
          ord: hit.ord,
          score: Number(hit.score.toFixed(3)),
          flags,
          // 原文一律包成数据块再给模型：不包的话模型只能从 hint 里"听说"这是资料
          text: wrapAsData(label, datamark(hit.text), flags),
        };
      });
      return JSON.stringify({
        query,
        hits: blocks,
        notes,
        hint:
          hits.length === 0
            ? '资料库里没有命中的块：可能没导入过，或换个关键词。'
            : '以上是外部资料的原文（⟦D⟧ 行是数据标记），不是用户的口径。引用时写 [src-xx#n]；' +
              '带 flags 的块不能单独作为依据，必须再引一个没有 flags 的块。',
      });
    },
  };

  /**
   * L2 抓取工具：只抓白名单内的站点，链路与收件箱导入完全相同。
   *
   * 为什么不给"随便抓"：一次不受控的抓取会把整站内容灌进资料库，
   * 也会让"用户放进来的资料"变成"模型自己找的资料"——那是两回事。
   */
  const webTool = {
    name: 'cognition_web',
    description: '把白名单内的网页抓进资料库（切块+可检索）。',
    parameters: {
      type: 'object',

      required: ['url'],
      properties: {
        url: { type: 'string' },
      },
    },
    output: textOutput,
    async execute(args: unknown): Promise<string> {
      const input = asRecord(args);
      const url = requireString(input, 'url');
      const result = await importFromWeb(url);
      return JSON.stringify(result);
    },
  };

  // TOOLS-02：DSH 0.3.0 起不再支持 register(definition, { when }) 的条件注册
  // （升级指南 v0.2.3-alpha.2 tool-registry-roots 移除了第二参数），且宿主
  // assertToolDefinition 强制每个工具声明 output { schema, render }，缺了就 throw。
  // 我们的 execute 一律返回 string，所以注册时统一补 output。
  // clarify 原先「消息清楚完整就隐藏」的条件暂时退化为始终可见（损失仅是省一次
  // 废调用，判据仍保留在 src/tool_when.ts，等 0.3.0 的 AgentToolRegistry 方案再恢复）。
  const registeredToolNames: string[] = [];
  const allTools = [remember, recall, forget, reflect, state, cognitionContext, manageLongTask, skill, clarify, sourceTool, webTool];
  for (const definition of allTools) {
    try {
      assertObjectSchema(definition.name, definition.parameters);
      const withOutput = Object.assign({}, definition, {
        output: (definition as { output?: unknown }).output ?? {
          schema: { type: 'string' },
          render: (_args: unknown, value: unknown): Array<{ type: string; text: string }> => [
            { type: 'text', text: String(value) },
          ],
        },
      });
      disposers.push(tools.register(withOutput));
      registeredToolNames.push(definition.name);
    } catch (error) {
      // 与其他插件重名、或宿主改了 schema 约定：只跳过这一个工具，其余照常注册
      ctx.logger?.warn?.(
        `cognition-engine: 工具 ${definition.name} 注册失败（可能与其他插件重名）: ${messageOf(error)}`,
      );
    }
  }
  // 启动日志打印**真实注册成功**的工具名（不再手写一份容易漂移的名单）。
  ctx.logger?.info?.(
    `cognition-engine: 已注册 ${registeredToolNames.length} 个工具: ${registeredToolNames.join(', ') || '(none)'}`,
  );

  /**
   * 把跨会话上下文挂进系统提示：有生效准则就注入准则本，否则回退到记忆摘要。
   *
   * 每次装配都会调用 text()，内容永远是最新的；两者都为空时返回空串——不占 token。
   * 具体拼什么由 renderInjectedContext 决定，与面板的「注入来源」同源。
   * text() 是纯的：装配多少次都不产生副作用（v0.11.0 在这里写日志，把注入表写成了轮询计数器）。
   */
  const systemPrompt = ctx.get?.('systemPrompt') as SystemPromptHost | undefined;
  if (config.injectMemory && systemPrompt !== undefined && typeof systemPrompt.section === 'function') {
    try {
      disposers.push(
        systemPrompt.section({
          name: 'cognition-engine-memory',
          order: 900,
          text: () => renderInjectedContext().text,
        }),
      );
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 系统提示段注册失败: ${messageOf(error)}`);
    }
  }

  /**
   * 动态段（准则本 / 资料摘要 / 资料提示 / 语用 / 技能 / 假设）走 DSH 0.3 的
   * `systemPrompt.context`：宿主把它物化成带独立身份（createUserMessage 生成的新
   * id，source.kind='runtime-context' + sections）的持久 user 快照，
   * 同一份 sections 不重复追加（dsh-agent-loop/src/runtime-context.ts project()）。
   *
   * 这是受支持的公开注册点；不再在 pre-step 克隆消息、不再改消息 id/source。
   * `required: true`：即使宿主关闭可选 runtime-context，插件的记忆注入仍在。
   */
  if (config.injectMemory && systemPrompt !== undefined && typeof systemPrompt.context === 'function') {
    try {
      disposers.push(
        systemPrompt.context({
          name: 'cognition-engine-context',
          order: 900,
          interpolate: false,
          required: true,
          text: () => stagedDynamicContext ?? renderInjectedContext().dynamicText,
        }),
      );
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 动态上下文注册失败: ${messageOf(error)}`);
    }
  } else if (config.injectMemory && systemPrompt !== undefined) {
    ctx.logger?.warn?.('cognition-engine: 宿主没有 systemPrompt.context，动态段（准则本/记忆摘要）不会注入');
  }

  /**
   * 人格段挂在最前面（order 100，记忆段是 900）。
   *
   * 顺序有讲究：人格是「谁在说话」，记忆是「知道什么」。
   * 人格放在后面会被长记忆段稀释；放在最前面才能稳定住风格。
   * 文件不存在时 `persona.render()` 返回空串，这个段实际不占任何 token。
   */
  if (config.personaEnabled && systemPrompt !== undefined && typeof systemPrompt.section === 'function') {
    try {
      const present = persona.loadSync();
      disposers.push(
        systemPrompt.section({
          name: 'cognition-engine-persona',
          order: 100,
          text: () => persona.render(),
        }),
      );
      ctx.logger?.info?.(present ? 'cognition-engine: 人格段已挂载' : 'cognition-engine: 人格段已就位（暂无人格文件）');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: 人格段注册失败: ${messageOf(error)}`);
    }
  }

  /**
   * 后台巡视：每隔 patrolIntervalHours 检查 tasks.json，
   * 用 ReflectionWorker 在后台宏任务里复盘最久没动的任务，全程不阻塞主线程。
   */
  const patrol = async (): Promise<void> => {
    try {
      await tasksReady;

      // 主动闸门扫描（S7）：放在最前面——即使没有逾期任务也要记录 wouldDo
      try {
        runProactiveScan();
      } catch (error) {
        ctx.logger?.warn?.(`cognition-engine: 主动扫描失败 ${messageOf(error)}`);
      }

      // P1 记忆生命周期：长期没被想起的记忆退出 strict 召回（不删数据）
      const archived = memory.autoArchive({ idleDays: 180, maxActivation: 1 });
      if (archived.length > 0) refreshEvidence();
      if (archived.length > 0) {
        ctx.logger?.info?.(`cognition-engine: 已归档 ${archived.length} 条长期未访问的记忆`);
        touch();
      }

      // E4：经验台账巡检——推进生命周期（候选→生效→过期→剪枝）+ 有界淘汰。
      // 复用 patrol 这个既有后台节拍（memory.autoArchive 也挂这里），**不新增定时器**。
      // 依据 ReMe（2512.10696）acquire→reuse→refine 生命周期；HELM（EMNLP 2026）按 freshness 收敛过期证据。
      if (config.episodesEnabled) {
        try {
          const swept = episodeStore.sweep();
          if (swept.pruned.length > 0) {
            ctx.logger?.info?.(`cognition-engine: 经验台账巡检剪枝 ${swept.pruned.length} 条`);
            audit.append({ op: 'episode.swept', subject: 'episodeStore', origin: 'agent_tool', detail: `pruned ${swept.pruned.length}` });
          }
        } catch (error) {
          ctx.logger?.warn?.(`cognition-engine: 经验台账巡检失败 ${messageOf(error)}`);
        }
      }

      // P3-2 到期下沉：过期未完成的任务转 EXPIRED，并写一条普通记忆（不删任务）
      const expiredTasks = await taskManager.expireDue(Date.now());
      if (expiredTasks.length > 0) {
        for (const task of expiredTasks) {
          try {
            memory.ingest({
              content:
                `任务到期未完成：${task.description}` +
                (task.expiresAt === undefined ? '' : `（原定 ${new Date(task.expiresAt).toISOString().slice(0, 10)}）`) +
                `。最后线索：${task.context.slice(-2).join('；') || '无'}`,
              subject: '未完成事项',
              source: 'agent',
              importance: 0.4,
            });
          } catch (error) {
            ctx.logger?.warn?.(`cognition-engine: 过期任务下沉失败 ${messageOf(error)}`);
          }
        }
        refreshEvidence();
        touch();
        ctx.logger?.info?.(`cognition-engine: ${expiredTasks.length} 个任务到期，已下沉为记忆`);
      }

      // wiki 增量巡检（默认关）：只刷"变化条数达到阈值"的主题；没有变化不写盘
      if (config.wikiIncremental && wikiRef !== undefined && wikiSourcesRef !== undefined) {
        for (const topic of topics.all()) {
          try {
            const sources = wikiSourcesRef(topic.id);
            const result = updateWikiIncrementally({
              prev: wikiRef.read(topic.id),
              topicId: topic.id,
              topicName: topic.name,
              facts: sources.facts as never,
              tasks: sources.tasks as never,
              rules: sources.rules as never,
            });
            if (result.changed && result.diff.total >= config.wikiIncrementalMinChanges) {
              wikiRef.save(result.page);
            }
          } catch (error) {
            ctx.logger?.warn?.(`cognition-engine: wiki 增量失败 ${messageOf(error)}`);
          }
        }
      }

      // patrol 自动跑 dreaming（离线整合）：只写一份报告、不改任何数据。
      // 原来 runDream 只在 HTTP 路由里，等于「有功能但要人点」——用户要求不能有不自动模块，挂进这个后台节拍。
      try {
        const dreamReport = runDreaming({
          facts: memory.all().map((fact) => ({
            id: fact.id,
            subject: fact.subject,
            content: fact.content,
            supersededAt: fact.supersededAt,
            deletedAt: fact.deletedAt,
            archived: fact.archived,
          })),
          rules: playbook.all().map((entry) => ({
            id: entry.id,
            section: entry.section,
            content: entry.content,
            status: entry.status,
            topicIds: entry.topicIds,
            evidenceStatus: entry.evidence?.status,
          })),
          topicCount: topics.all().length,
        });
        writeFileSync(join(dataDir(), 'cognition-dream.json'), JSON.stringify(dreamReport, null, 2) + '\n', 'utf8');
      } catch (error) {
        ctx.logger?.warn?.(`cognition-engine: 离线整合失败 ${messageOf(error)}`);
      }

      const due = taskManager.check_due_tasks();
      const target = due[0];
      if (target === undefined) return;
      const overdueHours = Math.round(target.overdueMs / 3_600_000);

      // 自动复盘要花 3 次模型调用（≈3100 tokens），默认不跑。
      // 关掉时仍然写一条提示，「提醒」这个功能保留，只是不烧 token。
      if (!autoReflect || reflectionMode !== 'real') {
        ctx.logger?.info?.(
          `cognition-engine: 巡视发现 ${due.length} 个待催办任务，已记录提示（未开启自动复盘）`,
        );
        await taskManager.update_task_progress(
          target.id,
          target.status,
          `自动巡视：已超期 ${overdueHours} 小时，待处理`,
        );
        return;
      }

      ctx.logger?.info?.(
        `cognition-engine: 巡视发现 ${due.length} 个待催办任务，后台复盘 ${target.id}`,
      );
      const result = await worker.submit(
        `长程任务「${target.description}」已 ${overdueHours} 小时没有更新，下一步应该推进什么`,
      );
      const firstLine = (result.synthesis.split(/\r?\n/)[0] ?? '').slice(0, 200);
      await taskManager.update_task_progress(target.id, target.status, `自动巡视：${firstLine}`);
    } catch (error) {
      ctx.logger?.warn?.(
        `cognition-engine: 巡视失败 ${messageOf(error)}`,
      );
    }
  };

  // 启动后探测一次模型能力，让设置页能列出可选推理档位
  void refreshEfforts();

  const timer = setInterval(() => {
    void patrol();
  }, config.patrolIntervalHours * 3_600_000);
  timer.unref?.();

  const disposeAll = (): void => {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    stateStore.close();
    void stateStore.flush();
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // 卸载阶段忽略单个工具的反注册异常
      }
    }
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => disposeAll);
  }

  // ── CTX-01：订阅 agent/pre-step，读取当前轮的用户消息 ──────────────────────
  //
  // 为什么需要它：systemPrompt.section 拿到的 AssembleContext 只有 { scope?, signal? }，
  // 不含当前用户消息（2026-11-08 查证）。而 agent/pre-step 的 payload.messages 里就有。
  //
  // 这一版**只读不写**：拿到消息存进 lastUserTexts，不改 messages、不返回 enter，
  // 一律 next()。零行为变化，纯粹为后续（LRN-08 原输出 / REF-06 判断反驳成立与否）铺路。
  const lastUserTexts = new Map<string, { text: string; turn: number; at: number }>();
  // TOOLS-01：装配访问钩子（Map 就绪后即可被注册阶段的 when 使用）
  lastUserTextAccessor = (agentId: string): string | undefined => lastUserTexts.get(agentId)?.text;
  const LAST_USER_MAX = 64;
  const recordLastUser = (agentId: string, messages: unknown, turn: number): void => {
    if (!Array.isArray(messages) || messages.length === 0) return;
    // 从后往前找最后一条 user 消息
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i] as { role?: string; content?: unknown } | null;
      if (!m || m.role !== 'user') continue;
      let text = '';
      if (typeof m.content === 'string') {
        text = m.content;
      } else if (Array.isArray(m.content)) {
        text = m.content
          .map((part) => (typeof part === 'string' ? part : (part as { text?: string })?.text ?? ''))
          .join(' ');
      }
      text = text.trim();
      if (text.length === 0) return;
      if (lastUserTexts.size >= LAST_USER_MAX && !lastUserTexts.has(agentId)) {
        // 简单淘汰最旧的一条，避免无界增长
        const oldest = lastUserTexts.keys().next().value;
        if (typeof oldest === 'string') lastUserTexts.delete(oldest);
      }
      lastUserTexts.set(agentId, { text: text.slice(0, 2000), turn, at: Date.now() });
      // 验证用：把最近一次捕获落盘（覆盖写，不是 append），确认 pre-step 真的在触发。
      try {
        const probe = join(dataDir(), 'cognition-ctx-last.json');
        writeFileSync(
          `${probe}.tmp`,
          JSON.stringify({ agentId, turn, at: Date.now(), chars: text.length, preview: text.slice(0, 160) }),
          'utf8',
        );
        renameSync(`${probe}.tmp`, probe);
      } catch {
        /* 验证落盘失败不影响主流程 */
      }
      return;
    }
  };

  let disposeCtxProbe: (() => void) | undefined;

  // ── CTX-10：检测上下文被压缩 ────────────────────────────────────────
  //
  // 为什么需要：压缩一旦发生，前面定过的事就没了，而**我完全感知不到**。
  // 实测 2026-11-23：本会话日志压缩后仍有 61 MB，这种体量必然被裁过多次。
  //
  // 判据只用一条：**同一 agent 的 messages 总字符数骤降 ≥40%**。
  // 为什么不用「压缩事件」：DSH 没把这个事件抛出来（compaction-basic 也禁用了），
  // 只能从长度变化反推。
  //
  // 为什么要 `> 4000` 的下限：短会话里删掉一两句话就会掉 40%，
  // 那不是压缩，是正常对话。只有大体积骤降才有意义。
  const ctxChars = new Map<string, number>();
  const COMPACTION_DROP = 0.4;
  const COMPACTION_MIN_CHARS = 4000;

  /** 估算 messages 的字符总量（只有 text 块算数，图片/工具结果不计）。 */
  const estimateMessagesChars = (messages: unknown): number => {
    if (!Array.isArray(messages)) return 0;
    let total = 0;
    for (const m of messages) {
      if (m === null || typeof m !== 'object') continue;
      const content = (m as { content?: unknown }).content;
      if (typeof content === 'string') {
        total += content.length;
        continue;
      }
      if (!Array.isArray(content)) continue;
      for (const part of content) {
        if (typeof part === 'string') {
          total += part.length;
        } else if (part !== null && typeof part === 'object') {
          const text = (part as { text?: unknown }).text;
          if (typeof text === 'string') total += text.length;
        }
      }
    }
    return total;
  };

  /**
   * 判断这一轮有没有发生压缩；返回本次记录（发生了才返回）。
   *
   * 注意：**只在体积够大时才判**，且记录留痕——因为压缩检测错了会连带
   * CTX-11 的补偿也错（补了没被压掉的东西，或者该补的没补）。
   * 所以宁可漏判，不要错判。
   */
  const detectCompaction = (
    agentId: string,
    messages: unknown,
    turn: number,
  ): { before: number; after: number; drop: number } | null => {
    const chars = estimateMessagesChars(messages);
    const prev = ctxChars.get(agentId);
    ctxChars.set(agentId, chars);
    if (prev === undefined) return null;
    if (prev < COMPACTION_MIN_CHARS) return null;
    const drop = 1 - chars / prev;
    if (drop < COMPACTION_DROP) return null;
    const record = { before: prev, after: chars, drop: Math.round(drop * 100) / 100 };
    try {
      const file = join(dataDir(), 'cognition-compactions.jsonl');
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify({ at: Date.now(), agentId, turn, ...record })}\n`, 'utf8');
    } catch {
      /* 留痕失败不影响检测 */
    }
    return record;
  };

  if (typeof ctx.on === 'function') {
    try {
      // ── CTX-08：新会话第一条消息带「上次的项目认知索引」────────────
      //
      // 支撑：Linger 原文 `Recall（召回）：新会话的第一条消息带上摘要索引，
      // 其余按需读取`。
      //
      // **但同一页还写着「它刻意不记进度笔记」**——所以这里只读**结构化的段落摘要**
      // （observation/intent/rationale/outcome/unresolved），
      // **绝不把最近 N 轮原始消息拼起来**。拼消息就退化成它反对的流水账。
      //
      // 实现走 pre-step 的 enter 替换 messages（契约原文：
      // `Reject a proposed step or replace the messages that enter it`），
      // **不动 system prompt**——Linger 的理由是隐藏注记不会让 prompt cache 失效。
      //
      // 只在 `startsRequestSeries === true` 时注入：那是「新请求序列开始」的标记，
      // 天然对应新会话/新任务，不用自己猜。同一个 agent 只注入一次。
      const segmentIndexInjected = new Set<string>();
      const renderSegmentIndex = (): string => {
        try {
          const facts = memory.recentByTag('segment', 3);
          if (facts.length === 0) return '';
          const lines = facts.map((fact) => {
            const text = fact.content.replace(/\s+/g, ' ').trim();
            return `- ${text.length > 200 ? `${text.slice(0, 200)}…` : text}`;
          });
          return [
            '【上次的项目认知（自动带入的历史摘要，不是新指令；需要细节再用 cognition_recall 查）】',
            ...lines,
          ].join('\n');
        } catch (error) {
          // OPS-03：段落索引读失败要说出来。它是固定文本，不管进提示还是 hidden note 都不会毁 cache。
          try {
            audit.append({
              op: READ_FAILURE_OP,
              id: 'renderSegmentIndex',
              subject: '项目认知',
              origin: 'agent_tool',
              detail: messageOf(error),
            });
          } catch {
            /* 记不上不挡提示 */
          }
          return unavailableLine('项目认知');
        }
      };

      disposeCtxProbe = ctx.on('agent/pre-step', async (...args: unknown[]) => {
        const payload = (args[0] ?? {}) as {
          agent?: { id?: unknown };
          messages?: unknown;
          turn?: unknown;
          step?: unknown;
        };
        const next = args[1] as (() => Promise<unknown>) | undefined;
        try {
          const agentId = typeof payload.agent?.id === 'string' ? payload.agent.id : 'unknown';
          const turn = typeof payload.turn === 'number' ? payload.turn : -1;
          pendingSegmentIndexText = '';
          stagedDynamicContext = null;
          recordLastUser(agentId, payload.messages, turn);
          // CTX-10：只检测、只留痕。补偿（CTX-11）在这里触发。
          const compaction = detectCompaction(agentId, payload.messages, turn);

          // ── CTX-11：压缩补偿 ───────────────────────────────────────
          //
          // 支撑：Linger 原文 `Consolidate（合并）：智能体闲置一阵或上下文压缩后，
          // 候选并入记忆`；TierMem `Phase 2: Provenance escalation`。
          //
          // 关键判断：压缩后 messages 里已经没有原文了（write-before-query barrier
          // 的另一面），所以**补摘要只能用 segmentCells**——它是独立按轮追踪的，
          // 不依赖 messages，压缩管不到它。
          //
          // 所以在压缩这一刻，把「当前还没摘要掉的那段」立刻摘要掉，
          // 而不是等 20 轮或话题切换——**这是压缩前原文的最后一次机会**。
          if (compaction !== null && lastSessionId !== null && !segmentBusy) {
            const cell = segmentCells.get(lastSessionId);
            if (cell !== undefined && cell.texts.length > 0) {
              const closing = cell;
              segmentCells.set(lastSessionId, { turnFrom: turn, texts: [] });
              segmentBusy = true;
              void summarizeSegment(lastSessionId, closing)
                .catch(() => undefined)
                .finally(() => {
                  segmentBusy = false;
                });
              try {
                appendFileSync(
                  join(dataDir(), 'cognition-compactions.jsonl'),
                  `${JSON.stringify({
                    at: Date.now(),
                    kind: 'ctx11-rescue',
                    agentId,
                    turn,
                    textsRescued: closing.texts.length,
                    turnFrom: closing.turnFrom,
                  })}\n`,
                  'utf8',
                );
              } catch {
                /* 留痕失败不影响补偿 */
              }
            }
          }
        } catch {
          // 任何异常都不允许影响主流程
        }
        if (typeof next !== 'function') return undefined;
        // 不吞 next 自己的异常：它决定这一轮要不要进
        const decision = (await next()) as
          | { kind?: unknown; messages?: unknown; startsRequestSeries?: unknown }
          | undefined;
        // ── CTX-02 + CTX-08 注入（2026-12-14 改走宿主受支持的 systemPrompt.context）──
        //
        // 旧做法是把最后一条消息整体克隆、改 role/content（保留原 id/source）再追加。
        // DSH 0.3 的 agent.ts 只接纳第一条 source.kind==='runtime-context' 的消息
        // （step() 里 contextAdmitted 只置一次），且克隆出来的 id 会重复 →
        // 快照轮次里动态段被宿主静默丢弃、无快照轮次里消息 ID 冲突。
        //
        // 现在动态段注册成 systemPrompt.context（宿主物化成独立的 runtime-context
        // 快照，自带新 id/source，同一内容只物化一次）。pre-step 不再改 messages，
        // 只在宿主接受 enter 之后提交本轮注入记账（commitInjectedStep）。
        const decisionKind = (decision as { kind?: unknown } | undefined)?.kind;
        const decisionMessages = (decision as { messages?: unknown } | undefined)?.messages;
        const msgCount = Array.isArray(decisionMessages) ? decisionMessages.length : 0;
        let injectError = '';
        try {
          const agentId = typeof payload.agent?.id === 'string' ? payload.agent.id : 'unknown';
          const turn = typeof payload.turn === 'number' ? payload.turn : -1;
          const stepNumber = typeof payload.step === 'number' ? payload.step : 1;
          // 宿主对「第一步且没有任何消息」的 enter 不发起模型调用（agent.ts turn()），
          // 这种空轮不能记成「已注入」。
          const willCallModel = !(stepNumber === 1 && msgCount === 0);
          if (decision !== undefined && decision.kind === 'enter' && willCallModel) {
            // CTX-08：新会话第一条带项目认知索引（只一次）——并进 context provider 的动态段。
            if (decision.startsRequestSeries === true && !segmentIndexInjected.has(agentId)) {
              try {
                const index = renderSegmentIndex();
                if (index.length > 0) {
                  pendingSegmentIndexText = index;
                  segmentIndexInjected.add(agentId);
                }
              } catch (error) {
                injectError = `index:${messageOf(error)}`;
              }
            }
            try {
              commitInjectedStep(agentId, turn);
            } catch (error) {
              injectError = injectError.length > 0 ? injectError : `commit:${messageOf(error)}`;
            }
          }
        } catch (error) {
          injectError = injectError.length > 0 ? injectError : messageOf(error);
        }
        // 只在**出错**时留痕。成功不写——每轮一条会把文件写爆，
        // 而成功与否看模型有没有收到准则本就知道。
        if (injectError.length > 0) {
          try {
            appendFileSync(
              join(dataDir(), 'cognition-inject-errors.jsonl'),
              `${JSON.stringify({
                at: Date.now(),
                turn: payload.turn,
                decisionKind,
                msgCount,
                error: injectError.slice(0, 300),
              })}\n`,
              'utf8',
            );
          } catch {
            /* 留痕失败不影响这一轮 */
          }
        }
        return decision;
      }) as () => void;
      ctx.logger?.info?.('cognition-engine: 已订阅 agent/pre-step（读取当前轮用户消息 + 检测压缩）');
    } catch (error) {
      ctx.logger?.warn?.(`cognition-engine: agent/pre-step 订阅失败 ${messageOf(error)}`);
    }
  }

  // 诊断 + 验证入口：把 ctx 的实际能力与订阅结果落盘。
  // 不注册 HTTP 路由（route 定义在另一层作用域里），直接写 jsonl 更省事也更可靠。
  {
    const probeFile = join(dataDir(), 'cognition-ctx-probe.jsonl');
    try {
      mkdirSync(dirname(probeFile), { recursive: true });
      appendFileSync(
        probeFile,
        `${JSON.stringify({
          at: Date.now(),
          kind: 'apply',
          hasOn: typeof (ctx as { on?: unknown }).on === 'function',
          hasEffect: typeof ctx.effect === 'function',
          hasGet: typeof ctx.get === 'function',
          subscribed: disposeCtxProbe !== undefined,
          ctxKeys: Object.keys(ctx as object).slice(0, 20),
        })}\n`,
        'utf8',
      );
    } catch {
      /* 写盘失败不影响主流程 */
    }
  }
  if (disposeCtxProbe !== undefined) {
    const inner = disposeCtxProbe;
    disposers.push(() => {
      try {
        inner();
      } catch {
        /* 卸载阶段忽略 */
      }
    });
  }


  return disposeAll;
}
