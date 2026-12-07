/**
 * Фірмові емодзі Time2Fest (дошка `Desk-Emoji-Brand`, рішення власника 2026-10-31): стиль «наліпка» — кремовий обідок,
 * графітовий контур, насичені кольори; однаково читаються на чорному й на жовтому. Файли — `public/emoji/<hex>.svg`
 * (згенеровано зі скрипта дошки). У тексті лишається стандартний символ Юнікоду — сайт лише малює поверх нього значок.
 */

import { inSiteLocale } from '@/lib/i18n/siteLocale';

/** Символ (без U+FE0F) → ім’я файлу й назва для зчитувача. */
export const BRAND_EMOJI: Readonly<Record<string, { file: string; name: string }>> = {
  "🥂": { file: '1f942', name: inSiteLocale({ uk: "Келихи", en: "Glasses" }) },
  "🎉": { file: '1f389', name: inSiteLocale({ uk: "Хлопавка", en: "Party popper" }) },
  "🎆": { file: '1f386', name: inSiteLocale({ uk: "Феєрверк", en: "Fireworks" }) },
  "✨": { file: '2728', name: inSiteLocale({ uk: "Іскри", en: "Sparkles" }) },
  "❤": { file: '2764', name: inSiteLocale({ uk: "Серце", en: "Heart" }) },
  "🍾": { file: '1f37e', name: inSiteLocale({ uk: "Шампанське", en: "Champagne" }) },
  "🥳": { file: '1f973', name: inSiteLocale({ uk: "Свято", en: "Party" }) },
  "🌟": { file: '1f31f', name: inSiteLocale({ uk: "Зірка", en: "Star" }) },
  "🎇": { file: '1f387', name: inSiteLocale({ uk: "Бенгальський вогонь", en: "Sparkler" }) },
  "🎄": { file: '1f384', name: inSiteLocale({ uk: "Ялинка", en: "Christmas tree" }) },
  "🎁": { file: '1f381', name: inSiteLocale({ uk: "Подарунок", en: "Gift" }) },
  "🎈": { file: '1f388', name: inSiteLocale({ uk: "Кулька", en: "Balloon" }) },
  "🤗": { file: '1f917', name: inSiteLocale({ uk: "Обійми", en: "Hugs" }) },
  "😄": { file: '1f604', name: inSiteLocale({ uk: "Радість", en: "Joy" }) },
  "❄": { file: '2744', name: inSiteLocale({ uk: "Сніжинка", en: "Snowflake" }) },
  "🕛": { file: '1f55b', name: inSiteLocale({ uk: "Північ", en: "Midnight" }) },
  "🙏": { file: '1f64f', name: inSiteLocale({ uk: "Дякую", en: "Thanks" }) },
  "😂": { file: '1f602', name: inSiteLocale({ uk: "Сміх", en: "Laughter" }) },
  "😍": { file: '1f60d', name: inSiteLocale({ uk: "Захват", en: "Love it" }) },
  "🔥": { file: '1f525', name: inSiteLocale({ uk: "Вогонь", en: "Fire" }) },
  "👏": { file: '1f44f', name: inSiteLocale({ uk: "Оплески", en: "Applause" }) },
  "🤩": { file: '1f929', name: inSiteLocale({ uk: "Вау", en: "Wow" }) },
  "😊": { file: '1f60a', name: inSiteLocale({ uk: "Усмішка", en: "Smile" }) },
  "😢": { file: '1f622', name: inSiteLocale({ uk: "Сум", en: "Sad" }) },
  "👍": { file: '1f44d', name: inSiteLocale({ uk: "Клас", en: "Like" }) },
  "🙌": { file: '1f64c', name: inSiteLocale({ uk: "Ура", en: "Hooray" }) },
  "💃": { file: '1f483', name: inSiteLocale({ uk: "Танець", en: "Dance" }) },
  "🕺": { file: '1f57a', name: inSiteLocale({ uk: "Диско", en: "Disco" }) },
  "⭐": { file: '2b50', name: inSiteLocale({ uk: "Зірочка", en: "Little star" }) },
  "🌍": { file: '1f30d', name: inSiteLocale({ uk: "Світ", en: "World" }) },
  "💛": { file: '1f49b', name: inSiteLocale({ uk: "Жовте серце", en: "Yellow heart" }) },
};
