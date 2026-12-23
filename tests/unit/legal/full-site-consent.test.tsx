// @vitest-environment-options {"url": "https://time2fest.com/"}
/**
 * SPEC-22b: згода на cookies повного сайту для домену (редакція документів 2026-12-21).
 * - До згоди `MarketingTags` нічого не вантажить (ні Plerdy, ні Meta Pixel), тег Google лишається «denied».
 * - Кожен скрипт — лише після своєї категорії: «Аналітика» → Plerdy, «Реклама» → Meta Pixel; зміна згоди → Consent Mode.
 * - Плашка й «Налаштування cookies» повного сайту — тексти 2026-12-21 і три категорії в усіх 4 мовах.
 */
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarketingTags } from '@/components/site/MarketingTags';
import { SITE_OPTIONAL_COOKIES } from '@/components/legal/CookieLayer';
import { ACCEPT_ALL, applyConsent, NECESSARY_ONLY } from '@/lib/offers/cookieFlow';
import { createDefaultGuest, useGuestStore } from '@/stores/guest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

type W = Window & { gtag?: (...a: unknown[]) => void; fbq?: unknown; _fbq?: unknown; __plerdyCode?: number };

const scripts = (part: string) => [...document.querySelectorAll('script')].filter((s) => s.src.includes(part));
const plerdy = () => scripts('a.plerdy.com');
const pixel = () => scripts('connect.facebook.net');

describe('повний сайт: скрипти лише після згоди', () => {
  let gtag: ReturnType<typeof vi.fn<(...a: unknown[]) => void>>;
  beforeEach(() => {
    useGuestStore.setState({ consent: createDefaultGuest().consent });
    gtag = vi.fn<(...a: unknown[]) => void>();
    (window as W).gtag = gtag;
  });
  afterEach(() => {
    document.querySelectorAll('script').forEach((s) => s.remove());
    const w = window as W;
    delete w.gtag;
    delete w.fbq;
    delete w._fbq;
    delete w.__plerdyCode;
  });

  it('хост — time2fest.com (як у збірці для домену)', () => {
    expect(window.location.hostname).toBe('time2fest.com');
  });

  it('до відповіді на плашку — нічого: ні Plerdy, ні Meta Pixel, Google — denied', () => {
    render(<MarketingTags />);
    expect(plerdy()).toHaveLength(0);
    expect(pixel()).toHaveLength(0);
    expect((window as W).fbq).toBeUndefined();
    expect(gtag).not.toHaveBeenCalledWith('consent', 'update', expect.objectContaining({ ad_storage: 'granted' }));
    expect(gtag).not.toHaveBeenCalledWith('consent', 'update', expect.objectContaining({ analytics_storage: 'granted' }));
  });

  it('«Лише необхідні» — так само нічого', () => {
    render(<MarketingTags />);
    act(() => void applyConsent(NECESSARY_ONLY));
    expect(plerdy()).toHaveLength(0);
    expect(pixel()).toHaveLength(0);
    expect(gtag).toHaveBeenLastCalledWith('consent', 'update', expect.objectContaining({ ad_storage: 'denied', analytics_storage: 'denied' }));
  });

  it('лише «Аналітика» — Plerdy і analytics_storage, без Meta Pixel і реклами', () => {
    render(<MarketingTags />);
    act(() => void applyConsent({ analytics: true, marketing: false, facebookVideo: false }));
    expect(plerdy()).toHaveLength(1);
    expect(pixel()).toHaveLength(0);
    expect(gtag).toHaveBeenLastCalledWith('consent', 'update', expect.objectContaining({ ad_storage: 'denied', analytics_storage: 'granted' }));
  });

  it('лише «Реклама» — Meta Pixel і ad_storage, без Plerdy', () => {
    render(<MarketingTags />);
    act(() => void applyConsent({ analytics: false, marketing: true, facebookVideo: false }));
    expect(pixel()).toHaveLength(1);
    expect(plerdy()).toHaveLength(0);
    expect(gtag).toHaveBeenLastCalledWith('consent', 'update', expect.objectContaining({ ad_storage: 'granted', analytics_storage: 'denied' }));
  });

  it('«Прийняти» плашки повного сайту — обидва скрипти й обидві згоди Google', () => {
    render(<MarketingTags />);
    act(() => void applyConsent(ACCEPT_ALL));
    expect(plerdy()).toHaveLength(1);
    expect(pixel()).toHaveLength(1);
    expect(gtag).toHaveBeenLastCalledWith('consent', 'update', expect.objectContaining({ ad_storage: 'granted', analytics_storage: 'granted' }));
  });
});

describe('плашка повного сайту — редакція 2026-12-21', () => {
  it('у «Налаштуваннях cookies» — аналітика, реклама й відео з Facebook (усе, що вмикає «Прийняти»)', () => {
    expect([...SITE_OPTIONAL_COOKIES].sort()).toEqual(Object.keys(ACCEPT_ALL).sort());
  });

  it.each([
    ['uk', uk],
    ['en', en],
    ['es', es],
    ['fr', fr],
  ] as const)('%s: текст називає Plerdy, Google Analytics, Google Ads, Meta Pixel і Facebook', (_l, m) => {
    for (const text of [m.cookies.text]) {
      for (const name of ['Plerdy', 'Google Analytics', 'Google Ads', 'Meta Pixel', 'Facebook']) expect(text).toContain(name);
    }
    // Старий текст «Необхідні — завжди. Відео з Facebook…» без аналітики й реклами — більше ні.
    expect(m.cookies.textShort).not.toBe('');
    expect(m.cookies.analyticsText).toContain('Plerdy');
    expect(m.cookies.marketingText).toContain('Meta Pixel');
  });
});
