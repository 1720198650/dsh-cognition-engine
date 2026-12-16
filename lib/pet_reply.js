// 由 src/index.ts 的 apply() 拆出（petReply → petReplyImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export async function petReplyImpl(api, userText) {
    {
        // 失败原因记进审计，别再静默吞掉（2026-12-05 网关重启导致全部兜底、查不出来）。
        const fail = (reason) => {
            try {
                api.audit.append({ op: 'pet-reply.failed', subject: 'petReply', detail: reason.slice(0, 180), origin: 'pet_window' });
            }
            catch {
                /* 记不上就算了 */
            }
            return '';
        };
        try {
            const model = api.resolveModel();
            if (model.provider.length === 0 || model.model.length === 0) {
                return fail(`模型没配：provider="${model.provider}" model="${model.model}"`);
            }
            const llm = api.ctx.get?.('llm');
            if (llm === undefined || typeof llm.stream !== 'function')
                return fail('llm 服务不可用');
            let personaText = '';
            try {
                personaText = api.persona.render();
            }
            catch {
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
            if (api.petLink.source === 'session') {
                try {
                    sessionContext = api.sessionWatcher.peekContext();
                }
                catch {
                    /* 取不到就当没有 */
                }
            }
            else {
                try {
                    windowTitle = api.cleanWindowTitle(await api.readActiveWindow());
                }
                catch {
                    /* 读不到就当没有 */
                }
            }
            let voiceText = '';
            try {
                voiceText = api.voice.render(200, 2);
            }
            catch {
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
            let historyLines = [];
            try {
                historyLines = api.buildHistoryLines(api.readPetMessages(), userText, 8);
            }
            catch {
                /* 读不到历史就当新对话 */
            }
            const parts = [];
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
            parts.push('【你确实有的能力】（别否认，也别假装有清单外的）', api.petLink.source === 'session'
                ? '1. 能读到他**正在跑的 DSH 会话活动**：哪一轮跑了多久、调了什么工具、哪一步挂了——但看不到屏幕画面，也看不到对话正文；'
                : '1. 能读到用户当前活动窗口的标题——所以你知道他大概在用什么软件，但看不到屏幕内容；', '2. 能记住他说过的话（记忆库已经在攒）；', '3. 说话会带上他教给你的语感；', '4. 会在门控放行时主动说一句话（他不在窗口前也可能看到）。', '5. 可以用表情符号和语气词——真实聊天里没人只用书面语。', '', '【你没有的】（问到就直接说没有，别绕）', '- 看不到屏幕画面、读不到他的文件、不能操作他的电脑；', '- 不知道你没被告诉的事——不知道就说不知道，不要编一个像样的理由。', '');
            // 示例对话（mes_example，照 SillyTavern 卡 V2/V3 的字段做法）。
            //
            // **为什么加这个**：之前只写抽象规则（「说人话」「20 字以内」），
            // 模型照样端出「行，那就不端着——你说事儿，我干活」。
            // SillyTavern 的角色卡把 `mes_example` 单列一个字段，就是因为
            // **给例子比讲规则有效**——例子同时交代了长度、语气、标点习惯。
            //
            // 例子里的句子取自 LCCC 真实对话的语感（短、随口、有语气词），
            // 不是编的漂亮话。
            parts.push('【别人说话的样子】（学这个调子，别照抄内容）', '用户：在干嘛', '你：改代码呢 🛠️', '用户：今天好累啊', '你：那早点睡 😪', '用户：你觉得这个方案行吗', '你：能跑，但那个边界我没想清', '用户：你能看到我屏幕吗', '你：能看到你在用什么软件，画面看不到 👀', '用户：这条回复不像人', '你：哪不像', '用户：太机械了', '你：那你给个样子，我照着说', '', '表情和语气词：偶尔用（一半的话带一点就行），别每条都堆；', '用「😪」「👀」「哈」「啊」这种自然的，不要「😊😊😊」这种堆的。');
            parts.push('【此刻】这是闲聊，不是工作汇报、不是接任务、不需要表态。', 
            // 上下文注入：按模式给不同内容。
            // **别解释「你怎么知道的」**——一说「通过读取窗口标题」就露馅成机器。
            sessionContext.length > 0 && sessionContext !== '（最近没什么动静）'
                ? '（你看到他在 DSH 里刚干的活是：\n' +
                    sessionContext +
                    '\n需要时可以顺口提一句，别硬塞，也别解释你怎么看到的。）'
                : windowTitle.length > 0
                    ? '（你能看到他现在的活动窗口是「' + windowTitle + '」。需要时可以顺口提一句，别硬塞，也别解释你怎么看到的。）'
                    : '', '用户随口对你说：' + userText, '', '用一句话回。要求：', '1. 像跟朋友在微信上那样随便，别端着；', 
            // 这条是 2026-12-01 补的：用户说「这条回复不像人了」，
            // 它却继续答上一个「在吗」——完全没接住评论。人不这样接话。
            '2. **接住他最后说的那句话**。如果他在评价你（「不像人」「太机械」），', '   就直接回应这个评价（「哪不像」「那你教教我」），不要回去答更早的问题；', '3. **不要**表决心（「我干活」「交你看结果」「不端着」这类）；', '4. **不要**承诺、不要说「有什么可以帮你」；', '5. **不要**总结、不要列点、不要汇报状态；', '6. 可以吐槽、可以反问、可以只回半句甚至一个语气词——真实聊天经常很短；', '7. 一般 20~30 字；**别为了短而短**，该说清楚就说清楚；', '8. **只输出那句话本身**，不加引号、不加旁白。');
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
                if (chunk.type === 'text-delta' && typeof chunk.text === 'string')
                    text += chunk.text;
                if (text.length > 400)
                    break;
            }
            const out = text.replace(/\s+/g, ' ').trim();
            if (out.length === 0)
                return fail('模型返回空（可能网关没起或超时）');
            return out;
        }
        catch (error) {
            return fail('异常：' + api.messageOf(error));
        }
    }
}
