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
import type { PluginContext } from './plugin_config.ts';
export { name, inject, normalizeReflectionMode, persistReflection } from './plugin_config.ts';
export type { ReflectionMode, CognitionConfig, LlmService, WebResponseLike, WebServerHost } from './plugin_config.ts';
export declare function apply(ctx: PluginContext, rawConfig?: unknown): (() => void) | undefined;
