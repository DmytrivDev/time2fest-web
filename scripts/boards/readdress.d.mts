export declare function slugMap(
  countries: { countries?: { slug: string; iso: string }[] },
  prelaunch: { countries?: Record<string, { urlSlug?: string }> },
): Record<string, string>;
export declare function readdressPath(value: unknown, prefix: string, slugs: Record<string, string>): unknown;
export declare function readdressManifest<T>(node: T, prefix: string, slugs: Record<string, string>, key?: string | null): T;
