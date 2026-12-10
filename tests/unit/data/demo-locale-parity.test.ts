import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type DemoFile = { landmarks: Record<string, string>; streams: Record<string, string>; chat: Record<string, string> };
const SECTIONS = ['landmarks', 'streams', 'chat'] as const;
const load = (locale: string): DemoFile =>
  JSON.parse(readFileSync(resolve(process.cwd(), 'data/demo', `${locale}.json`), 'utf8')) as DemoFile;

const en = load('en');
const CYRILLIC = /[\u0400-\u04FF]/;

describe('data/demo: es and fr mirror en (SPEC-25 AC-32)', () => {
  it('en has the expected sizes', () => {
    expect(Object.keys(en.landmarks)).toHaveLength(19);
    expect(Object.keys(en.streams)).toHaveLength(54);
    expect(Object.keys(en.chat)).toHaveLength(30);
  });

  for (const locale of ['es', 'fr']) {
    describe(locale, () => {
      const data = load(locale);
      for (const section of SECTIONS) {
        it(`${section}: same keys as en`, () => {
          expect(Object.keys(data[section]).sort()).toEqual(Object.keys(en[section]).sort());
        });
        it(`${section}: no empty values and no Cyrillic`, () => {
          for (const [key, value] of Object.entries(data[section])) {
            expect(typeof value, key).toBe('string');
            expect(value.trim(), key).not.toBe('');
            expect(CYRILLIC.test(value), `${key} -> ${value}`).toBe(false);
          }
        });
      }
    });
  }
});
