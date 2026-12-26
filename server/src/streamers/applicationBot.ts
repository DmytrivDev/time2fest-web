/**
 * The owner's Telegram side of the applications from `/apply/` (owner decision 2026-12-26), ring 3. One process at a time (the
 * shared Telegram lease, `live/taps.ts`):
 * - once a minute compares the bucket with the rows; every new application is told in ONE message with buttons, the message is
 *   claimed before it is sent, so a restart never repeats it;
 * - the message always shows the present state: the decision (also the dashboard's), the letter, an erasure;
 * - sends the letters that are due; works without Telegram too (then only the letters and the copies for the dashboard).
 * What a stranger typed goes as plain text; the EMAIL and the personal link never go to Telegram. Messages are paced and stop
 * for as long as Telegram asks.
 */
import { createHash } from 'node:crypto';
import type { ApplyPlatform, StoredApplication } from '@time2fest/contracts';
import { plainLine, type Button, type OutMessage } from '../live/reviewMessages';
import type { LiveLease } from '../live/ports';
import type { ReviewTelegram, TelegramTap } from '../live/reviewPorts';
import { isPrivateChat, TELEGRAM_LEASE, TELEGRAM_LEASE_MS, type TapHandler } from '../live/taps';
import type { Alarm } from '../ports';
import { applicantTag, type ApplicationAction, type ApplicationRefusal, type ApplicationWork, type WorkRow } from './applicationWork';

export const APPLICATIONS_TICK_MS = 15_000;
export const APPLICATIONS_SCAN_MS = 60_000;
/** One chat takes about one message a second; the review and the alarms write there too. */
const PACE_MS = 1_500;
const SENDS_PER_TICK = 20;
/** The first messages of a pass ring, the rest come silently. */
const LOUD = 3;
const BACKOFF_MS = 30_000;
const LOST_AFTER_MS = 2 * 60_000;

const LETTER: Record<ApplicationAction, string> = { approve: 'y', reject: 'n', reopen: 'o', resend: 'm' };
const DATA = /^sa1:([ynom]):([0-9a-f]{32}):([0-9a-f]{8})$/;
export const applicationCallback = (action: ApplicationAction, app: StoredApplication): string => `sa1:${LETTER[action]}:${app.id}:${applicantTag(app)}`;
export function parseApplicationCallback(data: unknown): { action: ApplicationAction; id: string; tag: string } | null {
  const m = typeof data === 'string' ? DATA.exec(data) : null;
  const action = (Object.keys(LETTER) as ApplicationAction[]).find((a) => LETTER[a] === m?.[1]);
  return m && action ? { action, id: m[2] as string, tag: m[3] as string } : null;
}

const PLATFORM: Record<ApplyPlatform, string> = { youtube: 'YouTube', twitch: 'Twitch', tiktok: 'TikTok', kick: 'Kick', instagram: 'Instagram', facebook: 'Facebook', other: 'Інша платформа' };
export const APPLICATION_REFUSAL: Record<ApplicationRefusal, string> = {
  gone: 'Цієї заявки вже немає.',
  changed: 'Заявка змінилась - переглянь її ще раз.',
  approved: 'Пас уже видано.',
  rejected: 'Заявку відхилено. Спершу поверни її.',
  'invite-used': 'Цей канал уже активував пас за своїм посиланням. Нового коду не буде.',
  'invite-revoked': 'Запрошення цього каналу відкликано. Нового коду не буде.',
  'mail-sent': 'Лист уже надіслано.',
};
export const MAIL_FAILURE: Record<string, string> = {
  recipient: 'адреса не приймає листів',
  refused: 'пошта відмовила кілька разів',
  'no-room': 'денний запас листів вичерпано',
  'no-channel': 'на сервері немає каналу для info@',
  unknown: 'пошта не відповіла, тож лист міг і піти',
};

/** A name is shown without anything that looks like an email address. */
const safe = (s: string, max: number): string => plainLine(s.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '(пошта)'), max);

