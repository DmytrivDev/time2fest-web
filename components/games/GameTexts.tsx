'use client';

import { NextIntlClientProvider, useLocale, useMessages, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

/** Тексти ігор приходять зі сторінки гри, а не зі спільного каталогу: решта сайту їх не вантажить. */
export type GameMessages = Record<string, unknown>;

export function GameTexts({ messages, children }: { messages: GameMessages; children: ReactNode }) {
  const site = useMessages();
  return <NextIntlClientProvider locale={useLocale()} messages={{ ...site, games: messages } as typeof site}>{children}</NextIntlClientProvider>;
}

export type GameT = (key: string, values?: Record<string, string | number>) => string;
/** `useTranslations` для текстів ігор: їхніх ключів немає в типах спільного каталогу. */
export const useGameT = (ns: string): GameT => useTranslations(`games.${ns}` as never) as unknown as GameT;
