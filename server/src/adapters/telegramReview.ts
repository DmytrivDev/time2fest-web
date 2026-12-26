/**
 * Telegram with buttons for the stream review (SPEC-21b), ring 4: `sendMessage`, `editMessageText`,
 * `answerCallbackQuery` and long polling `getUpdates` (no public webhook). Same rules as `telegram.ts`: never throws, no
 * `parse_mode`, no redirect, and the token lives only in the URL built for the request — a log line or a result
 * carries the method, the status and an error class name, nothing else.
 */
import type { Logger } from '../ports';
import type { OutMessage } from '../live/reviewMessages';
import type { ReviewTelegram, TelegramAnswer, TelegramTap } from '../live/reviewPorts';

const TIMEOUT_MS = 10_000;
/** Telegram keeps `getUpdates` open this long; the request itself may take a little more. */
export const POLL_SECONDS = 25;
const ANSWER_MAX = 190;

type Json = Record<string, unknown>;
/** The connection was never made: Telegram has not seen the request. */
const NOT_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

const rec = (v: unknown): Json => (typeof v === 'object' && v !== null ? (v as Json) : {});
const idOf = (v: unknown): string => (typeof v === 'number' || typeof v === 'string' ? String(v) : '');

function tapOf(u: Json): TelegramTap | null {
  const q = rec(u.callback_query);
  const message = rec(q.message);
  const chat = rec(message.chat);
  if (typeof q.id !== 'string' || typeof message.message_id !== 'number') return null;
  return {
    updateId: Number(u.update_id),
    callbackId: q.id,
    fromId: idOf(rec(q.from).id),
    chatId: idOf(chat.id),
    chatType: typeof chat.type === 'string' ? chat.type : '',
    messageId: message.message_id,
    data: q.data,
  };
}

export function createReviewTelegram(o: { apiBase: string; token: string; log: Logger; fetch?: typeof fetch }): ReviewTelegram {
  const doFetch = o.fetch ?? globalThis.fetch;
  const base = o.apiBase.replace(/\/+$/, '');

  async function call(method: string, body: Json, signal: AbortSignal): Promise<TelegramAnswer<unknown>> {
    let status: number | undefined;
    let cause: string | undefined;
    let notSent = false;
    let answer: Json = {};
    try {
      const res = await doFetch(`${base}/bot${o.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal, redirect: 'error' });
      status = res.status;
      answer = rec(await res.json().catch(() => null));
      if (res.ok && answer.ok === true) return { ok: true, value: answer.result };
    } catch (err) {
      if (signal.aborted && method === 'getUpdates') return { ok: false };
      cause = err instanceof Error && /^[A-Za-z]+$/.test(err.name) ? err.name : 'Error';
      notSent = NOT_CONNECTED.has(String(rec(rec(err).cause).code));
    }
    // The same text again: nothing to change, not a failure.
    if (method === 'editMessageText' && status === 400 && String(answer.description).includes('not modified')) return { ok: true, value: true };
    o.log.warn({ event: 'review/telegram-failed', method, ...(status !== undefined ? { status } : {}), ...(cause ? { cause } : {}) });
    const retry = rec(answer.parameters).retry_after;
    return { ok: false, ...(status !== undefined ? { status } : {}), ...(notSent ? { notSent } : {}), ...(typeof retry === 'number' && retry > 0 ? { retryAfterMs: Math.min(retry, 300) * 1_000 } : {}) };
  }

  const content = (m: OutMessage): Json => ({
    text: m.text,
    link_preview_options: m.preview ? { url: m.preview, prefer_large_media: true, show_above_text: true } : { is_disabled: true },
    reply_markup: { inline_keyboard: m.buttons.map((row) => row.map((b) => ({ text: b.text, ...(b.data ? { callback_data: b.data } : { url: b.url }) }))) },
  });
  const soon = () => AbortSignal.timeout(TIMEOUT_MS);

  return {
    async send(chatId, m, silent) {
      const r = await call('sendMessage', { chat_id: chatId, ...content(m), disable_notification: silent }, soon());
      if (!r.ok) return r;
      const id = rec(r.value).message_id;
      return typeof id === 'number' ? { ok: true, value: id } : { ok: false };
    },
    async edit(chatId, messageId, m) {
      const r = await call('editMessageText', { chat_id: chatId, message_id: messageId, ...content(m) }, soon());
      return r.ok ? { ok: true, value: true } : r;
    },
    async answer(callbackId, text, alert) {
      await call('answerCallbackQuery', { callback_query_id: callbackId, text: text.slice(0, ANSWER_MAX), show_alert: alert }, soon());
    },
    async taps(offset, signal) {
      const r = await call(
        'getUpdates',
        { timeout: POLL_SECONDS, allowed_updates: ['callback_query'], ...(offset !== undefined ? { offset } : {}) },
        AbortSignal.any([signal, AbortSignal.timeout(POLL_SECONDS * 1_000 + TIMEOUT_MS)]),
      );
      if (!r.ok) return r;
      const updates = (Array.isArray(r.value) ? r.value : []).map(rec);
      const ids = updates.map((u) => Number(u.update_id)).filter(Number.isFinite);
      return { ok: true, value: { taps: updates.map(tapOf).filter((t): t is TelegramTap => t !== null), next: ids.length ? Math.max(...ids) + 1 : offset } };
    },
  };
}
