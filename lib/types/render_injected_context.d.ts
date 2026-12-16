import type { Violation } from './self_check.ts';
export declare function renderInjectedContextImpl(api: any): {
    /** **只放低频变化的内容**（立场/语感/缺口）——它进 system prompt，必须稳定。 */
    text: string;
    /**
     * **高频变化的内容**（准则本/资料提示/语用模式/假设台账）——它走 hidden note 进 messages。
     *
     * 为什么必须分开（CTX-02）：
     *   Linger 原文 `The summary travels as a hidden note on a message, never in the
     *   system prompt, so a new memory does not invalidate the prompt cache`。
     *   我们原来的 text 里含 `library.search(lastUserText)`、`topics.match(lastUserText)`，
     *   意味着**每轮 system prompt 都在变 → prompt cache 每轮失效**。
     *   cache hit $0.003 vs miss $0.15 / 1M（50 倍差），这不是优化项，是账。
     */
    dynamicText: string;
    source: 'playbook' | 'digest' | 'none';
    /** 本轮实际写进提示的准则 id（给轮次跟踪用）。 */
    ruleIds: string[];
    /** 本轮注入的总字符数（含缺口段）。 */
    chars: number;
    /**
     * 本轮动态段里**读到**的自查提醒所对应的违规快照。渲染不清空它——
     * 由 pre-step 的 submit 点在真正接受本轮之后消费（见 commitInjectedStep）。
     */
    noticeViolations: Violation[];
};
