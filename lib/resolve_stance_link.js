// 由 src/index.ts 的 apply() 拆出（resolveStanceLink → resolveStanceLinkImpl）。行为不变；
// 所有对外层作用域的引用都走 api（index.ts 里生成的依赖对象：普通绑定按值、let 用 getter/setter 保持活读写）。
// 这里 api 用 any 是为了机械搬迁不改语义；逻辑改动请优先回到具名模块里做。
export function resolveStanceLinkImpl(api, kind, id) {
    {
        try {
            switch (kind) {
                case 'fact':
                    return api.memory.get(id) !== undefined;
                case 'rule':
                    return api.playbook.get(id) !== undefined;
                case 'source':
                    return api.sources.get(id) !== undefined;
                case 'persona':
                    // 人格块是整块文本，**没有条目 id** —— 校验不了。
                    // 这里返回 true 是「无法证伪」，不是「确认有效」。要诚实：
                    // 用了 persona 这类链接时，报告里不会有 dangling，但也不代表它存在。
                    return true;
                default:
                    return false;
            }
        }
        catch {
            return false;
        }
    }
}
