/**
 * Адаптер `http` домену `profile` (SPEC-11, AC-59, AC-60). Рецепт — `docs/backend/frontend-seam.md` §6.0 (як `auth.ts`).
 * - `get` — `GET /api/me/profile`; `update` — `PATCH /api/me/profile`; графік — `PUT /api/me/schedule`,
 *   `POST /api/me/schedule/toggle|replace` (відповідь — список id); пошта — `POST|DELETE /api/me/email`,
 *   `POST /api/me/email/verify`; Google — `POST|DELETE /api/me/google`.
 * - Тіла відповідей перевіряють безzod-охоронці `@time2fest/contracts` (`profileGuard`, П-14); помилки — `errorOf` з `auth.ts`.
 * - `linkGoogle` — `POST /api/me/google {returnPath}` → перехід `location.assign(url)`; сторінка йде, тож повертаємо
 *   останній відомий профіль (контракт чекає `Profile`).
 * - `subscribe` — події `profile` (і `session`, бо змінює власника) каналу `user:#<суб'єкт>` → перечитування профілю;
 *   суб'єкта дає `GET /api/auth/get-session`; зміна власника — перепідписка.
 * - `exportData` — `GET /api/me/export`: голий JSON файлу (`parseAccountExport`), помилки — у звичному конверті.
 *   `deleteAccount` — `POST /api/me/delete {}` (`parseAccountDeleted`); сервер стирає дані, закриває всі сесії й чистить
 *   cookie входу; кеш профілю скидаємо (винесено з SPEC-20 4.12). Токенів не зберігаємо: лише cookie.
 * - Посилання на графік (рішення власника 2026-12-18): `shareSchedule` — `POST /api/schedule/share {showNick}`,
 *   `unshareSchedule` — `DELETE /api/schedule/share`, `sharedSchedule` — `GET /api/schedule/share/<id>` (без входу;
 *   id невірної форми — `not_found` без запиту).
 */
import {
  ACCOUNT_DATA_PATHS,
  isProfileEvent,
  isScheduleShareId,
  parseScheduleShare,
  parseScheduleShareDisabled,
  parseSharedSchedule,
  SCHEDULE_SHARE_PATH,
  scheduleSharePath,
  isSessionEvent,
  parseAccountDeleted,
  parseAccountExport,
  parseGoogleRedirect,
  parseProfile,
  parseScheduleIds,
  parseSession,
  parseSurveySaved,
  parseSurveyView,
  SURVEY_OPEN_PATH,
  SURVEY_PATH,
} from '@time2fest/contracts';
import type { Profile, ProfileService } from '../contracts/profile';
import { fail, ok, type ApiResult } from '../result';
import { AUTH_URLS, errorOf } from './auth';
import { sharedChannelNames, type ChannelNames } from './channelNames';
import type { RealtimeTransport } from './realtime/types';
import { siteFetch } from './siteFetch';

export const PROFILE_URLS = {
  profile: '/api/me/profile',
  schedule: '/api/me/schedule',
  scheduleToggle: '/api/me/schedule/toggle',
  scheduleReplace: '/api/me/schedule/replace',
  email: '/api/me/email',
  emailVerify: '/api/me/email/verify',
  google: '/api/me/google',
  delete: ACCOUNT_DATA_PATHS.delete,
  export: ACCOUNT_DATA_PATHS.export,
  scheduleShare: SCHEDULE_SHARE_PATH,
} as const;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ProfileFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type ProfileFetch = (
  input: string,
  init: { method: Method; credentials: 'include'; headers?: Record<string, string>; body?: string },
) => Promise<ProfileFetchResponse>;

export interface HttpProfileOptions {
  fetch?: ProfileFetch;
  /** Транспорт чи його завантажувач; `null` — realtime немає (підписка мовчить). */
  transport?: RealtimeTransport | (() => Promise<RealtimeTransport>) | null;
  /** Імена каналів від сервера: особистий канал = `personalPrefix + <суб'єкт>` (SPEC-16 AC-2); типово — спільні. */
  channels?: ChannelNames;
  /** Перехід на сторінку Google (у тестах підміняється). */
  navigate?: (url: string) => void;
  /** Поточний шлях для `returnPath` (у тестах підміняється). */
  currentPath?: () => string;
}

