# 认知引擎 · 完整模块流程图

> 依据：`src/` 下 **95 个模块**的全部头注释 + `index.ts` 实际挂载点（行号为 0.16.46）。
> 从**用户输入**开始，按数据流分层；每个模块都在图中出现至少一次。

---

## 0. 总览：五条数据流

```
                 ┌──────────────── 用户输入 ────────────────┐
                 ↓                                          │
  ① 理解层 ──→ ② 组装注入 ──→ 模型 ──→ ③ 工具执行 ──→ ④ 轮末结算
                 ↑                                          │
                 └──────── ⑤ 离线整合（睡眠期）←─────────────┘

  旁路：⑥ 面板/API  ← 读所有层；⑦ 存储层被所有层写
```

---

## 1. 用户输入 → 模型看到什么（主链）

```
┌─────────────────────────────────────────────────────────────────────────┐
│ 用户敲字 / 发图                                                          │
└────────────────────────────────┬────────────────────────────────────────┘
                                 ↓
┌────────────────────────── ① 理解层 ────────────────────────────────────┐
│                                                                         │
│  user_text        这真的是用户说的吗（滤掉运行时注入块）                  │
│        ↓                                                                │
│  session_watch    会话活动观察（turn-start / tool-call / turn-end /     │
│                    user-message 四类事件 → 说话频率调度）                │
│        ↓                                                                │
│  register         场合判定：干活 or 闲聊（决定注入多少）                  │
│        ↓                                                                │
│  correction       「你觉得不对」识别 ← 自动学习链的扳机                   │
│  ambiguity        歧义检测（Clarity Is Not Assumed, arXiv:2604.21505）    │
│  assumptions      假设台账（模型自己下的、用户没确认的假设）              │
│  notlearn         八类不学过滤器（拦掉不该学的）                          │
└────────────────────────────────┬────────────────────────────────────────┘
                                 ↓
┌───────────────── ② 组装注入层（index.ts:renderInjectedContext 3651）─────┐
│                                                                         │
│  记忆块                                                                  │
│    memory          TemporalMemoryStore（双时态主存储）                    │
│    retrieval       检索打分（词法，非向量）                              │
│    recall_guidance 召回结果解读层（告诉模型「这条为什么相关」）            │
│    context_note    CTX-13 模型自己的 context 注记                        │
│    segment         CTX-06 段落摘要（跨轮累积，压缩管不到）                │
│                                                                         │
│  准则块                                                                  │
│    playbook        准则本（含 transient / protected 分级）               │
│    distill         记忆 → 准则的提炼 + 使用标记                          │
│    events          准则事件日志（轻量事件溯源）                          │
│                                                                         │
│  人格块                                                                  │
│    persona         轻人格（不是角色扮演）：persona / human 两段 + 预算    │
│    persona_drift   PER-16 人格快照与偏移检测                             │
│    bias_audit      PER-22 人格偏差审计                                   │
│    style           S4 风格指纹 + 语域分桶                                │
│    voice           语感层：学「怎么说」不学「说什么」                     │
│    voice_source    从公开接口取语感样本（唯一取评论的入口）               │
│                                                                         │
│  立场块                                                                  │
│    stance          goal / prefer / forbid 三层判据                      │
│    boundary        PER-18 边界维护检查                                   │
│                                                                         │
│  知识与经验块                                                            │
│    topics          人定的主题键（不是自动聚类）                          │
│    entity          实体层（UNIFY-01）                                    │
│    entity_extract  从记忆粗抽实体名（D3）                                │
│    entity_inject   按实体聚合注入段（D4）                                │
│    wiki            主题 wiki（附注版）                                   │
│    wiki_incremental wiki 增量维护                                        │
│    episode_recall  E3 跨会话经验召回（verified+active，失败作警示）       │
│    skill           LRN-12a 技能层（match / render / recordOutcome）      │
│    skill_index     S1 技能索引 + SKILL.md 解析（本轮新增）               │
│    event_memory    StructMem 事件级结构化记忆（ACL 2026）                │
│    sediment        沉积层（落盘 + 哈希链 + 校验）                        │
│    sediment_judge  M1 语义判定层                                         │
│    conflict        M9-B 真冲突判定                                       │
│    contrast        LRN-10 对比证据（错例 + 时间相邻对例）                 │
│    verbatim        MEM-19 原文封存（核对摘要有没有写歪）                  │
│    gaps            知识缺口登记簿（「我不知道」）                         │
│                                                                         │
│  预算块（决定「放多少进去」）                                            │
│    round_budget    OPS-06 每轮成本上限 + 选择性花                        │
│    budget          S6 学习预算 + 五条停止信号                            │
│    effort          BUDGET-03 按用途挑推理档位                            │
│                                                                         │
│  输出：injection_log 快照（哪些准则、多少字）→ 同时供面板显示            │
└────────────────────────────────┬────────────────────────────────────────┘
                                 ↓
┌──────────────── 模型（DSH 宿主，非插件）────────────────────────────────┐
│  系统提示段 ← index.ts:10536  systemPrompt.text()                        │
│  隐藏注记   ← 同一份纯函数，面板显示与实际注入同源                        │
└────────────────────────────────┬────────────────────────────────────────┘
```

