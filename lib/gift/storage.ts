/**
 * Сховища подарунка на пристрої (SPEC-26):
 * - токен зі сторінки друга (`/gift/#<токен>`, [Г5]): фрагмент читаємо раз і прибираємо з адреси (не лишається в
 *   історії, не їде в Referer), а до активації тримаємо в `sessionStorage` — він переживає перехід на Google і назад;
 * - сховані плашки «Подарунок готовий» на телефоні ([Г12]): id подарунків у `localStorage`.
 */
import { isGiftToken } from '@/lib/api/contracts/checkout';
import { safeGet, safeRemove, safeSet } from '@/lib/storage/safe';

export const GIFT_TOKEN_KEY = 't2f:gift-token:v1';
export const GIFT_NOTICE_KEY = 't2f:gift-notice:v1';

/** Токен зі фрагмента адреси (і прибрати фрагмент) або збережений раніше в цій вкладці. */
export function takeGiftToken(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.replace(/^#/, '');
  if (hash) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
    if (isGiftToken(hash)) {
      safeSet('session', GIFT_TOKEN_KEY, hash);
      return hash;
    }
  }
  const saved = safeGet('session', GIFT_TOKEN_KEY);
  return saved && isGiftToken(saved) ? saved : null;
}

export function forgetGiftToken(): void {
  safeRemove('session', GIFT_TOKEN_KEY);
}

function readHidden(): string[] {
  try {
    const raw = JSON.parse(safeGet('local', GIFT_NOTICE_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Плашку цього подарунка сховали («Сховати»). */
export function isGiftNoticeHidden(id: string): boolean {
  return readHidden().includes(id);
}

export function hideGiftNotice(id: string): void {
  const list = readHidden().filter((x) => x !== id);
  list.push(id);
  safeSet('local', GIFT_NOTICE_KEY, JSON.stringify(list.slice(-50)));
}
