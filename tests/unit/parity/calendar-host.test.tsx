// @vitest-environment jsdom
/**
 * SPEC-22b паритет D (рядок 11): «Додати в календар» телефона в повному сайті — та сама дія, що на time2fest.com
 * (`addCountryToCalendar`), і одне меню «куди додати» на сторінку, навіть коли господарів кілька (`PrefestProvider` і
 * вікно мапи).
 */
import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';
import { CalendarMenuHost } from '@/components/prefest/CalendarMenuHost';
import { addCountryToCalendar, calendarMenuStore } from '@/lib/prefest/addToCalendar';
import uk from '@/messages/uk.json';

afterEach(() => act(() => calendarMenuStore.close()));

describe('календар телефона', () => {
  it('країна в поясі: подія — північ поясу, файл — за країною; невідома платформа — меню Google / Outlook / .ics', () => {
    addCountryToCalendar({ id: 'utc+0900', midnightMs: 1_000 }, { iso: 'JP', name: 'Японія' }, { title: 'T', description: 'D' }, null);
    const req = calendarMenuStore.get()!;
    expect(req.fileName).toBe('time2fest-jp.ics');
    expect(req.event).toEqual({ uid: 'time2fest-utc+0900-jp', title: 'T', description: 'D', startMs: 1_000 });
  });

  it('два господарі меню — показується одне', () => {
    const { container } = render(
      <NextIntlClientProvider locale="uk" messages={uk as never}>
        <CalendarMenuHost />
        <CalendarMenuHost />
      </NextIntlClientProvider>,
    );
    const anchor = document.createElement('button');
    container.appendChild(anchor);
    act(() =>
      addCountryToCalendar({ id: 'utc+0900', midnightMs: 1_000 }, { iso: 'JP', name: 'Японія' }, { title: 'T', description: 'D' }, anchor),
    );
    expect(document.querySelectorAll('[data-calendar-menu]')).toHaveLength(1);
  });
});
