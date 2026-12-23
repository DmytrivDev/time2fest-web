import { IS_DEMO_BUILD } from '@/lib/env';
import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { ReducedMotionScript } from '@/lib/a11y/ReducedMotionHeadScript';
import { ReducedMotionSync } from '@/lib/a11y/ReducedMotionSync';
import { ApiGuard } from '@/lib/api/ApiGuard';
import { StreamerBeat } from '@/components/streamers/StreamerBeat';
import { MarketingTags } from '@/components/site/MarketingTags';
import { FunnelCounter } from '@/components/prelaunch/FunnelCounter';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { GOOGLE_TAG_SCRIPT } from '@/lib/prelaunch/googleTag';
import { SITE_INDEX_BUILD, SITE_ORIGIN } from '@/lib/prelaunch/seo';
import { TIME_PREFETCH_SCRIPT } from '@/lib/time/timePrefetch';
import { stateWatcherScript } from '@/lib/site/stateWatcher';
import { chunkReloadScript } from '@/lib/site/chunkReload';
import { withoutToastTexts } from '@/lib/toast/messages';
import './globals.css';

const manrope = Manrope({
  subsets: ['cyrillic', 'latin'],
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Time2Fest',
  // Типово — закрито; відкриті сторінки збірки `prod` ставлять свій `robots` (SPEC-22b M2, `lib/i18n/fullSiteSeo.tsx`).
  robots: { index: false, follow: false },
  // Іконка сайту в демо — та сама, що на домені (`public/`); збірки з basePath без неї, як і раніше.
  ...(IS_DEMO_BUILD
    ? {
        icons: {
          icon: [
            { url: '/favicon.ico', sizes: '48x48' },
            { url: '/icon.svg', type: 'image/svg+xml' },
          ],
          apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
        },
      }
    : {}),
  // Збірка для домену (SPEC-22b M2): іконка — як на передстарті, повними адресами (файли `public/` лежать у корені домену,
  // а збірки uk/es/fr мають `basePath`).
  ...(SITE_INDEX_BUILD
    ? {
        icons: {
          icon: [
            { url: `${SITE_ORIGIN}/favicon.ico`, sizes: '48x48' },
            { url: `${SITE_ORIGIN}/icon.svg`, type: 'image/svg+xml' },
          ],
          apple: [{ url: `${SITE_ORIGIN}/apple-touch-icon.png`, sizes: '180x180' }],
        },
        // Meta domain verification (Business Manager, 2026-12-21) — як у `app/[locale]/layout.pl.tsx`; не трекер.
        other: { 'facebook-domain-verification': 't2s6aeo8vmj33m66yru8maebfe0gj9' },
      }
    : {}),
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html lang={locale} className={`${manrope.variable} dark`} style={{ colorScheme: 'dark' }} suppressHydrationWarning>
      <head>
        {/* Тег Google (Ads) першим у head; лише на time2fest.com, згода — Consent Mode v2 (2026-12-11). */}
        {IS_DEMO_BUILD ? null : <script dangerouslySetInnerHTML={{ __html: GOOGLE_TAG_SCRIPT }} />}
        <ReducedMotionScript />
        {/* Ранній /api/time (SC-001): ефір не чекає гідратації, щоб дізнатися серверний час. */}
        {/* Демо живе на «машині часу» без сервера: ранній запит `/api/time` там лише давав 404 у консолі (2026-12-07). */}
        {IS_DEMO_BUILD ? null : <script dangerouslySetInnerHTML={{ __html: TIME_PREFETCH_SCRIPT }} />}
        {/* Стан сайту (2026-12-22): після перемикання на `prefest` відкрита вкладка перезавантажиться сама; демо — без нього. */}
        {FULL_SITE_BUILD ? <script dangerouslySetInnerHTML={{ __html: stateWatcherScript('festive') }} /> : null}
        {/* Застарілий чанк після нового викладення (2026-12-23): одне перезавантаження, без петлі; демо — без нього. */}
        {FULL_SITE_BUILD ? <script dangerouslySetInnerHTML={{ __html: chunkReloadScript() }} /> : null}
      </head>
      <body>
        <ReducedMotionSync />
        <NextIntlClientProvider locale={locale} messages={withoutToastTexts(messages)}>
          {/* Запобіжник шва: у збірці `http` без бекенду — «сервер недоступний», а не імітація. */}
          <ApiGuard>
            {children}
            {/* SPEC-27: стрімер «на сайті», поки відкрита будь-яка сторінка; решті людей - нічого. */}
            <StreamerBeat />
          </ApiGuard>
          {/* Plerdy, Meta Pixel, згода для тегу Google — лише збірка для домену, лише зі згодою (SPEC-22b M2). */}
          {SITE_INDEX_BUILD ? <MarketingTags /> : null}
          {/* Знеособлений лічильник воронки (без cookies і сховища): у передстарті — у SiteShell, тут — повний сайт. */}
          {FULL_SITE_BUILD ? <FunnelCounter /> : null}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