const isLoopback = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');

/**
 * Чи можна переходити за адресою прив'язки Google (S11-12): лише `https://accounts.google.com`; фейковий OIDC
 * локальних тестів (loopback) — лише коли сама сторінка на loopback (або поза браузером, `pageHost` невідомий).
 */
export function googleRedirectAllowed(url: string, pageHost: string | undefined = globalThis.location?.hostname): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'https:' && u.hostname === 'accounts.google.com') return true;
  return (u.protocol === 'https:' || u.protocol === 'http:') && isLoopback(u.hostname) && (pageHost === undefined || isLoopback(pageHost));
}

export function createHttpProfile(options: HttpProfileOptions = {}): ProfileService {
  const doFetch: ProfileFetch = options.fetch ?? ((input, init) => siteFetch(input, init));
  const transportOpt = options.transport ?? null;
  const names = options.channels ?? sharedChannelNames();
  const navigate = options.navigate ?? ((url: string) => globalThis.location.assign(url));
  const currentPath = options.currentPath ?? (() => `${globalThis.location.pathname}${globalThis.location.search}`);

  let last: Profile | undefined;
  const listeners = new Set<(p: Profile) => void>();
  let live: { stop(): void } | null = null;
  let transportPromise: Promise<RealtimeTransport | null> | undefined;

  function getTransport(): Promise<RealtimeTransport | null> {
    transportPromise ??= (async () => {
      if (!transportOpt) return null;
      return typeof transportOpt === 'function' ? transportOpt() : transportOpt;
    })().catch(() => null);
    return transportPromise;
  }

  async function call<T>(url: string, method: Method, body: unknown, parse: (value: unknown) => T | null): Promise<ApiResult<T>> {
    let res: ProfileFetchResponse;
    try {
      res = await doFetch(url, {
        method,
        credentials: 'include',
        ...(method === 'GET' || method === 'DELETE' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }),
      });
    } catch {
      return fail('network');
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    const env = json as { ok?: unknown; value?: unknown } | null | undefined;
    if (!res.ok || !env || typeof env !== 'object' || env.ok !== true) return { ok: false, error: errorOf(json, res.status) };
    const value = parse(env.value);
    return value === null ? fail('unavailable', { message: `invalid ${url} response` }) : ok(value);
  }

  /** Новий знімок: запам'ятати, слухачам — лише коли щось змінилося. */
  function apply(p: Profile): Profile {
    if (last && JSON.stringify(last) === JSON.stringify(p)) return last;
    last = p;
    for (const l of [...listeners]) l(p);
    return p;
  }

  const parseP = parseProfile as (v: unknown) => Profile | null;
  const parseIds = parseScheduleIds as (v: unknown) => readonly string[] | null;

  const readProfile = async (): Promise<ApiResult<Profile>> => {
    const r = await call(PROFILE_URLS.profile, 'GET', undefined, parseP);
    return r.ok ? ok(apply(r.value)) : r;
  };

  /** Дія, що повертає профіль. */
  const profileCall = async (url: string, method: Method, body?: unknown): Promise<ApiResult<Profile>> => {
    const r = await call(url, method, body, parseP);
    return r.ok ? ok(apply(r.value)) : r;
  };

  /** Дія, що повертає список id графіка; кеш оновлюємо, а подію `profile` отримаємо й так. */
  const scheduleCall = async (url: string, method: Method, body: unknown): Promise<ApiResult<readonly string[]>> => {
    const r = await call(url, method, body, parseIds);
    if (r.ok && last) apply({ ...last, schedule: r.value });
    return r;
  };

  async function subjectId(): Promise<string | null> {
    const r = await call(AUTH_URLS.session, 'GET', undefined, parseSession);
    if (!r.ok) return null;
    return r.value.user?.id ?? r.value.guestId;
  }

  function start(): { stop(): void } {
    let stopped = false;
    let channel = '';
    let off: (() => void) | undefined;
    let transport: RealtimeTransport | null = null;
    /** Префікс особистого каналу від сервера; до нього — без підписки. */
    let prefix: string | null = null;
    let cancelNames: (() => void) | undefined;

    const attach = async () => {
      if (stopped || !transport || prefix === null) return;
      const id = await subjectId();
      if (stopped || !id) return;
      const next = `${prefix}${id}`;
      if (next === channel) return;
      off?.();
      channel = next;
      off = transport.subscribe(next, {
        onEvent: (envelope) => {
          if (isProfileEvent(envelope)) void readProfile();
          else if (isSessionEvent(envelope)) {
            void readProfile();
            void attach();
          }
        },
        onResync: () => void readProfile(),
      });
    };

    void (async () => {
      transport = await getTransport();
      if (stopped || !transport) return;
      cancelNames = names.whenKnown((c) => {
        prefix = c.personalPrefix;
        void attach();
      });
    })();

    return {
      stop() {
        stopped = true;
        cancelNames?.();
        off?.();
        off = undefined;
      },
    };
  }

  return {
    get: readProfile,
    peek: () => last,
    subscribe(cb) {
      listeners.add(cb);
      live ??= start();
      return () => {
        if (!listeners.delete(cb) || listeners.size > 0) return;
        live?.stop();
        live = null;
      };
    },
    update(patch) {
      // `detectedFlag` визначає сервер за країною запиту — поле не шлемо.
      const body = { ...patch };
      delete body.detectedFlag;
      return profileCall(PROFILE_URLS.profile, 'PATCH', body);
    },
    setSchedule: (eventIds) => scheduleCall(PROFILE_URLS.schedule, 'PUT', { eventIds: [...eventIds] }),
    toggleSchedule: (eventId) => scheduleCall(PROFILE_URLS.scheduleToggle, 'POST', { eventId }),
    replaceSchedule: (outIso, eventId) => scheduleCall(PROFILE_URLS.scheduleReplace, 'POST', { outIso, eventId }),
    changeEmail: (email) => profileCall(PROFILE_URLS.email, 'POST', { email }),
    confirmEmailChange: (code) => profileCall(PROFILE_URLS.emailVerify, 'POST', { code }),
    cancelEmailChange: () => profileCall(PROFILE_URLS.email, 'DELETE'),
    async linkGoogle() {
      const r = await call(PROFILE_URLS.google, 'POST', { returnPath: currentPath() }, parseGoogleRedirect);
      if (!r.ok) return r;
      if (!googleRedirectAllowed(r.value.url)) return fail('unavailable', { message: 'unexpected google redirect' });
      navigate(r.value.url);
      return last ? ok(last) : readProfile();
    },
    unlinkGoogle: () => profileCall(PROFILE_URLS.google, 'DELETE'),
    shareSchedule: (showNick) => call(PROFILE_URLS.scheduleShare, 'POST', { showNick }, parseScheduleShare),
    async unshareSchedule() {
      const r = await call(PROFILE_URLS.scheduleShare, 'DELETE', undefined, parseScheduleShareDisabled);
      return r.ok ? ok(undefined) : r;
    },
    sharedSchedule: (id) => (isScheduleShareId(id) ? call(scheduleSharePath(id), 'GET', undefined, parseSharedSchedule) : Promise.resolve(fail('not_found'))),
    openSurvey: (from) => call(SURVEY_OPEN_PATH, 'POST', { from }, parseSurveyView),
    async sendSurvey(from, anonymous, locale, answers) {
      const r = await call(SURVEY_PATH, 'POST', { from, anonymous, locale, answers }, parseSurveySaved);
      return r.ok ? ok(undefined) : r;
    },
    async exportData() {
      let res: ProfileFetchResponse;
      try {
        res = await doFetch(PROFILE_URLS.export, { method: 'GET', credentials: 'include' });
      } catch {
        return fail('network');
      }
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        json = undefined;
      }
      // Файл — голий JSON (без конверта); відмова — звичний `{ok:false, error}`.
      if (!res.ok) return { ok: false, error: errorOf(json, res.status) };
      const file = parseAccountExport(json);
      return file === null ? fail('unavailable', { message: `invalid ${PROFILE_URLS.export} response` }) : ok(file as unknown as Record<string, unknown>);
    },
    async deleteAccount() {
      const r = await call(PROFILE_URLS.delete, 'POST', {}, parseAccountDeleted);
      if (!r.ok) return r;
      last = undefined;
      return ok(undefined);
    },
  };
}
