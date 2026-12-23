import type { PackageId } from './package-id.mjs';
export type Carried = { path: string; sha256: string; fromPackageId: string };
export type WorkerKind = 'edge' | 'prelaunch';
export type LiveRecord = {
  version: number;
  env: string;
  worker: WorkerKind;
  step: 0 | 1 | 2;
  deployedAt: string;
  packageId: PackageId;
  files: Record<string, string>;
  carried: Carried[];
};
type Next = { id: PackageId; files: Map<string, string> };
export declare const STATE_DIR: string;
export declare const RECORD_VERSION: number;
export declare const ASSET_LIMITS: { files: number; fileBytes: number };
export declare const WAIT_ROUNDS: number;
export declare const WAIT_INTERVAL_MS: number;
export declare const WAIT_TIMEOUT_MS: number;
export declare const SETTLE_MS: number;
export declare const SAMPLE_SIZE: number;
export declare function isStatic(rel: string): boolean;
export declare function envDir(stateDir: string, env: string): string;
export declare function liveDir(stateDir: string, env: string): string;
export declare function readRecord(stateDir: string, env: string): LiveRecord | null;
export declare function writeRecord(stateDir: string, rec: LiveRecord): void;
export declare function servedFiles(rec: LiveRecord): Map<string, string>;
export declare function composeStep1(live: LiveRecord, next: Next): { ok: true; add: Carried[]; carried: Carried[] } | { ok: false; errors: string[] };
export declare function composeStep2(live: LiveRecord, next: Next): { ok: true; carried: Carried[] } | { ok: false; errors: string[] };
export declare function checkLimits(entries: { path: string; size: number }[], limits?: { files: number; fileBytes: number }): string[];
export declare function materialize(dir: string, sources: Array<[string, string]>, written?: Record<string, string>): { files: number; linked: number; copied: number; copiedBytes: number };
export declare function carriedFileBody(packageSha: string, carried: Carried[]): string;
export declare function verifyComposite(dir: string, o: { packageId: PackageId; carried: Carried[] }): { ok: true; files: Map<string, string> } | { ok: false; reason: string };
export declare function relinkIdentical(live: string, liveFiles: Map<string, string>, next: string, nextFiles: Map<string, string>): { relinked: number; bytes: number };
export declare function recordLive(
  stateDir: string,
  o: { env: string; worker: WorkerKind; step: 0 | 2; dir: string; packageId: PackageId; files: Map<string, string>; now?: () => Date },
): LiveRecord;
export declare function promote(stateDir: string, stepDir: string, rec: LiveRecord): void;
export declare function sizesOf(dir: string): { path: string; size: number }[];
export declare function ownFilesOf(dir: string): string[];
export declare function staticRefs(text: string): string[];
export declare function pickSample(paths: string[], n?: number): string[];
export declare function waitFor200(o: {
  fetch: typeof globalThis.fetch;
  origin: string;
  paths: string[];
  rounds?: number;
  intervalMs?: number;
  timeoutMs?: number;
  sleep: (ms: number) => Promise<unknown>;
  now?: () => number;
  concurrency?: number;
}): Promise<{ ok: boolean; rounds: number; checks: number; failures: string[]; elapsedMs: number }>;
export declare function verifyAgainstLive(o: { fetch: typeof globalThis.fetch; origin: string; dir: string; pages?: string[] }): Promise<{ ok: true; checked: number } | { ok: false; reason: string }>;
