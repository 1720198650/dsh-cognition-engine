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

export function isFeatureMode(value: unknown): value is FeatureMode {
  return value === 'auto' || value === 'on' || value === 'off';
}

/** 解析一个功能开关。modeValue 是新字段的值，legacyValue 是旧布尔/旧模式值。 */
export function resolveFeatureMode(input: {
  name?: string;
  modeValue?: unknown;
  legacyValue?: unknown;
}): FeatureModeResolution {
  const name = input.name ?? 'feature';
  if (input.modeValue !== undefined && input.modeValue !== null) {
    if (isFeatureMode(input.modeValue)) {
      return { mode: input.modeValue, valid: true, source: 'explicit', reason: `显式模式 ${input.modeValue}` };
    }
    return {
      mode: 'auto',
      valid: false,
      source: 'invalid',
      reason: `${name} 的模式值无法识别，按安全默认 auto 处理`,
    };
  }
  if (input.legacyValue === true) {
    return { mode: 'on', valid: true, source: 'legacy', reason: '旧显式值 true → on' };
  }
  if (input.legacyValue === false) {
    return { mode: 'off', valid: true, source: 'legacy', reason: '旧显式值 false → off' };
  }
  if (isFeatureMode(input.legacyValue)) {
    return { mode: input.legacyValue, valid: true, source: 'legacy', reason: `旧模式值 ${input.legacyValue}` };
  }
  if (input.legacyValue !== undefined && input.legacyValue !== null && input.legacyValue !== '') {
    return {
      mode: 'auto',
      valid: false,
      source: 'invalid',
      reason: `${name} 的旧值无法识别，按安全默认 auto 处理`,
    };
  }
  return { mode: 'auto', valid: true, source: 'default', reason: '缺省 auto' };
}
