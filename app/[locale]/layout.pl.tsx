import { HydratedMark } from '@/lib/hooks/useClientNav';
import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { LocaleLang } from '@/components/prelaunch/LocaleLang';
import { LOCALE_STATUS } from '@/i18n/locales';
import { ReducedMotionScript } from '@/lib/a11y/ReducedMotionHeadScript';
import { ReducedMotionSync } from '@/lib/a11y/ReducedMotionSync';
import { IS_PRELAUNCH_BUILD, SITE_LOCALES } from '@/lib/prelaunch/env';
import { GOOGLE_TAG_SCRIPT } from '@/lib/prelaunch/googleTag';
import { clientMessages } from '@/lib/prelaunch/messages';
import { stateWatcherScript } from '@/lib/site/stateWatcher';
import { chunkReloadScript } from '@/lib/site/chunkReload';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import '@/app/globals.css';

/**
 * Мовне дерево (план передстартового сайту, розділ 3). Файли маршрутів тут мають розширення `.pl.tsx`:
 * звичайна збірка (демо, тестова, робоча) бачить їх разом з рештою сайту, а збірка для домену
 * (`pnpm build:prelaunch`, `pageExtensions` у `next.config.ts`) — лише їх. Тому в збірці для домену цей макет —
 * кореневий (сам малює `<html lang>`, без запобіжника шва й раннього `/api/time`), а в решті — вкладений у
 * `app/layout.tsx`.
 */
const manrope = Manrope({
  subsets: ['cyrillic', 'latin'],
  variable: '--font-manrope',
  display: 'swap',
});

export function generateStaticParams() {
  return SITE_LOCALES.map((locale) => ({ locale }));
}
export const dynamicParams = false;

/**
 * Іконка сайту — знак-салют із логотипа 2027 (`public/favicon.ico`, `icon.svg`, `apple-touch-icon.png`;
 * у збірку їх бере `PUBLIC_ENTRIES` зі `scripts/prelaunch/routes.mjs`). Сторінки її не перекривають — успадковують усі мови.
 */
export const metadata: Metadata = {
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180' }],
  },
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: LocaleParams;
}) {
  const locale = await localeOf(params);
  const content = (
    <NextIntlClientProvider locale={locale} messages={clientMessages(locale)}>
      {children}
    </NextIntlClientProvider>
  );
  if (!IS_PRELAUNCH_BUILD)
    return (
      <>
        <LocaleLang locale={locale} />
        {content}
      </>
    );
  return (
    <html
      lang={locale}
      className={`${manrope.variable} dark`}
      style={{ colorScheme: 'dark' }}
      data-locale-status={LOCALE_STATUS[locale]}
      // Плавна прокрутка якорів (site.module.css) — не для переходів між сторінками: інакше нова сторінка показувалась
      // з місця прокрутки старої й «їхала» нагору ~1 с (2026-12-08). Next.js вимикає її на час переходу за цією позначкою.
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        {/* Тег Google (Ads, Analytics) першим у head; лише на time2fest.com, згода — Consent Mode v2 (2026-12-11). */}
        <script dangerouslySetInnerHTML={{ __html: GOOGLE_TAG_SCRIPT }} />
        {/* Meta domain verification (Business Manager, 2026-12-21): static, not a tracker, present regardless of consent. */}
        <meta name="facebook-domain-verification" content="t2s6aeo8vmj33m66yru8maebfe0gj9" />
        <ReducedMotionScript />
        {/* Стан сайту (2026-12-22): після перемикання на `festive` відкрита вкладка перезавантажиться сама. */}
        <script dangerouslySetInnerHTML={{ __html: stateWatcherScript('prefest') }} />
        {/* Застарілий чанк після нового викладення (2026-12-23): одне перезавантаження, без петлі. */}
        <script dangerouslySetInnerHTML={{ __html: chunkReloadScript() }} />
      </head>
      <body>
        <ReducedMotionSync />
        <HydratedMark />
        {content}
      </body>
    </html>
  );
}
