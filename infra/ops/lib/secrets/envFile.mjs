// @ts-check
// Текст файлів змінних (`NAME=value` по рядку): читання, заміна, видалення змінної; новий секрет; `DATABASE_URI`.
// Чисті функції без вводу-виводу — їх ділять `generate.mjs` і `rotate.mjs`.
import crypto from 'node:crypto';

export const SECRET_BYTES = 32;

/** Новий секрет: 32 байти CSPRNG у base64url (43 символи). */
export function newSecret() {
  return crypto.randomBytes(SECRET_BYTES).toString('base64url');
}

/** @param {string} name */
const lineRe = (name) => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=(.*)$`);

/**
 * Значення змінної з тексту env-файлу; немає рядка — `undefined`, порожнє — `''`. Лапки навколо знімаються.
 * @param {string} text
 * @param {string} name
 */
export function getVar(text, name) {
  const re = lineRe(name);
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(re);
    if (!m) continue;
    const v = m[1].trim();
    return /^(["']).*\1$/.test(v) && v.length >= 2 ? v.slice(1, -1) : v;
  }
  return undefined;
}

/**
 * Ставить `NAME=value` замість першого рядка змінної або дописує в кінець.
 * @param {string} text
 * @param {string} name
 * @param {string} value
 */
export function setVar(text, name, value) {
  if (/[\r\n]/.test(value)) throw new TypeError(`${name}: значення з переводом рядка`);
  const re = lineRe(name);
  const lines = String(text).split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const i = lines.findIndex((l) => re.test(l));
  if (i >= 0) lines[i] = `${name}=${value}`;
  else lines.push(`${name}=${value}`);
  return `${lines.join('\n')}\n`;
}

/**
 * Прибирає всі рядки змінної.
 * @param {string} text
 * @param {string} name
 */
export function removeVar(text, name) {
  const re = lineRe(name);
  const lines = String(text).split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const kept = lines.filter((l) => !re.test(l));
  return kept.length ? `${kept.join('\n')}\n` : '';
}

/**
 * `DATABASE_URI` для контейнера сервера: збирається через `URL`, без рядкового літерала з паролем.
 * @param {{ user: string, password: string, db: string }} o
 */
export function databaseUri(o) {
  const u = new URL('postgres://postgres:5432/t2f_rehearsal');
  u.pathname = `/${o.db}`;
  u.username = o.user;
  u.password = o.password;
  return u.toString();
}

/** Типовий `REDIS_URL` вузла (без пароля; пароль додає `redisUrl`). */
export const REDIS_URL_BASE = 'redis://redis:6379/0';
/** Рушій Centrifugo — той самий Redis вузла, окрема база (SPEC-06 → SPEC-07, фаза 0). */
export const CENTRIFUGO_REDIS_BASE = 'redis://redis:6379/1';
/** Внутрішній порт HTTP API Centrifugo (лише мережа `backend`; `server/realtime/centrifugo.rehearsal.json`). */
export const CENTRIFUGO_API_URL = 'http://centrifugo:9000';
/** Змінна походжень Centrifugo: різна для середовищ спільного `compose.yml`, тож живе в `centrifugo.env` (SPEC-22b). */
export const CENTRIFUGO_ORIGINS_VAR = 'CENTRIFUGO_CLIENT_ALLOWED_ORIGINS';
/**
 * Походження сайту середовища — `client.allowed_origins` з `server/realtime/centrifugo.<env>.json`
 * (`realtime:config`; збіг звіряє `test/compose.test.mjs`). www веде на апекс, тож лише апекс.
 * @type {Readonly<Record<string, string>>}
 */
export const CENTRIFUGO_ORIGINS = Object.freeze({
  rehearsal: 'https://rehearsal.time2fest.com',
  production: 'https://time2fest.com',
});

/**
 * `REDIS_URL` з паролем Redis: через `URL`, без рядкового літерала з паролем. Хост, порт і база — з `base`.
 * @param {string} base наявний `REDIS_URL` або `REDIS_URL_BASE`
 * @param {string} password
 */
export function redisUrl(base, password) {
  const u = new URL(base);
  u.username = '';
  u.password = password;
  return u.toString();
}

/**
 * Пароль у `REDIS_URL`: `''` — без пароля; не URL — `undefined`.
 * @param {string} url
 */
export function redisUrlPassword(url) {
  try {
    return decodeURIComponent(new URL(url).password);
  } catch {
    return undefined;
  }
}
