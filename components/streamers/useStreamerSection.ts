/** Поля каналу стрімера у «Профілі» кабінету (SPEC-27): адреса мовою сторінки з якорем і напис кнопки, що туди веде. */
import { useTranslations } from 'next-intl';
import { useMyStreamer } from '@/lib/api/hooks/streamers';
import { useSitePath } from '@/lib/auth/paths';

export const STREAMER_SECTION_ID = 'streamer';

export function useStreamerSection(): string {
  return `${useSitePath()('account')}#${STREAMER_SECTION_ID}`;
}

/**
 * Кнопка до каналу: посилання ще немає - «Налаштувати інформацію про мій канал», є - «Мій канал» (власник 2026-12-23).
 * `fresh` - пас щойно отримано: поки свій запис у дорозі, канал вважаємо незаповненим.
 */
export function useChannelLink(fresh = false): { href: string; label: string } {
  const t = useTranslations('streamer.buy');
  const { streamer } = useMyStreamer();
  return { href: useStreamerSection(), label: (streamer ? !streamer.channel : fresh) ? t('setupChannel') : t('myChannel') };
}
