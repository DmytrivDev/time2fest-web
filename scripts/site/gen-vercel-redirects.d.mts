export interface VercelRedirect {
  source: string;
  destination: string;
  permanent: boolean;
}
export function demoZoneRedirects(): VercelRedirect[];
export function withZoneRedirects<T extends { redirects?: VercelRedirect[] }>(json: T, zone?: VercelRedirect[]): T;
