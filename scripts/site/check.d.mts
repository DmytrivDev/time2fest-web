export declare const PAGE_PATHS: string[];
export declare const PRIVATE_PATHS: string[];
export declare const ALLOWED_EXTRA_PAGES: string[];
export declare const CYRILLIC_ALLOW: string[];
export declare const DATA_STRINGS: string[];
export declare function stripUrls(html: string): string;
export declare function linkSets(html: string): { canonical: string[]; alternate: string[] };
export declare function pageMeta(html: string): { lang: string | null; title: string; description: string; robots: string };
export declare function headTags(html: string): { og: string[]; ld: string[] };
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
    /** NFR-1 constructs cut out before the search (default CONTEXT_EXCEPTIONS). */
    contextExceptions?: { source: string; context: RegExp }[];
    /** AC-30 story comparison: only for the integration build (catalog from the API); `prod` exports a client shell. */
    storyCheck?: boolean;
    /** SPEC-22b M2: the build for the domain (`--flavor prod`) — open pages indexable, domain files present. */
    index?: boolean;
    /** Open pages (path without locale) that must be indexable when `index` is set. */
    openPaths?: string[];
    zoneCountries?: { urlSlug: string; main: string; pages: string[] }[];
    openZonePages?: string[];
  },
): string[];
export declare const CONTEXT_EXCEPTIONS: { source: string; context: RegExp }[];
export declare function withoutExceptions(text: string, exceptions?: { source: string; context: RegExp }[]): string;
export declare function chunkStringsFrom(
  catalogs: Record<string, unknown>,
  opts?: { owners?: string[]; count?: number; minLen?: number },
): Record<string, string[]>;
