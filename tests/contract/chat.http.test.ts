import { afterAll, beforeAll } from 'vitest';
import { createHttpChat } from '@/lib/api/http/chat';
import { createHttpProfile, type ProfileFetch } from '@/lib/api/http/profile';
import type { ChatService } from '@/lib/api/contracts/chat';
import type { ProfileService } from '@/lib/api/contracts/profile';
import type { RoomId } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { describeDomain, type ChatSuiteCtx } from './chat.suite';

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
      const gone = value === '' || (maxAge !== undefined && Number(maxAge) <= 0);
      if (gone) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function door<T>(path: string, body: unknown, jar?: Jar): Promise<{ status: number; value?: T }> {
  const cookie = jar?.header();
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  jar?.store(res.headers);
  const json = (await res.json().catch(() => null)) as { value?: T } | null;
  return { status: res.status, value: json?.value };
}

async function mustDoor<T>(path: string, body: unknown, jar?: Jar): Promise<T | undefined> {
  const r = await door<T>(path, body, jar);
  if (r.status !== 200) throw new Error(`${path} door ${r.status}`);
  return r.value;
}

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
let n = 0;
let clockNow = Date.UTC(2026, 11, 31, 12, 0, 0);

async function clockTo(ms: number): Promise<void> {
  await mustDoor('/api/_test/clock', { at: ms, frozen: true });
  clockNow = ms;
}

interface Client {
  jar: Jar;
  profile: ProfileService;
}
const clients = new WeakMap<ChatService, Client>();

function makeService(): ChatService {
  const jar = new Jar();
  const raw = async (input: string, init: { method: string; headers?: Record<string, string>; body?: string }) => {
    const headers: Record<string, string> = { origin: ORIGIN, ...init.headers };
    const cookie = jar.header();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(`${BASE}${input}`, { method: init.method, headers, body: init.body });
    jar.store(res.headers);
    return res;
  };
  const profile = createHttpProfile({ fetch: raw as unknown as ProfileFetch, transport: null, navigate: () => {}, currentPath: () => '/account/' });
  const svc = createHttpChat({ fetch: raw as unknown as ProfileFetch, transport: null });
  clients.set(svc, { jar, profile });
  return svc;
}

const rooms: RoomId[] = [...new Set(getData().events.map((e) => e.countryIso))].slice(0, 7).map((iso) => `country:${iso}` as RoomId);

const ctx: ChatSuiteCtx = {
  rooms: () => rooms,
  now: () => clockNow,
  advance: (ms) => clockTo(clockNow + ms),
  async giveNick(svc) {
    const nick = `H${run}${n++}`.slice(0, 20);
    const r = await clients.get(svc)!.profile.update({ nick, flagCode: 'UA' });
    if (!r.ok) throw new Error(`profile.update → ${r.error.code}/${r.error.reason ?? ''}`);
    return nick;
  },
  async seed(room, texts) {
    const messages = texts.map((text, i) => ({ text, nick: 'Emma', flagCode: 'GB', createdAt: clockNow - (texts.length - i) * 1_000 }));
    const v = await mustDoor<{ ids: string[] }>('/api/_test/chat/seed', { room, messages });
    return v?.ids ?? [];
  },
  async setSlow(room, seconds) {
    await mustDoor('/api/_test/chat/slow', { room, seconds });
  },
  async setChatOpen(open) {
    await mustDoor('/api/_test/site', { action: 'switch', key: 'chat', value: open, mode: 'manual' });
  },
  async ban(svc) {
    await mustDoor('/api/_test/rights/ban', { kind: 'device', subject: 'current' }, clients.get(svc)!.jar);
  },
  canBan: true,
  serverRules: true,
  pushes: false, // no realtime transport in the contract run (`transport: null`)
  canReport: true,
  held: {
    // The next moderation answer is "review" (middle of the chat thresholds): the next send is held and queued.
    async holdNext() {
      await mustDoor('/api/_test/chat/ai', { verdict: 'review', next: 1 });
    },
    async verdict(_room, id, verdict) {
      await mustDoor('/api/_test/chat/ai', { decide: { messageId: id, action: verdict === 'release' ? 'restore' : 'hide' } });
    },
  },
  translate: {
    async givePass(svc) {
      const email = `t2f-http-chat-${run}-${n++}@t2f.test`;
      await mustDoor(
        '/api/_test/rights/pass-grant',
        { holder: { device: 'current', paymentEmail: email }, source: 'purchase', grantRef: `chat-http-${run}-${n++}` },
        clients.get(svc)!.jar,
      );
    },
    async exhaustCeiling(on) {
      await mustDoor('/api/_test/chat/ai', { ceiling: on ? 'exhausted' : 'lifted' });
    },
  },
};

beforeAll(async () => {
  await mustDoor('/api/_test/reset', {});
  await clockTo(clockNow);
}, 90_000);

afterAll(async () => {
  await door('/api/_test/site', { action: 'switch', key: 'chat', value: true, mode: 'manual' });
  await door('/api/_test/clock', { at: Date.now(), speed: 1, frozen: false });
});

describeDomain('chat (http)', makeService, ctx);
