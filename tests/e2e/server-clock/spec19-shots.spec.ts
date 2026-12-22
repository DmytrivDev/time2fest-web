/**
 * SPEC-19 W36 + AW8: screenshot set for the owner (1440 and 390, uk). Not a regression test: it only runs when `T2F_SHOT_DIR` is set.
 *   T2F_SHOT_BUILD=prelaunch (default): the PRELAUNCH export served by `serve-int` (`T2F_SERVE_DIR=out-prelaunch`):
 *     a signed-out card, b code step, c card after sign-in, d `/pass/?order=` after a paid order, f settings with the locked row.
 *   T2F_SHOT_BUILD=int: the integration (full-site) build: e the bell with financial items, account setup and a live reminder, f settings.
 *   T2F_SHOT_BUILD=b (part B, integration build, no Creem fake): rating-board (votes of a crowd), rating-voted (own stars),
 *     bell-stamp-reply (stamp, goal and chat reply items), unsubscribed-strip (`/account/?unsubscribed=reminders`), reminder-mail
 *     (the letter of the scheduler's T-15 run as the local Mailpit renders it).
 * Run once per width with `P18_W=1440|390`. Needs `T2F_E2E_SERVER`, `T2F_FAKE_CREEM_URL`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { payFromCard, waitForNotif, signInCard, signInInCard, trackOrderId, makeSignedInAccount, uniqEmail } from '../fixtures/cardSignIn';
import { API_KEY, FAKE, fakeControl, payOnFake, setupPayments } from '../fixtures/creemPay';
import { SERVER, SKIP_REASON, resetServer } from '../fixtures/serverClock';
import { expect, test, type Page } from '@playwright/test';

const DIR = process.env.T2F_SHOT_DIR;
const BUILD = process.env.T2F_SHOT_BUILD ?? 'prelaunch';
const W = Number(process.env.P18_W ?? 1440);
const P = '/uk'; // prelaunch and the per-locale full site (uk build) both live under /uk

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA', viewport: { width: W, height: Number(process.env.P18_H ?? (W < 700 ? 844 : 900)) } });
test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.skip(!SERVER || !DIR || (BUILD !== 'b' && !FAKE), SKIP_REASON);

test.beforeEach(async ({ request }) => {
  if (BUILD !== 'b') await setupPayments(request);
});
test.afterEach(async ({ request }) => {
  await resetServer(request);
});

const header = (page: Page) => page.locator('[data-header-mine]');
async function snap(page: Page, name: string, fullPage = false) {
  fs.mkdirSync(DIR as string, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(DIR as string, `${name}-${W}.png`), fullPage });
}
async function hideConsent(page: Page) {
  const necessary = page.getByRole('button', { name: 'Лише необхідні', exact: true });
  // The banner shows a moment after the page settles.
  if (await necessary.waitFor({ state: 'visible', timeout: 4_000 }).then(() => true, () => false)) await necessary.click();
  await expect(necessary).toBeHidden();
}
async function pay(page: Page) {
  await payFromCard(page);
  await payOnFake(page);
}

if (BUILD === 'prelaunch') {
  test('prelaunch shots a-d, f', async ({ page, request }) => {
    const email = uniqEmail('shot');
    const orderId = trackOrderId(page);
    await page.goto(`${P}/pass/`);
    await expect(signInCard(page)).toBeVisible({ timeout: 20_000 });
    await hideConsent(page);
    await signInCard(page).scrollIntoViewIfNeeded();
    await snap(page, 'a-pass-signedout');
    await snap(page, 'a-pass-signedout-full', true);
    await signInInCard(page, request, email, async () => {
      await page.getByRole('textbox', { name: 'Код із листа' }).scrollIntoViewIfNeeded();
      await snap(page, 'b-pass-code-step');
    });
    await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
    await page.locator('[data-row="consent"]').scrollIntoViewIfNeeded();
    await snap(page, 'c-pass-signedin');
    await pay(page);
    await expect(page.locator('[data-return-notice="order-paid"]')).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('[data-return-notice="account-setup"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Твій пас уже діє')).toBeVisible({ timeout: 30_000 });
    await snap(page, 'd-pass-paid-strips');
    expect(orderId()).not.toBe('');
    await waitForNotif(page, SERVER, 'account');
    await header(page).locator('button').first().click();
    await page.getByRole('dialog', { name: 'Сповіщення' }).getByRole('button', { name: 'Налаштувати' }).click();
    const fin = page.getByRole('dialog').getByRole('switch', { name: 'Фінансові' });
    await expect(fin).toBeVisible();
    await expect(fin).toBeDisabled();
    await fin.scrollIntoViewIfNeeded();
    await snap(page, 'f-notif-settings-prelaunch');
  });
} else if (BUILD === 'int') {
  test('int shots e, f: bell with financial items', async ({ page, request, baseURL }) => {
    const origin = new URL(baseURL as string).origin;
    await makeSignedInAccount(page, request, origin, uniqEmail('bell'), null);
    await page.goto(`${P}/pass/`);
    await expect(page.locator('[data-row="consent"]')).toBeVisible({ timeout: 30_000 });
    await pay(page);
    await expect(page.locator('[data-return-notice="account-setup"]')).toBeVisible({ timeout: 60_000 });
    // Real refund from the Creem dashboard -> `refunded` item; `refund-started` and the live reminder through the door.
    const tx = (await (await request.get(`${FAKE}/v1/transactions/search?page_size=5`, { headers: { 'x-api-key': API_KEY } })).json()) as { items: { id: string }[] };
    await fakeControl(request, '/refund-dashboard', { transactionId: tx.items[0]?.id });
    await expect
      .poll(async () => ((await (await page.request.get(`${SERVER}/api/auth/get-session`)).json()) as { value: { passRefund?: { status: string } } }).value.passRefund?.status, { timeout: 30_000 })
      .toBe('refunded');
    const create = async (data: unknown) => {
      const r = await page.request.post(`${SERVER}/api/_test/notif-create`, { data });
      expect(r.ok(), await r.text()).toBe(true);
    };
    await create({ kind: 'pay', key: 'pay:2026-27:o-shot:refund-started', params: { change: 'refund-started', reason: 'mismatch', orderId: 'o-shot' }, href: '/pass/' });
    await create({ kind: 'live', key: 'live:2026-27:evt_madrid_2027', params: { eventId: 'evt_madrid_2027', flagCode: 'ES', midnight: Date.now() + 3_600_000 }, href: '/countries/', flag: 'ES' });
    await page.goto(`${P}/`);
    await hideConsent(page);
    await header(page).locator('button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
    await expect(dialog).toContainText('Гроші повернуто', { timeout: 30_000 });
    await expect(dialog).toContainText('Налаштуй профіль');
    await snap(page, 'e-bell-financial');
    await dialog.getByRole('button', { name: 'Налаштувати' }).click();
    const fin = page.getByRole('dialog').getByRole('switch', { name: 'Фінансові' });
    await expect(fin).toBeVisible();
    await expect(fin).toBeDisabled();
    await fin.scrollIntoViewIfNeeded();
    await snap(page, 'f-settings-full');
  });
}
else {
  const M_LONDON = Date.parse('2027-01-01T00:00:00Z');
  const ORIGIN = () => new URL(process.env.T2F_E2E_BASE ?? 'http://127.0.0.1:4381').origin;
  const jsonHeaders = (cookie?: string) => ({ 'content-type': 'application/json', origin: ORIGIN(), ...(cookie ? { cookie } : {}) });
  async function call(method: string, p: string, body: unknown, cookie?: string) {
    const res = await fetch(`${SERVER}${p}`, { method, headers: jsonHeaders(cookie), body: JSON.stringify(body) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const json = (await res.json().catch(() => ({}))) as { value?: any; error?: { code?: string; reason?: string } };
    return { status: res.status, json, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
  }
  const clock = (at: number) => call('POST', '/api/_test/clock', { at, speed: 0, frozen: true });

  test('b shots: rating board with a crowd, own stars, bell, unsubscribed strip', async ({ page, request, baseURL }) => {
    test.setTimeout(600_000);
    const origin = new URL(baseURL as string).origin;
    const board = (await (await request.get(`${SERVER}/api/rating`)).json()) as { value: { rows: { eventId: string }[] } };
    const ids = board.value.rows.map((r) => r.eventId);
    const london = 'evt_london_2027';
    // Own account: nick, a pass (so a reply item is made), a chat message answered by another account.
    const me = await makeSignedInAccount(page, request, origin, uniqEmail('shotb'), 'Олена');
    const grant = await page.request.post(`${SERVER}/api/_test/rights/pass-grant`, { data: { holder: { account: me }, source: 'purchase', grantRef: `shot-b-${Date.now().toString(36)}` } });
    expect(grant.ok(), await grant.text()).toBe(true);

    // Crowd: per event guests with a stamp (beat before the midnight, claim after) vote; the account stamps the first three events.
    const crowd = ids.slice(0, 14);
    const mine = [london, ...ids.filter((i) => i !== london).slice(0, 2)];
    const spread = [5, 4, 3, 4, 5, 4];
    const base = [4, 5, 4, 5, 4, 3, 5, 4, 3, 4, 2, 4, 3, 5];
    let seed = 7;
    const pool: string[] = [];
    let next = 0;
    for (const eventId of crowd) {
      const health = await call('POST', '/api/_test/presence/health', { eventId });
      const m = (health.json.value?.moments as number[] | undefined)?.at(-1);
      if (m === undefined) continue;
      const n = 3 + ((seed = (seed * 31 + 11) % 97) % 5);
      await clock(m - 10_000);
      // A pool of guests is reused over the events (guest creation is limited to 60 per 10 min per client).
      while (pool.length < 24) {
        const g = await call('POST', '/api/_test/auth/write-probe', {});
        expect(g.status, `write-probe ${g.status}`).toBe(200);
        pool.push(g.cookie);
      }
      const cookies = Array.from({ length: n }, (_, i) => pool[(next + i) % pool.length]!);
      next += n;
      for (const cookie of cookies) {
        const b = await call('POST', '/api/presence', { eventIds: [eventId], source: 'tv', openedAt: m - 10_000 }, cookie);
        expect(b.status).toBe(200);
      }
      const ownStamp = mine.includes(eventId);
      if (ownStamp) {
        const b = await page.request.post(`${origin}/api/presence`, { data: { eventIds: [eventId], source: 'tv', openedAt: m - 10_000 }, headers: { origin } });
        expect(b.ok(), await b.text()).toBe(true);
      }
      await clock(m + 20_000);
      for (const [i, cookie] of cookies.entries()) {
        const c = await call('POST', '/api/me/stamps', { eventId, source: 'tv', at: m + 20_000 }, cookie);
        expect(c.status, `claim ${c.status}`).toBe(200);
        const v = await call('PUT', `/api/me/rating-votes/${eventId}`, { stars: Math.min(5, Math.max(1, (base[crowd.indexOf(eventId)] ?? 4) + (spread[(i + n) % spread.length]! - 4))) }, cookie);
        expect(v.status, `vote ${v.status} ${v.json.error?.reason ?? ''}`).toBe(200);
      }
      if (ownStamp) {
        const c = await page.request.post(`${origin}/api/me/stamps`, { data: { eventId, source: 'tv', at: m + 20_000 }, headers: { origin } });
        expect(c.ok(), await c.text()).toBe(true);
      }
    }
    // The reply comes last: it is the newest item of the bell.
    await clock(M_LONDON + 13 * 3_600_000 + 5 * 60_000);
    const sent = await page.request.post(`${origin}/api/chat/send`, { data: { clientId: `s-${Date.now()}`, room: 'world', text: 'Хто вже зустрічає Новий рік?' }, headers: { origin } });
    expect(sent.ok(), await sent.text()).toBe(true);
    const sv = ((await sent.json()) as { value: { message?: { id: string }; id?: string } }).value;
    const other = await page.context().browser()!.newContext({ baseURL: origin });
    const op = await other.newPage();
    await makeSignedInAccount(op, request, origin, uniqEmail('shotb2'), 'Максим');
    const rep = await op.request.post(`${origin}/api/chat/send`, { data: { clientId: `r-${Date.now()}`, room: 'world', text: 'Ми вже тут, вітаємо з Новим роком!', replyToId: sv.message?.id ?? sv.id }, headers: { origin } });
    expect(rep.ok(), await rep.text()).toBe(true);
    await other.close();
    await clock(M_LONDON + 13 * 3_600_000);

    // rating-board: the list with votes and the card of the stamped, not yet rated events.
    await page.goto('/uk/rating/');
    await hideConsent(page);
    await expect(page.locator(`[data-rate-card="${london}"]`)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-rating-row]:not([data-no-votes])').first()).toBeVisible({ timeout: 30_000 });
    await snap(page, 'rating-board-full', true);
    await page.locator('#rating-all').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
    await snap(page, 'rating-board');
    // rating-voted: own stars after a vote.
    const card = page.locator(`[data-rate-card="${london}"]`);
    await card.getByRole('radio', { name: '5 з 5' }).click();
    await card.getByRole('button', { name: 'Підтвердити' }).click();
    const row = page.locator(`[data-rating-row="${london}"]`);
    await expect(row.getByLabel('Твоя оцінка: 5 з 5')).toBeVisible({ timeout: 20_000 });
    await row.scrollIntoViewIfNeeded();
    await snap(page, 'rating-voted');

    // bell: stamp, goal (3 countries) and reply items.
    await expect
      .poll(async () => ((await (await page.request.get(`${SERVER}/api/me/notifications`)).json()) as { value?: { items: { kind: string }[] } }).value?.items.map((i) => i.kind).sort().join(','), { timeout: 60_000 })
      .toContain('reply');
    await clock(Date.parse('2027-01-01T13:00:00Z'));
    await page.goto('/uk/');
    await hideConsent(page);
    await header(page).locator('button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Сповіщення' });
    await expect(dialog.locator('[data-notif="reply"]')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.locator('[data-notif="stamp"]').first()).toBeVisible();
    await snap(page, 'bell-stamp-reply');

    // unsubscribed strip (the server redirect target of the letter's link).
    await page.goto('/uk/account/?unsubscribed=reminders');
    await expect(page.locator('[data-return-notice="unsubscribed-reminders"]')).toBeVisible({ timeout: 30_000 });
    await snap(page, 'unsubscribed-strip');
  });

  test('b shot: the reminder letter of the scheduler T-15 run in the local Mailpit', async ({ page, request, baseURL }) => {
    test.setTimeout(300_000);
    const origin = new URL(baseURL as string).origin;
    const email = uniqEmail('remind');
    const me = await makeSignedInAccount(page, request, origin, email, null);
    const grant = await page.request.post(`${SERVER}/api/_test/rights/pass-grant`, { data: { holder: { account: me }, source: 'purchase', grantRef: `shot-r-${Date.now().toString(36)}` } });
    expect(grant.ok(), await grant.text()).toBe(true);
    const board = (await (await request.get(`${SERVER}/api/rating`)).json()) as { value: { rows: { eventId: string }[] } };
    const same = board.value.rows.map((r) => r.eventId).filter((i) => /london|dublin|lisbon/.test(i));
    const seedRes = await page.request.post(`${SERVER}/api/_test/rights/profile-seed`, { data: { subject: me, nick: 'Орися', flagCode: 'UA', schedule: same, settings: { reminderEmails: true } } });
    expect(seedRes.ok(), await seedRes.text()).toBe(true);
    const run = await call('POST', '/api/_test/scheduler/night-run', { from: M_LONDON - 16 * 60_000, to: M_LONDON - 10 * 60_000, speed: 20 });
    expect(run.status, JSON.stringify(run.json)).toBe(200);
    let id = '';
    for (let i = 0; i < 40 && !id; i++) {
      const r = await fetch(`http://127.0.0.1:8025/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=5`);
      id = ((await r.json()) as { messages?: { ID: string; Subject: string }[] }).messages?.find((m) => !/код|code/i.test(m.Subject))?.ID ?? '';
      if (!id) await page.waitForTimeout(2_000);
    }
    expect(id, 'no reminder letter reached Mailpit').not.toBe('');
    await page.goto(`http://127.0.0.1:8025/view/${id}.html`);
    await snap(page, 'reminder-mail');
  });
}
