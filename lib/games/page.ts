/** Дані сторінок ігор під час збирання: тексти мовою збірки (лише своєї гри) і одиниці. Для `app/games/**` і блока ігор на головній. */
import en from '@/content/games/texts/en.json';
import es from '@/content/games/texts/es.json';
import fr from '@/content/games/texts/fr.json';
import uk from '@/content/games/texts/uk.json';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { packUnits } from './pack';
import { gamePath, type GameId } from './types';
import { gameUnits } from './units';

const TEXTS = { en, uk, es, fr } as const;
const HUB_CRUMB: Record<keyof typeof TEXTS, string> = { en: 'Games', uk: 'Ігри', es: 'Juegos', fr: 'Jeux' };
const hubCrumb = { name: HUB_CRUMB[SITE_LOCALE], path: '/games/' };

export function hubPage() {
  const { hub, names, about } = TEXTS[SITE_LOCALE];
  return { texts: { hub, names, about }, units: gameUnits(SITE_LOCALE), crumb: hubCrumb };
}

/** Блок ігор на головній: лише назви, тексти й одиниці чотирьох карток. */
export function homeGames() {
  const { hub, home, names, about } = TEXTS[SITE_LOCALE];
  return { texts: { play: hub.play, home, names, about }, units: gameUnits(SITE_LOCALE) };
}

export function gamePage(game: GameId) {
  const all = TEXTS[SITE_LOCALE];
  const units = gameUnits(SITE_LOCALE);
  return {
    texts: { common: all.common, names: all.names, about: { [game]: all.about[game] }, unavailable: all.unavailable, [game]: all[game] },
    units,
    packed: packUnits(units),
    crumb: { name: all.names[game], path: gamePath(game), parent: hubCrumb },
  };
}