function letterLine(row: WorkRow): string {
  if (row.mailState === 'sent') return 'Лист із посиланням надіслано.';
  if (row.mailState === 'failed') return `⚠️ Лист не надіслано: ${MAIL_FAILURE[row.mailReason ?? ''] ?? 'невідома причина'}. Текст для ручного надсилання - на панелі.`;
  if (row.mailState === 'due' && row.mailReason) return 'Лист іще не пішов, сервер спробує знову сам.';
  return row.mailState ? 'Лист надсилається.' : 'Лист надсилається вручну з панелі.';
}

export const ERASED_MESSAGE: OutMessage = { text: 'Заявка на пас стримера: дані стерто.', buttons: [] };

/** The message of an application in its present state; `taps` - buttons work only in the private chat. */
export function applicationMessage(app: StoredApplication, row: WorkRow, taps: boolean): OutMessage {
  const others = app.also?.length ?? 0;
  const head = row.state === 'approved' ? '✅ Пас стримера видано' : row.state === 'rejected' ? '✖️ Заявку відхилено' : '🎥 Нова заявка на пас стримера';
  const lines = [
    head,
    row.state === 'approved' ? letterLine(row) : null,
    '',
    `Канал: ${safe(app.channelName, 100)} · ${PLATFORM[app.platform] ?? PLATFORM.other}`,
    `Людина: ${safe(app.name, 60)} · мова ${app.locale}`,
    others > 0 ? `⚠️ На цей канал або з цієї пошти є ще ${others === 1 ? 'одна заявка' : `заявки: ${others}`} - подробиці на панелі.` : null,
    app.channelUrl,
  ];
  const tap = (action: ApplicationAction, text: string): Button => ({ text, data: applicationCallback(action, app) });
  const own: Button[] = !taps
    ? []
    : row.state === 'new'
      ? [tap('approve', '✅ Видати пас'), tap('reject', '✖️ Відхилити')]
      : row.state === 'rejected'
        ? [tap('reopen', 'Повернути в нові')]
        : row.mailState === 'failed'
          ? [tap('resend', 'Надіслати лист ще раз')]
          : [];
  return { text: lines.filter((l) => l !== null).join('\n'), buttons: [...(own.length ? [own] : []), [{ text: 'Відкрити канал', url: app.channelUrl }]] };
}
const digest = (m: OutMessage): string => createHash('sha256').update(JSON.stringify(m)).digest('hex').slice(0, 16);

export interface ApplicationBotDeps {
  work: ApplicationWork;
  lease: LiveLease;
  alarm: Alarm;
  telegram?: { api: ReviewTelegram; chatId: string };
  wall?: () => number;
  sleep?: (ms: number) => Promise<void>;
}
export interface ApplicationBot extends TapHandler {
  tick(): Promise<{ ran: boolean; sent: number }>;
  stop(): void;
}

