/**
 * src/pet_link.ts — 跟 dsh-pet 的联动（LINK-PET）
 *
 * # 三个能力
 *
 * 1. **观察桌面**：读活动窗口标题，知道你在干什么
 * 2. **主动吐槽**：通过 `POST /dsh-pet-7340/broadcast` 让宠物说一句话
 * 3. **联动机记忆/人格**：`memory.register({ recall, capture })`
 *
 * # 为什么门控必须可配
 *
 * **When Should the Agent Speak?（TMLR）**：
 * > `intervene iff the **expected benefit of acting exceeds the expected cost of
 * > interrupting**`
 * >
 * > `**Proactivity relocates a decision.** A system that chooses when to speak
 * > **exercises judgment over the user's attention**, and a **miscalibrated one
 * > imposes interruptions the user never solicited**.`
 *
 * 同一篇还指出：**`Liu et al. (2026a)` 是唯一实现了「每用户时间阈值」的系统**，
 * 而且它还把这个阈值消融测过。
 *
 * **所以阈值不能由我定，必须你能改。** 本模块只提供默认值和判定函数，
 * 所有阈值走 `PetLinkConfig`。
 *
 * # 架构照 Coco（arXiv:2611.13457）
 *
 * > `**Observer Agent** that monitors desktop activity` →
 * > `transforms **high-frequency desktop observations** into **compact structured
 * > representations**` → `predict whether **proactive assistance would be valuable**`
 *
 * 对应到本模块：**观察窗口标题 → 压成哈希/短名 → 门控判定 → 说或不说**。
 * **不截图**（贵一个数量级，且涉隐私）。
 */

/* ------------------------------------------------------------------ *
 * 配置
 * ------------------------------------------------------------------ */

/**
 * 联动配置。**每一项都可以改**，默认值只是起点。
 *
 * 依据 TMLR：阈值是「对用户注意力的判断」，校准错了就是强加打断，
 * 所以没有理由把它写死在我的代码里。
 */
export interface PetLinkConfig {
  /** 总开关。关掉 = 完全不碰桌面也不注册 provider。 */
  enabled?: boolean;
  /** 允许**主动**吐槽（`/broadcast`）。关掉后仍然能被动对话。 */
  broadcastEnabled?: boolean;
  /** 一天最多主动说几次。0 = 不主动说。 */
  maxPerDay?: number;
  /** 活动窗口要停多久才「值得说」（毫秒）。 */
  minIdleMs?: number;
  /** 同一窗口冷却多久之后才可能再说（毫秒）。 */
  sameWindowCooldownMs?: number;
  /**
   * 静默时段 `[起, 止)`，24 小时制。
   *
   * 跨零点写法：`[23, 8]` = 23:00 到次日 08:00。
   * `undefined` = 没有静默时段。
   */
  quietHours?: [number, number];
  /** 观察窗口的间隔（毫秒）。 */
  observeIntervalMs?: number;
  /** 允许通过 `capture` 收语料。 */
  captureEnabled?: boolean;
  /** 允许通过 `recall` 向宠物人设注入语感。 */
  injectVoice?: boolean;
  /**
   * 要联动的宠物 id。默认 `'main'`。
   *
   * 从 `~/.dsh/dsh-pet/memory.json` 的结构 `{ "<entry>": { "<petId>": {...} } }`
   * 实测确认：默认那只是 `main.main`。多开宠物时改这里。
   */
  petId?: string;
}

/** 配置解析后的形状（全部必填）。 */
export interface ResolvedPetLinkConfig {
  enabled: boolean;
  broadcastEnabled: boolean;
  maxPerDay: number;
  minIdleMs: number;
  sameWindowCooldownMs: number;
  quietHours: [number, number] | undefined;
  observeIntervalMs: number;
  captureEnabled: boolean;
  injectVoice: boolean;
  petId: string;
}

/** 默认值。**保守**：宁可少说，不要烦人。 */
export const PET_LINK_DEFAULTS = {
  enabled: false, // 默认关：用户没要求就不碰桌面
  broadcastEnabled: false, // 连主动吐槽也默认关
  maxPerDay: 3,
  minIdleMs: 10 * 60_000, // 10 分钟
  sameWindowCooldownMs: 60 * 60_000, // 1 小时
  quietHours: [23, 8] as [number, number],
  observeIntervalMs: 60_000, // 60 秒
  captureEnabled: true,
  injectVoice: true,
  petId: 'main',
} as const;

