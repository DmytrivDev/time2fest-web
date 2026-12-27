/**
 * Правки власника 2026-12-27: штамп зі сценою й печаткою свого місця (8-9), підпис (10), смужка прапора в «Наступного штампа» (11),
 * тексти (13), одна плашка на весь сайт (15, 34), точка півночі на мапі шляху (31).
 */
import { existsSync } from 'node:fs';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassportPage } from '@/components/passport/PassportPage';
import { OverlayManager } from '@/components/shell/OverlayManager';
import { EventStamp } from '@/components/stamp/EventStamp';
import { KIT_STAMPS, kitStampIcon } from '@/components/stamp/KitStamp';
import { clearStampMoment, showStampMoment, StampBlock } from '@/components/stamp/StampBlock';
import scenes from '@/content/prelaunch/scenes/index.json';
import { getData } from '@/lib/data/load';
import type { Stamp } from '@/lib/data/types';
import { buildOwnPath } from '@/lib/chat/authorPath';
import { kitUnitOfEvent } from '@/lib/scene/kitScene';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { stampPlace } from '@/lib/stamp/stampPlace';
// @ts-expect-error — скрипт збірки без типів
import { sceneFilesToShip } from '@/scripts/scene-files.mjs';
import { GUEST_STORAGE_KEY, mergeDismissedFromStorage, useGuestStore } from '@/stores/guest';
import { renderApp } from '../us1/render';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));

const data = getData();
const ev = (city: string) => data.events.find((e) => e.cityId === city)!;
const stamp = (city: string, presenceSource: Stamp['presenceSource'] = 'room'): Stamp => ({
  eventId: ev(city).id,
  grantedAt: ev(city).midnightMs + 15_000,
  presenceSource,
  illustrationId: 'x',
  cityName: city,
  countryIso: ev(city).countryIso,
});

beforeEach(() => {
  useGuestStore.getState().resetGuest();
  clearStampMoment();
});
afterEach(() => clearStampMoment());

describe('сцена й печатка (8, 9)', () => {
  it('печатка є в кожного набору, кожна подія сайту має свою; файли йдуть у збірку', () => {
    expect(Object.keys(KIT_STAMPS).sort()).toEqual(Object.keys(scenes.scenes).sort());
    const shipped = new Set(sceneFilesToShip('content/prelaunch/scenes'));
    for (const e of data.events) {
      const unit = kitUnitOfEvent(data, e.id);
      expect(unit && KIT_STAMPS[unit], e.id).toBeTruthy();
      const file = decodeURIComponent(kitStampIcon(unit!).split('?')[0]!.replace('/scenes/', ''));
      expect(existsSync(`content/prelaunch/scenes/${file}`), file).toBe(true);
      expect(shipped.has(file), file).toBe(true);
    }
  });

  it('місто поясу й регіон США — своя одиниця, не країна', () => {
    expect(kitUnitOfEvent(data, ev('bangkok').id)).toBe('TH');
    expect(kitUnitOfEvent(data, ev('detroit').id)).toBe('US@utc-0500@great-lakes');
  });

  it('листівка: сцена набору й печатка з піктограмою замість намальованого міста', async () => {
    const { container } = renderApp(<EventStamp eventId={ev('bangkok').id} illustrationId="postcard-template" stampText="НОВИЙ РІК 2027 · ТАЇЛАНД" />);
    await waitFor(() => expect(container.querySelector('[data-kit-stamp="TH"] image')?.getAttribute('href')).toMatch(/^\/scenes\/TH-stamp\.svg\?v=/));
    await waitFor(() => expect(container.querySelector('[data-kit-scene="raster"] img')?.getAttribute('src')).toMatch(/^\/scenes\/TH-/));
    expect(container.querySelector('[data-kit-stamp]')).toHaveTextContent('ТАЇЛАНД');
    expect(container.querySelector('[data-illustration]')).toBeNull();
    expect(screen.getByRole('img', { name: 'НОВИЙ РІК 2027 · ТАЇЛАНД' })).toBeInTheDocument();
  });
});

describe('підпис (10)', () => {
  it('один пояс — країна; кілька — місто або регіон', () => {
    expect(stampPlace(data, ev('bangkok').id)).toEqual({ title: 'Таїланд', country: 'Таїланд', solo: true });
    expect(stampPlace(data, ev('kiritimati').id)).toMatchObject({ title: 'Кірітіматі', solo: false });
    expect(stampPlace(data, ev('detroit').id)).toMatchObject({ country: 'США', solo: false });
    expect(stampPlace(data, ev('detroit').id)!.title).not.toBe('США');
  });
});

