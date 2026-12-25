/**
 * Тип трансляції - з самих джерел, а не з каталогу (SPEC-21b): каталог знає тип лише для великих міст, а пошук знаходить
 * ефіри й камери будь-де. Камера не підписується «Головне святкування», знайдений ефір не лишається «Лише відлік».
 */
import type { CelebrationType, Ms, StreamChain } from '@/lib/data/types';
import { sourceStatus } from '@/lib/engine/sourceStatus';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';

type Chains = ReadonlyMap<string, StreamChain>;

/** Тип того, що зараз іде наживо; нічого не йде - `fallback` (тип події з каталогу). */
export function liveTypeOf(chain: StreamChain | undefined, now: Ms, fallback: CelebrationType): CelebrationType {
  if (!FULL_SITE_BUILD) return fallback; // демо - як було
  return chain?.sources.find((s) => sourceStatus(s, now) === 'live')?.kind ?? fallback;
}

/** Тип міста на мапі: перше джерело ланцюжка; джерел немає - `countdown-only`. */
export function chainTypeOf(chain: StreamChain | undefined): CelebrationType {
  return chain?.sources[0]?.kind ?? 'countdown-only';
}

/** Ключ для `useMemo`: змінюється, лише коли з'явилось чи зникло джерело, а не з кожною зміною його стану. */
export function chainTypesKey(chains: Chains): string {
  return [...chains.values()].map((c) => `${c.eventId}:${chainTypeOf(c)}`).sort().join('|');
}
