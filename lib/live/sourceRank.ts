/**
 * Що за джерело: головна трансляція місця, додаткова чи камера (SPEC-21b, рішення власника 2026-12-25). Чисті функції.
 *
 * Порядок (`order`) сервера: < 500 — справжні святкування, 500–999 — звичайне цілодобове ТБ (запас), ≥ 1000 — вебкамери.
 * У даних збірки камери мають малий `order`, тож тип `webcam` важливіший за номер.
 */
import type { Ms, StreamChain, StreamSource } from '@/lib/data/types';
import { isPlayable, sourceStatus } from '@/lib/engine/sourceStatus';
import { awaitsStart, firstStarted } from '@/lib/engine/startedFirst';

export const RESERVE_TV_ORDER = 500;
export const WEBCAM_ORDER = 1_000;

type Ranked = Pick<StreamSource, 'kind' | 'order' | 'platform'>;

export function sourceTier(s: Ranked): 'celebration' | 'tv' | 'webcam' {
  if (s.kind === 'webcam' || s.order >= WEBCAM_ORDER) return 'webcam';
  return s.order >= RESERVE_TV_ORDER ? 'tv' : 'celebration';
}

const byOrder = (a: StreamSource, b: StreamSource) => a.order - b.order;

/**
 * Головна трансляція події (країни) — не більше однієї: перше святкування, що йде зараз; ніщо не йде — перше, на яке чекаємо, а
 * після свята — перший запис.
 * У країни лише запасні джерела (ТБ, камери) — `null`.
 */
export function leadingSource(chain: StreamChain | undefined | null, now: Ms): StreamSource | null {
  const all = (chain?.sources ?? []).filter((s) => sourceTier(s) === 'celebration').sort(byOrder);
  return firstStarted(all.filter((s) => isPlayable(s, now)), now) ?? all.find((s) => sourceStatus(s, now) === 'expected') ?? all[0] ?? null;
}

/** Місто трансляції поза розкладом: у країні їх до трьох (рішення власника 2026-12-25); `null` — місто самої події. */
export function sourceCity(s: Pick<StreamSource, 'city'>): string | null {
  return s.city?.key ?? null;
}

/** Основні трансляції країни: по одній (`leadingSource`) на місто; перша — головна країни, її бере автопілот. */
export function leadingSources(chain: StreamChain | undefined | null, now: Ms): StreamSource[] {
  const first = leadingSource(chain, now);
  if (!chain || !first) return [];
  const home = sourceCity(first);
  const cities = new Map<string | null, StreamSource[]>();
  for (const s of chain.sources) {
    const city = sourceCity(s);
    cities.set(city, [...(cities.get(city) ?? []), s]);
  }
  const rest = [...cities].filter(([city]) => city !== home).flatMap(([, sources]) => leadingSource({ ...chain, sources }, now) ?? []);
  return [first, ...rest.sort(byOrder)];
}

/** Група списку «Обрати трансляцію»: основна — перша в кожному місті, решта (ТБ, вебкамери, другі) — додаткові. */
export function sourceGroup(source: Pick<StreamSource, 'id'>, chain: StreamChain | undefined | null, now: Ms): 'main' | 'extra' {
  return leadingSources(chain, now).some((s) => s.id === source.id) ? 'main' : 'extra';
}

/** Режим вечірки: 1 — головна трансляція, 2 — телеканали, 3 — вебкамери, 4 — Facebook (коли іншого немає), 5 — сцена. */
export type PartyRank = 1 | 2 | 3 | 4 | 5;
export const PARTY_SCENE: PartyRank = 5;

export function partyRank(source: StreamSource, chain: StreamChain | undefined | null, now: Ms): PartyRank {
  if (source.platform === 'facebook') return 4;
  const tier = sourceTier(source);
  if (tier === 'webcam') return 3;
  if (tier === 'celebration' && leadingCelebration(chain, now) === source.id) return 1; // одна на країну; інші міста — далі
  return 2;
}

/** Перше святкування не з Facebook, яке можна показати зараз. */
function leadingCelebration(chain: StreamChain | undefined | null, now: Ms): string | null {
  const sources = (chain?.sources ?? []).filter((s) => s.platform !== 'facebook');
  return leadingSource(chain ? { ...chain, sources } : null, now)?.id ?? null;
}

/**
 * Ланцюжок для режиму вечірки: ті самі джерела за пріоритетом (`order` переписано, бо плеєр бере перше придатне за ним).
 * Facebook без згоди людини не береться: режим іде сам, спитати нікого.
 */
export function partyChain(chain: StreamChain, now: Ms, facebookConsent: boolean): StreamChain {
  const sources = chain.sources
    .filter((s) => facebookConsent || s.platform !== 'facebook')
    .map((s) => ({ s, rank: partyRank(s, chain, now) }))
    .sort((a, b) => a.rank - b.rank || a.s.order - b.s.order)
    .map(({ s }, order) => ({ ...s, order }));
  return { ...chain, sources };
}

/** Найкраще, що подія може показати в режимі вечірки зараз. */
export function partyRankOfChain(chain: StreamChain | undefined, now: Ms, facebookConsent: boolean): PartyRank {
  let best: PartyRank = PARTY_SCENE;
  const playable = (chain?.sources ?? []).filter((s) => (facebookConsent || s.platform !== 'facebook') && isPlayable(s, now));
  const started = playable.filter((s) => !awaitsStart(s, now));
  for (const s of started.length ? started : playable) {
    const r = partyRank(s, chain, now);
    if (r < best) best = r;
  }
  return best;
}
