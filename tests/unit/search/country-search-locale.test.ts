import { describe, expect, it } from 'vitest';
import { fold, matchesCountryName, nameComparer, SEARCH_LOCALE } from '@/lib/search/countrySearch';

describe('SPEC-25 country search and sort (AC-27)', () => {
  it('uk build keeps the uk normalizer', () => {
    expect(SEARCH_LOCALE).toBe('uk');
    expect(fold('Київ')).toBe('киів'); // ї loses its diaeresis, as before
  });

  it('«Alem» on es finds «Alemania» (case and accents folded)', () => {
    const q = fold('Álem', 'es');
    expect(q).toBe('alem');
    expect(matchesCountryName('DE', 'Alemania', q)).toBe(true);
    expect(fold('Alemania', 'es').includes(q)).toBe(true);
  });

  it('es order follows Intl.Collator(es)', () => {
    const names = ['Zambia', 'Ñandú', 'Nepal', 'Óman', 'Alemania', 'Ecuador'];
    const want = [...names].sort(new Intl.Collator('es').compare);
    expect([...names].sort(nameComparer('es'))).toEqual(want);
    expect(want.indexOf('Ñandú')).toBeGreaterThan(want.indexOf('Nepal'));
    expect(want.indexOf('Ñandú')).toBeLessThan(want.indexOf('Óman'));
  });

  it('uk order is the same as localeCompare uk', () => {
    const names = ['Японія', 'Україна', 'Албанія', 'Іспанія', 'Єгипет'];
    expect([...names].sort(nameComparer('uk'))).toEqual([...names].sort((a, b) => a.localeCompare(b, 'uk')));
  });
});
