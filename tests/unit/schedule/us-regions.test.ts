// Регіони США - окремі місця графіка (рішення власника 2026-12-30): «Лос-Анджелес, Каліфорнія», «Маямі, Південний Схід».
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { eventPlace, replaceCountryZone, scheduledCountries, scheduleToggleResult, toggleCountryZone, zoneCountryIsos, zoneSlotCount } from '@/lib/schedule/countryZone';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';
import { buildSchedulePath, pathCountries } from '@/lib/schedule/schedulePath';
import { routeSlots } from '@/components/schedule/RouteShare';

const data = getData();
const ev = (cityId: string) => data.events.find((e) => e.cityId === cityId)!.id;
const E = 'utc-0500';
const now = Date.parse('2026-12-30T12:00:00Z');

describe('регіони США в графіку', () => {
  it('у поясі - кожен регіон окремо; слотів не більше 4', () => {
    expect(zoneCountryIsos(E).filter((k) => k.startsWith('US'))).toEqual(
      expect.arrayContaining(['US@new-york', 'US@new-england', 'US@capital-region', 'US@southeast', 'US@great-lakes']),
    );
    expect(zoneSlotCount('utc-0800')).toBe(4);
  });
  it('додається лише свій регіон; Лос-Анджелес і Лас-Вегас - один', () => {
    expect(toggleCountryZone([], ev('miami'))).toEqual([ev('miami')]);
    expect(new Set(toggleCountryZone([], ev('las-vegas')))).toEqual(new Set([ev('los-angeles'), ev('las-vegas')]));
    expect(scheduledCountries([ev('miami'), ev('new-york')], E)).toEqual(['US@southeast', 'US@new-york']);
  });
  it('картка: місто, регіон і країна; своя подія й адреса', () => {
    const c = scheduleCountry(data, 'US@southeast', E, now)!;
    expect(c).toMatchObject({ iso: 'US', name: data.citiesById.get('miami')!.name.uk, eventId: ev('miami') });
    expect(c.place).toMatch(/ · /);
    expect(c.href).toContain('southeast');
    expect(scheduleCountry(data, 'US', E, now)!.eventId).toBe(ev('new-york'));
  });
  it('старий графік «усі регіони разом» (місць більше за слоти) - лишається перший регіон', () => {
    const us = ['new-york', 'boston', 'washington', 'miami', 'detroit'].map(ev);
    expect(scheduledCountries(us, E)).toEqual(['US@new-york']);
    expect(scheduleToggleResult(us, ev('boston'))).toBe('added');
    expect(toggleCountryZone(us, ev('boston'))).toEqual([ev('new-york'), ev('boston')]);
    expect(toggleCountryZone(us, ev('new-york'))).toEqual([]);
  });
  it('заміна: регіон - лише він, ISO (стара сторінка) - усі регіони країни', () => {
    const list = [ev('new-york'), ev('miami')];
    expect(replaceCountryZone(list, 'US@southeast', ev('boston'))).toEqual([ev('new-york'), ev('boston')]);
    expect(replaceCountryZone(list, 'US', ev('toronto'))).toEqual([ev('toronto')]);
  });
  it('кілька регіонів - одна країна в підрахунку й один прапор у картці маршруту', () => {
    const list = [ev('new-york'), ev('miami')];
    const path = buildSchedulePath([], list, data, now);
    expect(path).toHaveLength(2);
    expect(pathCountries(path)).toBe(1);
    expect(routeSlots(list, data)[0]!.flagCodes).toEqual(['US']);
    expect(eventPlace(ev('miami'))).toBe('US@southeast');
  });
});
