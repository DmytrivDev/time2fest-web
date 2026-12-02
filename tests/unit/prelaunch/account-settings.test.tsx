/**
 * Передстарт: налаштування кабінету (`/account/` → «Налаштування») діють одразу, скрізь і після перезавантаження.
 * Причина та сама, що в 1.2 (формат часу): кабінет показує стор пристрою (`stores/account`), а `http` адаптер профілю
 * пише лише на сервер і стор не чіпає — тож «Країна й часовий пояс» і перемикачі не перемикались, а пояс до того ж ніхто
 * на сайті не читав. Перевіряємо з `http`-подібним профілем кожне налаштування: перемикається одразу, лежить на пристрої,
 * переживає перезавантаження (свіжий стор з localStorage), той, хто увійшов, отримує значення з сервера, відмова — назад.
 * І дію там, де налаштування читають: «твій час» і місто поясу на сторінках; мова — адреса сторінки; «Зменшити рух» —
 * стор гостя (налаштування пристрою, на сервер не йде).
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSettings } from '@/components/account/AccountSettings';
import type { AuthService, Session } from '@/lib/api/contracts/auth';
import type { Profile, ProfileService } from '@/lib/api/contracts/profile';
import { fail, ok } from '@/lib/api/result';
import { setServicesForTest } from '@/lib/api/services';
import { getData } from '@/lib/data/load';
import { formatClock, setTimeHour12, setViewerZoneChoice, viewerTimeZone, viewerZoneLabel, zoneOffsetMinutes } from '@/lib/i18n/time';
import { viewerOffsetMinutes } from '@/lib/prefest/format';
import { homeZoneChoice, useDeviceSettings, zoneTimeZone } from '@/lib/prelaunch/accountSettings';
import { localizeDataset } from '@/lib/prelaunch/site';
import { siteData } from '@/lib/prelaunch/siteData';
import uk from '@/messages/uk.json';
import { ACCOUNT_STORAGE_KEY, DEFAULT_ACCOUNT, useAccountStore, type AccountSettings as Acc } from '@/stores/account';
import { GUEST_STORAGE_KEY, useGuestStore } from '@/stores/guest';

/** Мовне дерево (`usePrefestSite`) вмикається по тесту; адреса сторінки — `/uk/account/`. */
const tree = vi.hoisted(() => ({ site: null as unknown, data: null as unknown }));
vi.mock('@/components/prefest/PrefestContext', async (orig) => ({
  ...(await orig<typeof import('@/components/prefest/PrefestContext')>()),
  usePrefestSite: () => tree.site,
  usePrefestData: () => tree.data,
}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/uk/account/',
}));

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
  return {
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
  } as unknown as ProfileService & { update: ReturnType<typeof vi.fn> };
}

function auth(signedIn: boolean): AuthService {
  const session: Session = {
    user: signedIn ? { id: 'u1', email: 'olena@example.com', via: 'email', signedInAt: 1 } : null,
    guestId: 'g1',
    hasPass: true,
    passOn: null,
    passSince: null,
    devicePass: null,
    code: null,
  };
  return { session: async () => ok(session), peek: () => session, subscribe: () => () => undefined } as unknown as AuthService;
}

/** Перезавантаження сторінки: стор у пам’яті скинуто, localStorage той самий — стор читається з нього заново. */
async function reloadAccount(): Promise<void> {
  const raw = window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
  useAccountStore.setState({ ...DEFAULT_ACCOUNT });
  if (raw === null) window.localStorage.removeItem(ACCOUNT_STORAGE_KEY);
  else window.localStorage.setItem(ACCOUNT_STORAGE_KEY, raw);
  await useAccountStore.persist.rehydrate();
}
const stored = (): Partial<Acc> => JSON.parse(window.localStorage.getItem(ACCOUNT_STORAGE_KEY) ?? '{}').state ?? {};

