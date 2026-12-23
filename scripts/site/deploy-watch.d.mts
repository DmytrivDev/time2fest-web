export type WatchArgs = { origin: string; pages: string[]; durationS: number; intervalS: number; logFile: string | null; untilFile: string | null; builds: string[] };
export type KnownBuild = { id: string; files: Set<string> };
export declare function loadBuild(spec: string): KnownBuild;
export type Miss = { t: string; page: string; build: string | null; url: string; status: number };
export declare const DEFAULT_ORIGIN: string;
export declare function parseArgs(argv: string[]): WatchArgs;
export declare function buildIdOf(refs: string[], builds?: KnownBuild[]): string | null;
export declare function watchRound(o: { fetch: typeof globalThis.fetch; origin: string; pages: string[]; now?: () => Date; builds?: KnownBuild[] }): Promise<{ requests: number; misses: Miss[]; builds: Record<string, string | null> }>;
export declare function summarize(rounds: { requests: number; misses: Miss[] }[]): {
  rounds: number;
  requests: number;
  misses: number;
  notFound: number;
  urls: { url: string; statuses: number[]; count: number; first: string; last: string; pages: string[]; builds: string[] }[];
};
export declare function runWatch(
  argv: string[],
  deps?: { fetch?: typeof globalThis.fetch; log?: (s: string) => void; sleep?: (ms: number) => Promise<unknown>; now?: () => number },
): Promise<number>;
