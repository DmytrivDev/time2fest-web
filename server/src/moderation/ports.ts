/**
 * Moderation ports (ring 2, SPEC-09): what the domain asks of an AI provider. Speaks text, language
 * and task only; no vendor type, header or field name crosses this line.
 */

/** Token counts normalised across providers (cache hit/miss counted apart from plain input). */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * `refused`: the provider answered, but declined the content (Anthropic `stop_reason: "refusal"` or an
 * empty answer). The transport worked, so health counts it as a success;
 * the caller never treats it as `allow` (security S1).
 */
/**
 * `rejected-request`: the provider refused the request itself (HTTP 400 / 413 / 422) — user text can
 * cause that, so on a user call it is a healthy sample like `refused`, never `allow` (security S6).
 * `saturated`: the account's rate limit (HTTP 429); no health sample, the provider is skipped for a
 * backoff (security S7). `throttled`: this process's own token bucket for the provider is empty; the
 * request was never sent and no health sample is recorded (S7).
 */
export type ProviderFailureKind =
  | 'http'
  | 'timeout'
  | 'malformed'
  | 'refused'
  | 'rejected-request'
  | 'saturated'
  | 'throttled'
  | 'not-configured';

export type ProviderAnswer<T> =
  | { ok: true; value: T; usage?: TokenUsage; ms: number }
  | { ok: false; kind: ProviderFailureKind; status?: number; retryAfterMs?: number };

/** The model's raw answer to a moderation task; the strict score parse lives in the domain. */
export interface ModerationRaw {
  raw: string;
}

export interface TranslationInput {
  text: string;
  to: string;
  from?: string;
}

export interface AiProvider {
  /**
   * Provider id. Production wires only `anthropic` (the second provider was removed from the product on 2026-11-26,
   * owner decision); the layer treats ids as data, so tests may build a backup with any other id.
   */
  readonly id: string;
  /** False when the key is absent: every call answers `not-configured` without a network request. */
  readonly configured: boolean;
  moderate(text: string, lang: string | undefined, signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>>;
  /** Quiet mode: how much the text says; the raw answer is parsed by the domain (`parseDepth`). */
  depth(text: string, signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>>;
  /**
   * `options.maxInputChars`: the caller's input cap for this call (SPEC-16 [А16]); the adapter scales its output budget
   * (`max_tokens`) with it, absent → the SPEC-09 default.
   */
  translate(input: TranslationInput, signal: AbortSignal, options?: { maxInputChars?: number }): Promise<ProviderAnswer<{ text: string }>>;
  /** A minimal real call that checks the provider answers (health). */
  probe(signal: AbortSignal): Promise<ProviderAnswer<ModerationRaw>>;
}
