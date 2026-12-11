import { IS_DEMO_BUILD } from '@/lib/env';
import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { ReducedMotionScript } from '@/lib/a11y/ReducedMotionHeadScript';
import { ReducedMotionSync } from '@/lib/a11y/ReducedMotionSync';
import { ApiGuard } from '@/lib/api/ApiGuard';
import { GOOGLE_TAG_SCRIPT } from '@/lib/prelaunch/googleTag';
import { TIME_PREFETCH_SCRIPT } from '@/lib/time/timePrefetch';
import { withoutToastTexts } from '@/lib/toast/messages';
import './globals.css';

const manrope = Manrope({
  subsets: ['cyrillic', 'latin'],
  variable: '--font-manrope',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Time2Fest',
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
      </head>
      <body>
        <ReducedMotionSync />
        <NextIntlClientProvider locale={locale} messages={withoutToastTexts(messages)}>
          {/* Запобіжник шва: у збірці `http` без бекенду — «сервер недоступний», а не імітація. */}
          <ApiGuard>{children}</ApiGuard>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
