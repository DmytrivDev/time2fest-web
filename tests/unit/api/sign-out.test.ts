/** «Вийти» діє одразу (2027-01-01): повільна, стара чи невдала відповідь сесії не повертає акаунт на сторінку. */
import { describe, expect, it, vi } from 'vitest';
import type { Session } from '@/lib/api/contracts/auth';
import { AUTH_URLS, createHttpAuth } from '@/lib/api/http/auth';

const GUEST: Session = { user: null, guestId: 'g1', hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const session = (s: Session) => json({ ok: true, value: s });
const SIGNED: Session = { ...GUEST, user: { id: 'u1', email: 'a@b.co', via: 'email', signedInAt: 1 }, hasPass: true, passOn: 'account', passSince: 1, owner: true };

describe('sign-out', () => {
  it('shows a guest before the next session answer and when that answer fails', async () => {
    let signedOut = false;
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const auth = createHttpAuth({
      fetch: (async (url: string) => {
        if (url === AUTH_URLS.signOut) {
          signedOut = true;
          return json({ ok: true, value: { success: true } });
        }
        if (url !== AUTH_URLS.session) return json({}, 503);
        if (!signedOut) return session(SIGNED);
        await gate;
        return json({}, 503);
      }) as never,
      transport: null as never,
    });
    expect((await auth.session()).ok).toBe(true);
    expect(auth.peek()?.user).not.toBeNull();
    const out = auth.signOut();
    await vi.waitFor(() => expect(auth.peek()?.user).toBeNull());
    expect(auth.peek()).toMatchObject({ hasPass: false, passOn: null, passSince: null });
    expect(auth.peek()?.owner).toBeUndefined();
    release();
    expect((await out).ok).toBe(true);
    expect(auth.peek()?.user).toBeNull();
  });

  it('ignores a session answer asked for before the sign-out, and tries a refused sign-out again', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let reads = 0;
    let outs = 0;
    const auth = createHttpAuth({
      fetch: (async (url: string) => {
        if (url === AUTH_URLS.signOut) return (outs += 1) === 1 ? json({}, 503) : json({ ok: true, value: {} });
        if (url !== AUTH_URLS.session) return json({}, 503);
        reads += 1;
        if (reads === 1) return session(SIGNED);
        if (reads === 2) {
          await gate;
          return session(SIGNED);
        }
        return session(GUEST);
      }) as never,
      transport: null as never,
    });
    expect((await auth.session()).ok).toBe(true);
    expect(auth.peek()?.user).not.toBeNull();
    const old = auth.session();
    expect((await auth.signOut()).ok).toBe(true);
    release();
    await old;
    expect(outs).toBe(2);
    expect(auth.peek()?.user).toBeNull();
  });
});
