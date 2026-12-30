// Лічильник воронки реклами на клієнті (2026-12-22): мітка лише в пам'яті вкладки, через Google/Creem — у `returnPath`.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanUtm,
  funnelEntryVisible,
  funnelPaid,
  funnelPlay,
  funnelReadUrl,
  funnelShare,
  funnelStep,
  markFromSearch,
  resetFunnelForTest,
  withFunnelMark,
} from '@/lib/analytics/funnel';

let sent: string[] = [];
const steps = () => sent.map((b) => Object.fromEntries(new URLSearchParams(b)));

beforeEach(() => {
  sent = [];
  resetFunnelForTest({ send: (b) => void sent.push(b), enabled: true });
});

describe('funnel mark', () => {
  it('reads utm and the fm return mark, rejects junk', () => {
    expect(markFromSearch('?utm_source=fb&utm_campaign=nye27-gift&utm_content=gift-short')).toEqual({ mark: { campaign: 'nye27-gift', content: 'gift-short' }, fromAd: true });
    expect(markFromSearch('?utm_campaign=nye27-gift')).toEqual({ mark: { campaign: 'nye27-gift', content: '-' }, fromAd: true });
    expect(markFromSearch('?order=o1&fm=nye27-gift.gift-short')).toEqual({ mark: { campaign: 'nye27-gift', content: 'gift-short' }, fromAd: false });
    expect(markFromSearch('?fm=a.b.c')).toBeNull();
    expect(markFromSearch('?utm_campaign=%3Cscript%3E')).toBeNull();
    expect(markFromSearch('')).toBeNull();
    expect(cleanUtm(' ok_1 ')).toBe('ok_1');
    expect(cleanUtm('a'.repeat(49))).toBeNull();
  });

  it('adds fm to a return path, keeping query and hash', () => {
    expect(withFunnelMark('/pass/')).toBe('/pass/');
    funnelReadUrl('?utm_campaign=test-funnel&utm_content=check');
    expect(withFunnelMark('/pass/')).toBe('/pass/?fm=test-funnel.check');
    expect(withFunnelMark('/uk/pass/?gift=g1#buy')).toBe('/uk/pass/?gift=g1&fm=test-funnel.check#buy');
  });
});

describe('funnel steps', () => {
  it('counts entry only after the visible wait, then each step once', () => {
    funnelReadUrl('?utm_campaign=test-funnel&utm_content=check');
    expect(sent).toEqual([]);
    funnelEntryVisible();
    funnelEntryVisible();
    funnelStep('perks');
    funnelStep('perks');
    funnelStep('cta');
    funnelStep('signin');
    funnelStep('checkout');
    funnelPaid('o1');
    funnelPaid('o1');
    expect(steps()).toEqual(['entry', 'perks', 'cta', 'signin', 'checkout', 'paid'].map((s) => ({ c: 'test-funnel', a: 'check', s })));
  });

  it('a click before the wait sends entry first', () => {
    funnelReadUrl('?utm_campaign=c1&utm_content=a1');
    funnelStep('cta');
    expect(steps().map((x) => x.s)).toEqual(['entry', 'cta']);
  });

  it('a return with fm does not count a new entry; lost mark counts as "-"', () => {
    funnelReadUrl('?order=o1&fm=c1.a1');
    funnelEntryVisible();
    funnelPaid('o1');
    expect(steps()).toEqual([{ c: 'c1', a: 'a1', s: 'paid' }]);
    resetFunnelForTest({ send: (b) => void sent.push(b), enabled: true });
    sent = [];
    funnelStep('cta');
    expect(steps()).toEqual([{ c: '-', a: '-', s: 'cta' }]);
  });

  it('sends nothing outside the prelaunch build', () => {
    resetFunnelForTest({ send: (b) => void sent.push(b), enabled: false });
    funnelReadUrl('?utm_campaign=c1');
    funnelStep('cta');
    expect(sent).toEqual([]);
    expect(withFunnelMark('/pass/')).toBe('/pass/');
  });
});

describe('ігри', () => {
  it('play - раз на вкладку, play-<гра> - кожен початок', () => {
    funnelPlay('scene');
    funnelPlay('scene');
    funnelPlay('order');
    expect(steps().map((x) => x.s)).toEqual(['play', 'play-scene', 'play-scene', 'play-order']);
  });
});

describe('«Поділитись» (статистика власника, 2026-12-30)', () => {
  it('кожен раз, без мітки реклами: маршрут, паспорт, інше', () => {
    funnelReadUrl('?utm_campaign=c1&utm_content=a1');
    for (const x of ['route', 'route', 'time2fest-passport', 'time2fest-my-new-years', 'my_midnight_card', 'game']) funnelShare(x);
    expect(sent).toEqual(['share-route', 'share-route', 'share-pass', 'share-pass', 'share-other', 'share-other'].map((x) => `c=-&a=-&s=${x}`));
  });
});
