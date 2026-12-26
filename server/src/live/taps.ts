/**
 * The owner's taps in Telegram, ring 3: ONE long poll per bot token (Telegram gives every update to one reader only), shared
 * by everything that sends buttons - the stream review and the Streamer Pass applications. Runs under the lease of the
 * review, so one process reads whatever is switched on. A tap counts only from the owner in the private chat with the bot;
 * a stranger gets no answer and no log line. One failing tap never loses the others of the same answer.
 */
import type { Alarm } from '../ports';
import type { LiveLease } from './ports';
import type { ReviewTelegram, TelegramTap } from './reviewPorts';

/** The one lease of everything that talks to the owner in Telegram with buttons. */
export const TELEGRAM_LEASE = 'live-review';
export const TELEGRAM_LEASE_MS = 60_000;
export const POLL_BACKOFF_MS = 30_000;

/** A private chat: its id is the owner's own id. */
export const isPrivateChat = (chatId: string): boolean => /^[1-9]\d{0,18}$/.test(chatId);

export interface TapHandler {
  /** Is this button mine? */
  owns(data: unknown): boolean;
  /** `true` - the tap changed something. */
  handle(tap: TelegramTap): Promise<boolean>;
}

export interface TapPollerDeps {
  telegram: { api: ReviewTelegram; chatId: string };
  lease: LiveLease;
  alarm: Alarm;
  /** In order; the first that owns the button takes it. */
  handlers: readonly TapHandler[];
  /** Ends the long poll. */
  signal: AbortSignal;
  sleep(ms: number): Promise<void>;
}

/** One long poll per call; `0` at once in a group chat (no buttons there) or when another process holds the lease. */
export function createTapPoller(d: TapPollerDeps): () => Promise<number> {
  const { api, chatId } = d.telegram;
  let offset: number | undefined;
  let conflictTold = false;

  return async () => {
    if (!isPrivateChat(chatId) || d.signal.aborted || !(await d.lease.acquire(TELEGRAM_LEASE, TELEGRAM_LEASE_MS))) return 0;
    const got = await api.taps(offset, d.signal);
    if (!got.ok) {
      if (d.signal.aborted) return 0;
      // 409: another program reads the same bot, so taps are lost.
      if (got.status === 409 && !conflictTold) {
        conflictTold = true;
        d.alarm.raise({ level: 'page', source: 'live', code: 'live/review-taps-conflict' });
      }
      await d.sleep(got.retryAfterMs ?? POLL_BACKOFF_MS);
      return 0;
    }
    conflictTold = false;
    offset = got.value.next;
    let done = 0;
    let failure: { error: unknown } | undefined;
    for (const tap of got.value.taps) {
      if (tap.chatType !== 'private' || tap.fromId !== chatId || tap.chatId !== chatId) continue;
      const handler = d.handlers.find((h) => h.owns(tap.data));
      try {
        if (!handler) await api.answer(tap.callbackId, 'Ця кнопка вже не діє.', true);
        else if (await handler.handle(tap)) done += 1;
      } catch (error) {
        failure ??= { error };
        await api.answer(tap.callbackId, 'Не вдалося. Натисни ще раз.', true).catch(() => undefined);
      }
    }
    if (failure) throw failure.error;
    return done;
  };
}
