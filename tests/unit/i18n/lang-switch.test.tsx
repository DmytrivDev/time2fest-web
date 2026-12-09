/**
 * SPEC-25 W15 (AC-10, AC-11, EC-7, EC-13): пігулки мови меню й вибір мови в кабінеті повного сайту ведуть на ту саму
 * сторінку іншою мовою (з запитом і якорем) і запам’ятовують вибір у `t2f:lang`. Збірка юніт-тестів — українська (`/uk`).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountSettings } from '@/components/account/AccountSettings';
import { LANG_KEY as PRELAUNCH_LANG_KEY } from '@/components/prelaunch/LangSwitch';
import { MenuBody } from '@/components/shell/Menu';
import { LANG_KEY } from '@/lib/i18n/langMemory';
import messages from '@/messages/uk.json';

const nav = vi.hoisted(() => ({ pathname: '/country/japan/' }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => nav.pathname,
}));

let assign: ReturnType<typeof vi.fn>;
let spy: { mockRestore(): void };

function mockLocation(search: string, hash: string) {
  assign = vi.fn();
  spy = vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, search, hash, assign } as Location);
}

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  nav.pathname = '/country/japan/';
});
afterEach(() => spy?.mockRestore());

describe('меню: пігулки мови', () => {
  it('обрана — мова збірки; ES → /es/ тієї самої сторінки з ?zone= і якорем, вибір запам’ятано', () => {
    mockLocation('?zone=utc%2B0900&e=tokyo', '#chat');
    wrap(<MenuBody onClose={() => undefined} />);
    const group = screen.getByRole('radiogroup', { name: 'Мова' });
    expect(within(group).getByRole('radio', { name: 'Українська' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(group).getByRole('radio', { name: 'Español' }));
    expect(assign).toHaveBeenCalledWith('/es/country/japan/?zone=utc%2B0900&e=tokyo#chat');
    expect(window.localStorage.getItem('t2f:lang')).toBe('es');
  });

  it('EN — без префікса; поточна мова — без переходу', () => {
    mockLocation('', '');
    nav.pathname = '/rating/';
    wrap(<MenuBody onClose={() => undefined} />);
    const group = screen.getByRole('radiogroup', { name: 'Мова' });
    fireEvent.click(within(group).getByRole('radio', { name: 'English' }));
    expect(assign).toHaveBeenCalledWith('/rating/');
    expect(window.localStorage.getItem('t2f:lang')).toBe('en');
  });

  it('?next= із зовнішньою адресою: ціль — шлях того самого походження (AC-12)', () => {
    mockLocation('?next=https://evil.example', '');
    nav.pathname = '//evil.example';
    wrap(<MenuBody onClose={() => undefined} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Мова' })).getByRole('radio', { name: 'Français' }));
    const href = assign.mock.calls[0]![0] as string;
    expect(href).toBe('/fr/evil.example?next=https://evil.example');
    expect(new URL(href, 'https://time2fest.com').origin).toBe('https://time2fest.com');
  });

  it('автоматичного переходу немає: без кліку — жодного assign (EC-13)', () => {
    mockLocation('', '');
    window.localStorage.setItem(LANG_KEY, 'es');
    wrap(<MenuBody onClose={() => undefined} />);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('кабінет: «Мова сайту»', () => {
  it('FR → /fr/account/#settings, вибір запам’ятано', () => {
    mockLocation('?tab=1', '#other');
    nav.pathname = '/account/';
    wrap(<AccountSettings hasPass={false} />);
    const group = screen.getByRole('radiogroup', { name: 'Мова сайту' });
    expect(within(group).getByRole('radio', { name: 'Українська' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(group).getByRole('radio', { name: 'Français' }));
    expect(assign).toHaveBeenCalledWith('/fr/account/?tab=1#settings');
    expect(window.localStorage.getItem('t2f:lang')).toBe('fr');
  });
});

it('ключ той самий, що в перемикачі передстартового сайту', () => {
  expect(LANG_KEY).toBe(PRELAUNCH_LANG_KEY);
});
