import { describe, expect, it } from 'vitest';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { placeSourceId } from '@/lib/live/headline';

const NOW = Date.parse('2027-01-01T08:00:00Z');
const src = (id: string, over: Partial<StreamSource>): StreamSource =>
  ({ id, platform: 'youtube', videoId: id, url: `https://www.youtube.com/watch?v=${id}`, kind: 'main', order: 0, status: 'live', isLive: true, embeddable: true, title: { uk: id }, ...over }) as StreamSource;
const chain = (...sources: StreamSource[]): StreamChain => ({ eventId: 'evt_new-york_2027', sources }) as StreamChain;
const tv = src('tv', { kind: 'tv', order: 500 });
const late = src('main', { status: 'possible', isLive: false });

describe('placeSourceId: що грає вікно-місце кімнати', () => {
  it('головна йде - вона, хоч би з чим додали', () => {
    expect(placeSourceId(chain(src('main', {}), tv), NOW, 'tv')).toBe('main');
  });
  it('головна так і не почалась - та, з якою додали', () => {
    expect(placeSourceId(chain(late, tv), NOW, 'tv')).toBe('tv');
  });
  it('додали головну, вона не почалась - перша, що справді йде', () => {
    expect(placeSourceId(chain(late, tv), NOW, 'main')).toBe('tv');
  });
  it('крім неї нічого немає - вона сама', () => {
    expect(placeSourceId(chain(late), NOW, 'main')).toBe('main');
  });
  it('місце, додане сценою: щойно є будь-яка трансляція - вона, інакше сцена (власник 2026-12-31)', () => {
    expect(placeSourceId(chain(late), NOW, 'scene:evt_new-york_2027')).toBe('scene:evt_new-york_2027');
    expect(placeSourceId(chain(late, tv), NOW, 'scene:evt_new-york_2027')).toBe('tv');
    expect(placeSourceId(chain(src('main', {}), tv), NOW, 'scene:evt_new-york_2027')).toBe('main');
  });
  it('трансляцію, з якою додали, прибрали - перша, що йде', () => {
    expect(placeSourceId(chain(late, tv), NOW, 'gone')).toBe('tv');
  });
});
