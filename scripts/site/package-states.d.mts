export declare const FEST_PREFIX: string;
export declare const LIMITS: { files: number; fileBytes: number; headerRules: number; staticRedirects: number; dynamicRedirects: number };
export declare const SINGLE_FILES: string[];
export declare const DROPPED_FESTIVE_FILES: string[];
export declare function isStatePage(rel: string): boolean;
export declare function pagePathOf(rel: string): string | null;
export type HeaderRule = { pattern: string; headers: [string, string][] };
export declare function parseHeaders(text: string): HeaderRule[];
export declare function patternRegExp(pattern: string): RegExp;
export declare function mergeHeaders(
  preText: string,
  festText: string,
  festPagePaths?: string[],
): { text: string; rules: number; conflicts: string[] };
export type RedirectRule = { from: string; to: string; code: string };
export declare function parseRedirects(text: string): RedirectRule[];
export declare const PREFEST_ONLY_PAGES: RegExp;
export declare function mergeRedirects(
  preText: string,
  festText: string,
): { text: string; rules: RedirectRule[]; statics: number; dynamics: number; conflicts: string[]; dropped: string[] };
export declare function checkStatePairs(a: {
  prePages: string[];
  festPages: string[];
  preRedirects: RedirectRule[];
  festRedirects: RedirectRule[];
  rules: RedirectRule[];
}): string[];
export declare function seoLinks(html: string): { canonical: string | null; alternates: string[] };
export declare function seoDiff(path: string, preHtml: string, festHtml: string): string | null;
export declare function planPackage(
  preFiles: string[],
  festFiles: string[],
): {
  pre: string[];
  festMoved: { rel: string; to: string }[];
  festRoot: string[];
  same: string[];
  singles: string[];
  dropped: string[];
  manifest: { prefest: string[]; festive: string[] };
};
export declare function packageStates(opts: {
  prefestDir: string;
  festiveDir: string;
  outDir: string;
  manifestPath?: string;
  dryRun?: boolean;
}): { errors: string[]; warnings: string[]; stats: Record<string, number> };
export declare function parseArgs(argv: string[]): { prefest: string; festive: string; out: string; check: boolean };
