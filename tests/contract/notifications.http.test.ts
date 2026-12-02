import { beforeAll } from 'vitest';
import { createHttpNotifications } from '@/lib/api/http/notifications';
import type { ProfileFetch } from '@/lib/api/http/profile';
import { describeDomain, type SuiteNotifInput } from './notifications.suite';

const BASE = process.env.T2F_SERVER_URL ?? '';
const ORIGIN = process.env.T2F_HTTP_ORIGIN ?? 'http://localhost:3000';

/** Minimal cookie jar by name (one host): stores `set-cookie`, drops deleted cookies. */
class Jar {
  private readonly cookies = new Map<string, string>();
  store(headers: Headers): void {
    for (const line of headers.getSetCookie()) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const maxAge = attrs.map((a) => /^\s*max-age=(-?\d+)/i.exec(a)?.[1]).find((v) => v !== undefined);
      if (value === '' || (maxAge !== undefined && Number(maxAge) <= 0)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function door(path: string, body: unknown, jar?: Jar): Promise<{ status: number }> {
  const headers: Record<string, string> = { origin: ORIGIN, 'content-type': 'application/json' };
  const cookie = jar?.header();
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  jar?.store(res.headers);
  return { status: res.status };
}

function makeSubject() {
  const jar = new Jar();
  const raw = async (input: string, init: { method: string; headers?: Record<string, string>; body?: string }) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers };
    const cookie = jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${BASE}${input}`, { method: init.method, headers, body: init.body });
    jar.store(res.headers);
    return res;
  };
  return {
    svc: createHttpNotifications({ fetch: raw as unknown as ProfileFetch, transport: null }),
    // Door `notif-create` (PA6) creates for the caller subject (cookie jar); the first call makes the guest session.
    async create(n: SuiteNotifInput) {
      const r = await door('/api/_test/notif-create', { kind: n.kind, key: n.key, params: n.params, href: n.href }, jar);
      if (r.status !== 200) throw new Error(`notif-create door ${r.status}`);
    },
  };
}

beforeAll(async () => {
  const r = await door('/api/_test/reset', {});
  if (r.status !== 200) throw new Error(`reset door ${r.status}`);
}, 60_000);

describeDomain('notifications (http)', { makeSubject, multiSubject: true });
