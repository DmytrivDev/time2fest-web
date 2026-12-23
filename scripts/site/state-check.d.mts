export declare function stripScripts(html: string): string;
export declare function pageState(html: string): 'prefest' | 'festive' | 'unknown';
export declare function sitemapPaths(xml: string): string[];
export declare function parentPaths(paths: string[]): string[];
export declare function parseArgs(argv: string[]): {
  base: string;
  state: string | undefined;
  concurrency: number;
  also: string[];
  parents: boolean;
  limit: number;
};
export type CheckResult = { path: string; status: number; state: string; location?: string | null; title?: string; required: boolean };
export declare function mismatch(r: CheckResult, want: string): string | null;
export declare function stateCheck(opts: {
  base: string;
  state: string;
  concurrency?: number;
  also?: string[];
  parents?: boolean;
  limit?: number;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
}): Promise<{ checked: number; prefest: number; festive: number; unknown: number; redirects: number; errors: number; mismatches: string[] }>;
