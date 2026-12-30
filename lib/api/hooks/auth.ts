'use client';

/**
 * Хуки доменів «Вхід» і «Профіль» (`docs/backend/frontend-seam.md`, E3) — єдине, що бачать компоненти.
 * Сесія — ресурс кешу з `peek`: перший клієнтський кадр після гідратації вже бачить того, хто увійшов (як раніше
 * `hydrated && useAuthStore.user`), а сервіс тихо оновлює. Пас — лише `session.hasPass` (не окремий стан гостя).
 * Дії асинхронні й повертають `ApiResult` — крок вікна вирішує компонент (`useAuthFlow`).
 */
import { funnelStep, withFunnelMark } from '@/lib/analytics/funnel';
import { useSyncExternalStore } from 'react';
import type { AuthIntent, DevCode, Session } from '../contracts/auth';
import type { Profile, ProfilePatch } from '../contracts/profile';
import { createResource, useResource } from '../resource';
import { mirrorProfile } from './profileMirror';
import { getService } from '../services';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';

export const authSession = createResource<Session, Session>(() => {
  const svc = getService('auth');
  return { load: () => svc.session(), subscribe: (cb) => svc.subscribe(cb), reduce: (_, s) => s, peek: () => svc.peek() };
});

export interface SessionView {
  /** `false` — на сервері, під час гідратації й до першої відповіді сервісу (показуємо як гостя). */
  ready: boolean;
  session: Session | null;
}

export function useSession(): SessionView {
  const st = useResource(authSession);
  return { ready: st.data !== undefined, session: st.data ?? null };
}

/** Пас того, хто увійшов (до готовності сесії — `false`, як раніше до гідратації). */
export function useHasPass(): boolean {
  return useSession().session?.hasPass ?? false;
}

/** Акаунт проєкту: лише він бачить лічильник людей (рішення власника 2026-12-30). */
export function useIsOwner(): boolean {
  return useSession().session?.owner === true;
}

/** Остання відома сесія поза React (обробники, перевірки після дії). */
export function currentSession(): Session | null {
  // Спершу — локальний кеш адаптера (свіжий навіть тоді, коли ресурс зараз ніхто не слухає), далі — кеш ресурсу.
  return getService('auth').peek() ?? authSession.getSnapshot().data ?? null;
}

/** Пас того, хто увійшов, поза React (обробники, правила пропозицій). Джерело — сесія, а не стан гостя. */
export function hasPassNow(): boolean {
  return currentSession()?.hasPass ?? false;
}

export const authActions = {
  /** Надіслати код із 6 цифр на пошту (вхід і створення акаунта). */
  requestCode: (email: string, intent: AuthIntent) => {
    funnelStep('signin');
    return getService('auth').requestCode(email, intent);
  },
  /** Перевірити код і увійти. */
  verifyCode: (email: string, code: string) => getService('auth').verifyCode(email, code),
  // Лічильник воронки (передстарт): крок «вхід» і мітка вкладки в адресі повернення від Google (`lib/analytics/funnel`).
  google: (opts: { returnPath: string; signal?: AbortSignal }) => {
    funnelStep('signin');
    return getService('auth').google({ ...opts, returnPath: withFunnelMark(opts.returnPath) });
  },
  signOut: () => getService('auth').signOut(),
  /** Свіжа сесія від сервісу (сторінка входу: «уже увійшов — далі»). */
  session: () => getService('auth').session(),
} as const;

const noBox = () => () => undefined;
const nullCode = () => null;

/** Тестова й демо-пошта (лише `sim`): останній код і «зробити простроченим». У `http` — `null`. */
export function useDevCode(): { code: DevCode | null; expire: () => void } | null {
  const box = getService('auth').devCode;
  const code = useSyncExternalStore(box?.subscribe ?? noBox, box?.get ?? nullCode, nullCode);
  return box ? { code, expire: box.expire } : null;
}

export const profileResource = createResource<Profile, Profile>(() => {
  const svc = getService('profile');
  const seen = (p: Profile) => mirrorProfile(p, !!currentSession()?.user);
  return {
    load: async () => {
      const r = await svc.get();
      if (r.ok) seen(svc.peek?.() ?? r.value); // a slow answer must not undo a nick saved meanwhile
      return r;
    },
    subscribe: svc.subscribe
      ? (cb) =>
          svc.subscribe!((p) => {
            seen(p);
            cb(p);
          })
      : undefined,
    reduce: (_, p) => p,
    peek: () => svc.peek?.(),
  };
});

/** Профіль (нік, прапор, графік, налаштування кабінету). На сервері й під час гідратації — `null`. */
export function useProfile(): Profile | null {
  return useResource(profileResource).data ?? null;
}

const NO_SCHEDULE: readonly string[] = [];

/** «Мій графік» (профіль). */
export function useSchedule(): readonly string[] {
  return useProfile()?.schedule ?? NO_SCHEDULE;
}

/** Профіль поза React (обробники) — свіжий кеш адаптера. */
export function currentProfile(): Profile | null {
  return getService('profile').peek?.() ?? profileResource.getSnapshot().data ?? null;
}

/** «Мій графік» поза React: свіжий профіль адаптера (і в `sim`, і в `http`), а не стор гостя. */
export function currentSchedule(): readonly string[] {
  return currentProfile()?.schedule ?? NO_SCHEDULE;
}

export const profileActions = {
  update: (patch: ProfilePatch) => getService('profile').update(patch),
  /** «Мій графік» (профіль, шов E5b): у `sim` зміна синхронна в сторі гостя — наступний рядок уже бачить новий графік. */
  setSchedule: (eventIds: readonly string[]) => getService('profile').setSchedule(eventIds),
  toggleSchedule: (eventId: string) => getService('profile').toggleSchedule(eventId),
  replaceSchedule: (outIso: string, eventId: string) => getService('profile').replaceSchedule(outIso, eventId),
  /** Зміна пошти: код на нову адресу. */
  changeEmail: (email: string) => getService('profile').changeEmail(email),
  /** Код з листа на нову адресу — пошту змінено. */
  confirmEmailChange: (code: string) => getService('profile').confirmEmailChange(code),
  cancelEmailChange: () => getService('profile').cancelEmailChange(),
  linkGoogle: () => getService('profile').linkGoogle(),
  unlinkGoogle: () => getService('profile').unlinkGoogle(),
  exportData: () => getService('profile').exportData(),
  /**
   * Видалення акаунта. Сесію тут не перечитуємо: кабінет без входу одразу йде на `/login/`, а людина має спершу побачити
   * «Акаунт видалено» — сесію перечитує `AccountData` після переходу на головну.
   */
  deleteAccount: () => getService('profile').deleteAccount(),
} as const;

/**
 * П-ДЗ 1 «Свято паса» (рішення власника 2026-11-26): для якого Нового року діє пас — `passNight` сесії (сервер), у
 * вигляді «2026/27». `null` — паса немає, сервер святкування не назвав, або це передстартова збірка (там тексти свої).
 */
export function usePassNight(): string | null {
  const session = useSession().session;
  if (IS_PRELAUNCH_BUILD || !session?.hasPass || !session.passNight) return null;
  return session.passNight.replace('-', '/');
}
