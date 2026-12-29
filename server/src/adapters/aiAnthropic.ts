/**
 * Anthropic Messages adapter (ring 4, SPEC-09 AC-44, AC-45). Sends exactly: model, max_tokens,
 * thinking, system, messages; headers x-api-key, anthropic-version, content-type. No metadata,
 * temperature or sampling fields. Reads the raw answer string and the usage; parsing is the domain's.
 */
import type { AiProvider, ProviderAnswer, TokenUsage } from '../moderation/ports';
import {
  asRecord,
  count,
  DEFAULT_TIMEOUT_MS,
  depthInstruction,
  moderationInstruction,
  postJson,
  prompt,
  translationInstruction,
} from './aiHttp';
import { translationScale } from '../domain/moderation/output';

export interface AnthropicConfig {
  url: string;
  apiKey: string | undefined;
  model: string;
  version: string;
  timeoutMs?: number;
}

export const ANTHROPIC_MODERATION_MAX_TOKENS = 32;
/** The quiet-mode score of a comment: the same one-number answer. */
export const ANTHROPIC_DEPTH_MAX_TOKENS = 32;
export const ANTHROPIC_TRANSLATION_MAX_TOKENS = 400;

/** Translation `max_tokens` for a per-call input cap: 400 by default, scaled by `maxInputChars / 200` (SPEC-16 [А16]). */
export function anthropicTranslationMaxTokens(maxInputChars?: number): number {
  return Math.ceil(ANTHROPIC_TRANSLATION_MAX_TOKENS * translationScale(maxInputChars));
}

/**
 * The text and usage of a Messages answer; `'refused'` when the model declined the content
 * (`stop_reason: "refusal"`, or a readable envelope with no text block first — security S1);
 * `undefined` when the envelope itself is unreadable.
 */
function parse(json: unknown): { text: string; usage?: TokenUsage } | 'refused' | undefined {
  const root = asRecord(json);
  const content = root?.content;
  if (!Array.isArray(content)) return undefined;
  if (root?.stop_reason === 'refusal') return 'refused';
  const first = asRecord(content[0]);
  if (first === undefined || first.type !== 'text' || typeof first.text !== 'string') return 'refused';
  const u = asRecord(root?.usage);
  const usage =
    u === undefined
      ? undefined
      : {
          input: count(u.input_tokens),
          output: count(u.output_tokens),
          cacheRead: count(u.cache_read_input_tokens),
          cacheWrite: count(u.cache_creation_input_tokens),
        };
  return { text: first.text, ...(usage === undefined ? {} : { usage }) };
}

export function createAnthropicProvider(config: AnthropicConfig): AiProvider {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const call = async (
    { system, user }: { system: string; user: string },
    maxTokens: number,
    signal: AbortSignal,
  ): Promise<ProviderAnswer<{ raw: string }>> => {
    if (config.apiKey === undefined) return { ok: false, kind: 'not-configured' };
    const answer = await postJson({
      url: `${config.url.replace(/\/+$/, '')}/v1/messages`,
      headers: { 'x-api-key': config.apiKey, 'anthropic-version': config.version, 'content-type': 'application/json' },
      body: {
        model: config.model,
        max_tokens: maxTokens,
        thinking: { type: 'disabled' },
        system,
        messages: [{ role: 'user', content: user }],
      },
      signal,
      timeoutMs,
    });
    if (!answer.ok) return answer;
    const parsed = parse(answer.value);
    if (parsed === undefined) return { ok: false, kind: 'malformed' };
    if (parsed === 'refused') return { ok: false, kind: 'refused' };
    return { ok: true, value: { raw: parsed.text }, ms: answer.ms, ...(parsed.usage === undefined ? {} : { usage: parsed.usage }) };
  };

  const moderate: AiProvider['moderate'] = (text, lang, signal) =>
    call(
      prompt(moderationInstruction, text, lang === undefined ? undefined : `Language: ${lang}`),
      ANTHROPIC_MODERATION_MAX_TOKENS,
      signal,
    );

  return {
    id: 'anthropic',
    configured: config.apiKey !== undefined,
    moderate,
    depth: (text, signal) => call(prompt(depthInstruction, text), ANTHROPIC_DEPTH_MAX_TOKENS, signal),
    async translate({ text, to, from }, signal, options) {
      const langLine = `Translate ${from === undefined ? '' : `from ${from} `}to ${to}.`;
      const answer = await call(prompt(translationInstruction, text, langLine), anthropicTranslationMaxTokens(options?.maxInputChars), signal);
      return answer.ok ? { ...answer, value: { text: answer.value.raw } } : answer;
    },
    probe: (signal) => moderate('ping', undefined, signal),
  };
}
