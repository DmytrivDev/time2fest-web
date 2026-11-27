/** SPEC-15 AC-2, AC-4: chat text normalisation + shared rules, room parsing. */
import { MAX_TEXT } from '@time2fest/rules/text';
import { describe, expect, it } from 'vitest';
import { checkText, normaliseText } from '../../src/domain/chat/text';
import { parseRoom } from '../../src/domain/chat/rooms';

describe('normaliseText', () => {
  it('trims, folds newlines, collapses spaces', () => {
    expect(normaliseText('  Привіт \n світ ')).toBe('Привіт світ');
    expect(normaliseText('a\r\n\r\nb\t c')).toBe('a b c');
  });
  it('NFC-normalises', () => {
    expect(normaliseText('é')).toBe('é');
  });
});

describe('checkText (shared rules)', () => {
  it('passes plain text', () => expect(checkText('Привіт світ')).toBeNull());
  it('empty', () => expect(checkText('')).toEqual({ reason: 'empty' }));
  it('too long', () => expect(checkText('a'.repeat(MAX_TEXT + 1))).toEqual({ reason: 'too-long' }));
  it('link', () => expect(checkText('see https://example.com')).toEqual({ reason: 'link-forbidden' }));
});

describe('parseRoom', () => {
  const isos = new Set(['UA', 'US']);
  it('accepts world and catalog countries', () => {
    expect(parseRoom('world', isos)).toBe('world');
    expect(parseRoom('country:UA', isos)).toBe('country:UA');
    expect(parseRoom('country:UA', ['UA'])).toBe('country:UA');
  });
  it('refuses the rest', () => {
    for (const r of ['World', 'region:US-CA', 'country:ZZ', 'country:ua', 'country:', '', 'x']) {
      expect(parseRoom(r, isos)).toBeNull();
    }
    expect(parseRoom(5, isos)).toBeNull();
    expect(parseRoom(undefined, isos)).toBeNull();
  });
});
