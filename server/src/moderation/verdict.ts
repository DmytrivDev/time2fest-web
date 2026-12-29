/**
 * Verdict service (SPEC-09 AC-10 … AC-16), ring 3. Order of one verdict:
 *
 * 1. the shared rules of the text's kind: a violation is `block` / `rules`, no provider call (AC-10, С19);
 * 2. the providers the layer calls usable now, in order (primary, then backup), 3 s each and 4 s in
 *    total; an answer that is not the strict `{"score": 0..1}` is a provider error (AC-12, AC-14);
 * 3. no usable answer, or the task in `fallback`: the fallback filter, `source: 'fallback'` (AC-13).
 *
 * Fail-closed: an error never becomes `allow` from a provider. A toast's or message's AI `allow` is
 * also run through the fallback filter (extended list); if that blocks, the verdict is `block` with
 * `source: 'fallback'`, the filter being what decided (security S3). A `lang` that is not a language
 * tag is dropped before it reaches a prompt (S5). A nick's AI `block` / `review` carries the
 * reason `forbidden` (AC-15). `recheck` answers from a provider only, else `unavailable` (AC-16).
 * Ports and pure rules arrive as parameters; the time budget is read on the injected monotonic clock.
 */
import type { TextKind } from '@time2fest/rules/text';
import { outcomeOf, type Outcome } from '../domain/moderation/verdict';
import { parseScore } from '../domain/moderation/output';
import type { ModerationSettings } from '../domain/moderation/settings';
import type { SpendRequest } from '../domain/moderation/spend';
import type { Clock } from '../ports';
import type { AiProvider, ProviderAnswer, TokenUsage } from './ports';
import type { SpendScope } from './spend';
import type { ProviderId, ProviderLayer } from './providers';

export type { TextKind };
export type VerdictSource = 'rules' | 'primary' | 'backup' | 'fallback';

export interface VerdictInput {
  kind: TextKind;
  text: string;
  lang?: string;
  /**
   * `toasts`: the call spends the toast check's sub-budget too (security S4); once it is spent, no
   * provider is asked and the fallback filter decides (`source: 'fallback'`). Its provider calls take
   * the toast check's own share of each provider's rate; once that is empty, the filter decides too (N1).
   */
  budget?: SpendScope;
  /**
   * SPEC-16 [П-4]: score thresholds for this call instead of the stored day pair (the chat passes the unattended pair
   * while that mode is on, AC-43). Absent → `settings().reviewThreshold / blockThreshold`, as before.
   */
  thresholds?: { review: number; block: number };
}

export interface Verdict {
  outcome: Outcome;
  source: VerdictSource;
  reason?: string;
}

export type RecheckResult = Verdict | { outcome: 'unavailable' };

export interface VerdictService {
  verdict(input: VerdictInput): Promise<Verdict>;
  recheck(input: VerdictInput): Promise<RecheckResult>;
}

export interface VerdictDeps {
  layer: Pick<ProviderLayer, 'usable' | 'state' | 'call'>;
  spend: {
    record(provider: ProviderId, usage: TokenUsage | undefined, request: SpendRequest, scope?: SpendScope): void;
    settings(): ModerationSettings;
    toastsReached(): boolean;
  };
  /** `textRulesFor` of `@time2fest/rules/text`. */
  rules: (kind: TextKind, text: string) => { reason: string } | null;
  /** `fallbackVerdict` of `@time2fest/rules/text/fallback`. */
  fallback: (kind: TextKind, text: string) => 'allow' | 'block';
  /** Monotonic, ms. */
  clock: Clock;
  /** The moderation primary (its answers are `source: 'primary'`, every other `backup`). */
  primary: ProviderId;
  /** The moderation `max_tokens` of the adapters (spend estimate of a call without `usage`, AC-27). */
  maxTokens: number;
  perCallMs?: number;
  budgetMs?: number;
}

/** A language tag the services accept (`uk`, `en-GB`); anything else is dropped (verdict) or refused (translation). */
export const LANG = /^[a-z]{2,3}(-[A-Z]{2})?$/;

/**
 * One provider's wait (AC-12). Was 1 s: live answers take 0.5-1.05 s, and on 2026-12-29 an insult passed through the
 * fallback filter because its verdict came 3 ms too late. The author already sees the message as «under review».
 */
export const PER_CALL_MS = 3_000;
/** All providers together; the fallback filter is synchronous, so the verdict stays ≤ 4.2 s (AC-13), under the 5 s hold
 * fallback of the chat (`HOLD_FALLBACK_MS`). */
export const PROVIDER_BUDGET_MS = 4_000;

const timedOut = <T>(): ProviderAnswer<T> => ({ ok: false, kind: 'timeout' });

