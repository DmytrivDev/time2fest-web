import { describe, expect, it } from 'vitest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

type Tree = { [k: string]: string | Tree };
const keys = (t: Tree, p = ''): string[] =>
  Object.entries(t).flatMap(([k, v]) => (typeof v === 'string' ? [p + k] : keys(v, `${p}${k}.`)));
const chat = (m: unknown) => ((m as { chat?: Tree }).chat ?? {}) as Tree;

/** SPEC-15 NFR-10: ключі видимих станів чату є в усіх чотирьох мовах (повний `chat` поки лише в uk). */
const STATES = ['announcementCaption', 'timePending', 'deletedAuthor', 'held'];

describe('NFR-10: chat.* у 4 мовах', () => {
  const all = { uk, en, es, fr } as const;
  for (const [lang, m] of Object.entries(all)) {
    it(`${lang}: ключі станів на місці, зайвих проти uk немає`, () => {
      const own = keys(chat(m));
      for (const k of STATES) expect(own).toContain(k);
      const ukKeys = new Set(keys(chat(uk)));
      expect(own.filter((k) => !ukKeys.has(k))).toEqual([]);
    });
  }

  it('заповнювач {country} збережено в timePending усіма мовами', () => {
    for (const m of Object.values(all)) expect((chat(m) as Record<string, string>).timePending).toContain('{country}');
  });
});
