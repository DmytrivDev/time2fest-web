/**
 * Chat translation (SPEC-16 [П-9]; AC-34…AC-41, AC-57, NFR-4, NFR-6), application ring.
 * Order: pass (`hasPass`, else `forbidden`) → the target by `messageId` must be a visible regular message (else
 * `not_found`, and the cached rows of that id are deleted — lazy purge, AC-36) → `to === lang` → the stored text, no AI
 * → cache hit (no AI, no ceiling check) → the shared AI ceiling exhausted → `rate_limited`/`translate-limit` with
 * `retryAfterMs` (the only limit, OQ-2) → the SPEC-09 service over the STORED text and `lang` (input up to 500, [А16]) →
 * the output's moderation verdict must be `allow` ([А11]) → cache insert. Any provider failure (down, task in fallback,
 * a wrong output) → `unavailable`, nothing cached. The text and `from` of the request never reach this service.
 * Spend is recorded by the SPEC-09 service in the same counter as moderation (AC-57). Log lines carry event names only.
 * No module-level state: the cache lives in Postgres.
 */
import type { ApiError } from '@time2fest/contracts';
import type { Outcome } from '../domain/moderation/verdict';
import { targetOk } from '../domain/chat/targets';
import { answerFrom, CHAT_TRANSLATE_MAX_INPUT, ceilingRetryAfterMs, translateStep, type CeilingTotals } from '../domain/chat/translate';
import type { TranslationInput } from '../moderation/ports';
import type { TranslationCallOptions, TranslationResult } from '../moderation/translate';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { MessageStore, TranslationCache } from './ports';

export interface ChatTranslateDeps {
  db(): Promise<RightsDb>;
  messages: Pick<MessageStore, 'get'>;
  cache: TranslationCache;
  hasPass(subject: string, device: string): Promise<boolean>;
  ai: {
    /** The shared AI ceiling (moderation + translation) counts as reached. */
    reached(): boolean;
    totals(): CeilingTotals;
    translate(input: TranslationInput, options: TranslationCallOptions): Promise<TranslationResult>;
    /** Moderation verdict of the translated text (`kind: 'message'`). */
    verdict(text: string): Promise<Outcome>;
  };
  /** Server clock, epoch ms. */
  clock: { now(): number };
  log: { warn(fields: Record<string, unknown>): void };
}

export interface ChatTranslateInput {
  subject: string;
  device: string;
  messageId: string;
  to: string;
}

export type ChatTranslateResult = { ok: true; value: { text: string; from: string } } | { ok: false; error: ApiError };

export interface ChatTranslate {
  translate(input: ChatTranslateInput): Promise<ChatTranslateResult>;
}

const fail = (error: ApiError): ChatTranslateResult => ({ ok: false, error });
const UNAVAILABLE = fail({ code: 'unavailable' });

export function createChatTranslate(deps: ChatTranslateDeps): ChatTranslate {
  return {
    async translate({ subject, device, messageId, to }) {
      if (!(await deps.hasPass(subject, device))) return fail({ code: 'forbidden' });
      const db = await deps.db();
      const msg = await deps.messages.get(db, messageId);
      if (msg === null || msg.text === null || !targetOk({ ...msg, deleted: msg.deletedAt !== null }, msg.room)) {
        await deps.cache.eraseMessages(db, [messageId]).catch(() => deps.log.warn({ event: 'chat-translate-purge-failed' }));
        return fail({ code: 'not_found' });
      }
      const from = answerFrom(msg.lang);
      const step = translateStep(msg.lang, to);
      if (step.kind === 'same') return { ok: true, value: { text: msg.text, from } };

      const cached = await deps.cache.get(db, messageId, to);
      if (cached !== null) return { ok: true, value: { text: cached, from } };

      if (deps.ai.reached()) {
        return fail({ code: 'rate_limited', reason: 'translate-limit', retryAfterMs: ceilingRetryAfterMs(deps.clock.now(), deps.ai.totals()) });
      }
      const input: TranslationInput = { text: msg.text, to, ...(step.from !== undefined ? { from: step.from } : {}) };
      const out = await deps.ai.translate(input, { maxInputChars: CHAT_TRANSLATE_MAX_INPUT });
      if (!out.ok) return UNAVAILABLE;
      if ((await deps.ai.verdict(out.text)) !== 'allow') return UNAVAILABLE;
      await deps.cache.put(db, messageId, to, out.text, deps.clock.now()).catch(() => deps.log.warn({ event: 'chat-translate-cache-failed' }));
      return { ok: true, value: { text: out.text, from } };
    },
  };
}

/** `chat_translations` (P3 migration); the first stored translation of (message, language) wins. */
export function createSqlTranslationCache(): TranslationCache {
  return {
    async get(db: RightsQuery, messageId, to) {
      const res = await db.query(`SELECT text FROM chat_translations WHERE message_id = $1 AND to_lang = $2`, [messageId, to]);
      const text = res.rows[0]?.text;
      return typeof text === 'string' ? text : null;
    },
    async put(db, messageId, to, text, at) {
      await db.query(`INSERT INTO chat_translations (message_id, to_lang, text, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [messageId, to, text, at]);
    },
    async eraseMessages(db, messageIds) {
      if (messageIds.length === 0) return 0;
      const res = await db.query(`DELETE FROM chat_translations WHERE message_id = ANY($1::text[])`, [messageIds]);
      return res.rowCount;
    },
  };
}
