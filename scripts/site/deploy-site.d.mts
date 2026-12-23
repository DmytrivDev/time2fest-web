export type RunResult = { code: number; stdout: string };
export type Runner = (cmd: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; capture?: boolean }) => Promise<RunResult>;
export declare const REHEARSAL_ORIGIN: string;
export declare const PRODUCTION_ORIGIN: string;
export declare const FULL_SITE_TAG: string;
export declare const DEFAULT_PACKAGE: string;
export declare const PRODUCTION_WORKER: string;
export declare function parseArgs(argv: string[]): {
  packageDir: string | null;
  rehearsalOnly: boolean;
  allowBranch: boolean;
  dryRun: boolean;
  takeFrom: string | undefined;
  previous: { rehearsal?: string; production?: string };
  previousRecord: { rehearsal?: string; production?: string };
  productionOnly: boolean;
  singleStep: boolean;
  previousWorkerCommit: string | undefined;
  toolingAhead: boolean;
};
export declare function countryPathOf(dir: string): string;
export declare function smokeOnce(
  fetch: typeof globalThis.fetch,
  origin: string,
  o: { hash: string; hostClass: 'rehearsal' | 'production'; countryPath: string; full: boolean },
): Promise<{ ok: boolean; lines: string[]; servedHash: string | null }>;
export declare function deploySite(
  argv: string[],
  deps?: {
    run?: Runner;
    fetch?: typeof globalThis.fetch;
    env?: NodeJS.ProcessEnv;
    log?: (s: string) => void;
    err?: (s: string) => void;
    sleep?: (ms: number) => Promise<unknown>;
    checkDomainHolders?: (o: { worker: string; hosts: string[]; zone?: string; takeFrom?: string; token: string; account: string; fetch: typeof globalThis.fetch }) => Promise<{ ok: true; taken: string[] } | { ok: false; message: string }>;
    root?: string;
    moratorium?: string;
    attempts?: number;
    stateDir?: string;
    now?: () => number;
  },
): Promise<number>;