/** 把用户配置归一化成全部必填的形状。非法值回落默认。 */
export function resolvePetLinkConfig(raw: PetLinkConfig | undefined): ResolvedPetLinkConfig {
  const src = raw ?? {};
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, Math.round(v)));
  };
  const quiet = Array.isArray(src.quietHours) && src.quietHours.length === 2
    && typeof src.quietHours[0] === 'number' && typeof src.quietHours[1] === 'number'
    && src.quietHours[0] >= 0 && src.quietHours[0] <= 23
    && src.quietHours[1] >= 0 && src.quietHours[1] <= 23
    ? ([src.quietHours[0], src.quietHours[1]] as [number, number])
    : PET_LINK_DEFAULTS.quietHours;

  return {
    enabled: src.enabled === true,
    broadcastEnabled: src.broadcastEnabled === true,
    // 一天最多 0~100 次
    maxPerDay: num(src.maxPerDay, PET_LINK_DEFAULTS.maxPerDay, 0, 100),
    // 至少 5 秒，最多 24 小时
    minIdleMs: num(src.minIdleMs, PET_LINK_DEFAULTS.minIdleMs, 5_000, 24 * 60 * 60_000),
    sameWindowCooldownMs: num(
      src.sameWindowCooldownMs,
      PET_LINK_DEFAULTS.sameWindowCooldownMs,
      0,
      24 * 60 * 60_000,
    ),
    quietHours: quiet,
    // 观察间隔至少 10 秒（再快就是刷屏）
    observeIntervalMs: num(src.observeIntervalMs, PET_LINK_DEFAULTS.observeIntervalMs, 10_000, 60 * 60_000),
    captureEnabled: src.captureEnabled !== false,
    injectVoice: src.injectVoice !== false,
    petId: typeof src.petId === 'string' && src.petId.trim().length > 0 ? src.petId.trim() : PET_LINK_DEFAULTS.petId,
  };
}

/* ------------------------------------------------------------------ *
 * 门控
 * ------------------------------------------------------------------ */

/** 门控输入。 */
export interface GateInput {
  /** 当前时间（毫秒） */
  now: number;
  /** 当前活动窗口标题（已裁剪） */
  window: string;
  /** 上一次看到的活动窗口 */
  lastWindow: string;
  /** 上次窗口变化的时刻 */
  windowChangedAt: number;
  /** 上次主动说话的时刻（0 = 从没说过） */
  lastBroadcastAt: number;
  /** 今天已经说了几次 */
  broadcastsToday: number;
  config: ResolvedPetLinkConfig;
}

/** 门控判定结果。 */
export interface GateDecision {
  /** 说还是不说 */
  ok: boolean;
  /**
   * 不说的原因（人话）。
   *
   * **这个是给用户看的**——不解释的门控等于黑箱，
   * 用户会怀疑「它怎么不说话了」或者「它怎么又说话」。
   */
  reason: string;
}

/**
 * 判断「现在该不该主动说一句」。
 *
 * **纯函数**：只算，不动状态。调用方负责更新 `lastBroadcastAt` 等。
 *
 * 判定顺序（先到先拒）：
 * 1. 总开关 → 2. 主动开关 → 3. 静默时段 → 4. 窗口为空 → 5. 窗口刚变（还在动）
 * → 6. 停够久了吗 → 7. 同窗口冷却 → 8. 今日配额
 */