/** Resolves with a `timeout` failure when `signal` aborts, whatever the provider does afterwards. */
export function bounded<T>(work: Promise<ProviderAnswer<T>>, signal: AbortSignal): Promise<ProviderAnswer<T>> {
  if (signal.aborted) return Promise.resolve(timedOut<T>());
  return new Promise((resolve) => {
    const onAbort = () => resolve(timedOut<T>());
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (answer) => {
        signal.removeEventListener('abort', onAbort);
        resolve(answer);
      },
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve({ ok: false, kind: 'http' });
      },
    );
  });
}

export function createVerdictService({
  layer,
  spend,
  rules,
  fallback,
  clock,
  primary,
  maxTokens,
  perCallMs = PER_CALL_MS,
  budgetMs = PROVIDER_BUDGET_MS,
}: VerdictDeps): VerdictService {
  /** The first strict score of a usable provider, or `null` (none usable, all failed, budget spent). */
  async function ask(
    text: string,
    lang: string | undefined,
    budget: SpendScope | undefined,
  ): Promise<{ score: number; source: 'primary' | 'backup' } | null> {
    if (layer.state('moderation').state === 'fallback') return null;
    if (budget === 'toasts' && spend.toastsReached()) return null;
    const started = clock.now();
    const request: SpendRequest = { chars: text.length, maxTokens };
    for (const provider of layer.usable('moderation')) {
      const left = budgetMs - (clock.now() - started);
      if (left <= 0) break;
      const signal = AbortSignal.timeout(Math.max(1, Math.floor(Math.min(perCallMs, left))));
      const answer = await layer.call(
        'moderation',
        provider,
        async () => {
          const a = await bounded(provider.moderate(text, lang, signal), signal);
          // Inside `run`: a rejected (malformed) answer was still billed.
          if (a.ok) spend.record(provider.id, a.usage, request, budget);
          // A toast the provider refused (content or request) may not be billed, but it must still
          // move the toast sub-budget, at the upper estimate (AC-27), or it is free to repeat (N2).
          else if (budget === 'toasts' && (a.kind === 'refused' || a.kind === 'rejected-request')) {
            spend.record(provider.id, undefined, request, budget);
          }
          return a;
        },
        (v) => parseScore(v.raw) !== null,
        budget,
      );
      // The toast check's share of the bucket is empty: straight to the filter, no other request (N1).
      if (!answer.ok && answer.kind === 'throttled' && budget === 'toasts') return null;
      if (!answer.ok) continue;
      const score = parseScore(answer.value.raw);
      if (score === null) continue;
      return { score, source: sourceOf(provider) };
    }
    return null;
  }

  const sourceOf = (p: AiProvider): 'primary' | 'backup' => (p.id === primary ? 'primary' : 'backup');

  function fromScore(kind: TextKind, score: number, source: 'primary' | 'backup', thresholds?: { review: number; block: number }): Verdict {
    const s = spend.settings();
    const outcome = outcomeOf(score, thresholds ?? { review: s.reviewThreshold, block: s.blockThreshold });
    if (kind === 'nick' && outcome !== 'allow') return { outcome, source, reason: 'forbidden' };
    return { outcome, source };
  }

  /** An AI verdict, with the fallback filter as a second check of a toast's or message's `allow`. */
  function fromAi(
    kind: TextKind,
    text: string,
    ai: { score: number; source: 'primary' | 'backup' },
    thresholds?: { review: number; block: number },
  ): Verdict {
    const v = fromScore(kind, ai.score, ai.source, thresholds);
    if (v.outcome === 'allow' && (kind === 'toast' || kind === 'message') && fallback(kind, text) === 'block') {
      return { outcome: 'block', source: 'fallback' };
    }
    return v;
  }

  const langOf = (lang: string | undefined) => (typeof lang === 'string' && LANG.test(lang) ? lang : undefined);

  function byRules(kind: TextKind, text: string): Verdict | null {
    const rule = rules(kind, text);
    return rule ? { outcome: 'block', source: 'rules', reason: rule.reason } : null;
  }

  return {
    async verdict({ kind, text, lang, budget, thresholds }) {
      const ruled = byRules(kind, text);
      if (ruled) return ruled;
      const ai = await ask(text, langOf(lang), budget);
      if (ai) return fromAi(kind, text, ai, thresholds);
      if (fallback(kind, text) === 'allow') return { outcome: 'allow', source: 'fallback' };
      return kind === 'nick' ? { outcome: 'block', source: 'fallback', reason: 'forbidden' } : { outcome: 'block', source: 'fallback' };
    },
    async recheck({ kind, text, lang, budget, thresholds }) {
      const ruled = byRules(kind, text);
      if (ruled) return ruled;
      const ai = await ask(text, langOf(lang), budget);
      return ai ? fromAi(kind, text, ai, thresholds) : { outcome: 'unavailable' };
    },
  };
}
