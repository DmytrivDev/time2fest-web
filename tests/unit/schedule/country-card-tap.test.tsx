/** «Мій графік», «Додати»: країна додається натиском по всьому рядку, а не лише по іконці (власник 2026-12-27). */
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleCountryCard } from '@/components/schedule/ScheduleCountryCard';
import { getData } from '@/lib/data/load';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';
import { NOW, renderWithApp } from '../_support/render';

const event = getData().events.find((e) => e.countryIso === 'FR')!;
const c = scheduleCountry(getData(), 'FR', event.zoneId, Date.parse(NOW) - 6 * 3_600_000)!;

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })));
});

describe('картка країни в «Додати»', () => {
  it('натиск на назву додає; картка - одна кнопка без вкладених кнопок і посилань', () => {
    const onToggle = vi.fn();
    const { container } = renderWithApp(<ul><ScheduleCountryCard c={c} inSchedule={false} closed={null} onToggle={onToggle} /></ul>);
    fireEvent.click(screen.getByText(c.name));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('button, a')).toHaveLength(1);
    const card = screen.getByRole('button', { name: new RegExp(c.name) });
    expect(card).toHaveAttribute('aria-pressed', 'false');
    card.focus();
    expect(document.activeElement).toBe(card);
  });

  it('уже в графіку - натиск прибирає; північ минула - не діє', () => {
    const onToggle = vi.fn();
    const { unmount } = renderWithApp(<ul><ScheduleCountryCard c={c} inSchedule closed={null} onToggle={onToggle} /></ul>);
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByText(c.place));
    expect(onToggle).toHaveBeenCalledTimes(1);
    unmount();
    renderWithApp(<ul><ScheduleCountryCard c={c} inSchedule={false} closed="past" onToggle={onToggle} /></ul>);
    fireEvent.click(screen.getByText(c.name));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button')).toHaveAttribute('aria-disabled', 'true');
  });
});
