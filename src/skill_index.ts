/**
 * src/skill_index.ts — 技能索引与 SKILL.md 导入
 *
 * 设计依据（均已入库）：
 *   [src-93] Voyager（arXiv:2305.16291）：skill library 的价值在「存 + 取」，技能应是
 *            temporally extended / interpretable / compositional 的结构，不是一段说明文字。
 *   [src-94] Vercel State of agent skills：skills.sh 七个月 100 万 skill / 2.8 亿安装
 *            ——**skill 不缺，缺的是「该用哪个」和「能不能信」**。所以这里不做批量下载。
 *   [src-95] Claude Agent Skills 规范：frontmatter 的 `description`（≤1024 字符）是
 *            auto-discovery 的输入；官方规范自带「人工审查清单」。
 *   [src-96] Cross-Domain Transfer：只按关键词做跨域检索会 negative transfer，
 *            需要同时编码「表层特征」与「领域无关结构」。
 *
 * 本模块只做两件事：
 *   1. 解析 SKILL.md（frontmatter + 步骤）→ 转成插件内部的 Skill 形状；
 *   2. 给出索引视图（现有技能 + 导入候选 + 审查状态）。
 *
 * 不做：联网批量抓 skills.sh；自动信任任何外部技能。
 * 零依赖：纯字符串解析 + JSON。
 */

/** SKILL.md frontmatter 里我们关心的字段（其余保留原始 name/description）。 */
export interface SkillManifest {
  /** frontmatter name；规范要求 ≤64 字符、小写字母数字连字符。 */
  name: string;
  /** frontmatter description；规范要求 ≤1024 字符，用于「什么时候该用它」。 */
  description: string;
  /** 正文拆出来的步骤（按 ## 标题或有序列表项）。 */
  steps: string[];
  /** 正文字符数，用来判断是不是空壳。 */
  bodyChars: number;
  /** 解析过程中的问题（缺字段、name 不合规等）。 */
  problems: string[];
}

/** 索引里的一条：来源 + 审查状态 + 是否与已有技能冲突。 */
export interface SkillIndexEntry {
  id: string;
  name: string;
  description: string;
  steps: number;
  source: 'plugin' | 'imported';
  /** 从成功轨迹蒸馏来的次数（插件自有技能才有）。 */
  pulls?: number;
  /** Beta 后验均值，仅插件自有技能有值。 */
  successRate?: number;
  review: 'approved' | 'pending' | 'rejected';
  conflictsWith?: string;
  importedAt?: number;
  note?: string;
}

const NAME_RE = /^[a-z0-9-]{1,64}$/;
const DESC_MAX = 1024;

/**
 * 解析一份 SKILL.md。
 *
 * 只认最朴素的 YAML frontmatter（`---` 包起来的 key: value），不引 YAML 库——
 * 技能文件里实际只用到 name/description 这类扁平字段，为它拉一个解析器不值得。
 */
export function parseSkillMarkdown(raw: string): SkillManifest {
  const text = String(raw ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const problems: string[] = [];
  let name = '';
  let description = '';
  let body = text;

  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (fm !== null) {
    body = text.slice(fm[0].length);
    for (const line of fm[1]!.split('\n')) {
      const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (m === null) continue;
      const key = m[1]!.toLowerCase();
      // 去掉包裹引号与行尾注释
      let value = m[2]!.trim().replace(/^["']|["']$/g, '').replace(/\s+#.*$/, '');
      if (key === 'name') name = value;
      if (key === 'description') description = value;
    }
  } else {
    problems.push('没有 frontmatter（规范要求 name + description）');
  }

  if (name.length === 0) problems.push('缺 name');
  else if (!NAME_RE.test(name)) problems.push('name 不合规（应 ≤64 字符、小写字母/数字/连字符）');
  if (description.length === 0) problems.push('缺 description（模型靠它判断何时用）');
  else if (description.length > DESC_MAX) problems.push(`description 超长（${description.length} > ${DESC_MAX}）`);

  // 步骤提取：优先 ## 小标题，其次有序/无序列表项
  const steps: string[] = [];
  const byHeading = body.split('\n').filter((line) => /^##\s+\S/.test(line.trim())).map((line) => line.trim().replace(/^##\s+/, ''));
  if (byHeading.length >= 2) {
    steps.push(...byHeading);
  } else {
    for (const line of body.split('\n')) {
      const m = /^\s*(?:[-*+]|\d+[.)])\s+(\S.*)$/.exec(line);
      if (m !== null) steps.push(m[1]!.trim());
      if (steps.length >= 12) break; // 与 SKILL_STEPS_CAP 对齐
    }
  }
  if (steps.length === 0) problems.push('正文里没找到可用的步骤（## 标题或列表项）');

  return {
    name,
    description,
    steps,
    bodyChars: body.trim().length,
    problems,
  };
}

/** 名字归一化，用于冲突检测（忽略大小写与分隔符差异）。 */
export function normalizeSkillName(name: string): string {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

/**
 * 冲突检测：新导入的技能与已有技能是否同名/同职责。
 *
 * 只判名字与 description 的字符重合度，不调模型——这一层要的是「快且可解释」，
 * 深判留给人工审查（[src-95] 官方清单）。
 */
export function findConflict(
  candidate: { name: string; description: string },
  existing: Array<{ id: string; name: string; description?: string }>,
): string | undefined {
  const candName = normalizeSkillName(candidate.name);
  if (candName.length === 0) return undefined;
  for (const item of existing) {
    if (normalizeSkillName(item.name) === candName) return item.id;
  }
  // description 高度重合（前 24 字相同）也算冲突苗头
  const head = (s: string | undefined): string => String(s ?? '').trim().slice(0, 24);
  const candHead = head(candidate.description);
  if (candHead.length >= 8) {
    for (const item of existing) {
      if (head(item.description) === candHead) return item.id;
    }
  }
  return undefined;
}
