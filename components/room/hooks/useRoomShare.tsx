/**
 * «Поділитися кімнатою» (як «Поділитися штампом») і «⋯» (ще дії, скарга). Виокремлено з `RoomLive.tsx` (WP-F).
 * Картка — листівка A (пакет 6.8): відкриті вікна кімнати — сцена, прапор, місто, «наживо».
 */
import { useTranslations } from 'next-intl';
import { useCallback, useMemo } from 'react';
import {
  MORE_ACTIONS_ID,
  MoreActionsDesk,
  MoreActionsList,
  REPORT_ID,
  ReportProblem,
  type ShareTarget,
} from '@/components/live/MoreActions';
import { useChatColumn, useOverlay } from '@/components/shell/OverlayManager';
import { ShareContent } from '@/components/stamp/Share';
import { SITE_HOST } from '@/lib/config/site';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { cityOf } from '@/lib/live/cityOf';
import { roomShareUrl } from '@/components/room/roomShare';
import { useRoomPostcard, type PostcardPlace } from './useRoomPostcard';

const SHARE_ID = 'O-ROOM-SHARE';

export function useRoomShare({
  windows,
  data,
  titleOf,
}: {
  windows: readonly GuestRoomWindow[];
  data: Dataset;
  titleOf: (w: Pick<GuestRoomWindow, 'eventId' | 'sourceId'>) => string;
}) {
  const tShare = useTranslations('room.share');
  const tPlayer = useTranslations('player');
  const overlay = useOverlay();
  const chatColumn = useChatColumn();

  // ── Поділитися кімнатою (як «Поділитися штампом») ──
  const places = useMemo<PostcardPlace[]>(
    () =>
      windows.flatMap((w) => {
        const ev = data.eventsById.get(w.eventId);
        return ev ? [{ city: cityOf(titleOf(w)), iso: ev.countryIso, zoneId: ev.zoneId }] : [];
      }),
    [windows, data, titleOf],
  );
  const postcard = useRoomPostcard(data, places, SITE_HOST);
  const openShare = useCallback(() => {
    const cells = places;
    const url = roomShareUrl(windows);
    overlay.open({
      id: SHARE_ID,
      kind: 'form',
      title: tShare('title'),
      description: tShare('sub'),
      content: (
        <ShareContent
          data={{ place: cells.map((c) => c.city).join(' · '), time: '', url }}
          svgFor={postcard}
          previewAlt={tShare('previewAlt', { places: cells.map((c) => c.city).join(', ') })}
          shareText={tShare('text', { count: cells.length })}
          fileStem="time2fest-room"
        />
      ),
    });
  }, [windows, places, postcard, overlay, tShare]);

  // ── ⋯ ──
  const shareTarget: ShareTarget = {
    url: roomShareUrl(windows),
    shortUrl: `${SITE_HOST}/room/`,
    text: tShare('text', { count: windows.length }),
  };
  const openReport = () =>
    overlay.open({
      id: REPORT_ID,
      kind: 'accent',
      chrome: 'board',
      title: tPlayer('more.reportTitle'),
      onBack: openMore,
      content: (
        <div className="px-4 pb-4 pt-2">
          <ReportProblem center onClose={() => overlay.close(REPORT_ID)} />
        </div>
      ),
    });
  function openMore() {
    overlay.open({
      id: MORE_ACTIONS_ID,
      kind: 'accent',
      chrome: 'board',
      title: tPlayer('moreActions'),
      content: chatColumn ? (
        <MoreActionsDesk target={shareTarget} />
      ) : (
        <MoreActionsList target={shareTarget} onReport={openReport} />
      ),
    });
  }
  const toggleMore = () =>
    overlay.current?.id === MORE_ACTIONS_ID ? overlay.close(MORE_ACTIONS_ID) : openMore();

  return { openShare, toggleMore };
}