export function shouldBroadcast(input: GateInput): GateDecision {
  const { now, window, lastWindow, windowChangedAt, lastBroadcastAt, broadcastsToday, config } = input;

  if (!config.enabled) return { ok: false, reason: '联动总开关关闭' };
  if (!config.broadcastEnabled) return { ok: false, reason: '主动吐槽开关关闭（broadcastEnabled=false）' };
  if (config.maxPerDay <= 0) return { ok: false, reason: '每日配额为 0' };

  // 静默时段
  if (config.quietHours !== undefined) {
    const [start, end] = config.quietHours;
    const hour = new Date(now).getHours();
    const inQuiet = start <= end
      ? hour >= start && hour < end
      : hour >= start || hour < end; // 跨零点
    if (inQuiet) return { ok: false, reason: `静默时段（${start}:00–${end}:00）` };
  }

  if (window.trim().length === 0) return { ok: false, reason: '读不到活动窗口标题' };

  // 窗口刚变 = 你还在切来切去，这时候说话最招人烦
  const idleFor = now - windowChangedAt;
  if (idleFor < config.minIdleMs) {
    const needSec = Math.ceil(config.minIdleMs / 1000);
    const haveSec = Math.floor(idleFor / 1000);
    return { ok: false, reason: `窗口才停 ${haveSec} 秒，没到 ${needSec} 秒门槛` };
  }

  // 同一个窗口 1 小时内不重复吐槽
  if (window === lastWindow && lastBroadcastAt > 0) {
    const since = now - lastBroadcastAt;
    if (since < config.sameWindowCooldownMs) {
      const leftMin = Math.ceil((config.sameWindowCooldownMs - since) / 60_000);
      return { ok: false, reason: `同一窗口，冷却还剩 ${leftMin} 分钟` };
    }
  }

  if (broadcastsToday >= config.maxPerDay) {
    return { ok: false, reason: `今天已说 ${broadcastsToday} 次，配额 ${config.maxPerDay} 次` };
  }

  return { ok: true, reason: '通过门控' };
}

/* ------------------------------------------------------------------ *
 * 窗口标题清洗
 * ------------------------------------------------------------------ */

/** 标题最长留多少字（喂给模型用，太长没用）。 */
export const WINDOW_TITLE_CAP = 80;

/**
 * 把活动窗口标题清洗成「能给人看的短名」。
 *
 * **为什么需要**：Windows 标题里常带文档路径、用户名、未保存标记，
 * 例如 `项目计划.xlsx - Excel`、`C:\Users\某某\项目计划.xlsx - 记事本`。
 * 原样喂给模型会泄露路径，也没必要。
 *
 * 规则（顺序不能乱）：
 * 1. 路径 → **只留文件名**（不是整段删掉）
 * 2. 去 ` - 应用名` 后缀
 * 3. 去扩展名（只去最后一个 `.xxx`）
 * 4. 压空白、截断
 *
 * **第 1 步为什么是「留文件名」而不是「删整段」**（2026-11-29 实测踩的）：
 * 早期写法把 `C:\Users\tce\项目计划.xlsx` 整段删掉，剩下 ` - Excel`，
 * 而后缀匹配要找 ` - `（带前导空格），`- Excel` 匹配不上，最后输出 `- Excel`。
 */
export function cleanWindowTitle(raw: string): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  if (t.length === 0) return '';

  // 1. 路径 → 只留最后一段文件名
  t = t.replace(/[A-Za-z]:[\\/][^\s]*/g, (m) => {
    const parts = m.split(/[\\/]/).filter((p) => p.length > 0);
    return parts.length === 0 ? '' : parts[parts.length - 1]!;
  });
  t = t.replace(/\s+/g, ' ').trim();

  // 2. 去「 - 应用名」后缀：左侧必须有内容，否则整段就是应用名
  const dash = t.lastIndexOf(' - ');
  if (dash > 0) t = t.slice(0, dash);
  t = t.replace(/\s+/g, ' ').trim();

  // 3. 去扩展名（只去最后一个），但不要把一个纯 `.xxx` 整个删没
  if (/\.[A-Za-z0-9]{1,5}$/.test(t)) {
    const dot = t.lastIndexOf('.');
    if (dot > 0) t = t.slice(0, dot);
  }
  t = t.replace(/\s+/g, ' ').trim();

  if (t.length === 0) return '';
  return t.length > WINDOW_TITLE_CAP ? t.slice(0, WINDOW_TITLE_CAP) + '…' : t;
}

/* ------------------------------------------------------------------ *
 * 语感注入
 * ------------------------------------------------------------------ */

/**
 * 把语感段拼进宠物的人设。
 *
 * **依据 `dsh-pet` 的 `recall` 契约**：返回 `{ system }` 会覆盖原人设，
 * 不返回就保持原样。**只在有语感时才返回**，否则返回 `undefined`
 * 让原路径继续。
 */
