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

/** Місця демо на головній: прості й усім знайомі (Сідней, Дубай і Нью-Йорк назвав власник 28.12.2026). Ключі - `GameUnit.key`. */
export const DEMO = {
  scene: [
    { answer: 'AU', options: ['BR', 'AU', 'GB', 'JP'] },
    { answer: 'AE', options: ['EG', 'US', 'AE', 'JP'] },
    { answer: 'US', options: ['US', 'GB', 'AU', 'FR'] },
  ],
  order: [
    ['US', 'AU', 'FR'],
    ['GB', 'BR', 'JP'],
  ],
  temperature: ['AE', 'NO', 'BR'],
  /** Звідси беруться три з різною погодою: дощ, сніг, без опадів - якщо зараз такі є. */
  weather: ['GB', 'FI', 'EG', 'NO', 'JP', 'FR', 'US', 'AU', 'CA', 'IS', 'SE', 'IE'],
} as const;
export type Demo = typeof DEMO;

/** Блок ігор на головній: тексти демо і лише ті одиниці, що в ньому є. */
export function homeGames() {
  const { home, names, demo, common, scene, order, temperature, weather, unavailable } = TEXTS[SITE_LOCALE];
  const used = new Set<string>([...DEMO.scene.flatMap((q) => q.options), ...DEMO.order.flat(), ...DEMO.temperature, ...DEMO.weather]);
  return {
    home,
    texts: {
      names,
      demo,
      common: { points: common.points, levelScore: common.levelScore, next: common.next, toResult: common.toResult, again: common.again },
      scene: { question: scene.question, right: scene.right, wrong: scene.wrong, alt: scene.alt },
      order: { question: order.question, check: order.check, perfect: order.perfect, partly: order.partly, note: order.note },
      temperature: {
        question: temperature.question,
        slider: temperature.slider,
        less: temperature.less,
        more: temperature.more,
        answer: temperature.answer,
        exact: temperature.exact,
        close: temperature.close,
        off: temperature.off,
        actual: temperature.actual,
      },
      weather: { question: weather.question, sky: weather.sky, right: weather.right, wrong: weather.wrong },
      unavailable: { title: unavailable.title, text: unavailable.text },
    },
    units: gameUnits(SITE_LOCALE).filter((u) => used.has(u.key)),
    demo: DEMO,
  };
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
