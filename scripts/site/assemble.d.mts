export declare const SITE_LOCALES: string[];
export declare const LEGAL_IDS: string[];
export type CopyOp = { from: string; locale: string | null; rel: string; to: string };
export declare function isPrunedLegal(rel: string): boolean;
export declare function assemblyPlan(
  exports: Record<string, string[]>,
  opts?: { publicFiles?: string[] },
): { copy: CopyOp[]; pruned: string[] };
export declare function listFiles(dir: string): string[];
export declare function applyPlan(
  plan: { copy: CopyOp[] },
  dirs: Record<string, string>,
  publicDir: string,
  outDir: string,
): void;
export declare function flattenSegmentPath(rel: string): string;
export declare function isSafeOutDir(out: string, root: string): boolean;
