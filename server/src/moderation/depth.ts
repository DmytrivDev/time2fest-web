/**
 * Quiet-mode score of a comment (owner decision 2026-12-29), ring 3: how much it says, 0 … 1. Independent of the verdict:
 * it runs beside it, uses the same provider and spend counter, and every failure is `null`, never an error. Nothing is
 * asked for a text the shared rules refuse, nor while moderation is in `fallback` (provider down, spend ceiling).
 */
import type { TextKind } from '@time2fest/rules/text';
import { parseDepth } from '../domain/moderation/output';
import type { SpendRequest } from '../domain/moderation/spend';
import type { TokenUsage } from './ports';
import type { ProviderId, ProviderLayer } from './providers';
import { bounded, PER_CALL_MS } from './verdict';

export interface DepthService {
  /** 0 … 1, or `null` when there is no score. Never rejects. */
  depth(text: string): Promise<number | null>;
}

export interface DepthDeps {
  layer: Pick<ProviderLayer, 'usable' | 'state' | 'side'>;
  spend: { record(provider: ProviderId, usage: TokenUsage | undefined, request: SpendRequest): void };
  /** `textRulesFor` of `@time2fest/rules/text`. */
  rules: (kind: TextKind, text: string) => { reason: string } | null;
  /** The `max_tokens` of the adapter (spend estimate of a call without `usage`). */
  maxTokens: number;
  perCallMs?: number;
}

export function createDepthService({ layer, spend, rules, maxTokens, perCallMs = PER_CALL_MS }: DepthDeps): DepthService {
  return {
    async depth(text) {
      try {
        if (rules('message', text) !== null || layer.state('moderation').state === 'fallback') return null;
        const provider = layer.usable('moderation')[0];
        if (provider === undefined) return null;
        const signal = AbortSignal.timeout(perCallMs);
        const answer = await layer.side(
          'depth',
          provider,
          async () => {
            const a = await bounded(provider.depth(text, signal), signal);
            if (a.ok) spend.record(provider.id, a.usage, { chars: text.length, maxTokens });
            return a;
          },
          (v) => parseDepth(v.raw) !== null,
        );
        return answer.ok ? parseDepth(answer.value.raw) : null;
      } catch {
        return null;
      }
    },
  };
}
