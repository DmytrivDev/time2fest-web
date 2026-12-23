/**
 * SPEC-25: набір текстів повного сайту для мови збірки: `uk.json` ← `en.json` ← файл мови (чого немає в мові —
 * англійською, чого немає й там — українською; AC-23). Порожній рядок не перекриває (як `lib/prelaunch/messageSet.mjs`).
 *
 * SPEC-22b (2026-12-22, рішення власника: time2fest.com — еталон вигляду й текстів): поверх — ті самі правки, що й на
 * передстартовому сайті, — `prelaunch.prefest` на простір `prefest` і `prelaunch.overrides` (тон «ти», новіші
 * формулювання). Правки — лише з файла самої мови: українські не потрапляють у набір en/es/fr (NFR-1, [А5]).
 * Не переносимо (`FULL_SITE_KEEP`) лише те, що правдиве тільки до запуску або суперечить живим функціям.
 * Демо цей набір не читає (`i18n/request.ts`), тож не змінюється.
 */
import type { Locale } from '@/i18n/locales';
import { mergeMessages, type MessageTree } from '@/lib/prelaunch/messageSet.mjs';

export type MessageFiles = { uk: MessageTree; en?: MessageTree; es?: MessageTree; fr?: MessageTree };

const isTree = (v: unknown): v is MessageTree => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Правки передстарту, які повний сайт НЕ бере (лишається базовий текст), і чому:
 * - `player.scene.caption`, `player.scene.noStreamNote` — «трансляції — з 31 грудня» лише там, де трансляція очікується:
 *   повний сайт обирає за даними (`streamExpected`) між базовим «трансляції тут немає» і `captionSoon` / `noStreamNoteSoon`;
 * - `passport.seasonLine*` — «свято попереду»; `ratingPage.subtitle`, `ratingPage.noneMine` — майбутній час;
 * - `liveMap.list.now` — «Перший» замість «Зараз»: у живому списку зараз є поточний пояс;
 * - `notif.emptyText` — лише нагадування; у повному сайті сповіщень більше видів;
 * - `cookies.text`, `cookies.textShort` — без «відео з Facebook»: живий плеєр Facebook потребує цієї згоди;
 * - `prefest.*` — ключі `prelaunch.prefest` (тексти головної time2fest.com) у майбутньому часі: «31 грудня тут будуть
 *   трансляції», «будуть безплатні», «покажемо» - у ніч свята лишається базовий текст простору `prefest`
 *   (рішення 2026-12-22).
 */
export const FULL_SITE_KEEP: readonly string[] = [
  'player.scene.caption',
  'player.scene.noStreamNote',
  'passport.seasonLine',
  'passport.seasonLineNoFlag',
  'ratingPage.subtitle',
  'ratingPage.noneMine',
  'liveMap.list.now',
  'notif.emptyText',
  'cookies.text',
  'cookies.textShort',
  'prefest.hero.lead',
  'prefest.faq.a1',
  'prefest.faq.a3',
  'prefest.faq.a4',
  'prefest.pass.intro',
];

/** Шляхи `FULL_SITE_KEEP` у просторі `prefest`, без префікса — ключі `prelaunch.prefest`, які повний сайт не бере. */
const PREFEST_KEEP = FULL_SITE_KEEP.filter((p) => p.startsWith('prefest.')).map((p) => p.slice('prefest.'.length));

function without(tree: MessageTree, paths: readonly string[]): MessageTree {
  const out: MessageTree = { ...tree };
  for (const path of paths) {
    const parts = path.split('.');
    let o: MessageTree = out;
    for (const p of parts.slice(0, -1)) {
      if (!isTree(o[p])) {
        o = {};
        break;
      }
      o = o[p] = { ...(o[p] as MessageTree) };
    }
    delete o[parts.at(-1)!];
  }
  return out;
}

function withoutPrelaunchOverrides(m: MessageTree | undefined): MessageTree | undefined {
  if (!m || !isTree(m.prelaunch) || !('overrides' in m.prelaunch)) return m;
  const prelaunch = { ...m.prelaunch };
  delete prelaunch.overrides;
  return { ...m, prelaunch };
}

/** `prelaunch.overrides` самого файла мови (без `FULL_SITE_KEEP`), або порожньо. */
function ownOverrides(m: MessageTree | undefined): MessageTree {
  const o = isTree(m?.prelaunch) ? (m.prelaunch as MessageTree).overrides : undefined;
  return isTree(o) ? without(o, FULL_SITE_KEEP) : {};
}

export function fullSiteMessages(locale: Locale, files: MessageFiles): MessageTree {
  const layers = locale === 'uk' ? [] : locale === 'en' ? [files.en] : [files.en, files[locale]];
  const base = mergeMessages(withoutPrelaunchOverrides(files.uk), ...layers.map(withoutPrelaunchOverrides));
  // Тексти головної time2fest.com (`prelaunch.prefest`) — уже злиті uk ← en ← мова, як на передстартовому сайті.
  const prelaunch = isTree(base.prelaunch) ? base.prelaunch : {};
  const prefest = isTree(base.prefest) ? base.prefest : undefined;
  const prefestEdits = isTree(prelaunch.prefest) ? without(prelaunch.prefest, PREFEST_KEEP) : undefined;
  const withPrefest = prefestEdits ? { ...base, prefest: mergeMessages(prefest, prefestEdits) } : base;
  return mergeMessages(withPrefest, ownOverrides(files[locale]));
}