let restore: () => void = () => undefined;
beforeEach(() => {
  window.localStorage.clear();
  useAccountStore.getState().reset();
  useGuestStore.setState({ reducedMotion: false, detectedFlag: 'UA' });
  tree.site = null;
  tree.data = null;
});
afterEach(() => {
  restore();
  restore = () => undefined;
  setTimeHour12(null);
  setViewerZoneChoice(null);
});

function renderSettings(opts: { chatPassport?: boolean } = {}) {
  return render(
    <NextIntlClientProvider locale="uk" messages={uk as never}>
      <AccountSettings hasPass chatPassport={opts.chatPassport ?? false} />
    </NextIntlClientProvider>,
  );
}

/** Як `SiteProvider`: налаштування пристрою (і профілю сервера) ставлять формат і пояс сторінки; під ними — «твій час». */
function PageProbe({ hydrated = true }: { hydrated?: boolean }) {
  const d = useDeviceSettings(hydrated);
  setTimeHour12(d.hour12);
  setViewerZoneChoice(homeZoneChoice(getData(), d.homeCountry, d.homeZoneId));
  return (
    <span data-testid="t">
      {formatClock(AT, { locale: 'uk' })} {viewerZoneLabel()}
    </span>
  );
}

async function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: 'Змінити' }));
  fireEvent.click(screen.getByRole('button', { name: /Україна/ }));
}
async function pickCountry(name: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Пошук країни' }), { target: { value: name } });
  const list = document.querySelector('[data-list="found"]') as HTMLElement;
  fireEvent.click(within(list).getByRole('button', { name }));
}

describe('«Країна й часовий пояс» (профіль http)', () => {
  it('країна: одразу на пристрої одним записом, на сервері, і після перезавантаження', async () => {
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings();
    await openPicker();
    await pickCountry('Польща');
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: 'PL', homeZoneId: 'utc+0100' });
    expect(screen.getByRole('button', { name: /Польща/ })).toBeInTheDocument();
    expect(profile.update).toHaveBeenCalledTimes(1);
    expect(profile.update).toHaveBeenCalledWith({ settings: { homeCountry: 'PL', homeZoneId: 'utc+0100' } });
    await waitFor(() => expect(screen.queryByText('Зберігаємо…')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(stored()).toMatchObject({ homeCountry: 'PL', homeZoneId: 'utc+0100' });
    await reloadAccount();
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: 'PL', homeZoneId: 'utc+0100' });
  });

  it('пояс у країні з кількома поясами; «Визначити автоматично» — назад до поясу пристрою', async () => {
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings();
    await openPicker();
    await pickCountry('США');
    fireEvent.click(screen.getByRole('radio', { name: /Чикаго/ }));
    expect(screen.getByRole('radio', { name: /Чикаго/ })).toHaveAttribute('aria-checked', 'true');
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: 'US', homeZoneId: 'utc-0600' });
    expect(profile.update).toHaveBeenLastCalledWith({ settings: { homeCountry: 'US', homeZoneId: 'utc-0600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Визначити автоматично' }));
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: null, homeZoneId: null });
    expect(screen.getByRole('button', { name: /Україна/ })).toBeInTheDocument();
    expect(profile.update).toHaveBeenLastCalledWith({ settings: { homeCountry: null, homeZoneId: null } });
    await reloadAccount();
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: null, homeZoneId: null });
  });

  it('відмова сервера — країна й пояс назад і «Не вдалося зберегти»', async () => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE, { failUpdate: true }), auth: auth(true) });
    renderSettings();
    await openPicker();
    await pickCountry('Польща');
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: null, homeZoneId: null });
    expect(screen.getByRole('button', { name: /Україна/ })).toBeInTheDocument();
    expect(stored()).toMatchObject({ homeCountry: null, homeZoneId: null });
  });
});

