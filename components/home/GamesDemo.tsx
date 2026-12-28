'use client';

import NextLink from 'next/link';
import { NextIntlClientProvider, useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { loadWeather } from '@/lib/games/liveWeather';
import { orderPoints } from '@/lib/games/order';
import type { Demo } from '@/lib/games/page';
import { GAME_IDS, gamePath, type GameId, type GameUnit } from '@/lib/games/types';
import { balanced, shownTemp, SKIES, skyOf, TEMP_RANGE, temperaturePoints, withWeather, type Sky, type WeatherQuestion } from '@/lib/games/weather';
import { formatTemp, usesFahrenheit } from '@/lib/weather/useWeather';
import g from './GamesDemo.module.css';
import { GAME_ART } from './gamesDemoArt';

const WEATHER_COUNT = 3;
const SKY_ICON = { rain: 'rain', snow: 'snow', dry: 'sun' } as const;
type T = (key: string, values?: Record<string, string | number>) => string;
const useT = (): T => useTranslations() as unknown as T;

/** Перебіг одного демо: він лишається, коли людина переходить на іншу вкладку. */
interface Run {
  at: number;
  points: number[];
  /** Відповідь на це питання: країна, небо або порядок торкань; `null` - ще думає. */
  given: string | null;
  order: string[];
  value: number | null;
}
const NEW: Run = { at: 0, points: [], given: null, order: [], value: null };
/** `null` - ще не питали; порожній список - погоди зараз немає. */
type Live = { temperature: WeatherQuestion[]; weather: WeatherQuestion[]; f: boolean } | null;

interface Props {
  units: GameUnit[];
  demo: Demo;
  texts: Record<string, unknown>;
}

/** Чотири короткі демо ігор на головній: 2-3 питання, далі запрошення до повної гри. Бали - ті самі, що в повних іграх. */
export function GamesDemo({ texts, ...rest }: Props) {
  return (
    <NextIntlClientProvider locale={useLocale()} messages={texts as never}>
      <Demos {...rest} />
    </NextIntlClientProvider>
  );
}

function Demos({ units, demo }: Omit<Props, 'texts'>) {
  const t = useT();
  const [game, setGame] = useState<GameId>('scene');
  const [runs, setRuns] = useState<Record<GameId, Run>>({ scene: NEW, order: NEW, temperature: NEW, weather: NEW });
  const [live, setLive] = useState<Live>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** Кнопка, яку натиснули, зникла: фокус іде на наступну дію, а не губиться. */
  const refocus = useRef(false);

  const byKey = (key: string) => units.find((u) => u.key === key)!;
  const run = runs[game];
  const needsWeather = game === 'temperature' || game === 'weather';

  useEffect(() => {
    if (!needsWeather || live) return;
    let off = false;
    void loadWeather().then((file) => {
      if (off) return;
      const of = (keys: readonly string[]) => (file ? withWeather(keys.flatMap((k) => units.filter((u) => u.key === k)), file, Date.now()) : []);
      setLive({ temperature: of(demo.temperature), weather: balanced(of(demo.weather), WEATHER_COUNT), f: usesFahrenheit() });
    });
    return () => {
      off = true;
    };
  }, [needsWeather, live, units, demo]);

  useEffect(() => {
    const to = refocus.current ? stage.current?.querySelector<HTMLElement>('[data-demo-focus]') : null;
    if (!to) return;
    refocus.current = false;
    to.focus({ preventScroll: true });
  }, [runs, game, live]);

  const patch = (next: Partial<Run>) => setRuns((all) => ({ ...all, [game]: { ...all[game], ...next } }));
  const answer = (given: string, points: number) => {
    refocus.current = true;
    patch({ given, points: [...run.points, points] });
  };
  const next = () => {
    refocus.current = true;
    patch({ at: run.at + 1, given: null, order: [], value: null });
  };
  const again = () => {
    refocus.current = true;
    setRuns((all) => ({ ...all, [game]: NEW }));
  };
  const open = (id: GameId, focus = false) => {
    refocus.current = focus;
    setGame(id);
  };
  const onTabKey = (e: KeyboardEvent) => {
    const i = GAME_IDS.indexOf(game);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: GAME_IDS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const id = GAME_IDS[(to + GAME_IDS.length) % GAME_IDS.length]!;
    open(id);
    tabs.current?.querySelector<HTMLElement>(`#demo-tab-${id}`)?.focus();
  };

  const totals: Record<GameId, number> = { scene: demo.scene.length, order: demo.order.length, temperature: live?.temperature.length ?? 0, weather: live?.weather.length ?? 0 };
  const total = totals[game];
  const isDone = (id: GameId) => totals[id] > 0 && runs[id].at >= totals[id];
  const sum = run.points.reduce((a, b) => a + b, 0);
  const answered = run.given !== null;

  const steps = (
    <div className={g.steps}>
      <span role="img" aria-label={t('demo.progress', { n: Math.min(run.at + 1, total), total })}>
        {Array.from({ length: total }, (_, k) => {
          const got = run.points[k];
          return <i key={k} data-step={got === undefined ? (k === run.at ? 'now' : undefined) : got >= 80 ? 'good' : got > 0 ? 'part' : 'miss'} />;
        })}
      </span>
      <b>{t('common.points', { points: sum })}</b>
    </div>
  );
  const foot = (message: string, right: boolean, action?: ReactNode) => (
    <div className={g.foot}>
      <p className={g.verdict} data-right={right} role="status">
        {answered ? message : null}
      </p>
      {answered ? (
        <Button variant="coral" size="lg" onClick={next} data-demo-focus>
          {run.at + 1 < total ? t('common.next') : t('common.toResult')}
        </Button>
      ) : (
        <>
          <NextLink href={gamePath(game)} className={cn('t2f-focus', g.full)} data-demo-full={game}>
            <span>
              <Icon name="play" size={14} />
            </span>
            {t('demo.full')}
          </NextLink>
          {action}
        </>
      )}
    </div>
  );
  /** Після «Далі» фокус стає на питання: читач екрана його прочитає. */
  const ask = (text: string) => (
    <h3 className={g.ask} tabIndex={-1} data-demo-focus={answered ? undefined : ''}>
      {text}
    </h3>
  );

  let view: ReactNode;
  if (needsWeather && !live) view = <div className={g.wait} aria-busy="true" />;
  else if (total === 0) {
    view = (
      <div className={g.wait}>
        <Icon name="cloud-off" size={32} />
        <h3 className={g.ask} tabIndex={-1} data-demo-focus>
          {t('unavailable.title')}
        </h3>
        <p>{t('unavailable.text')}</p>
      </div>
    );
  } else if (run.at >= total) {
    const share = sum / (total * 100);
    const lastKey = game === 'scene' ? demo.scene.at(-1)!.answer : game === 'order' ? 'JP' : null;
    const picture = lastKey ? byKey(lastKey) : live![game as 'temperature' | 'weather'].at(-1)!.unit;
    const other = GAME_IDS.map((_, k) => GAME_IDS[(GAME_IDS.indexOf(game) + k + 1) % GAME_IDS.length]!).find((id) => id !== game && !isDone(id));
    view = (
      <div className={g.final}>
        <Scene unit={picture} />
        <div>
          <p className={g.score} data-testid="demo-score">
            {t('common.levelScore', { points: sum, max: total * 100 })}
          </p>
          <h3 className={g.ask} tabIndex={-1} data-demo-focus>
            {t(share >= 0.85 ? 'demo.great' : share >= 0.5 ? 'demo.good' : share >= 0.25 ? 'demo.start' : 'demo.low')}
          </h3>
          <p className={g.more}>{t(`demo.more.${game}`)}</p>
          <div className={g.actions}>
            <Button variant="coral" size="lg" asChild>
              <NextLink href={gamePath(game)} data-demo-full={game}>
                <Icon name="play" size={18} />
                {t('demo.play')}
              </NextLink>
            </Button>
            {other ? (
              <Button size="lg" iconRight="chevron-right" onClick={() => open(other, true)}>
                {t(`names.${other}`)}
              </Button>
            ) : null}
          </div>
          <button type="button" className={cn('t2f-focus', g.again)} onClick={again}>
            {t('common.again')}
          </button>
        </div>
      </div>
    );
  } else if (game === 'scene') {
    const q = demo.scene[run.at]!;
    const right = byKey(q.answer);
    const ok = run.given === q.answer;
    const after = demo.scene[run.at + 1];
    view = (
      <div className={g.split}>
        <Scene unit={right} alt={t('scene.alt')} />
        <div className={g.side}>
          {steps}
          {ask(t('scene.question'))}
          <div className={cn(g.options, g.pairs)}>
            {q.options.map((key) => (
              <button key={key} type="button" className={cn('t2f-focus', g.option)} disabled={answered} data-mark={mark(answered, key === q.answer, key === run.given)} onClick={() => answer(key, key === q.answer ? 100 : 0)}>
                <Flag code={byKey(key).flag} diameter={28} decorative />
                <span>{byKey(key).country}</span>
              </button>
            ))}
          </div>
          {foot(t(ok ? 'scene.right' : 'scene.wrong', { place: `${right.country} · ${right.sceneCity ?? right.city}` }), ok)}
        </div>
        {answered && after ? <Preload unit={byKey(after.answer)} /> : null}
      </div>
    );
  } else if (game === 'order') {
    const cards = demo.order[run.at]!.map(byKey);
    const right = [...cards].sort((a, b) => a.midnight - b.midnight);
    const placed = run.order.map(byKey);
    const points = orderPoints(placed, right);
    const hits = right.filter((u, i) => placed[i]?.key === u.key).length;
    const tap = (key: string) => patch({ order: run.order.includes(key) ? run.order.filter((k) => k !== key) : [...run.order, key] });
    view = (
      <div className={g.order}>
        {steps}
        {ask(t('order.question'))}
        <p className={g.help}>{t(answered ? 'order.note' : 'demo.tap')}</p>
        <div className={g.cards}>
          {cards.map((u) => {
            const mine = run.order.indexOf(u.key);
            const place = right.indexOf(u);
            const n = answered ? place + 1 : mine + 1;
            return (
              <button
                key={u.key}
                type="button"
                className={cn('t2f-focus', g.card)}
                disabled={answered}
                aria-pressed={answered ? undefined : mine >= 0}
                aria-label={n > 0 ? t('demo.taken', { place: u.country, n }) : u.country}
                data-mark={answered ? (mine === place ? 'right' : 'wrong') : mine >= 0 ? 'picked' : undefined}
                onClick={() => tap(u.key)}
              >
                <Scene unit={u} small />
                <b className={g.number}>{n || null}</b>
                <span className={g.name}>
                  <Flag code={u.flag} diameter={28} decorative />
                  <span>
                    {u.country}
                    <small>{answered ? <Midnight at={u.midnight} /> : u.city}</small>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {foot(
          points === 100 ? t('order.perfect') : t('order.partly', { right: hits, total: right.length }),
          points === 100,
          <Button variant="coral" size="lg" disabled={run.order.length < cards.length} onClick={() => answer(run.order.join(), points)}>
            {t('order.check')}
          </Button>,
        )}
      </div>
    );
  } else {
    const list = live![game];
    const { unit, now } = list[run.at]!;
    const after = list[run.at + 1]?.unit;
    const f = live!.f;
    const range = TEMP_RANGE[f ? 'f' : 'c'];
    const value = run.value ?? range.start;
    const off = Math.abs(value - shownTemp(now.tempC, f));
    const near = off <= (f ? 5 : 3);
    const letter = f ? 'F' : 'C';
    const set = (n: number) => patch({ value: Math.min(range.max, Math.max(range.min, n)) });
    const sky = skyOf(now.kind);
    view = (
      <div className={g.split}>
        <Scene unit={unit} alt={`${unit.country} · ${unit.city}`}>
          <p className={g.place}>
            <Flag code={unit.flag} diameter={26} decorative />
            {unit.country === unit.city ? unit.city : `${unit.country} · ${unit.city}`}
          </p>
        </Scene>
        <div className={g.side}>
          {steps}
          {ask(t(`${game}.question`))}
          {game === 'temperature' ? (
            <>
              <output className={g.value}>{degrees(value) + letter}</output>
              <div className={g.slider}>
                <button type="button" className="t2f-focus" aria-label={t('temperature.less')} disabled={answered || value <= range.min} onClick={() => set(value - 1)}>
                  <Icon name="minus" size={20} />
                </button>
                <input
                  type="range"
                  className="t2f-focus"
                  aria-label={t('temperature.slider')}
                  aria-valuetext={degrees(value) + letter}
                  min={range.min}
                  max={range.max}
                  value={value}
                  disabled={answered}
                  onChange={(e) => set(Number(e.target.value))}
                />
                <button type="button" className="t2f-focus" aria-label={t('temperature.more')} disabled={answered || value >= range.max} onClick={() => set(value + 1)}>
                  <Icon name="plus" size={20} />
                </button>
              </div>
              <p className={g.scale} aria-hidden="true">
                {[range.min, (range.min + range.max) / 2, range.max].map((n) => (
                  <span key={n}>{degrees(n)}</span>
                ))}
              </p>
              <p className={g.actual}>{answered ? t('temperature.actual', { temp: formatTemp(now.tempC, f) }) : null}</p>
              {foot(
                off === 0 ? t('temperature.exact') : near ? t('temperature.close') : t('temperature.off', { n: off }),
                near,
                <Button variant="coral" size="lg" onClick={() => answer(String(value), temperaturePoints(value, now.tempC, f))}>
                  {t('temperature.answer')}
                </Button>,
              )}
            </>
          ) : (
            <>
              <div className={g.options}>
                {SKIES.map((k: Sky) => (
                  <button key={k} type="button" className={cn('t2f-focus', g.option)} disabled={answered} data-mark={mark(answered, k === sky, k === run.given)} onClick={() => answer(k, k === sky ? 100 : 0)}>
                    <WeatherIcon kind={SKY_ICON[k]} className={g.sky} />
                    <span>{t(`weather.sky.${k}`)}</span>
                  </button>
                ))}
              </div>
              {foot(t(run.given === sky ? 'weather.right' : 'weather.wrong'), run.given === sky)}
            </>
          )}
        </div>
        {answered && after ? <Preload unit={after} /> : null}
      </div>
    );
  }

  return (
    <div className={g.box}>
      <div className={g.window} data-games-demo={game}>
        <div className={g.tabs} role="tablist" aria-label={t('demo.label')} ref={tabs}>
          {GAME_IDS.map((id) => (
            <button key={id} id={`demo-tab-${id}`} type="button" role="tab" className="t2f-focus" aria-selected={id === game} aria-controls="demo-stage" aria-label={t(`names.${id}`)} tabIndex={id === game ? 0 : -1} data-done={isDone(id) || undefined} onClick={() => open(id)} onKeyDown={onTabKey}>
              {GAME_ART[id]}
              <span className={g.long}>{t(`names.${id}`)}</span>
              <span className={g.short}>{t(`demo.tabs.${id}`)}</span>
            </button>
          ))}
        </div>
        <div className={g.stage} id="demo-stage" role="tabpanel" aria-labelledby={`demo-tab-${game}`} ref={stage}>
          <div className={g.view} key={`${game}-${run.at}`}>
            {view}
          </div>
        </div>
      </div>
    </div>
  );
}

const degrees = (n: number) => `${n < 0 ? '\u2212' : ''}${Math.abs(n)}°`;
const mark = (answered: boolean, right: boolean, mine: boolean) => (answered ? (right ? 'right' : mine ? 'wrong' : 'rest') : undefined);

/** Північ місця за часом людини. Показується лише після відповіді, тож на сервері її немає. */
function Midnight({ at }: { at: number }) {
  return new Intl.DateTimeFormat(useLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(at);
}

const srcSet = (u: GameUnit) => `${u.scene.small} 800w, ${u.scene.full} 1920w`;
const SIZES = '(max-width: 767px) 480px, 1000px';

function Scene({ unit, alt = '', small = false, children }: { unit: GameUnit; alt?: string; small?: boolean; children?: ReactNode }) {
  return (
    <div className={g.scene} style={{ backgroundColor: unit.scene.sky }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний webp набору, експорт без оптимізації */}
      <img key={unit.key} src={unit.scene.small} srcSet={small ? undefined : srcSet(unit)} sizes={small ? undefined : SIZES} alt={alt} loading="lazy" decoding="async" draggable={false} />
      {children}
    </div>
  );
}

/** Наступну сцену браузер бере, поки людина читає відповідь. */
function Preload({ unit }: { unit: GameUnit }) {
  useEffect(() => {
    const img = new Image();
    img.sizes = SIZES;
    img.srcset = srcSet(unit);
  }, [unit]);
  return null;
}
