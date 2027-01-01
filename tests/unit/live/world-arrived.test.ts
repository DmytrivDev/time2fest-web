import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { WORLD_ARRIVED_AFTER, worldArrived, worldArrivedAt, worldArrivedScript } from '@/lib/live/worldArrived';
import { sidebarMode } from '@/components/tv/TvSidebar';

describe('весь світ у новому році (власник 2027-01-01)', () => {
  const data = getData();
  const last = Date.parse('2027-01-01T12:00:00Z');
  it('настає за 5 хв після останньої півночі (острів Бейкер) і лишається', () => {
    expect(worldArrivedAt(data)).toBe(last + WORLD_ARRIVED_AFTER);
    expect(worldArrived(last, data)).toBe(false);
    expect(worldArrived(last + WORLD_ARRIVED_AFTER, data)).toBe(true);
    expect(worldArrived(last + 30 * 86_400_000, data)).toBe(true);
  });
  it('час невідомий (статичний HTML) - ні', () => expect(worldArrived(0, data)).toBe(false));
  it('скрипт HTML ховає ряди тієї самої миті', () => expect(worldArrivedScript(data)).toContain(`>=${last + WORLD_ARRIVED_AFTER}`));
  it('колонка вечірки: «Свято завершено»', () => expect(sidebarMode({ ready: true, current: {} as never, momentFired: true, view: 'stream', over: true })).toBe('over'));
});