describe('пояс сторінки: «твій час» за обраним поясом', () => {
  it('кожен пояс каталогу → пояс IANA з тим самим зсувом у його північ', () => {
    for (const z of getData().zones) {
      expect([z.id, zoneOffsetMinutes(Date.parse(z.midnightUtc), zoneTimeZone(z))]).toEqual([z.id, z.offsetMinutes]);
    }
  });

  it('обрана країна: час, місто в підписі й «свій» пояс — за нею; без вибору — пояс пристрою', () => {
    const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(viewerTimeZone()).toBe(device);
    setViewerZoneChoice(homeZoneChoice(getData(), 'PL', 'utc+0100'));
    expect(viewerTimeZone()).toBe('Etc/GMT-1');
    expect(formatClock(AT, { locale: 'uk' })).toBe('23:00');
    expect(viewerZoneLabel()).toBe('Варшава');
    expect(viewerOffsetMinutes(AT)).toBe(60);
    setViewerZoneChoice(homeZoneChoice(getData(), 'NP', null));
    expect(formatClock(AT, { locale: 'uk' })).toBe('03:45');
    expect(viewerZoneLabel()).toBe('Катманду');
    expect(viewerOffsetMinutes(AT)).toBe(345);
    setViewerZoneChoice(homeZoneChoice(getData(), null, null));
    expect(viewerTimeZone()).toBe(device);
  });

  it('гість: вибір на пристрої діє після гідратації і після перезавантаження', async () => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE), auth: auth(false) });
    const { rerender } = render(<PageProbe hydrated={false} />);
    act(() => useAccountStore.setState({ homeCountry: 'US', homeZoneId: 'utc-0600' }));
    rerender(<PageProbe />);
    expect(screen.getByTestId('t')).toHaveTextContent('16:00 Чикаго');
    await act(() => reloadAccount());
    expect(screen.getByTestId('t')).toHaveTextContent('16:00 Чикаго');
  });

  it('увійшов: країна й пояс із профілю на сервері стають поясом пристрою і сторінки', async () => {
    restore = setServicesForTest({
      profile: httpLikeProfile({ ...PROFILE, settings: { ...PROFILE.settings, homeCountry: 'NP', homeZoneId: 'utc+0545', hour12: true } }),
      auth: auth(true),
    });
    render(<PageProbe />);
    await waitFor(() => expect(screen.getByTestId('t')).toHaveTextContent(/^3:45\s?\S+ Катманду$/));
    expect(useAccountStore.getState()).toMatchObject({ homeCountry: 'NP', homeZoneId: 'utc+0545', hour12: true });
  });
});

describe('перемикачі профілю (чат і паспорт; на передстарті їх немає — повний сайт)', () => {
  const cases = [
    { key: 'showPassport', label: 'Показувати мій паспорт іншим', to: false },
    { key: 'showPath', label: 'Показувати мій шлях у чаті', to: false },
    { key: 'passportHints', label: 'Підказки паспорта на сторінках', to: false },
    { key: 'quietDefault', label: 'Тихий режим чату за замовчуванням', to: true },
  ] as const;

  it.each(cases)('$key: одразу, на пристрої, на сервері, після перезавантаження', async ({ key, label, to }) => {
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings({ chatPassport: true });
    fireEvent.click(screen.getByRole('switch', { name: label }));
    expect(screen.getByRole('switch', { name: label })).toHaveAttribute('aria-checked', String(to));
    expect(profile.update).toHaveBeenCalledWith({ settings: { [key]: to } });
    await waitFor(() => expect(screen.queryByText('Зберігаємо…')).toBeNull());
    expect(screen.getByRole('switch', { name: label })).toHaveAttribute('aria-checked', String(to));
    expect(stored()[key]).toBe(to);
    await reloadAccount();
    expect(useAccountStore.getState()[key]).toBe(to);
  });

  it.each(cases)('$key: відмова — назад', async ({ key, label, to }) => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE, { failUpdate: true }), auth: auth(true) });
    renderSettings({ chatPassport: true });
    fireEvent.click(screen.getByRole('switch', { name: label }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('switch', { name: label })).toHaveAttribute('aria-checked', String(!to));
    expect(useAccountStore.getState()[key]).toBe(!to);
  });

  it('увійшов: значення з сервера — на пристрої', async () => {
    restore = setServicesForTest({
      profile: httpLikeProfile({ ...PROFILE, settings: { ...PROFILE.settings, showPassport: false, quietDefault: true } }),
      auth: auth(true),
    });
    render(<PageProbe />);
    await waitFor(() => expect(useAccountStore.getState()).toMatchObject({ showPassport: false, quietDefault: true }));
  });
});

