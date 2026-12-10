/**
 * Фірмові емодзі Time2Fest (дошка `Desk-Emoji-Brand`, рішення власника 2026-10-31): стиль «наліпка» — кремовий обідок,
 * графітовий контур, насичені кольори; однаково читаються на чорному й на жовтому. Файли — `public/emoji/<hex>.svg`
 * (згенеровано зі скрипта дошки). У тексті лишається стандартний символ Юнікоду — сайт лише малює поверх нього значок.
 */

import { inSiteLocale } from '@/lib/i18n/siteLocale';

/** Символ (без U+FE0F) → ім’я файлу й назва для зчитувача. */
export const BRAND_EMOJI: Readonly<Record<string, { file: string; name: string }>> = {
  "🥂": { file: '1f942', name: inSiteLocale({ uk: "Келихи", en: "Glasses", es: "Copas", fr: "Coupes" }) },
  "🎉": { file: '1f389', name: inSiteLocale({ uk: "Хлопавка", en: "Party popper", es: "Confeti", fr: "Confettis" }) },
  "🎆": { file: '1f386', name: inSiteLocale({ uk: "Феєрверк", en: "Fireworks", es: "Fuegos artificiales", fr: "Feu d’artifice" }) },
  "✨": { file: '2728', name: inSiteLocale({ uk: "Іскри", en: "Sparkles", es: "Destellos", fr: "Étincelles" }) },
  "❤": { file: '2764', name: inSiteLocale({ uk: "Серце", en: "Heart", es: "Corazón", fr: "Cœur" }) },
  "🍾": { file: '1f37e', name: inSiteLocale({ uk: "Шампанське", en: "Champagne", es: "Champán", fr: "Champagne" }) },
  "🥳": { file: '1f973', name: inSiteLocale({ uk: "Свято", en: "Party", es: "Fiesta", fr: "Fête" }) },
  "🌟": { file: '1f31f', name: inSiteLocale({ uk: "Зірка", en: "Star", es: "Estrella", fr: "Étoile" }) },
  "🎇": { file: '1f387', name: inSiteLocale({ uk: "Бенгальський вогонь", en: "Sparkler", es: "Bengala", fr: "Cierge magique" }) },
  "🎄": { file: '1f384', name: inSiteLocale({ uk: "Ялинка", en: "Christmas tree", es: "Árbol de Navidad", fr: "Sapin de Noël" }) },
  "🎁": { file: '1f381', name: inSiteLocale({ uk: "Подарунок", en: "Gift", es: "Regalo", fr: "Cadeau" }) },
  "🎈": { file: '1f388', name: inSiteLocale({ uk: "Кулька", en: "Balloon", es: "Globo", fr: "Ballon" }) },
  "🤗": { file: '1f917', name: inSiteLocale({ uk: "Обійми", en: "Hugs", es: "Abrazos", fr: "Câlins" }) },
  "😄": { file: '1f604', name: inSiteLocale({ uk: "Радість", en: "Joy", es: "Alegría", fr: "Joie" }) },
  "❄": { file: '2744', name: inSiteLocale({ uk: "Сніжинка", en: "Snowflake", es: "Copo de nieve", fr: "Flocon de neige" }) },
  "🕛": { file: '1f55b', name: inSiteLocale({ uk: "Північ", en: "Midnight", es: "Medianoche", fr: "Minuit" }) },
  "🙏": { file: '1f64f', name: inSiteLocale({ uk: "Дякую", en: "Thanks", es: "Gracias", fr: "Merci" }) },
  "😂": { file: '1f602', name: inSiteLocale({ uk: "Сміх", en: "Laughter", es: "Risas", fr: "Rires" }) },
  "😍": { file: '1f60d', name: inSiteLocale({ uk: "Захват", en: "Love it", es: "Me encanta", fr: "J’adore" }) },
  "🔥": { file: '1f525', name: inSiteLocale({ uk: "Вогонь", en: "Fire", es: "Fuego", fr: "Feu" }) },
  "👏": { file: '1f44f', name: inSiteLocale({ uk: "Оплески", en: "Applause", es: "Aplausos", fr: "Applaudissements" }) },
  "🤩": { file: '1f929', name: inSiteLocale({ uk: "Вау", en: "Wow", es: "Guau", fr: "Waouh" }) },
  "😊": { file: '1f60a', name: inSiteLocale({ uk: "Усмішка", en: "Smile", es: "Sonrisa", fr: "Sourire" }) },
  "😢": { file: '1f622', name: inSiteLocale({ uk: "Сум", en: "Sad", es: "Tristeza", fr: "Tristesse" }) },
  "👍": { file: '1f44d', name: inSiteLocale({ uk: "Клас", en: "Like", es: "Me gusta", fr: "J’aime" }) },
  "🙌": { file: '1f64c', name: inSiteLocale({ uk: "Ура", en: "Hooray", es: "Hurra", fr: "Hourra" }) },
  "💃": { file: '1f483', name: inSiteLocale({ uk: "Танець", en: "Dance", es: "Baile", fr: "Danse" }) },
  "🕺": { file: '1f57a', name: inSiteLocale({ uk: "Диско", en: "Disco", es: "Disco", fr: "Disco" }) },
  "⭐": { file: '2b50', name: inSiteLocale({ uk: "Зірочка", en: "Little star", es: "Estrellita", fr: "Petite étoile" }) },
  "🌍": { file: '1f30d', name: inSiteLocale({ uk: "Світ", en: "World", es: "Mundo", fr: "Monde" }) },
  "💛": { file: '1f49b', name: inSiteLocale({ uk: "Жовте серце", en: "Yellow heart", es: "Corazón amarillo", fr: "Cœur jaune" }) },
};
