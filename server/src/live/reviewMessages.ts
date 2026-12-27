/**
 * The owner's Telegram messages of the stream review (SPEC-21b), ring 3 — pure text and buttons. What strangers wrote (a
 * title, a channel name) goes as plain text without control characters, cut short. Short dashes only.
 */
import { createHash } from 'node:crypto';
import { isFacebookId, streamPageUrl } from '@time2fest/contracts';
import type { ReviewChoice, ReviewRefusal } from '@time2fest/contracts';
import type { JudgedChannel, ReviewRecord } from '../domain/live/review';
import type { StoredCandidate } from './ports';
import { doubted, placeName, type ReviewPlace } from './reviewDecide';

export interface Button {
  text: string;
  /** Exactly one of the two. */
  data?: string;
  url?: string;
}
export interface OutMessage {
  text: string;
  buttons: Button[][];
  /** The link shown as a large preview; absent = no preview. */
  preview?: string;
}

const MIN = 60_000;
const TITLE_MAX = 120;
const CHANNEL_MAX = 60;
const GROUP_LINES = 15;

/** One line without control, bidi and invisible characters. */
export function plainLine(s: string, max: number): string {
  const clean = s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  const chars = [...clean];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : clean;
}

export const flagOf = (iso: string): string => (/^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

const eventTag = (eventId: string) => createHash('sha256').update(eventId).digest('hex').slice(0, 10);
const LETTER: Record<ReviewChoice, string> = { yes: 'y', no: 'n', undo: 'u' };
const DATA = /^sr1:([ynu]):([A-Za-z0-9_-]{11}|fb:\d{6,20}):([0-9a-f]{10})$/;

export const callbackData = (choice: ReviewChoice, videoId: string, eventId: string): string => `sr1:${LETTER[choice]}:${videoId}:${eventTag(eventId)}`;
export function parseCallback(data: unknown): { choice: ReviewChoice; videoId: string; tag: string } | null {
  const m = typeof data === 'string' ? DATA.exec(data) : null;
  const choice = (Object.keys(LETTER) as ReviewChoice[]).find((c) => LETTER[c] === m?.[1]);
  return m && choice ? { choice, videoId: m[2] as string, tag: m[3] as string } : null;
}
/** Is the button about this event? */
export const sameEvent = (tag: string, eventId: string | null): boolean => eventId !== null && eventTag(eventId) === tag;

export const REFUSAL_TEXT: Record<ReviewRefusal, string> = {
  'not-found': 'Цього відео вже немає в черзі.',
  changed: 'Це відео тепер стосується іншого міста - дивись адмінку.',
  ended: 'Трансляція вже завершилась або стала закритою.',
  late: 'Північ там давно минула.',
  full: 'Для цього міста вже досить трансляцій. Спершу зніми якусь.',
  archived: 'Це відео вже в архіві.',
  failed: 'Не вдалося. Спробуй ще раз або відкрий адмінку.',
};

const duration = (ms: number): string => {
  const m = Math.round(ms / MIN);
  return m < 60 ? `${m} хв` : `${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ''}`;
};
const midnightLine = (moment: number, at: number): string => (moment > at ? `До півночі там ${duration(moment - at)}` : `Північ там була ${duration(at - moment)} тому`);

const VERDICT = { fit: 'підходить', not: 'не підходить', unsure: 'не певен' } as const;
const PICTURE = { frame: '', cover: ' Це обкладинка, не кадр ефіру.', unclear: ' Не ясно, чи це кадр ефіру.' } as const;

export function opinionLine(review: ReviewRecord | null | undefined): string | null {
  const o = review?.opinion;
  if (!o) return null;
  const shows = plainLine(o.shows, TITLE_MAX);
  return `Claude: ${VERDICT[o.verdict]}, ${Math.round(o.confidence * 100)} %${shows ? ` - ${shows}` : ''}.${PICTURE[o.picture]}`.replace('..', '.');
}

function stateLine(c: StoredCandidate): string | null {
  const acted = c.review?.acted;
  if (doubted(c)) return '❓ Зараз на сайті, але Claude проти';
  if (c.state === 'approved' || c.state === 'active') return acted === 'published' ? '✅ На сайті - поставив Claude' : '✅ На сайті';
  if (c.state === 'rejected') {
    if (acted === 'removed') return '✖️ Claude зняв із сайту';
    if (c.reason === 'claude') return '✖️ Claude відхилив';
    return c.reason === 'owner' ? '✖️ Не беремо' : 'Трансляція завершилась або недоступна';
  }
  return c.state === 'dead' || c.state === 'archive' ? 'Трансляція завершилась' : null;
}

/** `320 тис. підписників, з 2016 року, TH`: a big old channel is hard to fake. */
export function channelLine(ch: JudgedChannel | undefined): string | null {
  if (!ch) return null;
  const n = ch.subscribers;
  const size = n === null ? null : `підписників: ${n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace('.', ',')} млн` : n >= 1_000 ? `${Math.round(n / 1_000)} тис.` : n}`;
  const parts = [size, ch.since === null ? null : `на YouTube з ${new Date(ch.since).getUTCFullYear()} року`, ch.country ? `країна ${flagOf(ch.country)} ${ch.country}` : null].filter(Boolean);
  return parts.length ? `Про канал: ${parts.join(' · ')}` : null;
}

export interface CardContext {
  place: ReviewPlace | undefined;
  moment: number;
  /** The time the message counts from (when it was sent), so an edit never changes only the minutes. */
  at: number;
  /** Buttons work in a private chat with the owner only. */
  taps: boolean;
  adminUrl: string | null;
  /** The event is a guess of the city's clock. */
  clockGuess?: boolean;
}

/** Said wherever the owner decides about such a video (Telegram; the admin has its own copy). */
export const FACEBOOK_LINE = 'Facebook: чи йде ефір, сервер не бачить і обриву не помітить. Відкрий і подивись.';
export const CLOCK_LINE = '⚠️ Перевір пояс: місто не з нашого списку.';

const adminButton = (adminUrl: string | null, videoId?: string): Button[] => (adminUrl ? [{ text: 'Відкрити в адмінці', url: videoId ? `${adminUrl}&video=${encodeURIComponent(videoId)}` : adminUrl }] : []);

/** The message of one video in its present state. */
export function cardMessage(c: StoredCandidate, ctx: CardContext): OutMessage {
  const eventId = c.eventId ?? '';
  const url = streamPageUrl(c.videoId);
  const facebook = isFacebookId(c.videoId);
  const waiting = c.state === 'proposed';
  const onAir = c.startedAt && c.startedAt <= ctx.at ? `в ефірі ${duration(ctx.at - c.startedAt)}` : c.liveBroadcastContent === 'live' ? 'в ефірі' : 'ще не почалась';
  const name = c.channelTitle ? plainLine(c.channelTitle, CHANNEL_MAX) : '';
  const channel = name ? `Канал: ${name} · ` : '';
  const starts = c.scheduledStartTime && c.scheduledStartTime > ctx.at ? `Початок за ${duration(c.scheduledStartTime - ctx.at)}` : null;
  const refusal = c.review?.refusal;
  const lines = [
    stateLine(c),
    `${flagOf(ctx.place?.iso ?? '')} ${placeName(ctx.place, c)}`.trim(),
    midnightLine(ctx.moment, ctx.at),
    '',
    c.title ? plainLine(c.title, TITLE_MAX) : null,
    facebook ? [name ? `Сторінка: ${name}` : null, starts].filter(Boolean).join(' · ') || null : `${channel}${onAir}${c.viewers ? ` · дивляться ${c.viewers}` : ''}`,
    channelLine(c.review?.channel),
    facebook ? FACEBOOK_LINE : null,
    waiting && ctx.clockGuess ? CLOCK_LINE : null,
    opinionLine(c.review),
    c.review?.replaced ? `Замість «${plainLine(c.review.replaced, TITLE_MAX)}» - місць більше не було.` : null,
    refusal ? `⚠️ ${REFUSAL_TEXT[refusal]}` : null,
    url,
  ];
  const tap = (choice: ReviewChoice, text: string): Button => ({ text, data: callbackData(choice, c.videoId, eventId) });
  const row: Button[] = !ctx.taps
    ? []
    : doubted(c)
      ? [tap('no', '✖️ Зняти'), tap('yes', 'Лишити')]
    : c.state === 'proposed'
      ? [tap('yes', '✅ На сайт'), tap('no', '✖️ Ні')]
      : c.state === 'approved' || c.state === 'active'
        ? [tap('undo', 'Скасувати')]
        : c.state === 'rejected' && c.reason === 'owner'
          ? [tap('undo', 'Скасувати')]
          : c.state === 'rejected' && c.reason === 'claude'
            ? [tap('yes', 'Все одно на сайт')]
            : [];
  return { text: lines.filter((l) => l !== null).join('\n'), buttons: [row, adminButton(ctx.adminUrl, c.videoId)].filter((r) => r.length), ...(facebook ? {} : { preview: url }) };
}

/** Many at once: one message with the link to the queue. */
export function groupMessage(rows: readonly { c: StoredCandidate; place: ReviewPlace | undefined; moment: number }[], at: number, adminUrl: string | null): OutMessage {
  const line = ({ c, place, moment }: (typeof rows)[number]) =>
    `${stateLine(c) ?? '❔'} ${flagOf(place?.iso ?? '')} ${placeName(place, c)} - ${midnightLine(moment, at).toLowerCase()}`;
  const more = rows.length - GROUP_LINES;
  const waiting = rows.filter((r) => r.c.state === 'proposed' || doubted(r.c)).length;
  const head = waiting ? `Чекають твого рішення: ${waiting}` : `Claude вирішив сам: ${rows.length}`;
  return { text: [head, '', ...rows.slice(0, GROUP_LINES).map(line), ...(more > 0 ? [`і ще ${more}`] : [])].join('\n'), buttons: [adminButton(adminUrl)].filter((r) => r.length) };
}

export const digestOf = (m: OutMessage): string => createHash('sha256').update(JSON.stringify(m)).digest('hex').slice(0, 16);
