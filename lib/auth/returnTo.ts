/**
 * Куди повернути після входу (`/login/`, `/signup/`): сторінка, з якої людина пішла входити.
 * `sessionStorage` вкладки; збій сховища → головна.
 */
import { isAuthPath, sitePath } from '@/lib/auth/paths';
import { routePath, withBasePath } from '@/lib/i18n/basePath';
import { safeGet, safeRemove, safeSet } from '@/lib/storage/safe';

const KEY = 't2f:session:authReturn';

/**
 * Безпечний внутрішній шлях: з `/`, без `//` будь-де, зворотної риски, керівних символів і закодованих `/` чи `\`
 * одразу після початкового `/` (або префікса мови) — інакше після зняття префікса мови вийшла б адреса іншого сайту.
 */
export function isSafeReturn(path: string): boolean {
  if (!path.startsWith('/') || path.includes('//') || path.includes('\\')) return false;
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return false;
  }
  return !/^\/(?:(?:uk|es|fr)\/)?%(?:2f|5c)/i.test(path);
}

export function rememberReturn(path: string): void {
  if (!isSafeReturn(path) || isAuthPath(path)) return;
  safeSet('session', KEY, path);
}

/**
 * Шлях повернення (без видалення — «До трансляцій» і після входу ведуть туди ж); без нього — головна (мовою сторінки).
 * Шлях документа, як у `window.location` (з префіксом мови збірки, `/uk/rating/`): для сервера (повернення Google).
 */
export function returnPath(): string {
  const path = safeGet('session', KEY);
  return path && isSafeReturn(path) && !isAuthPath(path) ? path : withBasePath(sitePath('home'));
}

/**
 * Той самий шлях для роутера Next і `next/link` цієї збірки (без префікса — Next додасть свій; сторінка іншої мови —
 * ця сама сторінка мовою збірки). Демо й передстарт — як `returnPath()`.
 */
export function returnRoute(): string {
  return routePath(returnPath());
}

/** Сторінка, куди людина прийшла по свій пас: запрошення стрімера чи подарунок. */
export const isClaimPath = (path: string): boolean => /^(\/[a-z]{2})?\/(streamer|gift)(\/|$|[?#])/.test(path);

/**
 * Прийшли входити зі сторінки запрошення чи подарунка: адреса документа, куди повернути одразу після входу, з міткою
 * `signin` (сторінка запрошення сама активує пас). Нового акаунта на кроці «Як тебе показувати» не тримаємо (власник
 * 2026-12-23). `null` - прийшли з іншої сторінки.
 */
export function claimReturn(): string | null {
  const path = returnPath();
  if (!isClaimPath(path)) return null;
  const url = new URL(path, 'https://t2f.invalid');
  url.searchParams.set('signin', 'email');
  return url.pathname + url.search + url.hash;
}

export function clearReturn(): void {
  safeRemove('session', KEY);
}

const SENT_KEY = 't2f:session:authSent';

/** Код для входу вже надіслано (напр. зі сторінки пасу: «На цю адресу пас уже оформлено») — `/login/` відкриється з кроку «Введи код». */
export function rememberCodeSent(): void {
  safeSet('session', SENT_KEY, '1');
}

/** Чи прийшли з надісланим кодом (одноразово). */
export function takeCodeSent(): boolean {
  const sent = safeGet('session', SENT_KEY) === '1';
  if (sent) safeRemove('session', SENT_KEY);
  return sent;
}

const WELCOME_KEY = 't2f:session:authWelcome';

/**
 * Новий акаунт Google повернувся на сторінку без вікон (напр. `/pass/`): `/signup/` відкриється з кроку «Акаунт
 * створено» · «Як тебе показувати» (рішення власника 2026-11-14).
 */
export function rememberWelcome(): void {
  safeSet('session', WELCOME_KEY, '1');
}

/** Чи чекає крок профілю нового акаунта (одноразово). */
export function takeWelcome(): boolean {
  const on = safeGet('session', WELCOME_KEY) === '1';
  if (on) safeRemove('session', WELCOME_KEY);
  return on;
}

/** Поточна адреса сторінки для `rememberReturn`. */
export function currentPath(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname + window.location.search;
}
