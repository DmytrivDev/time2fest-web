export declare const SITE_ORIGIN: string;
export function localePath(locale: string, route: string): string;
export function openRoutes(locales: string[], countriesIndexed?: boolean, staticRoutes?: string[]): string[];
export function sitemapXml(
  locales: string[],
  countriesIndexed?: boolean,
  staticRoutes?: string[],
): { count: number; text: string };
export declare const FULL_SITE_DROPPED: Record<string, string>;
export declare const FULL_SITE_STATIC_ROUTES: string[];
export declare const MEDIA_CACHE_HEADERS: string;
export declare const SECURITY_HEADERS: string;
export function domainHeaders(text: string, opts?: { media?: boolean }): string;
export function robotsTxt(index: boolean): string;
export function redirectsFile(opts?: { fullSite?: boolean }): { count: number; dynamic: number; text: string };
export function headersForIndex(text: string): string;
