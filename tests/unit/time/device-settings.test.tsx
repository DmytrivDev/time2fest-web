/**
 * SPEC-22b паритет D (рядок 20): налаштування кабінету — формат часу 12/24 год і «Країна й часовий пояс» — діють на весь
 * час повного сайту, як на time2fest.com (`components/prelaunch/SiteProvider`). Ставить їх `TimeProvider` повного сайту.
 */
import { act, render as rtlRender, screen } from '@testing-library/react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatClock, setTimeHour12, setViewerZoneChoice, viewerTimeZone, viewerZoneLabel } from '@/lib/i18n/time';
import { TimeProvider } from '@/lib/time/TimeProvider';
import uk from '@/messages/uk.json';
import { DEFAULT_ACCOUNT, useAccountStore } from '@/stores/account';

/** Повний сайт: тексти ставить кореневий макет (`app/layout.tsx`). */
const render = (ui: ReactElement) =>
  rtlRender(
    <NextIntlClientProvider locale="uk" messages={uk}>
      {ui}
    </NextIntlClientProvider>,
  );

/** 22:00 UTC 31 грудня. */
const AT = Date.UTC(2026, 11, 31, 22, 0);

/** Підпис з часом, як у компонентах сайту: читає тексти (`useTranslations`), годинника не слухає. */
function Probe() {
  useTranslations('primitives.time');
  return (
    <p data-testid="t">
      {formatClock(AT, { locale: 'uk' })}|{viewerTimeZone()}|{viewerZoneLabel()}
    </p>
  );
}

afterEach(() => {
  useAccountStore.setState({ ...DEFAULT_ACCOUNT });
  setTimeHour12(null);
  setViewerZoneChoice(null);
});

describe('TimeProvider повного сайту: налаштування кабінету', () => {
  it('12 год і обраний пояс (Японія) — для всього часу сторінки', () => {
    useAccountStore.setState({ hour12: true, homeCountry: 'JP', homeZoneId: null });
    render(
      <TimeProvider>
        <Probe />
      </TimeProvider>,
    );
    const [time, zone, label] = screen.getByTestId('t').textContent!.split('|');
    // 22:00 UTC = 07:00 у Токіо (UTC+9), 12-годинний формат.
    expect(time).toMatch(/^7:00\s?(AM|дп|ДП)/i);
    expect(zone).toBe('Etc/GMT-9');
    expect(label).toBeTruthy();
  });

  it('зміна в кабінеті перемальовує час без перезавантаження', () => {
    useAccountStore.setState({ hour12: false, homeCountry: 'JP', homeZoneId: null });
    render(
      <TimeProvider>
        <Probe />
      </TimeProvider>,
    );
    expect(screen.getByTestId('t').textContent!.split('|')[0]).toBe('07:00');
    act(() => useAccountStore.setState({ hour12: true }));
    expect(screen.getByTestId('t').textContent!.split('|')[0]).toMatch(/^7:00\s?(AM|дп|ДП)/i);
  });

  it('тести з власним часом (`source`/`override`) — без налаштувань кабінету', () => {
    useAccountStore.setState({ hour12: true, homeCountry: 'JP', homeZoneId: null });
    render(
      <TimeProvider override={{ at: AT, frozen: true }}>
        <Probe />
      </TimeProvider>,
    );
    expect(screen.getByTestId('t').textContent!.split('|')[1]).not.toBe('Etc/GMT-9');
  });
});
