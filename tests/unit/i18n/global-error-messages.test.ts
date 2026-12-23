import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import { GLOBAL_ERROR, GLOBAL_ERROR_NAMESPACES, globalErrorMessages } from '@/lib/i18n/globalErrorMessages';

const CYR = /[\u0400-\u04FF]/;
const files = { en, es, fr } as never;

describe('SPEC-25 global-error messages (NFR-1)', () => {
  it('en/es/fr subsets have no Ukrainian text and carry the error texts', () => {
    for (const l of ['en', 'es', 'fr'] as const) {
      const m = globalErrorMessages(l, files) as Record<string, Record<string, string>> & { states: Record<string, string> };
      expect(JSON.stringify(m)).not.toMatch(CYR);
      expect(m.states.errorTitle).toBeTruthy();
      const top = [...new Set(GLOBAL_ERROR_NAMESPACES.map((n) => n.split('.')[0]!))];
      expect(Object.keys(m).sort()).toEqual(top.filter((n) => n in en).sort());
    }
  });

  it('es/fr catalogs have every en key of these namespaces, so no en fallback is bundled', () => {
    const keys = (o: unknown, p = ''): string[] =>
      Object.entries((o ?? {}) as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    for (const own of [es, fr]) {
      for (const n of GLOBAL_ERROR_NAMESPACES) {
        const at = (o: unknown) => n.split('.').reduce<unknown>((v, p) => (v as Record<string, unknown> | undefined)?.[p], o);
        const have = new Set(keys(at(own)));
        expect(keys(at(en)).filter((k) => !have.has(k))).toEqual([]);
      }
    }
  });

  it('es subset uses the es catalog', () => {
    const m = globalErrorMessages('es', files) as Record<string, Record<string, string>> & { states: Record<string, string> };
    expect(m.states.errorTitle).toBe((es as never as Record<string, Record<string, string>> & { states: Record<string, string> }).states.errorTitle);
  });

  it('default (uk, demo, prelaunch) build keeps the whole uk catalog and lang uk', () => {
    expect(GLOBAL_ERROR.locale).toBe('uk');
    expect((GLOBAL_ERROR.messages as Record<string, unknown>).states).toBeTruthy();
    expect(Object.keys(GLOBAL_ERROR.messages).length).toBeGreaterThan(GLOBAL_ERROR_NAMESPACES.length);
  });
});
