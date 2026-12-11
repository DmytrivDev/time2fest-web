/**
 * П-ДЗ 1–5 (вигляд і тексти погодив власник 2026-11-26; SPEC-11): свято паса, «Листи-нагадування», `google-taken`,
 * `last-method`, графік без паса (`forbidden`).
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassPlaque } from '@/components/account/PassPlaque';
import { AccountLogin } from '@/components/account/AccountLogin';
import { NotifSettings } from '@/components/notifications/NotificationsBody';
import { ScheduleToast } from '@/components/schedule/ScheduleToast';
import { hideScheduleToast, showScheduleToast } from '@/components/schedule/toastStore';
import { renderWithApp } from '../_support/render';

const st = vi.hoisted(() => ({
  session: null as unknown,
  profile: null as unknown,
  update: vi.fn(async () => ({ ok: true })),
  linkGoogle: vi.fn(async () => ({ ok: true })),
  unlinkGoogle: vi.fn(async () => ({ ok: true })),
  openPass: vi.fn(),
}));
vi.mock('@/lib/api/hooks/auth', async (orig) => {
  const real = await orig<typeof import('@/lib/api/hooks/auth')>();
  return {
    ...real,
    useSession: () => ({ ready: true, session: st.session }),
    useProfile: () => st.profile,
    usePassNight: () => {
      const s = st.session as { hasPass?: boolean; passNight?: string } | null;
      return s?.hasPass && s.passNight ? s.passNight.replace('-', '/') : null;
    },
    profileActions: { ...real.profileActions, update: st.update, linkGoogle: st.linkGoogle, unlinkGoogle: st.unlinkGoogle },
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/account/' }));
vi.mock('@/components/pass/PassWindow', () => ({ useOpenPassWindow: () => st.openPass }));

const user = { id: 'a', email: 'olena@example.com', via: 'email', signedInAt: 1 };
const withPass = { user, hasPass: true, passOn: 'account', passSince: 1, passNight: '2026-27', devicePass: null, code: null };
const noPass = { user, hasPass: false, passOn: null, passSince: null, devicePass: null, code: null };
const profile = (over: Record<string, unknown> = {}) => ({
  nick: 'Олена',
  flagCode: 'UA',
  detectedFlag: 'UA',
  settings: { hour12: false, homeCountry: null, homeZoneId: null, showPassport: true, showPath: true, passportHints: true, quietDefault: false },
  schedule: [],
  googleLinked: false,
  pendingEmail: null,
  ...over,
});

beforeEach(() => {
  st.update.mockClear();
  st.linkGoogle.mockClear();
  st.unlinkGoogle.mockClear();
  st.openPass.mockClear();
  st.profile = profile();
});
afterEach(() => window.history.replaceState(null, '', '/'));

describe('П-ДЗ 1 · свято паса', () => {
  it('плашка кабінету: «Пас діє на Новий рік 2026/27» з `passNight`', () => {
    st.session = withPass;
    renderWithApp(<PassPlaque hasPass />);
    expect(screen.getByText('Пас діє на Новий рік 2026/27 · графік, позначка в чаті, тихий режим')).toBeTruthy();
  });

  it('без `passNight` — колишній рядок сезону', () => {
    st.session = { ...withPass, passNight: undefined };
    renderWithApp(<PassPlaque hasPass />);
    expect(screen.getByText(/^Сезон 2026\/27/)).toBeTruthy();
  });
});

describe('П-ДЗ 2 · «Листи-нагадування»', () => {
  it('з пасом: рядок під «Трансляція з мого графіка», типово вимкнено; вмикання пише `reminderEmails`', async () => {
    st.session = withPass;
    renderWithApp(<NotifSettings />);
    const row = document.querySelector('[data-block="reminder-emails"]')!;
    expect(row.previousElementSibling!.textContent).toContain('Трансляція з мого графіка');
    expect(row.textContent).toContain('Лист перед північчю у вибраних країнах');
    const sw = screen.getByRole('switch', { name: 'Листи-нагадування' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    await waitFor(() => expect(st.update).toHaveBeenCalledWith({ settings: { reminderEmails: true } }));
  });

  it('без паса — перемикач неактивний і вимкнений, підказка та сама', () => {
    st.session = noPass;
    renderWithApp(<NotifSettings />);
    const sw = screen.getByRole('switch', { name: 'Листи-нагадування' });
    expect(sw).toBeDisabled();
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(document.querySelector('[data-block="reminder-emails"]')!.textContent).toContain('Лист перед північчю у вибраних країнах');
  });

  it('гість — рядка немає (листу потрібна пошта)', () => {
    st.session = { ...noPass, user: null };
    renderWithApp(<NotifSettings />);
    expect(document.querySelector('[data-block="reminder-emails"]')).toBeNull();
  });
});

describe('П-ДЗ 3–4 · відмови Google у «Як ти входиш»', () => {
  it('повернення з `?error=google-taken`: помилка під рядком Google, параметр прибрано; нова спроба її ховає', async () => {
    st.session = noPass;
    window.history.replaceState(null, '', '/account/?error=google-taken&t=1');
    renderWithApp(<AccountLogin />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe("Цей Google-акаунт уже прив'язаний до іншого профілю. Увійдіть через нього або оберіть інший.");
    expect(window.location.search).toBe('?t=1');
    fireEvent.click(screen.getByRole('button', { name: 'Підключити' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('`linkGoogle` відмовив `google-taken` (sim) — та сама помилка', async () => {
    st.session = noPass;
    st.linkGoogle.mockResolvedValueOnce({ ok: false, error: { code: 'conflict', reason: 'google-taken' } } as never);
    renderWithApp(<AccountLogin />);
    fireEvent.click(screen.getByRole('button', { name: 'Підключити' }));
    expect((await screen.findByRole('alert')).textContent).toContain('уже прив');
  });

  it('`last-method`: Google лишається «Підключено», під рядком — помилка', async () => {
    st.session = { ...noPass, user: { ...user, via: 'google' } };
    st.unlinkGoogle.mockResolvedValueOnce({ ok: false, error: { code: 'conflict', reason: 'last-method' } } as never);
    renderWithApp(<AccountLogin />);
    fireEvent.click(screen.getByRole('button', { name: 'Відключити' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe("Це ваш єдиний спосіб входу. Спершу додайте пошту — тоді Google можна відв'язати.");
    expect(screen.getByText('Підключено')).toBeTruthy();
  });
});

describe('П-ДЗ 5 · графік без паса (`forbidden`)', () => {
  afterEach(() => act(() => hideScheduleToast()));

  it('плашка без «Повернути» й смужки; «Отримати пас» відкриває вікно паса', () => {
    st.session = noPass;
    renderWithApp(<ScheduleToast />);
    act(() => showScheduleToast('Мій графік — функція Новорічного паса', [], { forbidden: true }));
    const toast = document.querySelector('[data-schedule-toast]')!;
    expect(toast.textContent).toContain('Мій графік — функція Новорічного паса');
    expect(toast.querySelector('[data-action="schedule-undo"]')).toBeNull();
    expect(toast.querySelector('[data-action="schedule-open"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Отримати пас' }));
    expect(st.openPass).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-schedule-toast]')).toBeNull();
  });
});
