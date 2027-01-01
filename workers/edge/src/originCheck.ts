// External origin check (SPEC-22a [А2], [А3], AC-1…AC-4): run by the Worker's cron, never by a request.
// GET <ORIGIN_URL>/api/health with the edge secret and a 5 s timeout; the state lives in R2
// `<prefix>ops/origin-check.json` (the server reads it for the `edge.originCheck` metric). 3 failed checks in a
// row → one Telegram `page` (repeated at most every 15 min while down); 2 good checks in a row after a page →
// one recovery message with the downtime. Streaks count checks, not minutes (EC-3). Telegram failures never
// throw: the state is still written and the send is retried on the next check (EC-6).
// Security: the bot token goes only into the Telegram URL; it is never logged, stored or put in an error text.
import { opsBucketOf, type EdgeEnv, type EdgeEnvName, type OpsBucket } from './env';
import { EDGE_NOW_HEADER } from './proxy';

export const ORIGIN_CHECK_KEY = 'ops/origin-check.json';
export const HEALTH_PATH = '/api/health';
export const CHECK_TIMEOUT_MS = 5_000;
export const FAIL_THRESHOLD = 3;
export const OK_THRESHOLD = 2;
export const PAGE_REPEAT_MS = 15 * 60_000;
const TELEGRAM_TIMEOUT_MS = 5_000;

/** Why a check failed: fixed words only (never an error message, which may carry a URL). */
export type FailReason = 'timeout' | 'network' | 'status';

export interface OriginCheckState {
  /** Epoch ms of this check. */
  checkedAt: number;
  ok: boolean;
  /** HTTP status of the health answer; null when there was none. */
  status: number | null;
  reason: FailReason | null;
  failStreak: number;
  okStreak: number;
  /** First failed check of the current outage; null while the origin is up. */
  downSince: number | null;
  /** Last delivered `page`; null when no page is open (none sent or recovery delivered). */
  lastPageAt: number | null;
}

export interface CheckResult {
  ok: boolean;
  status: number | null;
  reason: FailReason | null;
}

export type Outgoing = { kind: 'page'; downSince: number; result: CheckResult } | { kind: 'recovered'; downSince: number };

export interface OriginCheckDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  /** One constant line per event; never receives the secret, the token or a URL. */
  log?: (line: string) => void;
  /** Skip when the last check is fresher than this (visitors' requests come more often than once a minute). */
  everyMs?: number;
}

/** The pure step: previous state + this check → next state and the message to send (if any). */
export function nextState(
  prev: OriginCheckState | null,
  result: CheckResult,
  now: number,
): { state: OriginCheckState; send: Outgoing | null } {
  const failStreak = result.ok ? 0 : (prev?.failStreak ?? 0) + 1;
  const okStreak = result.ok ? (prev?.okStreak ?? 0) + 1 : 0;
  const lastPageAt = prev?.lastPageAt ?? null;
  let downSince = prev?.downSince ?? null;
  if (!result.ok) downSince ??= now;
  // Up again and nobody was paged: the short blip is forgotten at once.
  if (result.ok && lastPageAt === null) downSince = null;
  const state: OriginCheckState = { checkedAt: now, ok: result.ok, status: result.status, reason: result.reason, failStreak, okStreak, downSince, lastPageAt };

  if (!result.ok && failStreak >= FAIL_THRESHOLD && (lastPageAt === null || now - lastPageAt >= PAGE_REPEAT_MS)) {
    return { state, send: { kind: 'page', downSince: downSince ?? now, result } };
  }
  if (result.ok && lastPageAt !== null && okStreak >= OK_THRESHOLD) {
    return { state, send: { kind: 'recovered', downSince: downSince ?? lastPageAt } };
  }
  return { state, send: null };
}

/** Applies a delivered message to the state (an undelivered one leaves it, so the next check retries). */
export function afterDelivery(state: OriginCheckState, sent: Outgoing): OriginCheckState {
  if (sent.kind === 'page') return { ...state, lastPageAt: state.checkedAt };
  return { ...state, lastPageAt: null, downSince: null };
}