---

## 2. 模型干活：工具调用链

```
┌───────────────────── ③ 工具执行层 ──────────────────────────────────────┐
│                                                                         │
│  注册（index.ts 里 ctx.tools 注册）                                      │
│    tools         从 index.ts 拆出的工具实现（认知工具 11 个）             │
│    tool_when     TOOLS-01 条件注册判据（什么时候才挂这个工具）            │
│    cards         dshGo 原生工具卡                                        │
│                                                                         │
│  调用前                                                                  │
│    tool_risk     GUARD-03 风险分级（fetch / web_fetch / curl_get 等）     │
│                  → 高风险工具走 requireAuth                             │
│                                                                         │
│  调用后（tools/result 事件，两处订阅）                                   │
│    tool_signals  E2 工具结果 → 环境信号（成功/失败/路径提示）             │
│    （自动落库）  web_fetch 正文 → sources 账本 → 切块 → 异步提炼         │
│                  [0.16.37 新增；判定依据 result.value.body]              │
│                                                                         │
│  联网                                                                   │
│    web_fetch     L2 白名单抓取（唯一会主动联网的模块之一）                │
│    voice_source  唯一另一个联网点（取语感样本）                          │
│    deepresearch  「深研」：像子代理调研那样学，不是压成摘要               │
│    lookup_route  LRN-11 先查自己，再决定联网还是问人                      │
│    autolearn     「工作→不对→反思→联网学习→解决」的确定性零件             │
└────────────────────────────────┬────────────────────────────────────────┘
                                 ↓
```

---

## 3. 轮末结算（turn/end）

```
┌───────────────────── ④ 轮末结算层 ──────────────────────────────────────┐
│                                                                         │
│  证据固化                                                                │
│    injection_log   本轮注入了几条准则、多少字（与 token 一起落盘）        │
│    usage           用量账本（成本看板）                                  │
│    budget          预算消耗                                              │
│    audit           每次记忆变更写一行 JSONL（谁、何时、为什么）           │
│    read_failure    OPS-03 读失败的显式标记（不假装成功）                  │
│                                                                         │
│  经验沉淀                                                                │
│    episode         E1 跨会话经验台账（数据模型）                          │
│    episode_store   E1-2 存储层                                           │
│    success_trace   MAGE-02 成功轨迹（技能从这来的）                       │
│    repeat_pattern  LRN-18 重复工作模式检测                               │
│    self_check      从回复里找「说了但没做」的证据                         │
│                                                                         │
│  学习（默认关，要 config 打开）                                          │
│    reflection      DialecticalReflectionEngine 辩证反思（三段式）         │
│    learning        L3 三候选：事实 / 准则 / 技能（全部必须带外部锚）      │
│    candidate       M9-C 三路候选统一 + RRF 融合 + 检索充分性              │
│    admission       准入判定（移植 memoripy admission）                   │
│    bandit          MAGE-03 Thompson sampling 选技能                      │
│    autorevise      自动修订安全内核（先存档→改→标注→可回滚）             │
│    conflict        写入前真冲突判定                                      │
│    cpe             S5 回归闸门（改了不能变差）                           │
│    eval            四条评测原则（lm-evaluation-harness / SWE-bench /      │
│                    Inspect / promptfoo）                                 │
│    probes          P4-2 准入前试跑（practice probes）                    │
│    shadow          S6 shadow 试运行                                      │
│    ab_test         PER-23 人格效果 A/B                                   │
└────────────────────────────────┬────────────────────────────────────────┘
```

---

## 4. 离线整合（睡眠期 / 手动触发）