describe('«Мова сайту»', () => {
  it('мовне дерево: обрана мова сторінки; вибір іншої — та сама сторінка тією мовою, запам’ятано', () => {
    tree.site = { locale: 'uk' };
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    const assign = vi.fn();
    const spy = vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign } as Location);
    try {
      renderSettings();
      const group = screen.getByRole('radiogroup', { name: 'Мова сайту' });
      expect(within(group).getByRole('radio', { name: 'Українська' })).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(within(group).getByRole('radio', { name: 'English' }));
      expect(assign).toHaveBeenCalledWith(expect.stringMatching(/\/account\/#settings$/));
      expect(assign.mock.calls[0]![0]).not.toContain('/uk/');
      expect(window.localStorage.getItem('t2f:lang')).toBe('en');
      expect(profile.update).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('сайт свята: як і було — стор гостя', () => {
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE), auth: auth(true) });
    renderSettings();
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(useGuestStore.getState().locale).toBe('en');
  });
});

describe('«Зменшити рух» — налаштування пристрою', () => {
  it('одразу, у сторі гостя (localStorage), після перезавантаження; на сервер не йде', async () => {
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings();
    fireEvent.click(screen.getByRole('switch', { name: 'Зменшити рух' }));
    expect(screen.getByRole('switch', { name: 'Зменшити рух' })).toHaveAttribute('aria-checked', 'true');
    expect(JSON.parse(window.localStorage.getItem(GUEST_STORAGE_KEY) ?? '{}').state.reducedMotion).toBe(true);
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY)!;
    useGuestStore.setState({ reducedMotion: false });
    window.localStorage.setItem(GUEST_STORAGE_KEY, raw);
    await useGuestStore.persist.rehydrate();
    expect(useGuestStore.getState().reducedMotion).toBe(true);
    expect(profile.update).not.toHaveBeenCalled();
  });
});

describe('назви мовою сторінки (мовне дерево /es/)', () => {
  it('рядок поясу, список і пошук — іспанською; пошук без діакритики', async () => {
    tree.site = { locale: 'es' };
    tree.data = localizeDataset(getData(), siteData('es'));
    useAccountStore.setState({ homeCountry: 'US', homeZoneId: 'utc-0600' });
    const profile = httpLikeProfile(PROFILE);
    restore = setServicesForTest({ profile, auth: auth(true) });
    renderSettings();
    expect(screen.getByText('Estados Unidos · UTC−6 · Chicago')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Змінити' }));
    expect(screen.getByRole('radio', { name: /Nueva York/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Estados Unidos/ }));
    const search = screen.getByRole('textbox', { name: 'Пошук країни' });
    fireEvent.change(search, { target: { value: 'США' } });
    expect(document.querySelector('[data-list="found"]')).toBeNull();
    fireEvent.change(search, { target: { value: 'mexico' } });
    const list = document.querySelector('[data-list="found"]') as HTMLElement;
    fireEvent.click(within(list).getByRole('button', { name: 'México' }));
    expect(useAccountStore.getState().homeCountry).toBe('MX');
    expect(profile.update).toHaveBeenCalledWith({ settings: { homeCountry: 'MX', homeZoneId: expect.any(String) } });
    expect(screen.getByRole('button', { name: /México/ })).toBeInTheDocument();
  });

  it('сайт свята (без мовного дерева) — українською, як і було', () => {
    useAccountStore.setState({ homeCountry: 'US', homeZoneId: 'utc-0600' });
    restore = setServicesForTest({ profile: httpLikeProfile(PROFILE), auth: auth(true) });
    renderSettings();
    expect(screen.getByText('США · UTC−6 · Чикаго')).toBeInTheDocument();
  });
});
