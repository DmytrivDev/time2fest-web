/**
 * «Розклад свята»: календарик картки — та сама дія, що «Додати у свій графік» на сторінці країни (власник 2026-12-24): без паса —
 * вікно «Графік — у Новорічному пасі», з пасом — додає й прибирає подію. Демо `/before` (без хука) — календар телефона.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CountryActions } from '@/components/prelaunch/CountryActions';
import { PrefestProvider } from '@/components/prefest/PrefestContext';
import { ScheduleRail } from '@/components/prefest/ScheduleRail';
import { celebrationEventId, useRailCalendar } from '@/components/prefest/useRailCalendar';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { currentSchedule } from '@/lib/api/hooks/auth';
import { getData } from '@/lib/data/load';
import * as calendar from '@/lib/prefest/addToCalendar';
import { siteData } from '@/lib/prelaunch/siteData';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import { grantTestPass } from '../_support/pass';
import { renderApp, stubBrowserApis } from '../us1/render';

beforeAll(stubBrowserApis);

const value = buildSiteValue(siteData('uk'), (p) => p);
const PRE = '2026-12-24T12:00:00Z';

function Rail() {
  return <ScheduleRail calendar={useRailCalendar()} />;
}
const setup = (at = PRE) =>
  renderApp(
    <OverlayManager>
      <PrefestProvider model={value.model} data={value.data} site={value.prefestSite}>
        <Rail />
        <CountryActions iso="JP" zoneId="utc+0900" midnightMs={0} title="Японія" />
      </PrefestProvider>
    </OverlayManager>,
    at,
  );
const add = 'Додати в графік: Токіо';

describe('календарик «Розкладу свята»', () => {
  it('кожна картка має свою подію — у своєму поясі й країні', () => {
    const data = getData();
    const ids = value.model.celebrations.map((c) => {
      const e = data.eventsById.get(celebrationEventId(c, 0)!)!;
      expect([e.countryIso, e.zoneId]).toEqual([c.iso, c.zoneId]);
      return e.id;
    });
    expect(new Set(ids).size).toBe(value.model.celebrations.length);
  });

  it('без паса — те саме вікно паса, що на сторінці країни; календар телефона не відкривається', () => {
    const native = vi.spyOn(calendar, 'addToCalendar');
    setup();
    const windowText = () => screen.getByText('Графік — у Новорічному пасі').closest('[role="dialog"], section, aside')?.textContent;
    fireEvent.click(screen.getByRole('button', { name: add }));
    const rail = windowText();
    fireEvent.click(document.querySelector('[data-country-action="schedule"]')!);
    expect(windowText()).toBe(rail);
    expect(native).not.toHaveBeenCalled();
    expect(currentSchedule()).toEqual([]);
  });

  it('з пасом — додає й прибирає, стан той самий, що на сторінці країни', async () => {
    grantTestPass();
    setup();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: add })));
    const on = screen.getByRole('button', { name: 'Прибрати з графіка: Токіо' });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('[data-schedule-on]')).not.toBeNull();
    await act(async () => void fireEvent.click(on));
    expect(screen.getByRole('button', { name: add })).toHaveAttribute('aria-pressed', 'false');
    expect(currentSchedule()).toEqual([]);
  });

  it('північ минула — неактивний, як календарики трансляцій', () => {
    setup('2026-12-31T20:37:00Z');
    expect(screen.getByRole('button', { name: /Додати в графік: Токіо\./ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('натиск мишею на картці з краю не зсуває рейку (інакше клік губиться); фокус із клавіатури — доводить картку в кадр', () => {
    setup();
    const button = screen.getByRole('button', { name: add });
    const card = button.closest<HTMLElement>('[data-card]')!;
    const track = card.parentElement!;
    const slider = track.parentElement!;
    Object.defineProperty(card, 'offsetLeft', { value: 900 });
    Object.defineProperty(track, 'scrollWidth', { value: 5000 });
    const still = track.style.transform;
    fireEvent.pointerDown(button, { button: 0 });
    fireEvent.focus(button);
    expect(track.style.transform).toBe(still);
    fireEvent.pointerUp(slider);
    fireEvent.focus(button);
    expect(track.style.transform).not.toBe(still);
  });
});
