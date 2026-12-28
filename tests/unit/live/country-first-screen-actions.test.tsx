import { fireEvent, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Caption, type CaptionPlace } from '@/components/live/Caption';
import { CountryHeader } from '@/components/country/CountryHeader';
import { captionPhase } from '@time2fest/rules/time';
import { event, LONDON_MIDNIGHT, RIO_MIDNIGHT, SEC } from '../fixtures/data';
import { renderWithApp } from '../_support/render';

/**
 * SPEC-22b (2026-12-22): на телефоні сторінка країни (і поясу) повного сайту на першому екрані має ті самі дві дії, що
 * передстартова: «Додати в графік» — календарик у рядку країни над відео (`CountryHeader`, дошка `Phone-Country-Full`)
 * і «Поділитися» — кругла іконка біля назви трансляції (`Caption variant="title"`, дошка `player-share-round`).
 */

beforeAll(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));
});

const GB = { iso: 'GB', name: { uk: 'Велика Британія' }, flagCode: 'gb', gender: 'f' } as Parameters<typeof CountryHeader>[0]['country'];

function phoneRow() {
  const row = document.querySelector<HTMLElement>('[data-country-row]');
  expect(row).not.toBeNull();
  return within(row!);
}

describe('телефон, рядок країни: «Додати в графік»', () => {
  it('до півночі календарик є в рядку над відео; натиск — дія графіка сторінки', () => {
    const onToggle = vi.fn();
    renderWithApp(<CountryHeader country={GB} midnightMs={LONDON_MIDNIGHT} after={false} onToggleSchedule={onToggle} timeZone="Europe/London" />);
    const btn = phoneRow().getByRole('button', { name: 'Додати в графік: Велика Британія' });
    expect(btn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('країна вже в графіку — стан «натиснуто»', () => {
    renderWithApp(<CountryHeader country={GB} midnightMs={LONDON_MIDNIGHT} after={false} inSchedule onToggleSchedule={() => {}} timeZone="Europe/London" />);
    const btn = phoneRow().getByRole('button', { pressed: true });
    expect(btn).toHaveAttribute('data-schedule-header');
  });

  it('після півночі календарика немає (як «Додати в графік» на десктопі)', () => {
    renderWithApp(<CountryHeader country={GB} midnightMs={LONDON_MIDNIGHT} after onToggleSchedule={() => {}} timeZone="Europe/London" />);
    expect(document.querySelector('[data-schedule-header]')).toBeNull();
  });
});

describe('десктоп, позначка графіка: нагадування обіцяємо, лише поки воно ще піде', () => {
  const at = (now: string) => {
    renderWithApp(<CountryHeader country={GB} midnightMs={LONDON_MIDNIGHT} after={false} inSchedule onToggleSchedule={() => {}} timeZone="Europe/London" />, now);
    return [...document.querySelectorAll('[data-schedule-header]')].map((el) => el.textContent).join('');
  };
  it('за 16 хв до півночі - «нагадаємо за 15 хв»', () => {
    expect(at('2026-12-31T23:44:00Z')).toBe('У графіку · нагадаємо за 15 хв');
  });
  it.each(['2026-12-31T23:45:00Z', '2026-12-31T23:53:00Z'])('15 хв і менше (%s) - «вже скоро, лишайся»', (now) => {
    expect(at(now)).toBe('У графіку · вже скоро, лишайся');
  });
});

describe('довга назва (власник 2026-12-27): не обрізається, позначка графіка - два рядки', () => {
  const render = (displayName: string) =>
    renderWithApp(<CountryHeader country={GB} displayName={displayName} midnightMs={LONDON_MIDNIGHT} after={false} inSchedule onToggleSchedule={() => {}} timeZone="Europe/London" />);
  const row = () => document.querySelector<HTMLElement>('[data-country-row]')!;

  it('довга - дрібніший кегль рядка, без обмеження кількості рядків; коротка - звичайний', () => {
    const { unmount } = render('Новий рік у Чикаго й на Верхньому Середньому Заході');
    expect(row().className).toMatch(/rowLong/);
    expect(row().innerHTML).not.toMatch(/line-clamp|truncate/);
    unmount();
    render('Новий рік у Франції');
    expect(row().className).not.toMatch(/rowLong/);
  });
});

describe('телефон, сторінка країни: «Поділитися» біля назви трансляції', () => {
  const place: CaptionPlace = {
    midnightMs: LONDON_MIDNIGHT,
    city: { name: { uk: 'Лондон' }, landmark: { uk: 'Біг-Бен' } } as CaptionPlace['city'],
    country: { name: { uk: 'Велика Британія' }, gender: 'f' } as CaptionPlace['country'],
    href: '/country/velyka-brytaniia/',
  };
  const phase = captionPhase(LONDON_MIDNIGHT - 60 * 60 * SEC, event('london', LONDON_MIDNIGHT), 'remote', event('rio', RIO_MIDNIGHT, { countryIso: 'BR' }));

  it('пульт (`shareInTitle`): кругла іконка «Поділитися трансляцією» стоїть біля назви', () => {
    const onShare = vi.fn();
    renderWithApp(<Caption phase={phase} current={place} mode="remote" variant="title" onShare={onShare} shareInTitle timeZone="Europe/Kyiv" />);
    fireEvent.click(screen.getByRole('button', { name: 'Поділитися трансляцією' }));
    expect(onShare).toHaveBeenCalledTimes(1);
  });
});
