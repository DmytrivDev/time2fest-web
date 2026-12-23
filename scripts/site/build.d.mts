export declare const FLAVORS: Record<string, { env: Record<string, string>; out: string; domain?: boolean }>;
export declare function parseArgs(argv: string[]): {
  flavor: string;
  locales: string[];
  out: string;
  skipNext: boolean;
  keepParts: boolean;
};
export declare function writeDomainFiles(
  outDir: string,
  root?: string,
): { sitemap: number; redirects: number; dynamic: number; scenes: number; media: boolean };
