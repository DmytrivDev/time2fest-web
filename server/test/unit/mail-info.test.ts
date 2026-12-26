/** Letters from `info@time2fest.com` (owner decision 2026-12-26): only through the fallback, never at the cost of sign-in codes. */
import { describe, expect, it } from 'vitest';
import type { MailMessage, MailTransport, MailTransportResult } from '../../src/mail/ports';
import { createMailService } from '../../src/mail/service';
import { INFO_MAILBOX, streamerApprovedMail } from '../../src/mail/templates/streamerApproved';
import { createMemoryStore } from '../../src/adapters/redis';

const LINK = 'https://time2fest.com/uk/streamer/ABCD2345';
const app = { id: 'a'.repeat(32), name: 'Олена <b>$&', channelName: 'Nova & Co', email: 'nova@example.com', locale: 'uk' as const };
const letter = streamerApprovedMail({ app, link: LINK });

function setup(answer: MailTransportResult | (() => MailTransportResult) = { ok: true }, fallbackCeiling = 10, withFallback = true) {
  const sent = { primary: [] as MailMessage[], fallback: [] as MailMessage[] };
  const via = (name: 'primary' | 'fallback', r: typeof answer): MailTransport => ({ send: async (m) => (sent[name].push(m), typeof r === 'function' ? r() : r) });
  const alarms: string[] = [];
  const service = createMailService({
    primary: via('primary', { ok: true }),
    ...(withFallback ? { fallback: via('fallback', answer) } : {}),
    store: createMemoryStore({ now: () => Date.now() }),
    alarm: { raise: (a) => void alarms.push(a.code) },
    clock: { now: () => Date.UTC(2026, 11, 31, 12) },
    ceilings: { primary: 100, fallback: fallbackCeiling },
  });
  return { service, sent, alarms, info: () => service.sendInfo!(letter) };
}
const err = (e: Record<string, unknown>): MailTransportResult => ({ ok: false, err: Object.assign(new Error('x'), e) as never });

describe('sendInfo', () => {
  it('goes through the fallback only and counts there; half of its day stays for the codes', async () => {
    const s = setup();
    for (let i = 0; i < 5; i += 1) expect(await s.info()).toEqual({ ok: true });
    expect(await s.info()).toEqual({ ok: false, reason: 'no-room' });
    expect(s.sent.primary).toHaveLength(0);
    expect(s.sent.fallback).toHaveLength(5);
    // The codes still have the whole primary channel.
    expect(await s.service.send({ ...letter, class: 'code' })).toMatchObject({ ok: true });
    expect(s.sent.primary).toHaveLength(1);
  });

  it('without the fallback nothing may send from the root domain', async () => {
    const s = setup({ ok: true }, 10, false);
    expect(await s.info()).toEqual({ ok: false, reason: 'no-channel' });
    expect(s.sent.primary).toHaveLength(0);
  });

  it.each([
    [{ responseCode: 403, fault: 'channel' }, 'refused'],
    [{ responseCode: 429, fault: 'quota' }, 'refused'],
    [{ responseCode: 500, fault: 'channel' }, 'unknown'],
    [{ code: 'ETIMEDOUT', fault: 'channel' }, 'unknown'],
    [{ responseCode: 400, fault: 'recipient' }, 'recipient'],
  ])('%j → %s, and the codes are not switched over', async (e, reason) => {
    const s = setup(() => err(e));
    for (let i = 0; i < 5; i += 1) expect(await s.info()).toEqual({ ok: false, reason });
    await s.service.send({ ...letter, class: 'code' });
    expect(s.sent.primary).toHaveLength(1);
    expect(s.alarms).toEqual([]);
  });
});

describe('streamerApproved mail', () => {
  it.each(['en', 'uk', 'es', 'fr'] as const)('%s: names, link, sender, no long dashes', (locale) => {
    const m = streamerApprovedMail({ app: { ...app, locale }, link: LINK });
    expect(m).toMatchObject({ to: app.email, class: 'other', id: `streamer-approved-${app.id}` });
    expect(m.headers).toMatchObject({ From: `Time2Fest <${INFO_MAILBOX}>`, 'Reply-To': INFO_MAILBOX });
    expect(m.text).toContain('Олена <b>$&');
    expect(m.text).toContain('Nova & Co');
    expect(m.text).toContain(LINK);
    expect(m.html).toContain(`<html lang="${locale}"`);
    expect(m.html).toContain('Олена &lt;b&gt;$&amp;');
    expect(m.html).toContain('Nova &amp; Co');
    // Plain on purpose: a designed letter with a button and «free» goes to Gmail's Promotions.
    expect(m.html).not.toMatch(/style=|<img|<table/);
    expect(m.text).not.toMatch(/free|безплатн|gratis|gratuit/i);
    expect(m.html).toContain(`href="${LINK}"`);
    expect(`${m.subject}${m.text}${m.html}`).not.toMatch(/[—–]/);
    expect(`${m.text}${m.html}`).not.toMatch(/\{\w+\}/);
  });
});
