/**
 * SPEC-22b (рішення власника 2026-12-22: time2fest.com — еталон вигляду й текстів): оболонка повного сайту — шапка, меню,
 * підвал і плашка cookies — як на time2fest.com; живе лишається лише там, де його потребує жива функція.
 * У vitest `FULL_SITE_BUILD` = true (ні демо, ні передстарт) — тут перевіряється саме повний сайт.
 */
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it } from 'vitest';
import siteJson from '@/data/prelaunch/site.json';
import { AuthShell } from '@/components/auth/AuthShell';
import { fullGeometry, MIN_BAR_COLUMN, SITE_BAR_STYLE } from '@/components/legal/CookieLayer';
import { PassShell } from '@/components/pass/PassShell';
import { Footer } from '@/components/shell/Footer';
import { Header, PRICING_HREF } from '@/components/shell/Header';
import { PageFrame } from '@/components/shell/PageFrame';
import { DEFAULT_NOTIF_SETTINGS, type Notif } from '@/lib/api/contracts/notifications';
import { ok } from '@/lib/api/result';
import { setServicesForTest } from '@/lib/api/services';
import { MenuBody } from '@/components/shell/Menu';
import { StaticShell } from '@/components/shell/StaticShell';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import messages from '@/messages/uk.json';
import { useGuestStore } from '@/stores/guest';

function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

/** Сповіщення «з сервера» на час тесту. */
const inbox = (items: Notif[]) =>
  setServicesForTest({
    notifications: {
      list: async () => ok(items),
      subscribe: () => () => undefined,
      markRead: async () => ok(undefined),
      getSettings: async () => ok(DEFAULT_NOTIF_SETTINGS),
      updateSettings: async () => ok(DEFAULT_NOTIF_SETTINGS),
    },
  });
const banner = () => document.querySelector<HTMLElement>('[data-cookie-banner]');

beforeEach(() => {
  useGuestStore.setState((g) => ({ consent: { ...g.consent, answered: false } }));
});

