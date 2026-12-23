'use client';

/** Підписи статусу трансляції з одного джерела (`lib/prelaunch/broadcastStatus.ts`, пакет 6.7). */
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { broadcastInfo, type BroadcastInfo, type BroadcastStatus, type QuietLabel } from '@/lib/prelaunch/broadcastStatus';

export interface BroadcastLabel extends BroadcastInfo {
  /** «Трансляція очікується · Телетрансляція», «Трансляція уточнюється», «Лише відлік». */
  text: string;
  /** Лише статус, без типу події. */
  statusText: string;
  /** Тип події, якщо перевірено. */
  kindText: string | null;
}

export function useBroadcastLabel(): {
  of: (iso: string, zoneId: string) => BroadcastLabel;
  status: (s: BroadcastStatus | QuietLabel) => string;
} {
  const t = useTranslations('prelaunch.broadcast');
  const tk = useTranslations('prefest.map.expected.kind');
  const of = useCallback(
    (iso: string, zoneId: string): BroadcastLabel => {
      const info = broadcastInfo(iso, zoneId);
      const statusText = t(info.status);
      const kind = info.kinds[0];
      const kindText = kind ? tk(kind) : null;
      return { ...info, statusText, kindText, text: kindText ? `${statusText} · ${kindText}` : statusText };
    },
    [t, tk],
  );
  const status = useCallback((s: BroadcastStatus | QuietLabel) => t(s), [t]);
  return { of, status };
}
