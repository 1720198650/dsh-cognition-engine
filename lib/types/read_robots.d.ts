import type { FetchPolicy, RobotsRules } from './web_fetch.ts';
export declare function readRobotsImpl(api: any, origin: string, host: string, policy: FetchPolicy): Promise<RobotsRules>;
