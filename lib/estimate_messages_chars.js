// 由 src/index.ts 的 apply() 拆出（estimateMessagesChars → estimateMessagesCharsImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function estimateMessagesCharsImpl(_api, messages) {
    {
        if (!Array.isArray(messages))
            return 0;
        let total = 0;
        for (const m of messages) {
            if (m === null || typeof m !== 'object')
                continue;
            const content = m.content;
            if (typeof content === 'string') {
                total += content.length;
                continue;
            }
            if (!Array.isArray(content))
                continue;
            for (const part of content) {
                if (typeof part === 'string') {
                    total += part.length;
                }
                else if (part !== null && typeof part === 'object') {
                    const text = part.text;
                    if (typeof text === 'string')
                        total += text.length;
                }
            }
        }
        return total;
    }
}
