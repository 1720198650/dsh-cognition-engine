/**
 * src/rsi_tests.ts — S14A 新增模块的确定性夹具/自动触发测试
 * 由 src/test.ts 在 main() 末尾调用 registerRsiTests(test)。
 * 全部使用临时目录与本地夹具，不联网、不调真实模型。
 */
type TestFn = (name: string, fn: () => void | Promise<void>) => Promise<void>;
/** 收集 RSI 夹具测试定义；由 src/test.ts 逐条以字面 `await test(` 注册（保持 check-docs 计数一致）。 */
export declare function buildRsiTests(): Promise<Array<{
    name: string;
    fn: () => void | Promise<void>;
}>>;
export declare function registerRsiTests(test: TestFn): Promise<void>;
export {};