export function createApplicationBot(deps: ApplicationBotDeps): ApplicationBot {
  const { work, telegram } = deps;
  const wall = deps.wall ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => void setTimeout(res, ms).unref?.()));
  const taps = telegram !== undefined && isPrivateChat(telegram.chatId);
  let lastScan = -Infinity;
  let notBefore = -Infinity;
  let running = false;
  let stopped = false;
  /** When each open application last changed in the bucket (a second applicant is added to it). */
  let changedAt = new Map<string, number>();
  const dirty = new Set<string>();
  let edits: Promise<unknown> = Promise.resolve();
  const hold = async () => !stopped && (await deps.lease.acquire(TELEGRAM_LEASE, TELEGRAM_LEASE_MS));

  /** Brings the message to the present state of the row. One at a time, so an older state never lands last. */
  function show(id: string, tapped?: number): Promise<boolean> {
    const run = edits.then(() => showNow(id, tapped));
    edits = run.catch(() => undefined);
    return run;
  }
  /** `true` - Telegram was asked. */
  async function showNow(id: string, tapped?: number): Promise<boolean> {
    if (!telegram || wall() < notBefore) return false;
    const row = await work.row(id);
    // A message whose number was lost on the way still carries the buttons: the tap tells which one it is.
    const messageId = row?.messageId ?? tapped;
    if (!row || messageId === undefined) return false;
    const app = row.erasedAt === null ? await work.application(id) : null;
    if (!app && row.erasedAt === null) return false;
    const m = app ? applicationMessage(app, row, taps) : ERASED_MESSAGE;
    const shown = digest(m);
    const asked = shown !== row.shown || messageId !== row.messageId;
    if (asked) {
      const edited = await telegram.api.edit(telegram.chatId, messageId, m);
      // A message that cannot be edited any more (deleted by the owner) is not tried again.
      if (!edited.ok && (edited.status === undefined || edited.status === 429 || edited.status >= 500)) {
        notBefore = wall() + (edited.retryAfterMs ?? BACKOFF_MS);
        return true;
      }
    }
    if (row.erasedAt !== null) await work.dropRow(id);
    else await work.saveMessage(id, messageId, shown, row.rev);
    dirty.delete(id);
    return asked;
  }

  /** `false` - Telegram does not take messages now. */
  async function announce(id: string, silent: boolean): Promise<boolean> {
    const t = telegram as NonNullable<typeof telegram>;
    const app = await work.application(id);
    if (!app || !(await work.claimNotice(id))) return true;
    const row = await work.row(id);
    if (!row) return true;
    const m = applicationMessage(app, row, taps);
    let sent = await t.api.send(t.chatId, m, silent);
    // A link Telegram does not take for a button: the same message with the link in the text only.
    if (!sent.ok && sent.status === 400) sent = await t.api.send(t.chatId, { ...m, buttons: m.buttons.filter((r) => r.every((b) => b.url === undefined)) }, silent);
    if (sent.ok) {
      await work.saveMessage(id, sent.value, digest(m), row.rev);
      return true;
    }
    // Only a clear «no» is tried again: after a timeout the message may already be in the chat (`lostNotices` tells the owner).
    if (sent.notSent || (sent.status !== undefined && sent.status !== 400 && sent.status < 500)) await work.releaseNotice(id);
    notBefore = wall() + (sent.retryAfterMs ?? BACKOFF_MS);
    return false;
  }

  async function talk(): Promise<number> {
    let sent = 0;
    for (const row of await work.rows()) {
      if (row.erasedAt !== null && (row.messageId === null || !telegram)) {
        await work.dropRow(row.id);
        continue;
      }
      if (!telegram || wall() < notBefore) continue;
      const fresh = row.erasedAt === null && row.state === 'new' && row.notifyAt === null;
      const stale = row.messageId !== null && (row.shownRev < row.rev || row.erasedAt !== null || dirty.has(row.id));
      if ((!fresh && !stale) || (fresh && sent >= SENDS_PER_TICK)) continue;
      if (!(await hold())) return sent;
      if (stale) {
        if (await show(row.id)) await sleep(PACE_MS);
        continue;
      }
      if (await announce(row.id, sent >= LOUD)) sent += 1;
      await sleep(PACE_MS);
    }
    if (telegram && (await work.lostNotices(wall() - LOST_AFTER_MS)) > 0) deps.alarm.raise({ level: 'page', source: 'streamers', code: 'streamers/application-notice-lost' });
    return sent;
  }

  return {
    async tick() {
      const report = { ran: false, sent: 0 };
      if (running || !(await hold())) return report;
      running = true;
      try {
        report.ran = true;
        if (wall() - lastScan >= APPLICATIONS_SCAN_MS) {
          const seen = await work.scan();
          for (const [id, at] of seen) if (changedAt.get(id) !== at) dirty.add(id);
          changedAt = seen;
          lastScan = wall();
        }
        await work.sendMail();
        await work.storePending();
        report.sent = await talk();
        return report;
      } finally {
        running = false;
      }
    },

    owns: (data) => parseApplicationCallback(data) !== null,

    async handle(tap: TelegramTap) {
      const data = parseApplicationCallback(tap.data);
      if (!data || !telegram) return false;
      const result = await work.decide({ ...data, by: 'telegram' });
      const said = !result.ok ? APPLICATION_REFUSAL[result.refusal] : data.action === 'resend' ? 'Надсилаю лист' : result.state === 'approved' ? 'Пас видано' : result.state === 'rejected' ? 'Відхилено' : 'Знову в нових';
      await telegram.api.answer(tap.callbackId, said, !result.ok);
      await show(data.id, tap.messageId);
      if (result.ok && result.state === 'approved' && !result.repeated) {
        await work.sendMail(data.id);
        await show(data.id, tap.messageId);
      }
      return result.ok && !result.repeated;
    },

    stop() {
      stopped = true;
    },
  };
}
