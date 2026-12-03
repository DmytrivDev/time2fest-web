/**
 * Передстарт 1.2: формат часу 12/24 год з кабінету. Раніше перемикач у `/account/` → «Налаштування» писав лише на
 * сервер (`http` адаптер профілю не чіпає `stores/account`, а перемикач читав саме його) — і не перемикався; а
 * `formatClock` брав 12/24 лише з мови, тож англійською завжди було «10:00 PM».
 * Перевіряємо: форматер слухає вибір; перемикач кабінету з `http`-подібним профілем перемикається одразу, пам’ятає вибір
 * на пристрої й відкочується при відмові; профіль із сервера (той, хто увійшов) задає формат сторінки.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSettings } from '@/components/account/AccountSettings';
import type { AuthService, Session } from '@/lib/api/contracts/auth';
import type { Profile, ProfileService } from '@/lib/api/contracts/profile';
import { fail, ok } from '@/lib/api/result';
import { setServicesForTest } from '@/lib/api/services';
import { formatClock, setTimeHour12 } from '@/lib/i18n/time';
import { useHour12 } from '@/lib/prelaunch/accountSettings';
import uk from '@/messages/uk.json';
import { ACCOUNT_STORAGE_KEY, useAccountStore } from '@/stores/account';

/** 22:00 UTC 31 грудня. */
const AT = Date.UTC(2026, 11, 31, 22, 0);

const PROFILE: Profile = {
  nick: 'Olena',
  flagCode: 'UA',
  detectedFlag: null,
  settings: { hour12: false, homeCountry: null, homeZoneId: null, showPassport: true, showPath: true, passportHints: true, quietDefault: false, reminderEmails: false },
  schedule: [],
  googleLinked: false,
  pendingEmail: null,
};

/** Профіль як у `http`: живе «на сервері», стор кабінету на пристрої не чіпає. */
function httpLikeProfile(initial: Profile, opts: { failUpdate?: boolean } = {}) {
  let server = initial;
  const listeners = new Set<(p: Profile) => void>();
  const svc = {
    get: vi.fn(async () => ok(server)),
    peek: () => server,
    subscribe: (cb: (p: Profile) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    update: vi.fn(async (patch: { settings?: Partial<Profile['settings']> }) => {
      if (opts.failUpdate) return fail('network');
      server = { ...server, settings: { ...server.settings, ...patch.settings } };
      listeners.forEach((l) => l(server));
      return ok(server);
    }),
  } as unknown as ProfileService;
  return svc;
}

function auth(signedIn: boolean): AuthService {
  const session: Session = {
    user: signedIn ? { id: 'u1', email: 'olena@example.com', via: 'email', signedInAt: 1 } : null,
    guestId: 'g1',
    hasPass: false,
    passOn: null,
    passSince: null,
    devicePass: null,
    code: null,
  };
  return { session: async () => ok(session), peek: () => session, subscribe: () => () => undefined } as unknown as AuthService;
}

let restore: () => void = () => undefined;
beforeEach(() => {
  window.localStorage.clear();
  useAccountStore.getState().reset();
});
afterEach(() => {
  restore();
  setTimeHour12(null);
});

describe('formatClock: обраний формат над мовою', () => {
  it('без вибору — за мовою (сайт свята без змін)', () => {
    expect(formatClock(AT, { locale: 'en', timeZone: 'UTC' })).toBe('10:00 PM');
    expect(formatClock(AT, { locale: 'uk', timeZone: 'UTC' })).toBe('22:00');
  });

  it('24 год — «22:00» і англійською; 12 год — «10:00 PM»', () => {
    setTimeHour12(false);
    expect(formatClock(AT, { locale: 'en', timeZone: 'UTC' })).toBe('22:00');
    expect(formatClock(Date.UTC(2026, 11, 31, 3, 5), { locale: 'en', timeZone: 'UTC' })).toBe('03:05');
    setTimeHour12(true);
    expect(formatClock(AT, { locale: 'en', timeZone: 'UTC' })).toBe('10:00 PM');
    expect(formatClock(AT, { locale: 'uk', timeZone: 'UTC' })).toMatch(/^10:00\s?\S+/);
  });
});

function renderSettings() {
  return render(
    <NextIntlClientProvider locale="uk" messages={uk as never}>
      <AccountSettings hasPass={false} chatPassport={false} />
    </NextIntlClientProvider>,
  );
}

describe('кабінет → «Формат часу» (профіль http)', () => {
  it('12 год: перемикач перемикається, вибір на пристрої (переживає перезавантаження) і на сервері', async () => {
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings();
    expect(screen.getByRole('radio', { name: '24 год' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: '12 год' }));
    expect(screen.getByRole('radio', { name: '12 год' })).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(profile.update).toHaveBeenCalledWith({ settings: { hour12: true } }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.getByRole('radio', { name: '12 год' })).toHaveAttribute('aria-checked', 'true');
    expect(JSON.parse(window.localStorage.getItem(ACCOUNT_STORAGE_KEY) ?? '{}').state.hour12).toBe(true);
  });

  it('відмова сервера — перемикач назад і «Не вдалося зберегти»', async () => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE, { failUpdate: true }), auth: auth(true) });
    renderSettings();
    fireEvent.click(screen.getByRole('radio', { name: '12 год' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('radio', { name: '24 год' })).toHaveAttribute('aria-checked', 'true');
    expect(useAccountStore.getState().hour12).toBe(false);
  });
});

/** Як `SiteProvider`: формат ставиться на рендер, час під ним — у цьому форматі. */
function Probe({ hydrated }: { hydrated: boolean }) {
  setTimeHour12(useHour12(hydrated));
  return <span data-testid="t">{formatClock(AT, { locale: 'en', timeZone: 'UTC' })}</span>;
}

describe('useHour12: формат сторінки', () => {
  it('гість: типово 24 год; вибір пристрою — після гідратації', () => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE), auth: auth(false) });
    const { rerender } = render(<Probe hydrated={false} />);
    expect(screen.getByTestId('t')).toHaveTextContent('22:00');
    act(() => useAccountStore.getState().set('hour12', true));
    expect(screen.getByTestId('t')).toHaveTextContent('22:00');
    rerender(<Probe hydrated />);
    expect(screen.getByTestId('t')).toHaveTextContent('10:00 PM');
  });

  it('увійшов: значення профілю з сервера стає форматом пристрою', async () => {
    restore = setServicesForTest({ profile: httpLikeProfile({ ...PROFILE, settings: { ...PROFILE.settings, hour12: true } }), auth: auth(true) });
    render(<Probe hydrated />);
    await waitFor(() => expect(screen.getByTestId('t')).toHaveTextContent('10:00 PM'));
    expect(useAccountStore.getState().hour12).toBe(true);
  });
});
