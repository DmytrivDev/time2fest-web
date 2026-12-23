'use client';

import { useEffect } from 'react';
import { reloadForChunkError } from '@/lib/site/chunkReload';
import { ErrorContent } from '@/components/shell/ErrorContent';
import { StaticShell } from '@/components/shell/StaticShell';

/** Помилка в сторінці: корінь макета (шрифт, провайдер i18n) лишається, хедер і футер малює сама сторінка помилки. */
export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  // Файл коду старої збірки зник після викладення: одне перезавантаження (lib/site/chunkReload.ts).
  useEffect(() => {
    reloadForChunkError(error);
  }, [error]);
  return (
    <StaticShell>
      <ErrorContent onRetry={retry} />
    </StaticShell>
  );
}
