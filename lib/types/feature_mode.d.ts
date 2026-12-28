/**
 * src/feature_mode.ts — 三态功能开关（S1）
 *
 * 语义：
 *   auto = 由确定性门控决定本次是否生效（缺数据/无能力/超预算只导致本次不生效并写原因）
 *   on   = 跳过“自动选择”，但仍走硬门/安全/预算/回滚
 *   off  = 可选覆盖，显式停用
 *
 * 优先级：新字段（featureModes[name] / mode 字段）> 旧显式 boolean > 缺省 auto。
 * 旧 true -> on，旧 false -> off，未写 -> auto。
 * 例外：rsiSourceEvolveEnabled 布尔默认 false；reflectionMode/reflectionEffort 保留既有值。
 */
export type FeatureMode = 'auto' | 'on' | 'off';
export interface FeatureModeResolution {
    mode: FeatureMode;
    /** 是否解析成功（false 表示输入值非法，按安全默认 auto 处理并记原因） */
    valid: boolean;
    source: 'explicit' | 'legacy' | 'default' | 'invalid';
    reason: string;
}
export declare function isFeatureMode(value: unknown): value is FeatureMode;
/** 解析一个功能开关。modeValue 是新字段的值，legacyValue 是旧布尔/旧模式值。 */
export declare function resolveFeatureMode(input: {
    name?: string;
    modeValue?: unknown;
    legacyValue?: unknown;
}): FeatureModeResolution;
