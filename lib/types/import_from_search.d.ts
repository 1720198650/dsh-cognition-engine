import type { AutoLearnRecord } from './autolearn.ts';
export declare function importFromSearchImpl(api: any, text: string, reason: AutoLearnRecord['reason']): Promise<{
    queries: string[];
    imported: AutoLearnRecord['imported'];
    failed: AutoLearnRecord['failed'];
    provider: string | null;
    /** LRN-11：这次的检索路由（local 用本地 / web 联网 / ask 问人）。 */
    route?: 'local' | 'web' | 'ask';
    routeReason?: string;
    localAnswer?: {
        id: string;
        content: string;
        similarity: number;
    };
    hint?: string;
}>;
