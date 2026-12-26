/** Посилання «Поділитися кімнатою» (`?w=`): відкриває ті самі вікна. Виокремлено з `RoomLive.tsx` (WP-F). */
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useAnnounce } from '@/components/primitives/a11y/LiveAnnouncer';
import { useStreamChainsSettled } from '@/lib/api/hooks/live';
import type { Dataset } from '@/lib/data/types';
import { useGuestStore } from '@/stores/guest';
import { useRoomStore } from '@/stores/room';
import { parseRoomShare } from '@/components/room/roomShare';

/** Скільки чекаємо список трансляцій сервера, перш ніж відкрити те, що знаємо зі збірки. */
const CHAINS_WAIT_MS = 5_000;

export function useSharedRoomLink({ known, data, limit }: { known: boolean; data: Dataset; limit: number }) {
  const t = useTranslations('room.page');
  const announce = useAnnounce();
  const searchParams = useSearchParams();
  const sharedRef = useRef(false);
  const settled = useStreamChainsSettled();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), CHAINS_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  /** Відкрито посилання з більшою кількістю вікон, ніж уміщує телефон: тиха смуга «видно два, решта — в посиланні». */
  const [sharedMore, setSharedMore] = useState<number | null>(null);
  useEffect(() => {
    if (sharedRef.current || !known) return;
    const raw = searchParams?.get('w');
    if (!raw) return;
    const list = parseRoomShare(raw, data);
    // Трансляції, додані після збірки, приходять із сервером: без них вікно з посилання мовчки зникало (2026-12-26).
    if (!settled && !waited && list.length < raw.split(',').filter(Boolean).length) return;
    sharedRef.current = true;
    if (!list.length) return;
    useGuestStore.getState().setRoomWindows(list);
    useGuestStore.getState().setSoundSlot(0);
    useRoomStore.getState().setHostSlot(null);
    if (list.length > limit) {
      announce(t('sharedPhone', { count: list.length }));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- одноразово: посилання `?w=` розбирається, коли час відомий
      setSharedMore(list.length);
    }
  }, [known, settled, waited, searchParams, data, limit, announce, t]);
  return { sharedMore, setSharedMore };
}
