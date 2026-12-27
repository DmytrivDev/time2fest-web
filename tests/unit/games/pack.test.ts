import { describe, expect, it } from 'vitest';
import { packUnits, unpackUnits } from '@/lib/games/pack';
import { gameUnits } from '@/lib/games/units';

describe('стислі одиниці', () => {
  it.each(['en', 'uk', 'es', 'fr'] as const)('%s: туди й назад без втрат, до 50 КБ', (l) => {
    const units = gameUnits(l);
    const packed = packUnits(units);
    expect(unpackUnits(packed)).toEqual(units);
    expect(unpackUnits(packed)).toBe(unpackUnits(packed));
    expect(Buffer.byteLength(packed)).toBeLessThan(50 * 1024);
  });
});