describe('повний сайт: оболонка як time2fest.com', () => {
  it('збірка тестів — повний сайт', () => {
    expect(FULL_SITE_BUILD).toBe(true);
  });

  it('шапка: «Головна · Країни · Про нас · Ігри · Ціни» текстами time2fest.com, без «Сказати тост»', () => {
    wrap(<Header toast />);
    const nav = screen.getByRole('navigation', { name: 'Головне меню' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Головна', 'Країни', 'Про нас', 'Ігри', 'Ціни']);
    expect(within(nav).getByRole('link', { name: 'Ціни' }).getAttribute('href')).toMatch(/^\/pricing\/?$/);
    expect(PRICING_HREF).toBe('/pricing/');
    expect(within(nav).getByRole('link', { name: 'Про нас' }).getAttribute('href')).toMatch(/^\/about\/?$/);
    expect(document.querySelector('[data-action="header-toast"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Time2Fest — на головну' })).toBeTruthy();
  });

  it('шапка: з пасом - «Мій графік» ліворуч від аватара, без паса його немає (власник 2026-12-27)', () => {
    const { unmount } = wrap(<Header user={{ name: 'Олена' }} hasPass />);
    const icon = screen.getByRole('link', { name: 'Мій графік' });
    expect(icon.getAttribute('href')).toMatch(/^\/schedule\/?$/);
    // Далі кружечок паспорта (власник 28.12.2026), тоді аватар.
    const passport = icon.nextElementSibling!;
    expect(passport.getAttribute('data-action')).toBe('header-passport');
    expect(passport.nextElementSibling?.hasAttribute('data-header-account')).toBe(true);
    unmount();
    wrap(<Header user={{ name: 'Олена' }} />);
    expect(screen.queryByRole('link', { name: 'Мій графік' })).toBeNull();
  });

  it('шапка: паспорт є в усіх; нові штампи рахує він, а не дзвіночок (власник 28.12.2026)', async () => {
    const one = (id: string, kind: 'stamp' | 'pay') => ({ id, kind, read: false, createdAt: 1, href: '/', season: '2026-27', params: {} }) as never;
    const restore = inbox([one('a', 'stamp'), one('b', 'stamp'), one('c', 'pay')]);
    wrap(<Header />);
    expect((await screen.findByRole('link', { name: 'Мій паспорт: 2' })).getAttribute('href')).toMatch(/^\/passport\/?$/);
    expect(screen.getByRole('button', { name: 'Сповіщення, 1 нове' })).toBeTruthy();
    restore();
  });

  it('дзвіночок на сторінці без `TimeProvider` (документи, ігри, 404) відкриває список, а не валить сторінку (28.12.2026)', async () => {
    const item = { id: 'p', kind: 'pay', read: false, createdAt: Date.now() - 120_000, href: '/account/', season: '2026-27', params: { change: 'paid', orderId: 'x' } } as never;
    const restore = inbox([item]);
    render(
      <NextIntlClientProvider locale="uk" messages={messages as never}>
        <PageFrame>
          <main>правила</main>
        </PageFrame>
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Сповіщення/ }));
    await waitFor(() => expect(document.querySelector('[role="dialog"] [data-notif="pay"]')).not.toBeNull());
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    restore();
  });

  it('меню: мови вгорі, «Сайт» = Головна, Країни, Ігри, Новорічний пас, Про нас, Ціни; соцмережі внизу', () => {
    wrap(<MenuBody onClose={() => undefined} />);
    const body = document.querySelector<HTMLElement>('[data-menu-body]')!;
    const first = body.firstElementChild as HTMLElement;
    expect(first.getAttribute('role')).toBe('group');
    const site = screen.getByRole('heading', { name: 'Сайт' }).closest('section')!;
    expect(within(site).getAllByRole('link').map((a) => a.textContent)).toEqual(['Головна', 'Країни', 'Ігри', 'Новорічний пас', 'Про нас', 'Ціни']);
    const social = within(body).getByRole('list', { name: 'Ми в соцмережах' });
    const urls = within(social).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(urls).toEqual([`mailto:${siteJson.email}`, ...siteJson.social.map((x) => x.url)]);
  });

  it('підвал: групи time2fest.com, 4 мови, «Налаштування cookies», автори, справжні соцмережі; жодного href="#"', () => {
    const { container } = wrap(<Footer cookieLayer={false} />);
    const footer = screen.getByRole('contentinfo');
    for (const g of ['Свято', 'Про нас', 'Документи']) expect(within(footer).getByText(g)).toBeTruthy();
    expect(within(footer).getByRole('link', { name: 'Автори фото й відео' }).getAttribute('href')).toMatch(/^\/credits\/?$/);
    expect(within(footer).getByRole('link', { name: 'Ціни' }).getAttribute('href')).toMatch(/^\/pricing\/?$/);
    expect(within(footer).getByRole('link', { name: 'Мапа поясів' }).getAttribute('href')).toBe('/#zone-map');
    expect(within(footer).getByRole('button', { name: 'Налаштування cookies' })).toBeTruthy();
    const langs = within(footer).getByRole('list', { name: 'Мова сайту' });
    // Кожна мова — своя збірка: англійська в корені, решта під `/<мова>` (не `/en/…`).
    expect(within(langs).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/', '/uk/', '/es/', '/fr/']);
    const social = within(footer).getByRole('list', { name: 'Ми в соцмережах' });
    expect(within(social).getAllByRole('link').slice(1).map((a) => a.getAttribute('href'))).toEqual(siteJson.social.map((x) => x.url));
    // Живий рядок: попередження про спалахи й «Зменшити рух».
    expect(within(footer).getByText('Трансляції феєрверків можуть містити спалахи')).toBeTruthy();
    expect(within(footer).getByRole('switch', { name: 'Зменшити рух' })).toBeTruthy();
    expect(container.querySelectorAll('a[href="#"]')).toHaveLength(0);
    expect(container.querySelectorAll('a:not([href])')).toHaveLength(0);
    expect(banner()).toBeNull();
  });

  it.each([
    ['StaticShell (404, помилка)', () => <StaticShell>404</StaticShell>],
    ['AuthShell (вхід)', () => <AuthShell>вхід</AuthShell>],
    ['PassShell (пас)', () => <PassShell>пас</PassShell>],
  ])('плашка cookies є: %s', (_name, ui) => {
    wrap(ui());
    expect(banner()).not.toBeNull();
    expect(document.querySelectorAll('[data-cookie-banner]')).toHaveLength(1);
  });

  it('документи, допомога, «(live)»: плашку ставить макет або підвал', () => {
    const live = readFileSync('components/shell/LiveShell.tsx', 'utf8');
    expect(live).toMatch(/<CookieLayer \/>/);
    expect(live).toMatch(/<CookieFooter \/>/);
    // Документи (`SiteLegalPage` → `LegalPage`) ставлять підвал самі, решта - через `PageFrame`; підвал ставить плашку.
    for (const f of ['components/legal/LegalPage.tsx', 'components/shell/PageFrame.tsx']) expect(readFileSync(f, 'utf8')).toMatch(/<Footer \/>/);
  });

  it('без менеджера вікон «Налаштувати» відкриває налаштування бічним вікном', () => {
    wrap(<StaticShell>404</StaticShell>);
    fireEvent.click(within(banner()!).getByRole('button', { name: 'Налаштувати' }));
    expect(screen.getByRole('dialog', { name: 'Налаштування cookies' })).toBeTruthy();
    expect(banner()).toBeNull();
    // Закрили без вибору — плашка повертається; кнопка підвалу відкриває те саме вікно.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(banner()).not.toBeNull();
    act(() => {
      fireEvent.click(within(screen.getByRole('contentinfo')).getByRole('button', { name: 'Налаштування cookies' }));
    });
    expect(screen.getAllByRole('dialog', { name: 'Налаштування cookies' })).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  });
});

describe('повний сайт: де стоїть плашка cookies', () => {
  const base = { landscape: true, wide: true, managed: true, video: true };
  it('колонка відео від 720 px — смуга завширшки з відео', () => {
    expect(fullGeometry({ ...base, column: true, box: { left: 40, width: 900 } })).toMatchObject({
      variant: 'bar',
      style: { left: 40, width: 900 },
    });
  });
  it('вужча колонка — картка у два ряди тієї ж ширини, а не смужка тексту', () => {
    const g = fullGeometry({ ...base, column: true, box: { left: 40, width: MIN_BAR_COLUMN - 1 } });
    expect(g.variant).toBe('card');
    expect(g.style).toMatchObject({ left: 40, width: MIN_BAR_COLUMN - 1 });
  });
  it('без відео в колонці вмісту — не ширше 1040 px по центру', () => {
    expect(fullGeometry({ ...base, video: false, column: true, box: { left: 0, width: 1240 } }).style).toMatchObject({ left: 100, width: 1040 });
  });
  it('сторінка без чату й відео від 768 px — геометрія time2fest.com', () => {
    const g = fullGeometry({ ...base, managed: false, column: true, box: null });
    expect(g).toMatchObject({ variant: 'bar', style: SITE_BAR_STYLE, phone: false });
    expect(SITE_BAR_STYLE).toMatchObject({ left: 16, right: 16, maxWidth: 1040, marginInline: 'auto' });
  });
  it('телефон — картка, як було', () => {
    expect(fullGeometry({ ...base, landscape: false, wide: false, column: false, box: null })).toMatchObject({ variant: 'card', phone: true });
  });
});
