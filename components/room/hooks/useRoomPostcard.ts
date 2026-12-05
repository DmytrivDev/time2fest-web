'use client';

/**
 * Картка «Поділитися кімнатою» варіанта A (пакет 6.8): готує картинки (`data:`-URI) і тексти й віддає `svgFor(ratio)`
 * для `ShareContent`. Картинки вантажаться, щойно відома сітка кімнати, — до кліку «Поділитися».
 * `live` порожній — картка «до свята» (сцена першої півночі); інакше — трансляції, що йдуть зараз (2–4).
 */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo } from 'react';
import type { ShareRatio } from '@/lib/offers/shareImage';
import type { Dataset } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import { NEVER_REPRESENT } from '@/lib/prelaunch/zoneRepresentative';
import { sceneFile } from '@/lib/prelaunch/kits';
import { roomPostcardSvg, type PostcardCell } from '@/lib/room/roomPostcard';
import { SHARE_FONT_SRC, shareFontStyle } from '@/lib/share/shareFont';
import { useInlineImages } from '@/lib/share/useInlineImages';

export interface PostcardPlace {
  city: string;
  iso: string;
  zoneId: string;
}

const LOGO = '/brand/logo.png';
const flagSrc = (iso: string) => `/flags/round/${iso.toLowerCase()}.svg`;
const sceneSrc = (iso: string, zoneId: string) => sceneFile(iso, zoneId, true)?.src;

/** Перша північ сезону: пояс і країна, що її представляє (головне святкування; без Росії й Білорусі). */
function firstMidnight(data: Dataset): { iso: string; zoneId: string; midnightMs: number } | null {
  const zone = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[0];
  if (!zone) return null;
  const events = data.events
    .filter((e) => e.zoneId === zone.id && !NEVER_REPRESENT.has(e.countryIso))
    .sort((a, b) => Number(b.isMainCelebration) - Number(a.isMainCelebration) || b.popularity - a.popularity);
  const ev = events[0];
  return ev ? { iso: ev.countryIso, zoneId: zone.id, midnightMs: zone.midnightMs } : null;
}

export function useRoomPostcard(data: Dataset, live: readonly PostcardPlace[], host: string) {
  const t = useTranslations('room.postcard');
  const locale = useLocale();
  const first = useMemo(() => firstMidnight(data), [data]);
  const srcs = useMemo(
    () => [
      LOGO,
      SHARE_FONT_SRC.cyrillic,
      SHARE_FONT_SRC.latin,
      ...(first ? [sceneSrc(first.iso, first.zoneId)] : []),
      ...live.flatMap((p) => [flagSrc(p.iso), sceneSrc(p.iso, p.zoneId)]),
    ],
    [first, live],
  );
  const imgs = useInlineImages(srcs);

  return useCallback(
    (ratio: ShareRatio) => {
      const at = (src: string | undefined) => (src ? imgs.get(src) : undefined);
      const cells: PostcardCell[] = live.map((p) => ({
        city: p.city,
        flag: at(flagSrc(p.iso)),
        scene: at(sceneSrc(p.iso, p.zoneId)),
      }));
      const isLive = cells.length > 0;
      const firstCell: PostcardCell | null = first ? { city: '', scene: at(sceneSrc(first.iso, first.zoneId)) } : null;
      return roomPostcardSvg(
        ratio,
        cells,
        firstCell,
        isLive
          ? {
              chip: t('chipLive'),
              title: [t('liveTitle1'), t('liveTitle2', { count: cells.length })],
              sub: t('liveSub'),
              footLead: t('footLead'),
              host,
              liveTag: t('liveTag'),
            }
          : {
              chip: t('chipBefore'),
              title: [t('beforeTitle1'), t('beforeTitle2')],
              sub: t('beforeSub'),
              footLead: t('footLead'),
              host,
              date: t('date'),
              ...(first ? { firstLine: t('firstLine', { time: formatClock(first.midnightMs, { locale }) }) } : {}),
            },
        at(LOGO) ?? null,
        shareFontStyle(at(SHARE_FONT_SRC.cyrillic)?.uri, at(SHARE_FONT_SRC.latin)?.uri),
      );
    },
    [imgs, live, first, t, host, locale],
  );
}
