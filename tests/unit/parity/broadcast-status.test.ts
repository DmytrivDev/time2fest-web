/**
 * SPEC-22b паритет D (рядки 16–17): повний сайт показує статуси трансляцій time2fest.com («Трансляція очікується /
 * уточнюється», «Лише відлік»), поки в даних немає джерела й північ попереду; є джерело — його живий стан.
 */
import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';

const data = getData();
const midnight = (zoneId: string) => data.zonesById.get(zoneId)!.midnightMs;
const BEFORE = Date.UTC(2026, 11, 20);

describe('статус трансляції країни без джерела (повний сайт)', () => {
  it('Аргентина (є перевірена телетрансляція, джерела ще немає) — «очікується», група зі статусу', () => {
    const c = scheduleCountry(data, 'AR', 'utc-0300', BEFORE)!;
    expect(c.row).toBeNull();
    expect(c.byStatus).toBe(true);
    expect(c.group).toBe('main');
  });

  it('Росія — «лише відлік»; країна без перевіреного джерела — «уточнюється»', () => {
    const ru = data.countriesByIso.get('RU')!;
    expect(scheduleCountry(data, 'RU', ru.zoneIds[0]!, BEFORE)!.group).toBe('countdown');
    const tbc = data.countries.find(
      (c) => c.iso !== 'RU' && c.iso !== 'BY' && scheduleCountry(data, c.iso, c.zoneIds[0]!, BEFORE)?.group === 'tbc',
    );
    expect(tbc).toBeTruthy();
  });

  it('джерело є (Лондон) — живий стан, не статус', () => {
    const c = scheduleCountry(data, 'GB', 'utc+0000', BEFORE)!;
    expect(c.byStatus).toBe(false);
    expect(c.row).not.toBeNull();
  });

  it('після півночі без джерела — як і було (не «очікується»)', () => {
    const c = scheduleCountry(data, 'AR', 'utc-0300', midnight('utc-0300') + 60_000)!;
    expect(c.byStatus).toBe(false);
  });
});
