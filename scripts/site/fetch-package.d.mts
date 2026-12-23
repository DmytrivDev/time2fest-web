export type FetchArgs = { run: string; out: string; dedupeAgainst: string | null; repo: string; dryRun: boolean };
export type Artifact = { name: string; id: number; size: number; expired: boolean };
export type Runner = (cmd: string, args: string[], opts?: { cwd?: string }) => Promise<{ code: number; stdout: string }>;
export declare const DEFAULT_REPO: string;
export declare const MARGIN_BYTES: number;
export declare const UNZIP_RATIO: number;
export declare const PARTS: { name: string; owns: (rel: string) => boolean }[];
export declare function parseArgs(argv: string[]): FetchArgs;
export declare function partOf(rel: string): string | null;
export declare function partSizes(dir: string): Record<string, number>;
export declare function spacePlan(
  artifacts: Artifact[],
  oldSizes: Record<string, number> | null,
  margin?: number,
): { rows: { name: string; id: number; zip: number; unpacked: number; need: number }[]; worstTotal: number };
export declare function dedupeAgainst(outDir: string, rels: string[], oldDir: string): { linked: number; linkedBytes: number; newBytes: number };
export declare function freeBytes(p: string): number;
export declare function fetchPackage(
  argv: string[],
  deps?: { run?: Runner; fetch?: typeof globalThis.fetch; log?: (s: string) => void; root?: string; env?: Record<string, string | undefined>; free?: (p: string) => number; tar?: string; margin?: number },
): Promise<number>;
