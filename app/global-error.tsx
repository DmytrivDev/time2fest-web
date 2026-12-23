'use client';

import { useEffect } from 'react';
import { reloadForChunkError } from '@/lib/site/chunkReload';
import { Manrope } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { ErrorContent } from '@/components/shell/ErrorContent';
import { StaticShell } from '@/components/shell/StaticShell';
import { GLOBAL_ERROR } from '@/lib/i18n/globalErrorMessages';
import './globals.css';

const manrope = Manrope({ subsets: ['cyrillic', 'latin'], variable: '--font-manrope', display: 'swap' });

/** Помилка самого кореневого макета: замінює його, тож сама дає `<html>`, шрифт, стилі й i18n. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  // Файл коду старої збірки зник після викладення: одне перезавантаження (lib/site/chunkReload.ts).
  useEffect(() => {
    reloadForChunkError(error);
  }, [error]);
  return (
    <html lang={GLOBAL_ERROR.locale} className={`${manrope.variable} dark`} style={{ colorScheme: 'dark' }}>
      <body>
        <title>Time2Fest</title>
        <NextIntlClientProvider locale={GLOBAL_ERROR.locale} messages={GLOBAL_ERROR.messages}>
          <StaticShell>
            <ErrorContent onRetry={retry} />
          </StaticShell>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
