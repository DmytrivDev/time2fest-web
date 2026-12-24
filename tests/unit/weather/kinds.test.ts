import { describe, expect, it } from 'vitest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import { WEATHER_KINDS, weatherKind } from '@/lib/weather/kinds';
import { rawMessages } from '@/lib/prelaunch/messageSet.mjs';
import { formatTemp } from '@/lib/weather/useWeather';

/** Усі основи `symbol_code` MET Norway (api.met.no, Locationforecast). */
const SYMBOLS = ['clearsky', 'fair', 'partlycloudy', 'cloudy', 'fog', ...['rain', 'sleet', 'snow'].flatMap((x) => ['light', '', 'heavy'].flatMap((p) => [`${p}${x}`, `${p}${x}andthunder`, `${p}${x}showers`, `${p}${x}showersandthunder`])), 'lightssleetshowersandthunder', 'lightssnowshowersandthunder'];

describe('погода на сценах', () => {
  it('кожен код MET Norway має тип, удень і вночі', () => {
    for (const s of SYMBOLS) for (const v of [s, `${s}_day`, `${s}_night`, `${s}_polartwilight`]) expect(weatherKind(v), v).not.toBeNull();
    expect(weatherKind('clearsky_day')).toBe('sun');
    expect(weatherKind('clearsky_night')).toBe('night');
    expect(weatherKind('heavysnowshowers_night')).toBe('heavy-snow');
    expect(weatherKind('lightrain')).toBe('rain');
    expect(weatherKind('щось')).toBeNull();
  });
  it('назви типів є чотирма мовами', () => {
    for (const m of [uk, en, es, fr]) expect(Object.keys(m.weather.kind).sort()).toEqual([...WEATHER_KINDS].sort());
  });
  it('сайт до свята має назву кожного типу й підпис чотирма мовами (не код `weather.kind.rain`)', () => {
    for (const m of [uk, en, es, fr]) {
      const set = rawMessages(m) as { weather?: { label: string; kind: Record<string, string> } };
      expect(set.weather?.label).toContain('{kind}');
      for (const k of WEATHER_KINDS) expect(set.weather?.kind[k], k).toBeTruthy();
    }
  });
  it('градуси: без «−0», °F для США', () => {
    expect(formatTemp(-0.4, false)).toBe('0°C');
    expect(formatTemp(-7.2, false)).toBe('−7°C');
    expect(formatTemp(28, true)).toBe('82°F');
  });
});
