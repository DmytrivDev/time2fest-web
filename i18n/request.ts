import { getRequestConfig } from 'next-intl/server';
import { IS_DEMO_BUILD } from '../lib/env';
import { SITE_LOCALE } from '../lib/i18n/siteLocale';
import { IS_PRELAUNCH_BUILD } from '../lib/prelaunch/env';
import { isLocale } from './locales';

/**
 * Без i18n-маршрутизації next-intl: сайт — статичний експорт. Повний сайт (SPEC-25) збирається окремо для кожної мови:
 * мова збірки — `SITE_LOCALE` (`NEXT_PUBLIC_SITE_LOCALE`; без неї — українська, увесь `uk.json`, як і раніше), у пакет
 * потрапляє лише набір цієї мови (`lib/i18n/messages.ts`). До свята — набір передсвяткових текстів тієї самої мови
 * (`lib/prelaunch/messages`).
 */
export default getRequestConfig(async ({ locale }) => {
  if (isLocale(locale) || IS_PRELAUNCH_BUILD) {
    const { prelaunchMessages } = await import('../lib/prelaunch/messages');
    const own = isLocale(locale) ? locale : SITE_LOCALE;
    return { locale: own, messages: prelaunchMessages(own) };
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
  // Українська теж іде через `fullSiteMessages`: правки time2fest.com (тон «ти» тощо, SPEC-22b, 2026-12-22).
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
