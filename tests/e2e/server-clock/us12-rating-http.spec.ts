/**
 * SPEC-19 PB8 · AC-40, AC-51, AC-52 (browser): the rating page on the integration build over the real server.
 * Zero-vote rows (OQ-2): every row of an empty season has no place and no score, the text «Ще немає оцінок». A vote needs
 * a stamp: the stamp comes by the production path (presence beat before the midnight, claim after it, server clock by the
 * clock door). The refusal reasons are the server's (`no-stamp`, `closed`, unknown event). Needs `T2F_E2E_SERVER`;
 * serial (`server-clock` project: it moves the one shared server clock).
 */
import { makeSignedInAccount, uniqEmail } from '../fixtures/cardSignIn';
import { SERVER, SKIP_REASON, resetServer, setDoorClock } from '../fixtures/serverClock';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Kyiv', locale: 'uk-UA' });
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(!SERVER, SKIP_REASON);

const LONDON = 'evt_london_2027';
const M = Date.parse('2027-01-01T00:00:00Z');
/** The last midnight of the night (Baker Island, 12:00 UTC) + 12 h + a margin: the rating is closed. */
const CLOSED_AT = Date.parse('2027-01-02T01:00:00Z');

test.afterEach(async ({ request }, testInfo) => {
  testInfo.setTimeout(testInfo.timeout + 60_000);
  await resetServer(request);
});

const originOf = (baseURL: string | undefined) => new URL(baseURL as string).origin;

async function stamp(page: Page, request: APIRequestContext, origin: string) {
  await setDoorClock(request, { at: M - 1_000, speed: 0, frozen: true });
  const beat = await page.request.post(`${origin}/api/presence`, { data: { eventIds: [LONDON], source: 'tv', openedAt: M - 1_000 }, headers: { origin } });
  expect(beat.ok(), await beat.text()).toBe(true);
  await setDoorClock(request, { at: M + 16_000, speed: 0, frozen: true });
  const claim = await page.request.post(`${origin}/api/me/stamps`, { data: { eventId: LONDON, source: 'tv', at: M + 16_000 }, headers: { origin } });
  expect(claim.ok(), await claim.text()).toBe(true);
}

const putVote = (page: Page, origin: string, eventId: string, stars: number) =>
  page.request.put(`${origin}/api/me/rating-votes/${eventId}`, { data: { stars }, headers: { origin } });

test('OQ-2: an empty season - every row says «Ще немає оцінок», no place, no score; the board is public', async ({ page, request }) => {
  await setDoorClock(request, { at: M + 16_000, speed: 0, frozen: true });
  await page.goto('/uk/rating/');
  const rows = page.locator('[data-rating-row]');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const total = await rows.count();
  expect(total).toBeGreaterThan(20);
  await expect(page.locator('[data-rating-row][data-no-votes]')).toHaveCount(total);
  await expect(rows.first()).toContainText('Ще немає оцінок');
  await expect(page.locator('[data-rating-row][data-place]')).toHaveCount(0);
  const board = (await (await page.request.get(`${SERVER}/api/rating`)).json()) as { value: { rows: { votes: number }[]; totalVotes: number } };
  expect(board.value.totalVotes).toBe(0);
  expect(board.value.rows.every((r) => r.votes === 0)).toBe(true);
});

test('AC-40: a vote with a stamp - own stars, the row leaves the zero-vote tail, the server holds the vote and it survives a reload', async ({ page, request, baseURL }) => {
  const origin = originOf(baseURL);
  await makeSignedInAccount(page, request, origin, uniqEmail('rater'), 'Олена');
  await stamp(page, request, origin);
  await page.goto('/uk/rating/');
  const card = page.locator(`[data-rate-card="${LONDON}"]`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole('radio', { name: '5 з 5' }).click();
  await expect(card).toContainText('Ти поставив 5 з 5');
  await card.getByRole('button', { name: 'Підтвердити' }).click();
  const row = page.locator(`[data-rating-row="${LONDON}"]`);
  await expect(row.getByLabel('Твоя оцінка: 5 з 5')).toBeVisible({ timeout: 20_000 });
  await expect(row).not.toHaveAttribute('data-no-votes', '', { timeout: 60_000 }); // the board snapshot is published every 45-50 s
  await expect(row).toHaveAttribute('data-place', '1');

  const mine = (await (await page.request.get(`${SERVER}/api/me/rating-votes`)).json()) as { value: Record<string, number> };
  expect(mine.value[LONDON]).toBe(5);
  const board = (await (await page.request.get(`${SERVER}/api/rating`)).json()) as { value: { rows: { eventId: string; votes: number; mean: number }[] } };
  expect(board.value.rows.find((r) => r.eventId === LONDON)).toMatchObject({ votes: 1, mean: 5 });
  // The board is published as a snapshot at most every 45 s: the page is not asked to show it (the own stars are the proof).
  await page.reload();
  await expect(page.locator(`[data-rating-row="${LONDON}"]`).getByLabel('Твоя оцінка: 5 з 5')).toBeVisible({ timeout: 30_000 });
});

test('AC-51, AC-52: refusal reasons - no stamp, unknown event, closed window (clock door); a signed-out vote is refused', async ({ page, request, baseURL }) => {
  const origin = originOf(baseURL);
  await setDoorClock(request, { at: M + 16_000, speed: 0, frozen: true });
  // Signed out: no subject at all.
  const anon = await putVote(page, origin, LONDON, 4);
  expect([401, 403]).toContain(anon.status());

  await makeSignedInAccount(page, request, origin, uniqEmail('refused'), 'Олена');
  const noStamp = await putVote(page, origin, LONDON, 4);
  expect(noStamp.ok()).toBe(false);
  expect(((await noStamp.json()) as { error: { reason?: string } }).error.reason).toBe('no-stamp');

  const unknown = await putVote(page, origin, 'evt_nowhere_2027', 4);
  expect(unknown.status()).toBe(404);

  await stamp(page, request, origin);
  await setDoorClock(request, { at: CLOSED_AT, speed: 0, frozen: true });
  const closed = await putVote(page, origin, LONDON, 4);
  expect(closed.ok()).toBe(false);
  expect(((await closed.json()) as { error: { reason?: string } }).error.reason).toBe('closed');
  // The refused vote left no trace.
  const mine = (await (await page.request.get(`${SERVER}/api/me/rating-votes`)).json()) as { value: Record<string, number> };
  expect(mine.value[LONDON]).toBeUndefined();
});
