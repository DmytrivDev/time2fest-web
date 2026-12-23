import type { LiveRecord } from './deploy-steps.mjs';
export declare function makeRecord(dir: string, o: { env: 'rehearsal' | 'production'; workerCommit: string }): Promise<LiveRecord>;
export declare function checkRecord(rec: unknown, o: { env: 'rehearsal' | 'production'; fetch?: typeof globalThis.fetch }): Promise<{ ok: boolean; reason: string }>;
export declare function addWranglerReads(rec: LiveRecord, dir: string): { ok: true; rec: LiveRecord; added: string[] } | { ok: false; reason: string };
