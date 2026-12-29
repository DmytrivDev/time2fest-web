/**
 * `fetch` адаптерів сайту з порядком для нового гостя (2026-12-29). Сервер дає особу тому, хто прийшов без неї: пристрій -
 * кожному першому запиту, гостя - кожному запиту, що щось створює. Сторінка шле десяток запитів разом, тож новий гість
 * отримував кілька осіб, і запізніла відповідь стирала щойно збережений нік («немає ніка» на перший коментар).
 *
 * - Пристрій: поки браузер його не має, спершу йде один запит, решта чекають на нього. Далі позначка в `localStorage`.
 * - Гість: з запитів, що можуть його створити, перший на сторінці йде сам, інші такі чекають. Вихід з акаунта - заново.
 * Чекання обмежене `WAIT_MS`: збій сервера не зупиняє сторінку.
 */
export const DEVICE_MARK = 't2f:device';
const MARK_AGE_MS = 30 * 86_400_000;
const WAIT_MS = 4_000;
/** Дає пристрій і нічого не створює в базі. */
const DEVICE_URL = '/api/me/profile';
const SIGN_OUT = '/api/auth/sign-out';
/** GET, які теж заводять гостя (`subject: 'required'` на сервері). */
const GUEST_GET = /^\/api\/(me\/orders|orders|me\/gifts)(\/|\?|$)/;

type Fetch = typeof globalThis.fetch;
/** Час, пам'ять браузера й мережа - аргументами: тест не чіпає справжніх. */
export interface SiteFetchDeps {
  fetch: Fetch;
  now(): number;
  storage(): Pick<Storage, 'getItem' | 'setItem'> | null;
}

const pathOf = (input: Parameters<Fetch>[0]): string => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return url.replace(/^https?:\/\/[^/]+/, '');
};

function createsGuest(path: string, method: string): boolean {
  if (path.startsWith('/api/auth/')) return false;
  return method !== 'GET' || GUEST_GET.test(path);
}

const limited = (p: Promise<unknown>): Promise<void> =>
  new Promise((done) => {
    const timer = setTimeout(done, WAIT_MS);
    p.catch(() => undefined).then(() => {
      clearTimeout(timer);
      done();
    });
  });

export function createSiteFetch(deps: SiteFetchDeps): Fetch {
  let device: Promise<void> | null = null;
  let guest: Promise<void> | null = null;

  const marked = (): boolean => {
    try {
      const at = Number(deps.storage()?.getItem(DEVICE_MARK));
      return at > 0 && deps.now() - at < MARK_AGE_MS;
    } catch {
      return false;
    }
  };
  const askDevice = async (): Promise<void> => {
    const res = await deps.fetch(DEVICE_URL, { credentials: 'include', cache: 'no-store' });
    if (!res.ok) return;
    try {
      deps.storage()?.setItem(DEVICE_MARK, String(deps.now()));
    } catch {
      // приватний режим - наступна сторінка спитає ще раз
    }
  };

  return async (input, init) => {
    const path = pathOf(input);
    if (!path.startsWith('/api/')) return deps.fetch(input, init);
    device ??= marked() ? Promise.resolve() : limited(askDevice());
    await device;
    if (path.startsWith(SIGN_OUT)) guest = null;
    if (!createsGuest(path, (init?.method ?? 'GET').toUpperCase())) return deps.fetch(input, init);
    if (guest !== null) {
      await guest;
      return deps.fetch(input, init);
    }
    const first = deps.fetch(input, init);
    guest = limited(first);
    return first;
  };
}

const live = createSiteFetch({
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => Date.now(),
  storage: () => (typeof window === 'undefined' ? null : window.localStorage),
});

/** Типова мережа адаптерів. Поза браузером і в модульних тестах - звичайний `fetch`. */
export const siteFetch: Fetch = (input, init) =>
  typeof window === 'undefined' || process.env.NODE_ENV === 'test' ? globalThis.fetch(input, init) : live(input, init);
