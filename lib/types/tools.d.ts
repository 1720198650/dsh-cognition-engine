/**
 * src/tools.ts — 七个工具的定义
 *
 * 从 index.ts 拆出来的原因：index.ts 只该负责「接线」（建实例、注册、路由、清理），
 * 工具的参数表和执行体属于另一层关注点，混在一起会让入口文件膨胀到八百多行。
 *
 * 所有工具都是纯函数式定义，状态全部来自 deps，不持有任何自己的状态。
 */
import { TemporalMemoryStore } from './memory.ts';
import type { TopicStore } from './topics.ts';
import type { DialecticalReflectionEngine } from './reflection.ts';
import { ProactiveGate } from './proactive.ts';
import { LongHorizonTaskManager } from './task_manager.ts';
/** 工具定义用到的全部外部依赖。 */
export interface ToolDeps {
    memory: TemporalMemoryStore;
    /** 记忆变更后重算准则证据链（作废会传染）。 */
    refreshEvidence?: () => void;
    /** 沉积层：一次真实取代发生时调用（旧 id → 新 id）。失败不影响记忆写入。 */
    sedimentObserve?: (oldId: string, newId: string, reason?: string) => void;
    /**
     * MEM-19：封存原文，返回 `rawId`（`vrb-xxx`）。
     *
     * **为什么由 index.ts 注入而不是 tools.ts 自己 new**：
     * VerbatimStore 要复用同一个 filePath 和 clock，tools 拿不到 config。
     */
    sealVerbatim?: (input: {
        text: string;
        kind: string;
        sessionId?: string;
    }) => string | undefined;
    /**
     * SCOM-01：按 `rawId` 读回封存的原文（`cognition_recall` 的 `withSource:true` 用）。
     * 不传 = 只返回 rawId，不带原文正文。
     */
    readVerbatim?: (id: string) => {
        text: string;
        kind: string;
    } | undefined;
    /** 登记知识缺口。 */
    gapRecorder?: (text: string, context?: string) => {
        id: string;
        duplicate: boolean;
        open: number;
    };
    /** 分项打标。 */
    playbookRate?: (id: string, kind: 'applied', trace?: string) => boolean;
    /** LINK-08b：资料库检索（fuse 路）。不传 = 这条路不查。 */
    searchSources?: (query: string, limit: number) => Array<{
        id: string;
        score: number;
        text: string;
    }>;
    /** LINK-08b：准则检索（fuse 路）。不传 = 这条路不查。 */
    searchPlaybook?: (query: string, limit: number) => Array<{
        id: string;
        score: number;
        text: string;
    }>;
    /** 主题注册表：用于按主题分组展示矛盾。 */
    topics: TopicStore;
    taskManager: LongHorizonTaskManager;
    proactive: ProactiveGate;
    reflection: DialecticalReflectionEngine;
    touch: () => void;
    persistReflection: (result: {
        query: string;
        synthesis: string;
    }) => {
        id: string;
        subject: string;
    };
    tasksReady: Promise<unknown>;
    config: {
        heartbeatHours: number;
        patrolIntervalHours: number;
        conflictHintThreshold?: number;
    };
    /** 读取当前反思引擎模式（off / local / real）。 */
    currentReflectionMode?: () => string;
    /** 准则蒸馏：从记忆提炼候选并给现有准则打标。 */
    distillPlaybook?: (options: {
        maxCandidates?: number;
    }) => Promise<Record<string, unknown>>;
    /** 读取当前反思引擎模式（off / local / real）。 */
    reflectionMode?: () => string;
    /**
     * 召回日志钩子（S8 检索度量）。
     *
     * 只传 query / mode / 返回的 id 与分数，**不传记忆正文**——
     * 正文已经存在 state 文件里，日志再抄一份既浪费又扩大隐私面。
     */
    onRecall?: (info: {
        query: string;
        mode: string;
        ids: string[];
        scores: number[];
        count: number;
        rendered?: boolean;
    }) => void;
    /**
     * CTX-13：模型自己的 context 注记本。
     *
     * 不传 = 这个功能关闭（**默认关闭**）。理由见 src/context_note.ts 末尾：
     * Self-Managed Context 原文 `Self-management delegates a decision, so gains scale
     * with the model's ability to make it. A smaller model edited less often, skipped
     * editing entirely on many tasks`——能力弱的模型不会用，那时它就是个空功能。
     */
    contextNotes?: {
        append: (sessionId: string, text: string) => {
            text: string;
            dropped: boolean;
            count: number;
        };
        list: (sessionId: string) => Array<{
            at: number;
            text: string;
        }>;
        clear: (sessionId: string) => number;
    };
    /** 当前会话 id（注记按会话隔离）。拿不到就退化成「不写」。 */
    currentSessionId?: () => string | null;
    /**
     * LRN-12a：技能库（多步骤流程）。不传 = 这个工具不注册。
     *
     * 依据 Voyager（arXiv:2305.16291）：`an ever-growing skill library of executable code
     * for storing and retrieving complex behaviors`，3.3x 物品 / 15.3x 更快。
     * **但我们的技能是自然语言步骤，不是可执行代码**——没有代码沙箱，
     * 也没有「执行错误」这个反馈通道，所以可靠性只能靠用户反馈推断。
     */
    skills?: {
        list: () => Array<{
            id: string;
            name: string;
            trigger: string;
            steps: string[];
            pulls: number;
            successRate: number;
        }>;
        match: (task: string) => Array<{
            id: string;
            name: string;
            coverage: number;
        }>;
        pick: (task: string) => {
            chosen?: string;
            reason: string;
            candidates: number;
        };
        record: (id: string, outcome: 'success' | 'failure' | 'neutral') => boolean;
        add: (input: {
            name: string;
            trigger: string;
            steps: string[];
            doneWhen?: string;
        }) => string | undefined;
        /** 从成功轨迹提议技能（只提议，不自动写入）。 */
        propose: () => Array<{
            name: string;
            steps: string[];
            sourceTraceIds: string[];
        }>;
    };
    /**
     * LINK-05：校验一条记忆的出处锚现在还有没有效。
     *
     * 依据 memcite：`Before an agent uses a memory, the citation is automatically
     * re-validated. Stale memories get flagged, not silently served.`
     * 以及 CIMA：`Every published answer either cites markers that resolve to
     * specific source spans, or declares a traceable abstention`。
     *
     * 返回：
     * - `ok`：锚指向的原文还在
     * - `gone`：原文已不存在（来源被删/块没了）——要标出来，不能当没事
     * - `unverified`：查不了（比如 turn 锚需要读会话日志，这里不查）
     *
     * 不传 = 不校验，`anchorStatus` 一律给 `unverified`（诚实：没查就说没查）。
     */
    verifyAnchor?: (anchor: {
        type: string;
        ref: string;
        quote: string;
    }) => 'ok' | 'gone' | 'unverified';
}
export declare function createTools(deps: ToolDeps): {
    readonly remember: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                text: {
                    type: string;
                };
                subject: {
                    type: string;
                };
                tags: {
                    type: string;
                    items: {
                        type: string;
                    };
                };
                importance: {
                    type: string;
                };
                validFrom: {
                    type: string;
                };
                supersedes: {
                    type: string;
                    description: string;
                };
                supersedeReason: {
                    type: string;
                };
                source: {
                    type: string;
                };
                kind: {
                    type: string;
                    enum: string[];
                    description: string;
                };
                scope: {
                    type: string;
                    enum: string[];
                };
                scene: {
                    type: string;
                    items: {
                        type: string;
                    };
                    description: string;
                };
                decay: {
                    type: string;
                };
                verbatim: {
                    type: string;
                };
                derivedFrom: {
                    type: string;
                    description: string;
                    properties: {
                        observationIds: {
                            type: string;
                            items: {
                                type: string;
                            };
                        };
                    };
                    required: string[];
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown, exec?: unknown): Promise<string>;
    };
    readonly recall: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                query: {
                    type: string;
                };
                mode: {
                    type: string;
                    enum: string[];
                };
                validTime: {
                    type: string[];
                    description: string;
                };
                recordedTime: {
                    type: string[];
                };
                limit: {
                    type: string;
                };
                subject: {
                    type: string;
                };
                tags: {
                    type: string;
                    items: {
                        type: string;
                    };
                };
                render: {
                    type: string;
                };
                inlineChars: {
                    type: string;
                };
                expand: {
                    type: string;
                };
                withSource: {
                    type: string;
                    description: string;
                };
                fuse: {
                    type: string;
                    description: string;
                };
                scope: {
                    type: string;
                    enum: string[];
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown, exec?: unknown): Promise<string>;
    };
    readonly forget: {
        name: string;
        description: string;
        parameters: {
            type: string;
            properties: {
                id: {
                    type: string;
                };
                source: {
                    type: string;
                };
                subject: {
                    type: string;
                };
                restore: {
                    type: string;
                };
                purge: {
                    type: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown): Promise<string>;
    };
    readonly reflect: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                query: {
                    type: string;
                };
                ruleId: {
                    type: string;
                };
                usageKind: {
                    type: string;
                };
                evidence: {
                    type: string;
                };
                action: {
                    type: string;
                    enum: string[];
                    description: string;
                };
                draft: {
                    type: string;
                };
                save: {
                    type: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown): Promise<string>;
    };
    readonly state: {
        name: string;
        description: string;
        parameters: {
            type: string;
            properties: {};
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(): Promise<string>;
    };
    readonly cognitionContext: {
        name: string;
        description: string;
        parameters: {
            type: string;
            properties: {
                action: {
                    type: string;
                    enum: string[];
                };
                note: {
                    type: string;
                    description: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args?: {
            action?: string;
            note?: string;
        }): Promise<string>;
    };
    readonly manageLongTask: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                action: {
                    type: string;
                    enum: string[];
                };
                description: {
                    type: string;
                };
                id: {
                    type: string;
                };
                status: {
                    type: string;
                    enum: string[];
                };
                context: {
                    type: string;
                    description: string;
                };
                evidence: {
                    type: string;
                    description: string;
                };
                startAt: {
                    type: string;
                };
                order: {
                    type: string;
                };
                parallel: {
                    type: string;
                };
                expiresAt: {
                    type: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown): Promise<string>;
    };
    readonly skill: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                action: {
                    type: string;
                    enum: string[];
                };
                task: {
                    type: string;
                };
                id: {
                    type: string;
                };
                outcome: {
                    type: string;
                    enum: string[];
                };
                name: {
                    type: string;
                };
                trigger: {
                    type: string;
                };
                steps: {
                    type: string;
                    items: {
                        type: string;
                    };
                };
                doneWhen: {
                    type: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown): Promise<string>;
    };
    readonly clarify: {
        name: string;
        description: string;
        parameters: {
            type: string;
            required: string[];
            properties: {
                text: {
                    type: string;
                };
                brief: {
                    type: string;
                    description: string;
                };
            };
        };
        output: {
            schema: {
                type: "string";
            };
            render: (_args: unknown, value: unknown) => Array<{
                type: "text";
                text: string;
            }>;
            presentationMeta: (_args: unknown, value: unknown) => Record<string, unknown>;
        };
        execute(args: unknown): Promise<string>;
    };
};
