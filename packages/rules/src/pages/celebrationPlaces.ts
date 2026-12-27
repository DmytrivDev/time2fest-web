/**
 * Where a city sees the New Year in: the name of its stream is «city · place», never the channel's (owner, 27.12.2026).
 * `uk` is the key of the translations (`scripts/prelaunch/stream-places.json`, `PLACES` of `gen-data.mjs`); `aliases` are
 * how a video title names the place (one case, no accents).
 */
export interface CelebrationPlace {
  uk: string;
  aliases: readonly string[];
}

export const CELEBRATION_PLACES: Readonly<Record<string, CelebrationPlace>> = {
  'new-york': { uk: 'Таймс-сквер', aliases: ['times square'] },
  sydney: { uk: 'Гавань', aliases: ['sydney harbour', 'harbour bridge', 'opera house'] },
  'hong-kong': { uk: 'гавань Вікторія', aliases: ['victoria harbour', '維港', '维港'] },
  paris: { uk: 'Єлисейські Поля', aliases: ['champs-elysees', 'champs elysees'] },
  berlin: { uk: 'Бранденбурзькі ворота', aliases: ['brandenburger tor', 'brandenburg gate'] },
  'rio-de-janeiro': { uk: 'пляж Копакабана', aliases: ['copacabana'] },
  london: { uk: 'Біг-Бен і London Eye', aliases: ['big ben', 'london eye'] },
  dubai: { uk: 'Бурдж-Халіфа', aliases: ['burj khalifa', 'برج خليفة'] },
  singapore: { uk: 'Марина-Бей', aliases: ['marina bay'] },
  taipei: { uk: 'Тайбей 101', aliases: ['taipei 101', '台北101'] },
  madrid: { uk: 'Пуерта-дель-Соль', aliases: ['puerta del sol'] },
  bangkok: { uk: 'торговий центр CentralWorld', aliases: ['centralworld', 'central world'] },
  'las-vegas': { uk: 'Лас-Вегас-Стріп', aliases: ['las vegas strip'] },
  rome: { uk: 'Колізей', aliases: ['colosseo', 'colosseum'] },
  istanbul: { uk: 'площа Таксім', aliases: ['taksim'] },
  kyiv: { uk: 'майдан Незалежності', aliases: ['майдан незалежності'] },
  'mexico-city': { uk: 'площа Сокало', aliases: ['zocalo'] },
  honolulu: { uk: 'пляж Вайкікі', aliases: ['waikiki'] },
  auckland: { uk: 'Скай-Тауер', aliases: ['sky tower', 'skycity'] },
  'kuala-lumpur': { uk: 'вежі Петронас', aliases: ['petronas', 'klcc'] },
  edinburgh: { uk: 'Единбурзький замок', aliases: ['edinburgh castle'] },
};

/** The celebration place of `cityId` a video title names (`plainTitle`: lower case, no accents), or `undefined`. */
export function celebrationPlaceIn(plainTitle: string, cityId: string): string | undefined {
  const place = CELEBRATION_PLACES[cityId];
  return place?.aliases.some((a) => plainTitle.includes(a)) ? place.uk : undefined;
}
