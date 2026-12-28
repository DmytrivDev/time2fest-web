/** Пошук одиниці за назвою будь-якою з 4 мов (`content/games/search-names.json`, `aliases.json`). */
import aliasesJson from '@/content/games/aliases.json';
import namesJson from '@/content/games/search-names.json';
import { sceneName, type GameUnit } from './types';

const COUNTRIES = namesJson.countries as Record<string, string[]>;
const CITIES = namesJson.cities as Record<string, string[]>;
const ALIASES = aliasesJson.countries as Record<string, string[]>;

/** Без наголосів, апострофів і знаків; малими; `й`, `ї` лишаються собою. */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase('uk')
    .replace(/[йї]/g, (c) => (c === 'й' ? '\ue000' : '\ue001'))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\ue000/g, 'й')
    .replace(/\ue001/g, 'ї')
    .replace(/[’'ʼ`´]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface SearchRow {
  unit: GameUnit;
  names: string[];
}

/** Рядки пошуку за абеткою мовою сторінки. */
export function searchRows(units: readonly GameUnit[], locale: string): SearchRow[] {
  const collator = new Intl.Collator(locale);
  return units
    .map((unit) => {
      const countries = [unit.country, ...(COUNTRIES[unit.iso] ?? []), ...(ALIASES[unit.iso] ?? [])].map(fold);
      const cities = [unit.city, unit.sceneCity ?? '', ...(CITIES[unit.cityId] ?? [])].map(fold).filter(Boolean);
      // Місто шукається і в країни з одним поясом: «Прага» веде до Чехії.
      return { unit, names: [...new Set([...countries, ...cities, ...(unit.multi ? countries.flatMap((c) => cities.map((t) => `${c} ${t}`)) : [])])] };
    })
    .sort((a, b) => collator.compare(sceneName(a.unit), sceneName(b.unit)));
}

/** 0 - назва починається із запиту, 1 - так починається слово назви, 2 - запит усередині слова; `null` - ні. */
function rank(names: readonly string[], q: string): number | null {
  let best: number | null = null;
  for (const n of names) {
    const r = n.startsWith(q) ? 0 : ` ${n}`.includes(` ${q}`) ? 1 : q.length > 2 && n.includes(q) ? 2 : null;
    if (r !== null && (best === null || r < best)) best = r;
  }
  return best;
}

/** Порожній запит - увесь список. Кращі збіги вище, далі за абеткою. */
export function search(rows: readonly SearchRow[], query: string): GameUnit[] {
  const q = fold(query);
  if (!q) return rows.map((r) => r.unit);
  const found = rows.map((row, i) => ({ row, i, r: rank(row.names, q) })).filter((x): x is typeof x & { r: number } => x.r !== null);
  // Збіг усередині слова - лише коли кращого немає: «пол» - це Польща, а не Лівія (Триполі) чи США (Сполучені).
  const whole = found.filter((x) => x.r < 2);
  return (whole.length ? whole : found)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.row.unit);
}
