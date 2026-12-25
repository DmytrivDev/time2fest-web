/**
 * SPEC-22b (паритет з time2fest.com): повний сайт показує сцени наборів країн там, де передстартовий, — сцена відліку
 * плеєра (сторінка країни, головна), заглушки «Трансляція очікується» (плеєр, кімната), «Наступний штамп» паспорта,
 * «Мій графік», режим вечірки; рейтинг до першої півночі — «Оцінювання ще не почалось». Демо — як було.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WaitingScene } from '@/components/player/CountdownScene';
import { eventKitScene, kitArt, kitSceneProps, zoneKitScene } from '@/components/player/KitArt';
import { PassportPage } from '@/components/passport/PassportPage';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { RatingPage } from '@/components/rating/RatingPage';
import { kitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { PlayerFallback, tvCardAction } from '@/components/tv/TvScreen';
import { getData } from '@/lib/data/load';
import { sceneFile } from '@/lib/prelaunch/kits';
import { computeBroadcast } from '@/lib/player/BroadcastController';
import { kitSceneOfCity, kitSceneOfZone, zoneFaceEvent } from '@/lib/scene/kitScene';
import { TimeProvider } from '@/lib/time/TimeProvider';
import messages from '@/messages/uk.json';
import { renderApp } from '../us1/render';

const data = getData();
const FIRST = Math.min(...data.zones.map((z) => z.midnightMs));
const PRE = FIRST - 3 * 24 * 3_600_000;
const london = data.events.find((e) => e.id === 'evt_london_2027')!;

describe('сцена набору за даними сайту', () => {
  it('місто основної сторінки — сцена країни (растр у /scenes/ від кореня домену)', () => {
    const scene = kitSceneOfCity(data, london.cityId);
    expect(scene).toEqual(sceneFile('GB', london.zoneId, true));
    expect(scene?.src).toMatch(/^\/scenes\/.+\.webp\?v=[0-9a-f]{12}$/);
    expect(scene?.wide?.raster).toBeDefined();
  });

  it('«країна + пояс» — перша сторінка поясу; подія — сторінка її міста', () => {
    expect(kitSceneOfZone(data, 'GB', london.zoneId)).toEqual(sceneFile('GB', london.zoneId, true));
    expect(eventKitScene(london.id)).toEqual(kitSceneOfCity(data, london.cityId));
    expect(zoneKitScene('GB', london.zoneId)).toEqual(kitSceneOfZone(data, 'GB', london.zoneId));
  });

  it('обличчя поясу — не Росія й не Білорусь, коли в поясі є інші країни', () => {
    for (const z of data.zones) {
      const face = zoneFaceEvent(data, z.id);
      const others = data.events.some((e) => e.zoneId === z.id && e.countryIso !== 'RU' && e.countryIso !== 'BY');
      if (face && others) expect(['RU', 'BY']).not.toContain(face.countryIso);
    }
  });
});

describe('сцена відліку плеєра (повний сайт)', () => {
  function renderPlayer(mode: 'broadcast' | 'remote', now: number) {
    const b = computeBroadcast(now);
    return renderApp(
      <main>
        <PlayerBlock mode={mode} ready phase={b.phase} current={b.current} next={b.next} airView={b.air?.view} timeZone="Europe/Kyiv" videoArea="countdown-scene" />
      </main>,
      now,
    );
  }

  it('до першої півночі: растрова сцена набору, відлік і «Ближче до святкування тут з’явиться трансляція»', async () => {
    const { container } = renderPlayer('remote', PRE);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    await waitFor(() => expect(area.querySelector('[data-kit-scene="raster"] img')).not.toBeNull());
    expect(area.querySelector('[data-kit-scene] img')?.getAttribute('src')).toMatch(/^\/scenes\//);
    // Кірітіматі - трансляція уточнюється (раунд 5, 2026-12-22): без обіцянки, лише «якщо буде».
    expect(area).toHaveTextContent('Якщо трансляція буде, вона з’явиться тут.');
    expect(area).not.toHaveTextContent('Ближче до святкування тут з’явиться трансляція.');
    // Сторінка країни: традиції — карткою нижче, не на сцені.
    expect(area.querySelector('h3')).toBeNull();
  });

  it('після першої півночі — без примітки про трансляцію', async () => {
    const now = london.midnightMs - 20 * 60_000;
    const { container } = renderPlayer('broadcast', now);
    const area = container.querySelector('[data-video-area="countdown-scene"]')!;
    await waitFor(() => expect(area.querySelector('[data-kit-scene]')).not.toBeNull());
    expect(area).not.toHaveTextContent('Ближче до святкування');
  });
});

describe('заглушка «Трансляція очікується» (плеєр, кімната)', () => {
  const country = { name: { uk: 'Велика Британія' }, flagCode: 'GB', illustrationId: 'gb-postcard' };

  it('зі сценою набору — без листівки', async () => {
    const { container } = renderApp(
      <WaitingScene compact country={country} waitingFor={{ title: 'Лондон', startsAt: null }} artNode={kitSceneProps(eventKitScene(london.id)).artNode} />,
    );
    await waitFor(() => expect(container.querySelector('[data-kit-scene="raster"]')).not.toBeNull());
    expect(container.querySelector('[data-illustration]')).toBeNull();
  });
});

describe('«Мій графік» і «Наступний штамп»', () => {
  it('картка країни поясу — сцена набору', async () => {
    const { container } = renderApp(<>{kitScheduleArt({ iso: 'GB', eventId: london.id } as never)}</>);
    await waitFor(() => expect(container.querySelector('[data-kit-scene="raster"] img')).not.toBeNull());
  });

  it('сцени немає — синій прямокутник (як time2fest.com)', async () => {
    const { container } = renderApp(<>{kitArt(undefined)}</>);
    await waitFor(() => expect(container.querySelector('[data-kit-scene="blank"]')).not.toBeNull());
  });
});

describe('рейтинг повного сайту до першої півночі', () => {
  it('сторінка передає preStart (FULL_SITE_BUILD)', async () => {
    const page = (await import('@/app/(live)/rating/page')).default;
    expect((page() as { props: { children: { props: { preStart?: boolean } } } }).props.children.props.preStart).toBe(true);
  });

  it('preStart до першої півночі — «Оцінювання ще не почалось», не «триває»', () => {
    const { container } = render(
      <NextIntlClientProvider locale="uk" messages={messages as never}>
        <TimeProvider override={{ at: PRE, frozen: true }}>
          <RatingPage preStart />
        </TimeProvider>
      </NextIntlClientProvider>,
    );
    expect(container.querySelector('[data-rating-countdown="before"]')).not.toBeNull();
    expect(screen.queryByText(/Оцінювання триває/)).toBeNull();
  });
});

describe('демо — як було', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('без сцен наборів: пропсів сцени немає, листівка лишається', async () => {
    vi.stubEnv('NEXT_PUBLIC_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_DEMO', '1');
    vi.resetModules();
    const kit = await import('@/components/player/KitArt');
    const { FULL_SITE_BUILD } = await import('@/lib/i18n/basePath');
    expect(FULL_SITE_BUILD).toBe(false);
    expect(kit.eventKitScene(london.id)).toBeUndefined();
    expect(kit.kitSceneProps(sceneFile('GB', london.zoneId, true))).toEqual({});
    expect(kit.kitArt(undefined)).toBeUndefined();
    const page = (await import('@/app/(live)/rating/page')).default;
    expect((page() as { props: { children: { props: { preStart?: boolean } } } }).props.children.props.preStart).toBe(false);
  });
});

describe('режим вечірки й паспорт (повний сайт)', () => {
  it('ТВ: вебкамера наживо — дивитися лише за добу до півночі місця; раніше на екрані сцена', () => {
    const card = { id: london.id, stream: 'live', status: 'soon' } as const;
    expect(tvCardAction(card, null, london.midnightMs - 25 * 3_600_000)).toBe('none');
    expect(tvCardAction(card, null, london.midnightMs - 23 * 3_600_000)).toBe('watch');
    expect(tvCardAction(card, london.id, london.midnightMs - 23 * 3_600_000)).toBe('none');
  });

  it('ТВ без трансляції: TvScene зі сценою набору замість намальованої листівки', async () => {
    const b = computeBroadcast(PRE);
    const { container } = renderApp(<PlayerFallback ready current={b.current} view="countdown-scene" />, PRE);
    expect(container.querySelector('[data-tv-scene-art]')).not.toBeNull();
    await waitFor(() => expect(container.querySelector('[data-kit-scene="raster"]')).not.toBeNull());
  });

  it('«Наступний штамп»: сцена набору й місто обличчя поясу, не порожнє коло й «UTC+14»', async () => {
    const { container } = renderApp(<PassportPage />, PRE);
    const tile = await waitFor(() => {
      const el = container.querySelector('[data-next="zone"]');
      expect(el).not.toBeNull();
      return el!;
    });
    await waitFor(() => expect(tile.querySelector('[data-kit-scene]')).not.toBeNull());
    const face = zoneFaceEvent(data, data.zones.reduce((a, z) => (z.midnightMs < a.midnightMs ? z : a)).id)!;
    expect(tile).toHaveTextContent(data.citiesById.get(face.cityId)!.name.uk);
    expect(tile).not.toHaveTextContent(/UTC\+14/);
  });
});
