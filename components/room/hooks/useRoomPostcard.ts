'use client';

/**
 * Картка «Поділитися кімнатою» (рішення власника 2026-12-27): готує картинки (`data:`-URI) і тексти й віддає `svgFor(ratio)`
 * для `ShareContent`. Картинки вантажаться, коли вікно відкрите. `places` - вікна кімнати (1-4), сцена кожного - та сама, що
 * у вікні (сторінка міста події: пояс чи регіон). Порожньо - картка «до свята»: сцена першої півночі.
 */
import { useLocale, useTranslations } from 'next-intl';
import type { ShareRatio } from '@/lib/offers/shareImage';
import type { Dataset } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { roomPostcardSvg } from '@/lib/room/roomPostcard';
import { kitSceneOfEvent, kitUnitOfEvent } from '@/lib/scene/kitScene';
import { sceneUrl } from '@/lib/scene/sceneImage';
import { useCardAssets } from '@/lib/share/useCardAssets';

export interface PostcardPlace {
  city: string;
  eventId: string;
}

/** Перша північ сезону й подія, що її представляє (головне святкування; без Росії й Білорусі). */
function firstMidnight(data: Dataset): { eventId: string; midnightMs: number } | null {
  const zone = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[0];
  const ev = zone && zoneRepresentative(data, zone.id);
  return ev ? { eventId: ev.id, midnightMs: zone.midnightMs } : null;
}

export function useRoomPostcard(data: Dataset, places: readonly PostcardPlace[]): { ready: boolean; svgFor: (ratio: ShareRatio) => string } {
  const t = useTranslations('room.postcard');
  const locale = useLocale();
  const first = places.length ? null : firstMidnight(data);
  const sceneOf = (eventId: string) => {
    const scene = kitSceneOfEvent(data, eventId);
    return scene ? { src: sceneUrl(scene.src), unit: kitUnitOfEvent(data, eventId) } : undefined;
  };
  const flagOf = (eventId: string) => {
    const iso = data.eventsById.get(eventId)?.countryIso;
    return iso ? `/flags/round/${(data.countriesByIso.get(iso)?.flagCode ?? iso).toLowerCase()}.svg` : undefined;
  };
  const firstScene = first ? sceneOf(first.eventId) : undefined;
  const { ready, at, assets } = useCardAssets([firstScene?.src, ...places.flatMap((p) => [flagOf(p.eventId), sceneOf(p.eventId)?.src])]);

  const svgFor = (ratio: ShareRatio) =>
    roomPostcardSvg(
      ratio,
      places.map((p) => {
        const scene = sceneOf(p.eventId);
        return { city: p.city, flag: at(flagOf(p.eventId)), image: at(scene?.src), unit: scene?.unit };
      }),
      firstScene ? { image: at(firstScene.src), unit: firstScene.unit } : null,
      places.length
        ? { title: t('title', SEASON_VALUES), line: t('windows', { count: Math.min(places.length, 4) }) }
        : {
            title: t('beforeTitle1'),
            line: t('beforeTitle2'),
            sub: t('beforeSub'),
            ...(first ? { caption: t('first', { time: formatClock(first.midnightMs, { locale }) }) } : {}),
          },
      assets(ratio),
    );
  return { ready, svgFor };
}
