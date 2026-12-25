'use client';

/**
 * Головне вікно кімнати без відео: обрана трансляція ще не почалась — заглушка «Трансляція очікується» (2026-11-11);
 * до півночі місця понад 30 хв чи грати нічого — сцена відліку (святковий стан, 2026-12-25).
 */
import { WaitingScene } from '@/components/player/CountdownScene';
import { eventKitScene, kitSceneProps } from '@/components/player/KitArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { farAhead } from '@/lib/player/sceneAhead';
import { useNow } from '@/lib/time/TimeProvider';
import { RoomScene } from './RoomScene';
import { useLiveData } from '@/lib/api/hooks/live';
import { useOptionalPlayer } from '@/lib/player/PlayerProvider';
import { streamTitleOf } from '@/lib/live/streamTitle';

export function MainWaiting() {
  const player = useOptionalPlayer();
  const liveData = useLiveData();
  const now = useNow({ granularity: 'minute' });
  const sel = player?.selection;
  if (FULL_SITE_BUILD && player?.eventId && sel?.kind === 'countdown-scene') return <RoomScene eventId={player.eventId} />;
  if (!sel || sel.kind !== 'waiting' || !player.eventId) return null;
  const data = liveData;
  const country = data.countriesByIso.get(data.eventsById.get(player.eventId)?.countryIso ?? '');
  const src = data.chainsByEventId.get(player.eventId)?.sources.find((s) => s.id === sel.source.id);
  if (!country || !src?.startsAt) return null;
  if (farAhead(Date.parse(src.startsAt), now)) return <RoomScene eventId={player.eventId} kind="expected-scene" />;
  return <WaitingScene compact country={country} waitingFor={{ title: streamTitleOf(src), startsAt: Date.parse(src.startsAt) }} className="aspect-video" artNode={kitSceneProps(eventKitScene(player.eventId, data), '(max-width: 768px) 100vw, 60vw').artNode} />;
}