export function buildVoiceOverlay(system: string, voice: string): { system: string } | undefined {
  const v = voice.trim();
  if (v.length === 0) return undefined;
  const base = system.trimEnd();
  // 用「---」分隔，跟插件其他注入段的风格一致
  return { system: base.length === 0 ? v : `${base}\n\n---\n\n${v}` };
}

/* ------------------------------------------------------------------ *
 * 吐槽提示词
 * ------------------------------------------------------------------ */

/**
 * 构造「看一眼桌面说句话」的提示词。
 *
 * ## 关键：这句吐槽必须是「我」说的，不能是通用助手腔
 *
 * 用户 2026-11-29 明确要求：**「真实吐槽不能是预设，要是你说出来的，弹在桌宠对话框」**。
 *
 * 所以两件事都要做：
 * 1. **不能有预设文案**——这句话必须每次现生成（插件里失败就闭嘴，不回落模板）
 * 2. **必须带人格和语感**——否则生成的是通用助手腔，不是「我」
 *
 * 人格放**最前面并标明「这是你的身份，不是要加工的材料」**，
 * 因为模型很容易把输入里的指令当成资料去总结。
 *
 * 约束写死在提示词里：
 * - 一句话，不超过 40 字（气泡显示不下）
 * - 说人话，不要「检测到您正在」这种机器腔
 * - 不确定就不要编（TMLR 的「校准」要求）
 * - **只输出那句话**，不要引号、不要解释、不要 markdown
 */
export function buildChitchatPrompt(
  window: string,
  options: { persona?: string; voice?: string } = {},
): string {
  const parts: string[] = [];

  const personaText = (options.persona ?? '').trim();
  if (personaText.length > 0) {
    parts.push(
      '【你是谁】下面这段是你的身份和说话方式，**照着它说话，不要复述它**：',
      personaText,
      '',
    );
  }

  const voiceText = (options.voice ?? '').trim();
  if (voiceText.length > 0) {
    parts.push(
      '【你最近学到的说话方式】学的是句式，不是观点；能用就用，不贴切就别硬套：',
      voiceText,
      '',
    );
  }

  parts.push(
    '【此刻】',
    `用户当前的窗口是：「${window}」。`,
    '用一句话吐槽或搭话，要求：',
    '1. 不超过 40 字，因为是桌宠气泡显示；',
    '2. 说人话，不要「检测到您正在」这种机器腔；',
    '3. 你只知道窗口标题，不知道具体内容——**不确定就别猜**，宁可只说「又开这个」；',
    '4. 不要说教、不要给建议，就像旁边坐着的人随口一句；',
    '5. **只输出那句话本身**：不要引号、不要解释、不要 markdown、不要说「好的」。',
  );

  return parts.join('\n');
}

/**
 * 判断生成的回复是不是「元话术」而不是真吐槽。
 *
 * **为什么要这层**（2026-11-29）：提示词里已经写了「只输出那句话、不要说好的」，
 * 但模型不一定听。一旦它回「好的，我看到你正在打开 Excel」，这句话会原样弹到气泡里，
 * 比不说还糟——用户一眼就看出这是机器在复述任务。
 *
 * **宁可丢掉也不发**：返回空串就是不说话，门控下次还会再判断。
 *
 * 这个判断是工程取舍（E3），不是论文结论。
 */
export function looksLikeMeta(reply: string): boolean {
  const t = reply.trim().replace(/^["「『]+|["」』]+$/g, '').trim();
  if (t.length === 0) return true;
  // 开头是确认/客套（后面还跟着内容）
  if (/^(好的|当然|没问题|可以|明白|了解|收到|OK|Ok|ok)[，。！!,]/.test(reply.trim())) return true;
  // 自陈 AI 身份或能力限制
  if (/(作为一个?\s*AI|我是\s*AI|作为语言模型|我无法|我不能)/i.test(t)) return true;
  // 解释型开场：在分析任务而不是说话
  if (/^(这句话|我想说|根据|从窗口|从标题|我看到你正在|你正在)/.test(t)) return true;
  // 整句被引号包着（模型把自己当转述者）
  if (/^["「『].*["」』]$/.test(reply.trim())) return true;
  return false;
}