/** One GET of the health endpoint; any non-200 answer, a network error or the timeout is a failure. */
export async function checkOrigin(originUrl: string, secret: string, deps: Pick<OriginCheckDeps, 'fetch' | 'now'>): Promise<CheckResult> {
  const target = new URL(originUrl).origin + HEALTH_PATH;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CHECK_TIMEOUT_MS);
  try {
    const res = await deps.fetch(target, {
      method: 'GET',
      headers: { 'x-t2f-edge': secret, 'x-t2f-client': ';', [EDGE_NOW_HEADER]: String(Math.trunc(deps.now())) },
      redirect: 'manual',
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => undefined);
    return res.status === 200 ? { ok: true, status: 200, reason: null } : { ok: false, status: res.status, reason: 'status' };
  } catch {
    return { ok: false, status: null, reason: timedOut ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- Message text: mirrors `server/src/domain/ops/alarmText.ts` (`buildAlarmText`) and the `edge` registry row.

export const ENV_TITLE: Readonly<Record<EdgeEnvName, string>> = {
  test: 'тест (test)',
  rehearsal: 'репетиція (rehearsal)',
  prelaunch: 'передстарт (prelaunch)',
  production: 'робоче (production)',
};
export const EDGE_DOMAIN_TITLE = 'Край';
export const ORIGIN_DOWN_KIND = 'edge/origin-down';
/** Same words as the `edge/origin-down` row of `server/src/registries/ops.ts`. */
export const ORIGIN_DOWN_MEANING = 'Зовнішня перевірка краю не дістає сервер 3 рази поспіль.';
export const ORIGIN_DOWN_ACTION = 'Перевірити вузол, тунель і стан сервера.';

const kyivParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const pad = (n: number) => String(n).padStart(2, '0');
function formatKyiv(ms: number): string {
  const p: Record<string, string> = {};
  for (const part of kyivParts.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = part.value;
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}:${p.second}`;
}
function formatUtc(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
const timeLine = (label: string, ms: number) => `${label}: ${formatKyiv(ms)} за Києвом · ${formatUtc(ms)} UTC`;

/** «1 год 5 хв», «3 хв», «менше хвилини». */
export function formatDowntime(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes === 0) return 'менше хвилини';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 ? `${h} год` : '', m > 0 ? `${m} хв` : ''].filter(Boolean).join(' ');
}

export function buildMessage(env: EdgeEnvName, sent: Outgoing, now: number): string {
  if (sent.kind === 'page') {
    const detail = sent.result.status !== null ? `status: ${sent.result.status}` : `reason: ${sent.result.reason ?? 'network'}`;
    return [
      `ТРИВОГА · середовище: ${ENV_TITLE[env]}`,
      `Домен: ${EDGE_DOMAIN_TITLE}`,
      `Що сталося: ${ORIGIN_DOWN_MEANING}`,
      `Що робити: ${ORIGIN_DOWN_ACTION}`,
      timeLine('Час', now),
      timeLine('Недоступний з', sent.downSince),
      'Деталі:',
      `code: ${ORIGIN_DOWN_KIND}`,
      detail,
      'Повідомлення шле край; стан — адмінка → Моніторинг.',
    ].join('\n');
  }
  return [
    `ВІДНОВЛЕНО · середовище: ${ENV_TITLE[env]}`,
    `Домен: ${EDGE_DOMAIN_TITLE}`,
    'Що сталося: сервер знову відповідає на зовнішню перевірку краю.',
    timeLine('Час', now),
    `Простій: ${formatDowntime(now - sent.downSince)} (з ${formatKyiv(sent.downSince)} за Києвом)`,
    `code: ${ORIGIN_DOWN_KIND}`,
  ].join('\n');
}

/** Sends one message; true when Telegram took it. Never throws and never lets the token reach a log. */
export async function sendTelegram(token: string, chatId: string, text: string, deps: Pick<OriginCheckDeps, 'fetch'>): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS);
  try {
    const res = await deps.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: controller.signal,
    });
    await res.body?.cancel().catch(() => undefined);
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function parseState(raw: string | null): OriginCheckState | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<OriginCheckState>;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    return {
      checkedAt: num(v.checkedAt) ?? 0,
      ok: v.ok === true,
      status: num(v.status),
      reason: v.reason === 'timeout' || v.reason === 'network' || v.reason === 'status' ? v.reason : null,
      failStreak: Math.max(0, Math.floor(num(v.failStreak) ?? 0)),
      okStreak: Math.max(0, Math.floor(num(v.okStreak) ?? 0)),
      downSince: num(v.downSince),
      lastPageAt: num(v.lastPageAt),
    };
  } catch {
    return null;
  }
}

async function readState(bucket: OpsBucket, key: string): Promise<OriginCheckState | null> {
  try {
    const obj = await bucket.get(key);
    return parseState(obj ? await obj.text() : null);
  } catch {
    return null;
  }
}

/**
 * One cron tick. No origin (prelaunch), no secret or no ops bucket → nothing to do (a streak cannot be kept
 * without the bucket). Missing Telegram variables → the state is written and nothing is sent (AC-4).
 */
export async function runOriginCheck(env: EdgeEnv, deps: OriginCheckDeps): Promise<OriginCheckState | null> {
  const log = deps.log ?? (() => undefined);
  const ops = opsBucketOf(env);
  if (!env.ORIGIN_URL || !env.T2F_EDGE_SECRET || !ops) {
    log('origin-check: skipped (no origin, edge secret or ops bucket)');
    return null;
  }
  const key = ops.prefix + ORIGIN_CHECK_KEY;
  const prev = await readState(ops.bucket, key);
  if (prev && deps.everyMs !== undefined && deps.now() - prev.checkedAt < deps.everyMs) return prev;
  const result = await checkOrigin(env.ORIGIN_URL, env.T2F_EDGE_SECRET, deps);
  const now = deps.now();
  const { state, send } = nextState(prev, result, now);
  const write = async (value: OriginCheckState): Promise<boolean> => {
    try {
      await ops.bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } });
      return true;
    } catch {
      log('origin-check: state write failed');
      return false;
    }
  };

  const token = env.T2F_ALARMS === 'off' ? undefined : env.T2F_TELEGRAM_BOT_TOKEN;
  const chatId = env.T2F_TELEGRAM_CHAT_ID;
  if (send && !(token && chatId)) log(`origin-check: ${send.kind} not sent (telegram not configured)`);
  if (!send || !token || !chatId) {
    await write(state);
    return state;
  }
  // Security review S6: the state that records this message (lastPageAt) is written before the send, and nothing is
  // sent when that write fails — otherwise a broken R2 put would page on every check (no lastPageAt kept).
  const recorded = afterDelivery(state, send);
  if (!(await write(recorded))) {
    log(`origin-check: ${send.kind} not sent (state write failed)`);
    return state;
  }
  const delivered = await sendTelegram(token, chatId, buildMessage(env.EDGE_ENV, send, now), deps);
  log(`origin-check: ${send.kind} ${delivered ? 'delivered' : 'not delivered, retry on next check'}`);
  if (delivered) return recorded;
  // Not delivered: put back the state without the message, so the next check retries (EC-6).
  await write(state);
  return state;
}
