import { getRequestConfig } from 'next-intl/server';
import { IS_DEMO_BUILD } from '../lib/env';
import { SITE_LOCALE } from '../lib/i18n/siteLocale';
import { isLocale } from './locales';

/**
 * Без i18n-маршрутизації next-intl: сайт — статичний експорт. Повний сайт (SPEC-25) збирається окремо для кожної мови:
 * мова збірки — `SITE_LOCALE` (`NEXT_PUBLIC_SITE_LOCALE`; без неї — українська, увесь `uk.json`, як і раніше), у пакет
 * потрапляє лише набір цієї мови (`lib/i18n/messages.ts`). Мовне дерево `app/[locale]` передає мову явно
 * (`getTranslations({ locale })`, `NextIntlClientProvider`) і отримує свій набір текстів (`lib/prelaunch/messages`).
 */
export default getRequestConfig(async ({ locale }) => {
  if (isLocale(locale)) {
    const { prelaunchMessages } = await import('../lib/prelaunch/messages');
    return { locale, messages: prelaunchMessages(locale) };
  }
  if (IS_DEMO_BUILD) {
    // Демо — англійською (2026-12-07): `en.json` поверх `uk.json` (ключа без перекладу немає — лишається український).
    const [{ mergeMessages }, uk, en] = await Promise.all([
      import('../lib/prelaunch/messageSet.mjs'),
      import('../messages/uk.json'),
      import('../messages/en.json'),
    ]);
    return { locale: 'en', messages: mergeMessages(uk.default as never, en.default as never) };
  }
  if (SITE_LOCALE === 'uk') return { locale: 'uk', messages: (await import('../messages/uk.json')).default };
  const [{ fullSiteMessages }, uk, en] = await Promise.all([
    import('../lib/i18n/messages'),
    import('../messages/uk.json'),
    import('../messages/en.json'),
  ]);
  const own =
    SITE_LOCALE === 'es'
      ? (await import('../messages/es.json')).default
      : SITE_LOCALE === 'fr'
        ? (await import('../messages/fr.json')).default
        : undefined;
  const messages = fullSiteMessages(SITE_LOCALE, {
    uk: uk.default as never,
    en: en.default as never,
    ...(own ? { [SITE_LOCALE]: own as never } : {}),
  });
  return { locale: SITE_LOCALE, messages };
});
