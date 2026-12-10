/** SPEC-24: підзаголовок шторки поясів США — «6 поясів · 15 регіонів — у кожному свій штамп» 4 мовами. */
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

const want = {
  uk: '6 поясів · 15 регіонів — у кожному свій штамп',
  en: '6 time zones · 15 regions — each with its own stamp',
  es: '6 zonas horarias · 15 regiones: cada una con su sello',
  fr: '6 fuseaux · 15 régions — un tampon pour chacune',
} as const;

describe('country.header.zonesRegionsSub', () => {
  for (const [locale, messages] of Object.entries({ uk, en, es, fr })) {
    it(locale, () => {
      const t = createTranslator({ locale, messages, namespace: 'country.header' });
      expect(t('zonesRegionsSub', { count: 6, regions: 15 })).toBe(want[locale as keyof typeof want]);
    });
  }
});
