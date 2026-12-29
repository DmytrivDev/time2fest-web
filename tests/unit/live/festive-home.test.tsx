// @vitest-environment jsdom
/**
 * SPEC-22b (рішення власника 2026-12-22: festive = time2fest.com + живі функції): святкова головна повного сайту — під живою
 * частиною блоки головної time2fest.com у тому самому порядку (`components/prelaunch/HomePage.tsx`), ті самі компоненти;
 * жива мапа поясів — на місці мапи time2fest.com. Адреси — без мовного префікса (`basePath` додає `next/link`).
 * Заголовок і пас над плеєром — за перемикачем `FESTIVE_HERO_ON` (типово вимкнено).
 */
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FestiveHero, FestiveSections } from '@/components/home/FestiveHome';
import { HOME_SECTIONS } from '@/components/home/HomeSections';
import { FESTIVE_HERO_ON } from '@/lib/live/festiveHome';
import { fullSiteMessages } from '@/lib/i18n/messages';
import { siteData } from '@/lib/prelaunch/siteData';
import { TimeProvider } from '@/lib/time/TimeProvider';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import { stubBrowserApis } from '../us1/render';

const messages = fullSiteMessages('uk', { uk: uk as never, en: en as never });

beforeAll(() => {
  stubBrowserApis();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  // Картка-запрошення «Моя північ» чекає шрифтів сторінки.
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: Promise.resolve(), load: () => Promise.resolve([]) },
  });
});

function renderUi(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages as never}>
      <TimeProvider override={{ at: '2026-12-31T20:37:00Z', frozen: true }}>{ui}</TimeProvider>
    </NextIntlClientProvider>,
  );
}

describe('святкова головна: блоки time2fest.com під живою частиною', () => {
  it('порядок блоків — як на time2fest.com; жива мапа — на місці мапи', () => {
    const { container } = renderUi(<FestiveSections site={siteData('uk')} map={<div data-testid="live-map" />} games={<div data-testid="games" />} />);
    const order = [...container.querySelectorAll('[data-section]')].map((n) => n.getAttribute('data-section'));
    // Власник 2026-12-24: на свято без розкладу, «Що таке Time2Fest», «Коли Новий рік прийде до тебе» й традицій країн.
    // Власник 28.12.2026: одразу під мапою пас, тоді ігри, «Пройдися святом» - нижче.
    expect(order).toEqual(['map', 'pass', 'games', 'night', 'faq']);
    expect(container.querySelector('[data-section="games"]')).toContainElement(screen.getByTestId('games'));
    expect(order).toEqual([...HOME_SECTIONS]);
    // Перелік блоків один на обидва статуси: головна до свята бере його ж, а не свою копію.
    expect(readFileSync('components/prelaunch/HomePage.tsx', 'utf8')).toMatch(/<HomeSections map=/);
    expect(container.querySelector('[data-section="map"]')).toContainElement(screen.getByTestId('live-map'));
    // Тексти time2fest.com.
    expect(screen.queryByRole('heading', { name: /Розклад головної сторінки/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Коротко про головне' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Більше від свята — за $7' })).toBeInTheDocument();
  }, 30_000);

  it('«Пройдися святом» іде разом зі святом: найближча північ, далі наступна сама (власник 2026-12-24)', () => {
    const at = (iso: string) => {
      const { container, unmount } = render(
        <NextIntlClientProvider locale="uk" messages={messages as never}>
          <TimeProvider override={{ at: iso, frozen: true }}>
            <FestiveSections site={siteData('uk')} map={null} />
          </TimeProvider>
        </NextIntlClientProvider>,
      );
      const v = Number(container.querySelector<HTMLInputElement>('[data-section="night"] input[type="range"]')!.value);
      unmount();
      return v;
    };
    // До першої півночі - Кірибаті; після неї - друга; після останньої - остання.
    expect(at('2026-12-31T09:59:30Z')).toBe(0);
    expect(at('2026-12-31T10:00:30Z')).toBe(1);
    expect(at('2026-12-31T21:59:30Z')).toBeGreaterThan(at('2026-12-31T20:37:00Z'));
    expect(at('2027-01-01T13:00:00Z')).toBe(37);
  }, 60_000);

  it('рядки «до свята» сховані: без «31 грудня трансляції будуть…» у «Коротко про головне»', () => {
    renderUi(<FestiveSections site={siteData('uk')} map={null} />);
    expect(screen.queryByRole('button', { name: 'Що потрібно, щоб дивитися?' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Звідки трансляції?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Це безплатно?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Яка країна зустрічає Новий рік першою?' })).toBeInTheDocument();
  }, 30_000);

  it('адреси — без мовного префікса (`basePath` збірки додає `next/link`)', () => {
    const { container } = renderUi(<FestiveSections site={siteData('uk')} map={null} />);
    const hrefs = [...container.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')!);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => /^\/(uk|en|es|fr)\//.test(h))).toEqual([]);
    expect(hrefs.some((h) => /^\/pass\/?$/.test(h))).toBe(true);
  }, 30_000);

  it('у `HomeLive` блоки йдуть після блоку плеєра (під живою частиною)', () => {
    const src = readFileSync('components/home/HomeLive.tsx', 'utf8');
    const ret = src.slice(src.lastIndexOf('return ('));
    expect(ret.indexOf('<PlayerBlock')).toBeGreaterThan(-1);
    expect(ret.indexOf('<PlayerBlock')).toBeLessThan(ret.indexOf('{Sections ? map : null}'));
    expect(ret.indexOf('<PlayerBlock')).toBeLessThan(ret.indexOf('createPortal(map, wideSlot)'));
  });
});

describe('перемикач заголовка й паса над плеєром', () => {
  it('типово вимкнено: нічого не малює', () => {
    expect(FESTIVE_HERO_ON).toBe(false);
    const { container } = renderUi(<FestiveHero />);
    expect(container.querySelector('[data-festive-hero]')).toBeNull();
  });

  it('увімкнено, трансляція в ефірі: «Наживо - …», заголовок, вступ і кнопки паса, без «31 грудня тут будуть»', () => {
    const { container } = renderUi(<FestiveHero on live />);
    const hero = container.querySelector('[data-festive-hero]')!;
    expect(hero).not.toBeNull();
    expect(hero.textContent).toContain('Зустрінь Новий рік 38 разів');
    expect(hero.textContent).toContain('Наживо - Новий рік іде світом');
    expect(hero.textContent).toContain('Дивись живі трансляції святкувань з великих міст світу та багатьох інших місць.');
    expect(hero.textContent).toContain('Безплатно.');
    expect(screen.getByRole('link', { name: 'Купити пас' })).toHaveAttribute('href', expect.stringMatching(/^\/pass\/?#buy$/));
    expect(screen.getByRole('link', { name: 'Що дає пас' })).toHaveAttribute('href', expect.stringMatching(/^\/pass\/?#perks$/));
    expect(hero.textContent).not.toMatch(/31 грудня тут будуть/);
    // Поверх плеєра — нічого: заголовок у потоці, не в слоті плеєра.
    expect(hero.closest('[data-player-slot]')).toBeNull();
  });
});
