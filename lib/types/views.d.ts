/**
 * src/views.ts — 页面用的只读视图
 *
 * 从插件入口里拆出来的纯展示逻辑：给定当前状态，算出给页面看的 JSON。
 * 不持有状态、不改任何东西，方便单独测。
 */
import type { TemporalMemoryStore } from './memory.ts';
import type { LongHorizonTaskManager } from './task_manager.ts';
import type { RsiLedgerEntry } from './rsi_ledger.ts';
import type { CalibrationRecord } from './rsi_measure.ts';
import type { SourceTask } from './rsi_evolve.ts';
import type { RsiEvent, RsiProfile } from './rsi_profile.ts';
export interface DetailDeps {
    memory: TemporalMemoryStore;
    taskManager: LongHorizonTaskManager;
}
/** 核心记忆摘要的字数上限（≈150 tokens）。 */
export declare const CORE_DIGEST_CHARS = 400;
/**
 * 跨会话「核心记忆块」（Letta memory block 的最小实现）。
 *
 * 取全局作用域下按 重要度 × 时近性 排序的前 N 条，压成一段有字数上限的纯文本。
 * 返回空串表示没有可注入的内容。
 */
export declare function buildCoreDigest(memory: TemporalMemoryStore, options?: {
    limit?: number;
    chars?: number;
    now?: number;
}): string;
/** 面板展开时按需拉取的明细（不走模型上下文，只给页面看）。 */
export declare function buildDetail({ memory, taskManager }: DetailDeps): Record<string, unknown>;
/**
 * 记忆的置信度分档。
 *
 * 依据：EMNLP 2026《Popular but Wrong》(2505.17537)——置信度与「答案有多流行」强相关，
 * 而流行不等于正确；不做分档，模型会把「听起来顺」当成「确定」。
 * 我们没有 logits，只能用**证据强度**做代理：
 *
 * - `verified`：用户亲口说过 / 人工修正过 —— 可以当事实用
 * - `reported`：从外部导入（文件/导入工具）—— 需要复核来源
 * - `inferred`：模型自己写的 —— 只能当线索，不能当结论
 */
export type MemoryConfidence = 'verified' | 'reported' | 'inferred';
export declare function memoryConfidence(fact: {
    source: string;
    origin?: string;
    revisedAt?: number;
}): MemoryConfidence;
/**
 * 升级页概览的依赖。全部按只读方式调用：不写账本/审计/设置、不跑评估、不调模型、
 * 不读/不写 human 或 persona 内容。
 */
export interface UpgradeOverviewDeps {
    dataDir: string;
    auditPath: string;
    settings: {
        read(): {
            rsiSourceEvolveEnabled?: boolean;
        };
    };
    profile: {
        summary(): {
            userId: string;
            dimensions: Array<{
                id: string;
                weight: number;
                confidence: number;
                evidenceCount: number;
                uncertain: boolean;
            }>;
            evidenceCount: number;
            explicitCount: number;
            gate: 'insufficient' | 'sufficient';
        };
        readProfile(): RsiProfile;
        readEvents(): RsiEvent[];
    };
    measure: {
        readCalibration(): CalibrationRecord[];
    };
    ledger: {
        readAll(): RsiLedgerEntry[];
    };
    queue: {
        list(): SourceTask[];
    };
}
export declare const UPGRADE_ROLLBACK_ARTIFACT_TYPES: readonly string[];
/**
 * S15 升级页只读汇总。任何数据源坏了只跳过并写 warning，不让整个接口 500。
 * 返回对象中没有 human/persona 文本、没有 diff、没有原始工具参数/密钥/绝对 home 路径。
 */
export declare function buildUpgradeOverview(deps: UpgradeOverviewDeps, options?: {
    limit?: number;
}): Record<string, unknown>;
