export declare function logSegmentOutcomeImpl(api: any, rec: {
    sessionId: string;
    turnFrom: number;
    turnTo: number;
    texts: number;
    outcome: 'ok' | 'skip-short' | 'skip-range' | 'skip-transcript' | 'llm-error' | 'parse-failed' | 'ingest-error';
    reason?: string;
    rawHead?: string;
}): void;
