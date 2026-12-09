export declare const PAGE_PATHS: string[];
export declare const PRIVATE_PATHS: string[];
export declare const ALLOWED_EXTRA_PAGES: string[];
export declare const CYRILLIC_ALLOW: string[];
export declare const DATA_STRINGS: string[];
export declare function stripUrls(html: string): string;
export declare function linkSets(html: string): { canonical: string[]; alternate: string[] };
export declare function pageMeta(html: string): { lang: string | null; title: string; description: string; robots: string };
export declare function storyText(html: string): string | null;
export declare function controlStringsFrom(
  catalogs: Record<string, unknown>,
  opts?: { namespaces?: string[]; count?: number },
): Record<string, string[]>;
export declare function checkOutput(
  outDir: string,
  cfg: {
    countries: { slug: string; urlSlug?: string }[];
    pages?: string[];
    privatePaths?: string[];
    locales?: string[];
    prelaunchDir?: string;
    controlStrings?: Record<string, string[]>;
    dataStrings?: string[];
  },
): string[];
export declare function chunkStringsFrom(
  catalogs: Record<string, unknown>,
  opts?: { owners?: string[]; count?: number; minLen?: number },
): Record<string, string[]>;
