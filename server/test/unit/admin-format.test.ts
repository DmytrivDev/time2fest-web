/** Admin display formats: Kyiv dates, money, percents, moment kinds and zones in words. */
import { describe, expect, it } from 'vitest';
import { kyivAt, kyivInText, kyivTime, percent, usd } from '../../src/admin/format';
import { actionText, momentKindText, phaseText, zoneText } from '../../src/admin/messages';

describe('admin formats', () => {
  it('dates are Kyiv time «dd.mm, HH:MM»; empty or broken → «—»', () => {
    expect(kyivTime('2026-12-02T08:00:00.000Z')).toBe('02.12, 10:00');
    expect(kyivAt(Date.UTC(2026, 11, 31, 22, 0))).toBe('01.01, 00:00 (Київ)');
    expect(kyivTime(null)).toBe('—');
    expect(kyivTime('nope')).toBe('—');
    expect(kyivInText('до 2026-12-02T08:00:00.000Z')).toBe('до 02.12, 10:00 (Київ)');
  });

  it('money and percents', () => {
    expect(usd(0.33086)).toBe('$0.33');
    expect(percent(0.8271)).toBe('0,8 %');
    expect(percent(25)).toBe('25 %');
    expect(percent(null)).toBe('—');
  });

  it('codes in words, unknown codes as is', () => {
    expect(phaseText('before')).toBe('до свята');
    expect(momentKindText('zone-midnight')).toBe('Північ у поясі');
    expect(momentKindText('x-y')).toBe('x-y');
    expect(zoneText('utc+1400')).toBe('UTC+14:00');
    expect(zoneText('utc-0930')).toBe('UTC-09:30');
    expect(zoneText('evt_kiritimati_2027')).toBe('evt_kiritimati_2027');
    expect(actionText('scheduler.takeover')).toBe('Перехоплено планувальник');
  });
});
