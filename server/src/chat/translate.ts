/**
 * Chat translation (SPEC-16 [П-9]; AC-34…AC-41, AC-57, NFR-4, NFR-6), application ring.
 * Order: pass (`hasPass`, else `forbidden`) → the target by `messageId` must be a visible regular message (else
 * `not_found`, and the cached rows of that id are deleted — lazy purge, AC-36) → `to === lang` → the stored text, no AI
 * → cache hit (no AI, no ceiling check) → the shared AI ceiling exhausted → `rate_limited`/`translate-limit` with
 * `retryAfterMs` (the only limit, OQ-2) → the SPEC-09 service over the STORED text and `lang` (input up to 500, [А16]) →
 * the output's moderation verdict must be `allow` ([А11]) → cache insert. Any provider failure (down, task in fallback,
 * a wrong output) → `unavailable`, nothing cached. The text and `from` of the request never reach this service.
 * S16-02: a failed attempt is remembered per (message, language) — 5 min for a provider failure, 1 h for an output that
 * failed the verdict — and answers `unavailable` with no AI call; concurrent misses of one pair make ONE AI call (a
 * fast-store claim shared by every node and bundle); the others poll the cache for its result.
 * Spend is recorded by the SPEC-09 service in the same counter as moderation (AC-57). Log lines carry event names only.
 * No module-level state: the cache lives in Postgres (`moderationStores.ts`), the guard in the fast store.
 */
import type { ApiError } from '@time2fest/contracts';
import type { Outcome } from '../domain/moderation/verdict';
import { targetOk } from '../domain/chat/targets';
import { answerFrom, CHAT_TRANSLATE_MAX_INPUT, ceilingRetryAfterMs, translateStep, type CeilingTotals } from '../domain/chat/translate';
import type { TranslationInput } from '../moderation/ports';
import type { TranslationCallOptions, TranslationResult } from '../moderation/translate';
import type { RightsDb } from '../rights/ports';
import type { MessageStore, TranslateGuard, TranslationCache } from './ports';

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
  /** S16-02: shared negative cache + single flight of one (message, language). */
  guard: TranslateGuard;
  /** Server clock, epoch ms. */
  clock: { now(): number };
  log: { warn(fields: Record<string, unknown>): void };
  /** Wait between the polls of a caller that lost the claim (real time; tests may shorten it). */
  sleep?(ms: number): Promise<void>;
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

/** S16-02: an output that failed the verdict is not asked again for this long (the same text gives the same output). */
export const TRANSLATE_REJECTED_TTL_MS = 60 * 60_000;
/** S16-02: a provider failure (down, timeout, a rejected output of the SPEC-09 check) is not asked again for this long. */
export const TRANSLATE_FAILED_TTL_MS = 5 * 60_000;
/** S16-02: the claim of the one AI call of a (message, language): the SPEC-09 total budget (6 s) + the verdict, with room. */
export const TRANSLATE_CLAIM_TTL_MS = 15_000;
/** Poll step of a caller that waits for the claim holder's result. */
export const TRANSLATE_POLL_MS = 200;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createChatTranslate(deps: ChatTranslateDeps): ChatTranslate {
  const sleep = deps.sleep ?? realSleep;

  /** One AI call under the claim; the result is cached, a failure remembered (never both). */
  async function callAi(db: RightsDb, messageId: string, to: string, input: TranslationInput, from: string): Promise<ChatTranslateResult> {
    try {
      // The previous holder may have finished between our cache read and our claim: read again under the claim.
      const cached = await deps.cache.get(db, messageId, to);
      if (cached !== null) return { ok: true, value: { text: cached, from } };
      if (await deps.guard.failed(messageId, to)) return UNAVAILABLE;
      const out = await deps.ai.translate(input, { maxInputChars: CHAT_TRANSLATE_MAX_INPUT });
      if (!out.ok) {
        await deps.guard.markFailed(messageId, to, TRANSLATE_FAILED_TTL_MS);
        return UNAVAILABLE;
      }
      if ((await deps.ai.verdict(out.text)) !== 'allow') {
        await deps.guard.markFailed(messageId, to, TRANSLATE_REJECTED_TTL_MS);
        return UNAVAILABLE;
      }
      await deps.cache.put(db, messageId, to, out.text, deps.clock.now()).catch(() => deps.log.warn({ event: 'chat-translate-cache-failed' }));
      return { ok: true, value: { text: out.text, from } };
    } catch {
      await deps.guard.markFailed(messageId, to, TRANSLATE_FAILED_TTL_MS);
      return UNAVAILABLE;
    } finally {
      await deps.guard.release(messageId, to);
    }
  }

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
      const input: TranslationInput = { text: msg.text, to, ...(step.from !== undefined ? { from: step.from } : {}) };

      // S16-02: a cached answer, a remembered failure, or the claim holder's result — only one AI call per (message,
      // language) at a time on every node, and none while a failure is remembered.
      const polls = Math.ceil(TRANSLATE_CLAIM_TTL_MS / TRANSLATE_POLL_MS);
      for (let i = 0; ; i += 1) {
        const cached = await deps.cache.get(db, messageId, to);
        if (cached !== null) return { ok: true, value: { text: cached, from } };
        if (await deps.guard.failed(messageId, to)) return UNAVAILABLE;
        if (deps.ai.reached()) {
          return fail({ code: 'rate_limited', reason: 'translate-limit', retryAfterMs: ceilingRetryAfterMs(deps.clock.now(), deps.ai.totals()) });
        }
        if (await deps.guard.claim(messageId, to, TRANSLATE_CLAIM_TTL_MS)) return callAi(db, messageId, to, input, from);
        if (i >= polls) return UNAVAILABLE;
        await sleep(TRANSLATE_POLL_MS);
      }
    },
  };
}
