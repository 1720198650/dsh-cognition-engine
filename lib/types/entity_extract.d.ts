/**
 * 从记忆内容里**粗抽**实体名（UNIFY-01 / D3）。
 *
 * ## 为什么是「粗抽」而不是「实体识别」
 *
 * 主流做法都靠语言模型：
 *
 * **Mem++（arXiv:2610.02002）**：
 * > `At ingest, Mem++ extracts entity-relation triples **with a language model**`
 *
 * **dsh-mneme（同生态项目）**：
 * > `LLM 抽取器（JSON 抽取 + resolveEntity 去重 + ...）`
 *
 * **我们零依赖，用不了。** 所以这里只做**模式匹配**，覆盖中文场景里
 * 「长得像实体」的几类词——覆盖率有限，但比不抽强。
 *
 * ## 为什么不抽也行（关键判断）
 *
 * **openclaw-hybrid-memory 的 Issue #154** 说明了现状的问题：
 * > `**Currently, graph edges are only created when the agent explicitly calls memory_link.**`
 *
 * 也就是「指望模型主动挂」在实践中不可靠——**它不会主动调**。
 *
 * 所以必须在写入时自动抽。**抽错比不抽的代价小**：
 * - 抽错 → 产生一个没人引用的垃圾实体，**不影响判断**
 * - 不抽 → 这条记忆永远挂不上实体，**实体层等于没有数据**
 *
 * ## 一条硬约束：只抽「明显是实体」的模式
 *
 * 宁可少抽，不要乱抽。所以只认这几类**有明确后缀/结构**的：
 *
 * | 类型 | 模式 | 例子 |
 * |---|---|---|
 * | 变电站 | `{中文}{数字}kV变` | 创业110kV变 |
 * | 房间/场所 | `{中文}楼` / `室` / `层` / `沟` / `门` | 主控楼、10kV高压室 |
 * | 编号设备 | `#?{数字}号{主变/开关/刀闸/电容器}` | #2主变 |
 * | 英文型号 | `{大写2+}{-数字}` | PM-170、MD-600A |
 *
 * **不抽**：普通名词、动词短语、一句话里随便抓的片段。
 */
import { type EntityKind } from './entity.ts';
/** 抽出来的一个实体提及。 */
export interface EntityMention {
    /** 原始写法（保留给人看） */
    name: string;
    /** 初步类型（`unknown` 表示没判出来） */
    kind: EntityKind;
    /** 命中哪种模式（审计/调试用） */
    pattern: string;
}
/**
 * 从一段文本里抽实体提及。
 *
 * 返回按**出现顺序**去重后的列表（同名只留第一次）。
 *
 * **上限 {@link MAX_MENTIONS_PER_TEXT}**：一条记忆里抽太多实体会让关联变得没意义
 * （什么都挂等于什么都没挂）。
 */
export declare function extractEntityMentions(text: string, limit?: number): EntityMention[];
/** 一条记忆最多挂几个实体。 */
export declare const MAX_MENTIONS_PER_TEXT = 3;
