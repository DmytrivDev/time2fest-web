'use client';

/** Вміст вікна «Поділитися кімнатою»: картка кімнати (`useRoomPostcard`) і дії O-SHARE. Кімната й «Як працює кімната». */
import { useRoomPostcard, type PostcardPlace } from '@/components/room/hooks/useRoomPostcard';
import { ShareContent } from '@/components/stamp/Share';
import type { Dataset } from '@/lib/data/types';

export interface RoomShareContentProps {
  data: Dataset;
  /** Вікна кімнати; порожньо - запрошення до свята. */
  places: readonly PostcardPlace[];
  url: string;
  previewAlt: string;
  shareText: string;
}

export function RoomShareContent({ data, places, url, previewAlt, shareText }: RoomShareContentProps) {
  const { ready, svgFor } = useRoomPostcard(data, places);
  return (
    <ShareContent
      url={url}
      svgFor={svgFor}
      ready={ready}
      previewAlt={previewAlt}
      shareText={shareText}
      fileStem="time2fest-room"
    />
  );
}