```
┌───────────────────── ⑤ 离线整合层 ──────────────────────────────────────┐
│                                                                         │
│    dreaming        离线整合第一版（纯规则，不调模型）                     │
│    distill         记忆 → 准则                                          │
│    skill           成功轨迹 → 技能（5 条现有技能都是这么来的）             │
│    skill_index     SKILL.md 导入 → pending 待审                         │
│    wiki_incremental wiki 增量维护                                        │
│    purge           CLN-06 按会话清派生数据                               │
│    backup          M0 备份 / 恢复                                        │
│    persist         原子 JSON 快照（所有落盘都走它）                       │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 5. 存储层（被所有层写）

```
┌───────────────────── ⑦ 存储层 ──────────────────────────────────────────┐
│                                                                         │
│   JSON / JSONL（零数据库依赖，用户红线）                                  │
│    persist     原子快照（先写临时 → rename）                             │
│    memory      双时态记忆（validFrom + recordedAt）                      │
│    sources     不可变来源账本（append-only + sha256 链）                  │
│    source_library  资料库：长文 → 可查知识                               │
│    source_note     来源提炼：讲什么 + 几条结论                           │
│    extract     L1 外部文本抽取                                          │
│    verbatim    MEM-19 原文封存                                          │
│    audit       审计 JSONL                                               │
│    events      准则事件                                                 │
│    sediment    哈希链 + 校验                                            │
│                                                                         │
│   落盘位置：~/.dsh/cognition-engine/                                    │
│     cognition-state.json        会话/注入状态                            │
│     cognition-sources.jsonl     来源账本（不可变）                       │
│     cognition-source-notes.json 来源提炼                                │
│     cognition-skills.json       技能                                    │
│     cognition-skill-imports.json 导入候选（pending）                     │
│     cognition-inbox.json        收件箱                                  │
│     cognition-autoarchive.log   自动落库诊断                            │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 6. 旁路：面板与 API

```
┌───────────────────── ⑥ 展示层 ──────────────────────────────────────────┐
│                                                                         │
│  服务端                                                                  │
│    views        从插件入口拆出的纯展示逻辑（状态 → 页面 JSON）            │
│    98 个 HTTP 路由（/cognition-engine/*）                                │
│    settings     少量运行时可改设置（注入方式等）                          │
│                                                                         │
│  客户端 client.js（5860 行，无构建步骤）                                  │
│    新面板 createNextPanel   ← rail 11 组 + 主从页                       │
│     注入 / 漫游 / 记忆 / 规则 / 经验 / 收件(资料库·学习候选) /           │
│     观察(沉淀·人格·超级代理) / 技能 / 诊断 / 设置                        │
│    旧面板（待撤，L8）                                                    │
│    输入框横条 createCognitionDock ← 每 4 秒轮询 /injected                │
│                                                                         │
│  轮询节奏                                                                │
│    /state      2 秒（计数）                                              │
│    /injected   4 秒（横条）                                              │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 7. 联动层

```
┌───────────────────── ⑧ 外部联动 ────────────────────────────────────────┐
│                                                                         │
│    pet_link             跟 dsh-pet 的联动（LINK-PET）                    │
│    pet_window_electron  桌面对话悬浮窗（Electron 源码内联）               │
│    pet_window_script    WPF 桌面对话窗脚本（内联）                        │
│    superagent           与 dsh-superagent 只读对接                        │
│    task_manager         LongHorizonTaskManager（长任务）                  │
│    task_memory          LINK-06 任务 ↔ 记忆互连（SEU 选择性使用）         │
│    brief                P5 任务简报生成（确定性版）                       │
│    agents_file          「人格 + 准则本」同步进 $DSH_HOME/AGENTS.md       │
│    proactive            主动发言闸门（默认不做）                          │
│    proactive_scan       S7 主动闸门接火                                  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 8. 基础设施（被所有层调用）

```
    util            通用工具
    read_failure    OPS-03 读失败显式标记
    persist         原子写
    audit           审计
    tool_risk       风险分级
    tool_when       条件注册
    settings        运行时设置
    self_check      自查
```

---

## 9. 一次完整回合的时序（按代码行号）

| 顺序 | 触发 | 模块 | 行号 |
|---|---|---|---|
| 1 | 用户发消息 | `session/event: user/message` | 4470 |
| 2 | | `turnTracker.appendUserText` + MOD-11 隐式正信号 | 4472-4487 |
| 3 | | `sessionWatcher.record` | 3456 |
| 4 | `agent/pre-step` | `recordLastUser`（读当前轮 messages） | 10888 |
| 5 | | `detectCompaction` + CTX-11 压缩补偿 | 10890-10913 |
| 6 | 组装系统提示 | `renderInjectedContext()` | 3651 |
| 7 | | 注入到 `systemPrompt.text()` | 10536 |
| 8 | 模型输出 | — | — |
| 9 | `tools/result` | `toolSignals.record`（E2） | 3474 |
| 10 | `tools/result` | 自动落库（web_fetch → sources） | 3491+ |
| 11 | `session/event: turn/end` | token 用量 + 注入条数落盘 | 4638-4659 |
| 12 | | `sessionWatcher` turn-end | 3447 |
| 13 | 异步 | 反思 / 学习 / 沉淀（若开启） | — |

---

## 10. 诚实标注：哪些是"有但不默认真跑"

| 模块 | 状态 |
|---|---|
| `reflection` / `learning` / `autolearn` | 默认关（`autoReflect` / 学习预算控制） |
| `proactive` / `proactive_scan` | 默认关（主动发言闸门） |
| `dreaming` | 需手动触发 |
| `voice_source` | 需手动取样本 |
| `deepresearch` | 需明确调用 |
| `ab_test` / `shadow` / `probes` | 实验性，未在主链 |
