import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { getData } from '@/lib/data/load';
import { scheduleNow } from '@/lib/live/homeData';
import { computeBroadcast } from '@/lib/player/BroadcastController';
import { renderApp } from './render';

const LONDON = Date.parse('2027-01-01T00:00:00Z');
const MIN = 60_000;

function renderAt(offsetMs: number, extra: { switched?: boolean; yearIn?: (iso: string) => string | undefined } = {}) {
  const now = LONDON + offsetMs;
  const b = computeBroadcast(now);
  return renderApp(
    <main>
      <PlayerBlock
        mode="broadcast"
        ready
        phase={b.phase}
        current={b.current}
        next={b.next}
        airView={b.air?.view}
        timeZone="Europe/Kyiv"
        videoArea={b.air?.view === 'stream' ? 'video' : 'countdown-scene'}
        {...extra}
      />
    </main>,
    now,
  );
}

const row3 = (c: HTMLElement) => c.querySelector('[data-caption-row3]')?.textContent;
const timer = (c: HTMLElement) => c.querySelector('[data-caption-timer]');

describe('PlayerBlock (broadcast): фази підпису', () => {
  it('до півночі: відлік, «північ о 02:00 за вашим часом», «Обрати трансляцію ›»', () => {
    const { container } = renderAt(-(22 * MIN + 15_000));
    expect(timer(container)?.textContent).toMatch(/до півночі\s*00:22:15/);
    expect(row3(container)).toBe('Велика Британія · північ о 02:00 за вашим часом');
    expect(screen.getByRole('link', { name: /Лондон · Біг-Бен/ })).toHaveAttribute('href', expect.stringMatching(/^\/country\/united-kingdom\/?\?e=evt_london_2027$/));
    expect(screen.getByRole('button', { name: /Обрати трансляцію/ })).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.getByRole('button', { name: 'Увімкнути звук' })).toBeEnabled();
  });

  it('−5 хв: «Відео може запізнюватися на кілька секунд»', () => {
    renderAt(-3 * MIN);
    expect(screen.getByText('Відео може запізнюватися на кілька секунд')).toBeInTheDocument();
  });

  it('+15 с: без таймера, «Велика Британія зустріла Новий рік» (рід країни); на місці таймера — «Новий рік 2027»', () => {
    const { container } = renderAt(20_000);
    expect(timer(container)).toBeNull();
    expect(row3(container)).toBe('Велика Британія зустріла Новий рік');
    expect(container.querySelector('[data-caption-year]')?.textContent).toMatch(/Новий рік\s*2027/);
  });

  it('0…+15 с (рішення 2026-11-14): нуля «00:00:00» немає — одразу рік, що настав', () => {
    const { container } = renderAt(1_000);
    expect(timer(container)).toBeNull();
    expect(container.textContent).not.toMatch(/00:00:00/);
    expect(container.querySelector('[data-caption-year="2027"]')).not.toBeNull();
  });

  it('+5 хв: замість року - відлік до наступної півночі й куди далі; на сцені так само (власник 2026-12-27)', () => {
    const before = renderAt(5 * MIN - 1_000);
    expect(before.container.querySelector('[data-caption-year="2027"]')).not.toBeNull();
    before.unmount();
    const { container } = renderAt(5 * MIN);
    expect(container.querySelector('[data-caption-year]')).toBeNull();
    expect(container.querySelector('[data-scene-year]')).toBeNull();
    expect(timer(container)?.textContent).toMatch(/до наступної півночі\s*00:55:00/);
    expect(row3(container)).toBe('Велика Британія зустріла Новий рік · далі: Кабо-Верде о 03:00');
  });

  it('десктоп, головна: «Новий рік у …» за країною трансляції; немає форми - «Новий рік 2027» (власник 2026-12-27)', () => {
    const withForm = renderAt(60_000, { yearIn: (iso) => (iso === 'GB' ? 'Новий рік у Великій Британії' : undefined) });
    expect(withForm.container.querySelector('[data-caption-year]')?.textContent?.trim()).toBe('Новий рік у Великій Британії');
    withForm.unmount();
    const noForm = renderAt(60_000, { yearIn: () => undefined });
    expect(noForm.container.querySelector('[data-caption-year]')?.textContent).toMatch(/Новий рік\s*2027/);
  });

  it('+14 хв: «далі через 0:59», «Далі: Прая» (обличчя поясу — список власника), «Лишитися тут ›»', () => {
    const { container } = renderAt(14 * MIN + 1_000);
    expect(timer(container)?.textContent).toMatch(/далі через\s*0:59/);
    expect(row3(container)).toBe('Далі: Прая');
    expect(screen.getByRole('link', { name: /Лишитися тут/ })).toHaveAttribute('href', expect.stringMatching(/^\/country\/united-kingdom\/?\?e=evt_london_2027$/));
    expect(screen.queryByRole('button', { name: /Обрати трансляцію/ })).toBeNull();
  });

  it('+15 хв: ефір у Праї (Кабо-Верде), сцена відліку на місці плеєра; звук — для курантів і салюту сцени (2026-11-11)', () => {
    const { container } = renderAt(15 * MIN + 5_000);
    expect(row3(container)).toBe('Кабо-Верде · північ о 03:00 за вашим часом');
    expect(container.querySelector('[data-video-area="countdown-scene"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: /Увімкнути звук/ })).toBeEnabled();
  });

  it('перемикання джерела: «Перемкнули на іншу трансляцію з цього місця»', () => {
    renderAt(-10 * MIN, { switched: true });
    expect(screen.getByRole('status')).toHaveTextContent('Перемкнули на іншу трансляцію з цього місця');
  });
});

describe('звук на сцені країни (власник 2026-12-27)', () => {
  function scene(mode: 'remote' | 'broadcast') {
    const now = LONDON - 60 * MIN;
    const b = computeBroadcast(now);
    return renderApp(
      <main>
        <PlayerBlock mode={mode} ready phase={b.phase} current={b.current} next={b.next} airView={b.air?.view} timeZone="Europe/Kyiv" videoArea="countdown-scene" />
      </main>,
      now,
    );
  }
  const sceneBtn = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-scene-sound]');
  const rowBtn = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-sound]:not([data-scene-sound])');

  it('країна: кнопка на сцені й кнопка під нею - один стан, у який бік не натисни', () => {
    const { container } = scene('remote');
    const start = sceneBtn(container)!.dataset.sound;
    const flipped = start === 'on' ? 'off' : 'on';
    expect(rowBtn(container)!.dataset.sound).toBe(start);
    fireEvent.click(sceneBtn(container)!);
    expect([sceneBtn(container)!.dataset.sound, rowBtn(container)!.dataset.sound]).toEqual([flipped, flipped]);
    fireEvent.click(rowBtn(container)!);
    expect([sceneBtn(container)!.dataset.sound, rowBtn(container)!.dataset.sound]).toEqual([start, start]);
  });

  it('головна: кнопки на сцені немає', () => {
    expect(sceneBtn(scene('broadcast').container)).toBeNull();
  });
});

describe('scheduleNow (FR-014)', () => {
  const data = getData();
  const london = data.eventsById.get('evt_london_2027')!;

  it('подія з графіка в тому самому слоті, що й ефір — «Канарські острови»', () => {
    expect(scheduleNow(data, ['evt_canary_2027'], london)).toEqual({ place: 'Канарські острови', href: '/country/spain/canary-islands/?e=evt_canary_2027' });
  });

  it('порожній графік, сама подія ефіру або інший слот — нічого', () => {
    expect(scheduleNow(data, [], london)).toBeNull();
    expect(scheduleNow(data, ['evt_london_2027'], london)).toBeNull();
    expect(scheduleNow(data, ['evt_azores_2027'], london)).toBeNull();
  });
});
