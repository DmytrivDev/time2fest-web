/** `?w=`: трансляція, якої ще немає у збірці, чекає на список сервера, а не зникає з кімнати. */
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dataset, StreamChain } from '@/lib/data/types';

let settled = false;
vi.mock('@/lib/api/hooks/live', () => ({ useStreamChainsSettled: () => settled }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('w=src_new,src_old') }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k }));
vi.mock('@/components/primitives/a11y/LiveAnnouncer', () => ({ useAnnounce: () => () => undefined }));

import { useSharedRoomLink } from '@/components/room/hooks/useSharedRoomLink';
import { useGuestStore } from '@/stores/guest';

const dataOf = (...ids: string[]) =>
  ({ chainsByEventId: new Map([['evt_a', { eventId: 'evt_a', sources: ids.map((id) => ({ id })) } as unknown as StreamChain]]), eventsById: new Map() }) as unknown as Dataset;
const opened = () => useGuestStore.getState().room.windows.map((w) => w.sourceId);
const open = (data: Dataset) => renderHook(({ d }) => useSharedRoomLink({ known: true, data: d, limit: 4 }), { initialProps: { d: data } });

describe('useSharedRoomLink', () => {
  beforeEach(() => {
    settled = false;
    useGuestStore.getState().setRoomWindows([]);
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  it('чекає на список сервера й відкриває обидва вікна', () => {
    const { rerender } = open(dataOf('src_old'));
    expect(opened()).toEqual([]);
    settled = true;
    rerender({ d: dataOf('src_old', 'src_new') });
    expect(opened()).toEqual(['src_new', 'src_old']);
  });

  it('усі трансляції відомі зі збірки - відкриває одразу', () => {
    open(dataOf('src_old', 'src_new'));
    expect(opened()).toHaveLength(2);
  });

  it('сервер мовчить - за 5 секунд відкриває те, що знає', () => {
    open(dataOf('src_old'));
    act(() => void vi.advanceTimersByTime(5_000));
    expect(opened()).toEqual(['src_old']);
  });
});
