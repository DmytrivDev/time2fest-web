/**
 * Кімната `ChatPanel`: яка зараз активна («Світ» / «Країна»), її id і підпис, доступність чату, стрічка кімнати з
 * урахуванням «тихого режиму» (пас).
 */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isEnabled } from '@time2fest/contracts';
import { roomResource, useChatConnection, useRoomMessages } from '@/lib/api/hooks/chat';
import { useResource } from '@/lib/api/resource';
import { useSiteState } from '@/lib/api/hooks/site';
import { isCounterRow, isQuietHidden, quietHiddenCount } from '@/lib/chat/quiet';
import type { RoomId } from '@/lib/data/types';
import type { TimeSourceLike } from '@/lib/time/types';
import { useChatPref } from '@/stores/chatPrefs';
import { useChatUi } from '@/stores/chat';
import type { GuestStore } from '@/stores/guest';

export type RoomKey = 'world' | 'country';

export function useChatPanelRoom(o: {
  country?: { iso: string; name: string };
  startInWorld?: boolean;
  guest: GuestStore;
  source: TimeSourceLike;
}) {
  const { country, startInWorld, guest, source } = o;
  const t = useTranslations('chat');
  const { setLastRoom } = guest;
  const [roomKey, setRoomKey] = useState<RoomKey>(country && !startInWorld ? 'country' : 'world');
  const activeKey: RoomKey = roomKey === 'country' && !country ? 'world' : roomKey;
  const roomId: RoomId = activeKey === 'country' && country ? `country:${country.iso}` : 'world';
  const roomLabel = activeKey === 'country' && country ? t('roomCountryPicker', { country: country.name }) : t('roomWorld');

  useEffect(() => setLastRoom(roomId), [roomId, setLastRoom]);
  // Перемикач чату чи кімнати вимкнено (SPEC-08) — той самий стан «Чат тимчасово недоступний».
  const { state: site } = useSiteState();
  const switchedOn = !site || isEnabled(site.switches, { kind: 'room', room: roomId });
  const available = useChatConnection(roomId) !== 'unavailable' && switchedOn;
  // Чат повернувся: лічильник «нових» у згорнутому/схованому чаті рахуємо відтоді (рішення 2026-10-28).
  const wasAvailable = useRef(available);
  useEffect(() => {
    if (available && !wasAvailable.current && useChatUi.getState().hiddenAt !== null) {
      useChatUi.getState().markHidden(source.now());
    }
    wasAvailable.current = available;
  }, [available, source]);
  // Стрічка кімнати — сервіс чату (перемикач «Порожня кімната «Країна»» враховує адаптер `sim`).
  const roomMessages = useRoomMessages(roomId);
  // Перший запит історії триває й кешу пристрою немає — скелет стрічки (AC-48); відповідь чи збій його замінюють.
  const roomState = useResource(roomResource(roomId));
  const loading = roomState.status === 'loading' && roomState.data === undefined;
  // Тихий режим (пас): без банальних привітань, але з рядком лічильника; без нього — усі повідомлення, без лічильника (AC-31a).
  const quiet = useChatPref('quiet');
  const myNick = guest.nick;
  const messages = useMemo(
    () => (quiet ? roomMessages.filter((m) => !isQuietHidden(m, myNick)) : roomMessages.filter((m) => !isCounterRow(m))),
    [quiet, roomMessages, myNick],
  );
  const quietHidden = useMemo(() => (quiet ? quietHiddenCount(roomMessages, myNick) : 0), [quiet, roomMessages, myNick]);

  return { setRoomKey, activeKey, roomId, roomLabel, available, loading, messages, quietHidden };
}