describe('«Наступний штамп» (11, 13)', () => {
  it('смужка кольорів прапора є; єдина країна поясу — без «будь-яка з 1»', async () => {
    const chatham = ev('chatham');
    const { container } = renderApp(<PassportPage />, new Date(chatham.midnightMs - 14 * 60_000).toISOString());
    const tile = await waitFor(() => {
      const el = container.querySelector('[data-next]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect((tile.firstElementChild as HTMLElement).style.getPropertyValue('--flag')).toContain('linear-gradient');
    expect(tile).toHaveTextContent('єдина країна поясу');
    expect(tile).toHaveTextContent('Сторінка країни');
  });

  it.each(['uk', 'en', 'es', 'fr'] as const)('%s: 1, 2, 21 і 44 країни', async (locale) => {
    const messages = (await import(`@/messages/${locale}.json`)).default;
    const t = createTranslator({ locale, messages, namespace: 'passport.next' }) as unknown as (k: string, v: object) => string;
    for (const key of ['tileZone', 'blockSub']) {
      expect(t(key, { count: 1, utc: 'UTC+13:45' })).not.toMatch(/\b1\b/);
      for (const count of [2, 21, 44]) expect(t(key, { count, utc: 'UTC+1' })).toContain(String(count));
    }
  });
});

describe('плашка «Новий штамп у паспорті» (15, 34)', () => {
  const plate = () => document.querySelector('.t2f-reveal[data-open="true"] [data-stamp-block]');
  const show = (node: React.ReactNode) => renderApp(<OverlayManager>{node}</OverlayManager>);
  const id = () => ev('bangkok').id;

  it('закрита на головній — немає в кімнаті', () => {
    useGuestStore.getState().addStamp(stamp('bangkok'));
    act(() => showStampMoment([id()], false));
    const home = show(<StampBlock eventId={id()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Прибрати штамп' }));
    home.unmount();
    show(<StampBlock eventId={id()} roomEventIds={[id()]} />);
    expect(plate()).toBeNull();
  });

  it('сторінка країни: свій штамп — постійно й без хрестика, чужий — не показуємо', () => {
    useGuestStore.getState().addStamp(stamp('bangkok'));
    act(() => showStampMoment([id()], false));
    const other = show(<StampBlock eventId={ev('paris').id} pageEventIds={[ev('paris').id]} />);
    expect(plate()).toBeNull();
    other.unmount();
    act(() => useGuestStore.getState().dismissStamps([id()]));
    show(<StampBlock eventId={id()} pageEventIds={[id()]} />);
    expect(plate()).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Прибрати штамп' })).toBeNull();
  });

  it('закрита в іншій вкладці — зникає й тут; чужий гість не впливає', () => {
    useGuestStore.getState().addStamp(stamp('bangkok'));
    show(<StampBlock eventId={id()} roomEventIds={[id()]} />);
    expect(plate()).not.toBeNull();
    const { id: guest, nightId } = useGuestStore.getState();
    const event = (who: string) => ({ key: GUEST_STORAGE_KEY, newValue: JSON.stringify({ state: { id: who, nightId, stampsDismissed: [id()] } }) });
    act(() => mergeDismissedFromStorage(event('someone-else')));
    expect(plate()).not.toBeNull();
    act(() => mergeDismissedFromStorage(event(guest)));
    expect(plate()).toBeNull();
  });
});

describe('мапа шляху (31)', () => {
  it.each([['niamey', 'paris'], ['paris', 'niamey']])('%s, %s: точка півночі — Париж, Ніамей — промінь', (a, b) => {
    const now = ev('paris').midnightMs + 60_000;
    for (const path of [buildSchedulePath([stamp(a), stamp(b)], [], data, now), buildOwnPath([stamp(a), stamp(b)], [], data, now)]) {
      expect(path.filter((p) => !p.hubOf).map((p) => p.id)).toEqual([ev('paris').id]);
      expect(path.find((p) => p.id === ev('niamey').id)?.hubOf).toBe(ev('paris').id);
    }
  });

  it('Ніамей дивились на своїй сторінці, Париж — у кімнаті: однаково Париж', () => {
    const path = buildSchedulePath([stamp('niamey', 'country'), stamp('paris', 'room')], [], data, ev('paris').midnightMs + 60_000);
    expect(path.find((p) => !p.hubOf)?.id).toBe(ev('paris').id);
  });
});
