/**
 * SPEC-19 integration helpers (W10): item builders, subjects, JSON helpers over the auth harness.
 */
import { randomBytes } from 'node:crypto';
import type { Notif, NotifSettings } from '@time2fest/contracts';
import { expect } from 'vitest';
import type { NewNotif } from '../../src/notifications/ports';
import { buildAuthHarness, CookieJar, sessionOf, signIn, writeProbe, type AuthHarness } from '../support/authClient';
import { testEmail } from '../support/testEmail';

export { buildAuthHarness, CookieJar };
export type { AuthHarness };

export const runTag = randomBytes(3).toString('hex');
export const SEASON = `t19-${runTag}`;

export interface Who {
  jar: CookieJar;
  subject: string;
}

/** A new guest subject (a write creates it). */
export async function guest(h: AuthHarness, made: string[]): Promise<Who> {
  const jar = new CookieJar();
  const res = await writeProbe(h, { jar });
  expect(res.status).toBe(200);
  const subject = ((await res.json()) as { value: { subject: string } }).value.subject;
  made.push(subject);
  return { jar, subject };
}

export const emailOf = (label: string): string => testEmail(`n19-${label}-${runTag}`);

/** Signs `jar` in as `address` (guest data of the jar merges into the account); returns the account subject. */
export async function signedIn(h: AuthHarness, redis: Parameters<typeof signIn>[1], jar: CookieJar, address: string, made: string[]): Promise<string> {
  expect((await signIn(h, redis, jar, address)).status).toBe(200);
  const id = (await sessionOf(h, jar)).user?.id ?? '';
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  made.push(id);
  return id;
}

/** A `stamp` item of event `n` created at `at`. */
export function stampItem(n: number | string, at: number): NewNotif {
  return { id: `stamp:${SEASON}:e${n}`, kind: 'stamp', season: SEASON, params: { eventId: `e${n}`, flagCode: 'UA' }, href: '/passport/', flag: 'UA', createdAt: at };
}
export function liveItem(n: number | string, at: number): NewNotif {
  return { id: `live:${SEASON}:e${n}`, kind: 'live', season: SEASON, params: { eventId: `e${n}`, flagCode: 'UA', midnight: at + 900_000 }, href: '/live/', createdAt: at };
}
export function payItem(orderId: string, at: number): NewNotif {
  return { id: `pay:${SEASON}:${orderId}:paid`, kind: 'pay', season: SEASON, params: { change: 'paid', orderId }, href: '/pass/', createdAt: at };
}

export type Body<T> = { ok: boolean; value?: T; error?: { code: string; reason?: string } };

export async function getJson<T>(h: AuthHarness, path: string, jar?: CookieJar): Promise<{ status: number; body: Body<T>; res: Response }> {
  const res = await h.call(path, jar ? { jar } : {});
  return { status: res.status, body: (await res.json()) as Body<T>, res };
}

export const listOf = async (h: AuthHarness, jar: CookieJar): Promise<Notif[]> => (await getJson<{ items: Notif[] }>(h, '/api/me/notifications', jar)).body.value?.items ?? [];
export const settingsOf = async (h: AuthHarness, jar: CookieJar): Promise<NotifSettings> => (await getJson<NotifSettings>(h, '/api/me/notification-settings', jar)).body.value as NotifSettings;
