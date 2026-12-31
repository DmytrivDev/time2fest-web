'use client';

/**
 * C20. CountdownScene — сцена відліку на місці відео (EXPERIENCE «Плеєр», стани `countdown-scene` і `expected`).
 * Стоїть У СЛОТІ плеєра (`<PlayerSlot fallback={<CountdownScene … />} />`), ніколи поверх відео.
 * Ілюстрація-листівка країни, назва, «Північ о 04:00 за вашим часом», місцевий час, 3 традиції (від ширини ≥ 32rem).
 * Варіант `expected`: «Трансляція почнеться сама, щойно з’явиться». Варіант `mode` — людина сама обрала режим «Відлік» на
 * сторінці країни (точна північ без затримки відео; рішення 2026-11-05). Варіант `waiting` — людина обрала трансляцію, що ще не
 * почалась (2026-11-11), і головне святкування за замовчуванням, поки воно не почалось (2026-11-13): «Очікуйте трансляцію» з її
 * назвою; час і відлік «до початку» — лише коли початок відомий; відео стартує саме.
 * Власник 2026-11-11: без трансляції відлік до півночі — і на самій сцені (великий), останні 12 с — куранти, опівночі — салют,
 * конфеті й «З Новим роком!», далі на місці відліку — рік, що настав («2027», рішення 2026-11-14); сцену можна розгорнути на
 * весь екран (`SceneMidnight`).
 */
import { useTranslations } from 'next-intl';
import { type SceneStatus } from '@/lib/player/sceneAhead';
import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/components/primitives/cn';
import home from '@/components/live/home.module.css';
import { useTabletLandscape, useTabletPortrait } from '@/components/shell/OverlayManager';
import { Button } from '@/components/primitives/Button';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { PostcardArt } from '@/components/stamp/StampArt';
import { WideSceneArt } from './WideSceneArt';
import wideCss from './WideSceneArt.module.css';
import captionCss from './sceneCaption.module.css';
import { IS_DEMO_BUILD } from '@/lib/env';
import type { Country, Ms } from '@/lib/data/types';
import { COUNTDOWN_DAYS, formatClock, formatCountdown } from '@/lib/i18n/time';
import { useNow } from '@/lib/time/TimeProvider';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { sceneMusicState, useSceneMusic } from '@/lib/scene/sceneMusic';
import { SceneWeather, type WeatherPlace } from '@/components/weather/SceneWeather';
import { WeatherFx } from '@/components/weather/WeatherFx';
import { Fireworks } from './Fireworks';
import { midnightPhase, SceneCountdown, SceneCountdownPending, SceneFullscreenButton, SceneMidnightCenter, SceneSoundButton, SceneYear, useMidnightSound, useSceneFullscreen, type SceneSoundControl } from './SceneMidnight';
import { arrivedYear } from '@time2fest/rules/time';

export type CountdownSceneVariant = 'no-stream' | 'expected' | 'mode' | 'waiting';

export interface CountdownSceneProps {
  country: Pick<Country, 'name' | 'flagCode' | 'illustrationId' | 'howTo'>;
  /** Місто або місце («Нуук», «Ейфелева вежа»). Заголовок — «Країна · місто». */
  cityName: string;
  /** Північ події, мс epoch UTC. */
  midnightMs: Ms;
  /** Зсув пояса країни від UTC, хв — для «місцевого часу». */
  offsetMinutes: number;
  /** `no-stream` — трансляції немає зовсім · `expected` — очікується, почнеться сама · `mode` — обрано режим «Відлік». */
  variant?: CountdownSceneVariant;
  /** `waiting`: назва трансляції («Париж · салют над Ейфелевою вежею») і її початок, мс (`null` — невідомий). */
  waitingFor?: { title: string; startsAt: Ms | null };
  /** `waiting`: «Дивитися, що вже йде ›» — у поясі зараз щось іде наживо; відкриває список трансляцій (2026-11-13). */
  onWatchLive?: () => void;
  className?: string;
  /** Відлік понад добу — з днями (типово — так у всіх збірках, SPEC-22b); див. `SceneCountdown`. */
  longCountdown?: boolean;
  /** `false` — без ілюстрації-листівки: відлік і решта частин на тлі сцени (передстартовий сайт для країн без своєї сцени). */
  art?: boolean;
  /**
   * Сцена з файла (набори країн, SVG 3:2): те саме обрамлення, що в `PostcardArt` (на всю площу, по центру, з обрізкою),
   * замість вбудованої листівки.
   */
  artSrc?: string;
  /** Точка фокусу сцени з файла (`object-position`); типово — центр. */
  artPosition?: string;
  /** Сцена з файла — широка (480×200): кадрування за правим краєм, тло неба й води у вузькій рамці (`WideSceneArt`). */
  artWide?: { sky?: string; water?: string };
  /** Готова сцена замість `artSrc` (передстартовий сайт: растр `RasterSceneArt`); `artWide` лишає вузьку колонку тексту. */
  artNode?: ReactNode;
  /** `false` — без «Як святкують» на сцені: сторінка показує традиції окремою карткою нижче (передстартовий сайт). */
  traditions?: boolean;
  /** Рядок під відліком (передстартовий сайт: «Ближче до святкування тут з’явиться трансляція»). */
  note?: string;
  /**
   * Статус трансляції місця (`lib/prelaunch/broadcastStatus`, рішення 2026-12-22), поки її ще немає: підпис сцени й рядок під
   * відліком - `expected`: «трансляції - з 31 грудня» · «Ближче до святкування тут з’явиться трансляція»; `tbc`: «трансляція
   * уточнюється» · «Якщо трансляція буде, вона з’явиться тут»; `countdown`: «трансляції тут немає», без рядка. Без пропа -
   * як було (`caption`, рядок - лише `note`). `held` - трансляція вже є, але з'явиться ближче до півночі.
   */
  streamStatus?: SceneStatus;
  /** `false` - підпис за статусом без рядка під відліком (малі вікна-приклади кімнати). */
  statusNote?: boolean;
  /**
   * Рядки під назвою місця (SPEC-24 AC-14: «Частина штату Техас — у поясі UTC−7»). Усередині накладки сцени, тож висота
   * блоку не росте (рішення власника: висота над сценою — як на master).
   */
  placeNotes?: string[];
  /**
   * Рамка плеєра в статичному HTML (святковий стан, 2026-12-23): поки час невідомий — заповнювач відліку без цифр
   * (`SceneCountdownPending`), а підпис і рядок статусу порожні (статус залежить від часу). Після гідратації — як завжди.
   */
  pending?: boolean;
  /** Погода зараз у куті сцени (власник 2026-12-24); без пропа - немає. */
  weather?: WeatherPlace;
  /** Сцена у вікні кімнати: без курантів і салюту звуком, щоб не перебивати вікно зі звуком. */
  silent?: boolean;
  /** Музика по колу, поки сцена стоїть на місці відео в плеєрі (`lib/scene/sceneMusic`); у вікнах кімнати й прикладах - ні. */
  music?: boolean;
  /** Кнопка звуку на сцені (сторінка країни, власник 2026-12-27); без пропа - немає. */
  sound?: SceneSoundControl;
  /** Ефір, понад 5 хв після півночі місця: північ наступної події - на місці року знову відлік. */
  nextMidnightMs?: Ms;
  /** Поверх сцени праворуч унизу («Уже наживо», сторінка країни); опівночі ховається. */
  aside?: ReactNode;
}

export function CountdownScene({ country, cityName, midnightMs, offsetMinutes, variant = 'no-stream', waitingFor, onWatchLive, className, longCountdown, art, artSrc, artPosition, artWide, artNode, traditions, note, streamStatus, statusNote, placeNotes, pending, weather, silent, music, sound, nextMidnightMs, aside }: CountdownSceneProps) {
  if (variant === 'waiting' && waitingFor) return <WaitingScene country={country} waitingFor={waitingFor} onWatchLive={onWatchLive} className={className} artNode={artNode} weather={weather} {...(music ? { music } : {})} />;
  return <Scene country={country} cityName={cityName} midnightMs={midnightMs} offsetMinutes={offsetMinutes} variant={variant} className={className} longCountdown={longCountdown} art={art} artSrc={artSrc} artPosition={artPosition} artWide={artWide} artNode={artNode} traditions={traditions} note={note} {...(streamStatus ? { streamStatus } : {})} {...(statusNote === false ? { statusNote } : {})} placeNotes={placeNotes} weather={weather} {...(pending ? { pending } : {})} {...(silent ? { silent } : {})} {...(music ? { music } : {})} {...(sound ? { sound } : {})} {...(nextMidnightMs ? { nextMidnightMs } : {})} {...(aside ? { aside } : {})} />;
}

/**
 * «Трансляція очікується»: листівка країни, мітка, назва трансляції. Початок відомий і ще попереду — «Почнеться о 00:51 за
 * твоїм часом» і відлік з підписом «до початку 08:24»; невідомий чи вже минув — ні часу, ні числа, лише «Відео ввімкнеться
 * саме, щойно трансляція почнеться» (рішення власника 2026-11-13). `onWatchLive` — кнопка «Дивитися, що вже йде ›», коли
 * в поясі зараз щось іде наживо: відкриває список трансляцій, як «Обрати трансляцію» (на місці чату / шторкою; рішення
 * власника 2026-11-13) — на самій заглушці нічого більше, ні карток, ні списку.
 */
export function WaitingScene({
  country,
  waitingFor,
  compact = false,
  onWatchLive,
  className,
  artNode,
  weather,
  music = false,
}: {
  country: Pick<Country, 'name' | 'flagCode' | 'illustrationId'>;
  /** `startsAt`: мс epoch UTC; `null` чи 0 — початок невідомий. */
  waitingFor: { title: string; startsAt: Ms | null };
  /** Мале вікно кімнати: без підзаголовка, дрібніший кегль. */
  compact?: boolean;
  onWatchLive?: () => void;
  className?: string;
  /** Сцена набору країни замість листівки (повний сайт, `components/player/KitArt`). */
  artNode?: ReactNode;
  weather?: WeatherPlace;
  /** Музика по колу (плеєр); у вікнах кімнати - ні. */
  music?: boolean;
}) {
  const t = useTranslations('player.scene');
  const titleId = useId();
  const now = useNow();
  useSceneMusic(music ? 'play' : 'off');
  // До гідратації «зараз» невідоме (0): відомий початок показуємо, відлік — «–:––».
  const startsAt = waitingFor.startsAt && (now === 0 || waitingFor.startsAt > now) ? waitingFor.startsAt : null;
  const left = startsAt ? Math.max(0, Math.ceil((startsAt - now) / 1_000)) : 0;
  // Від години — як решта відліків: «02:05:00», понад добу з днями «9:16:49:16» (а не «125:00» / «13961:03», 2026-12-22);
  // менше години — хвилини й секунди «08:24», як і досі.
  const leftText =
    now <= 0 ? '–:––' : left >= 3_600 ? formatCountdown(left * 1_000) : `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  return (
    <section
      aria-labelledby={titleId}
      data-scene="waiting"
      data-starts={startsAt ? 'known' : 'unknown'}
      className={cn('@container relative size-full min-h-player-min-height overflow-hidden bg-surface-raised', className)}
    >
      {artNode ?? <PostcardArt illustrationId={country.illustrationId} fill className="absolute inset-0 size-full" />}
      <WeatherFx place={weather} />
      {/* Вузький кадр (телефон, вікно кімнати) — лише мітка, назва, початок і відлік; підзаголовок і примітка — від @lg. */}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/70 p-3 text-center @lg:gap-3 @lg:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-highlight/60 bg-background/70 px-3 py-1 text-label-badge text-highlight">
          <Icon name="clock" size={14} />
          {t('waitingBadge')}
        </span>
        {compact ? null : <p className="hidden text-body text-text-secondary @lg:block">{t('waitingLead')}</p>}
        <h2 id={titleId} className={cn('flex items-center gap-2 text-text', compact ? 'text-body-strong' : 'text-body-strong @lg:text-headline-lg')}>
          <span className="shrink-0">
            <Flag code={country.flagCode} size="sm" decorative />
          </span>
          <span className="line-clamp-2">{waitingFor.title}</span>
        </h2>
        {startsAt ? (
          <>
            {compact ? null : (
              <p className="text-caption text-text @lg:text-body">
                {t.rich('waitingStarts', {
                  time: (chunks) => (
                    <time dateTime={new Date(startsAt).toISOString()} className="font-bold tabular-nums text-highlight">
                      {chunks}
                    </time>
                  ),
                  value: formatClock(startsAt),
                })}
              </p>
            )}
            {/* Відлік — завжди з підписом «до початку» (2026-11-13: голого числа без підпису немає). */}
            <p className={cn('text-caption text-text-secondary', !compact && '@lg:text-body')} data-waiting-left="">
              {t.rich('waitingLeft', {
                left: leftText,
                b: (chunks) => (
                  <b className={cn('font-bold tabular-nums text-text', compact ? 'text-body-strong' : 'text-body-strong @lg:text-headline-sm')}>{chunks}</b>
                ),
              })}
            </p>
            {compact ? null : <p className="hidden text-caption text-text-secondary @lg:block">{t('waitingNote')}</p>}
          </>
        ) : (
          <p className="text-caption text-text @lg:text-body" data-waiting-unknown="">
            {compact ? t('waitingAutoShort') : t('waitingNote')}
          </p>
        )}
        {onWatchLive && !compact ? (
          <Button variant="secondary" compact iconRight="chevron-right" aria-haspopup="dialog" data-action="watch-live" onClick={onWatchLive} className="mt-1 @lg:mt-2">
            {t('watchLive')}
          </Button>
        ) : null}
      </div>
      <SceneWeather place={weather} look="corner" />
    </section>
  );
}

function Scene({ country, cityName, midnightMs, offsetMinutes, variant = 'no-stream', className, longCountdown = COUNTDOWN_DAYS, art = true, artSrc, artPosition, artWide, artNode, traditions: withTraditions = true, note: noteProp, streamStatus, statusNote = true, placeNotes, pending = false, weather, silent = false, music = false, sound, nextMidnightMs, aside }: CountdownSceneProps) {
  const t = useTranslations('player.scene');
  const tCountry = useTranslations('prelaunch.country');
  const note =
    noteProp ??
    (!statusNote ? undefined : streamStatus === 'expected' ? tCountry('streamSoon') : streamStatus === 'tbc' ? tCountry('streamMaybe') : streamStatus === 'held' ? t('heldNote') : undefined);
  const captionKey = streamStatus === 'expected' ? 'captionSoon' : streamStatus === 'tbc' ? 'captionTbc' : streamStatus === 'countdown' ? 'captionNone' : streamStatus === 'held' ? (note ? 'captionHeldShort' : 'captionHeld') : 'caption';
  const noteKey =
    streamStatus === 'expected' ? 'noStreamNoteSoon' : streamStatus === 'tbc' ? 'noStreamNoteTbc' : streamStatus === 'countdown' ? 'noStreamNoteNone' : streamStatus === 'held' ? 'noStreamNoteHeld' : 'noStreamNote';
  const titleId = useId();
  // Планшет: назва міста — цілим словом (на 1024 рвалась «Фернанду-ді- / Норонья», 2026-11-10). Поза планшетом —
  // один текстовий вузол, як і досі (телефон і десктоп піксель у піксель).
  const tabletPortrait = useTabletPortrait();
  const tabletLandscape = useTabletLandscape();
  const tablet = tabletPortrait || tabletLandscape;
  const title = `${country.name.uk} · ${cityName}`;
  const now = useNow({ granularity: 'second' });
  const sectionRef = useRef<HTMLElement | null>(null);
  const fs = useSceneFullscreen(sectionRef);
  const reduced = useReducedMotion();
  const phase = midnightPhase(midnightMs, now);
  // Рамка зі статичного HTML: час ще невідомий (`idle`) — без тексту, що залежить від часу.
  const framing = pending && phase.kind === 'idle';
  useMidnightSound(midnightMs, phase, silent);
  useSceneMusic(music && !silent ? sceneMusicState(phase) : 'off');
  const center = phase.kind === 'final' || phase.kind === 'celebrate';
  const year = arrivedYear(midnightMs, offsetMinutes);
  // До гідратації «зараз» невідоме (0): місцевий час не показуємо як справжній.
  const local = now > 0 ? formatClock(now + offsetMinutes * 60_000, { timeZone: 'UTC' }) : '––:––';
  const traditions = withTraditions ? country.howTo.traditions.slice(0, 3) : [];

  const scene = (
    <section
      ref={sectionRef}
      aria-labelledby={titleId}
      data-scene={variant}
      data-midnight-phase={phase.kind}
      className={cn('@container relative size-full min-h-player-min-height overflow-hidden bg-surface-raised', className, fs.pseudo && 'fixed! inset-0 z-50 h-dvh! w-screen!')}
    >
      {art && artNode ? (
        artNode
      ) : art && artSrc && artWide ? (
        <WideSceneArt src={artSrc} sky={artWide.sky} water={artWide.water} />
      ) : art && artSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- статичний SVG сцени
        <img
          src={artSrc}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 size-full object-cover"
          style={artPosition ? { objectPosition: artPosition } : undefined}
        />
      ) : art ? (
        <PostcardArt illustrationId={country.illustrationId} fill className="absolute inset-0 size-full" />
      ) : null}
      <WeatherFx place={weather} />
      {phase.kind === 'celebrate' && !reduced ? (
        <Fireworks elapsedMs={phase.since} silent={silent} className="pointer-events-none absolute inset-0 size-full" />
      ) : null}
      {center ? (
        <div className="absolute inset-0 flex items-center justify-center bg-background/45">
          <SceneMidnightCenter phase={phase} place={title} year={year} />
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        </div>
      ) : (
        <div className="absolute inset-0 flex flex-col gap-2 bg-linear-to-t from-background/95 via-background/50 to-transparent p-4 @lg:bg-linear-to-r @lg:from-background/80 @lg:via-background/30 @lg:to-transparent @lg:p-8">
          <p className={cn('hidden text-label-sm text-text-secondary @lg:block', !IS_DEMO_BUILD && (sound ? captionCss.clearSound : captionCss.clear))}>{framing ? '\u00a0' : variant === 'mode' ? t('modeCaption') : variant === 'expected' && !IS_DEMO_BUILD ? t('waitingBadge') : t(captionKey)}</p>
          {/* Примітка (передстартовий сайт) — одразу під відліком, не внизу над країною. */}
          {/* Широка сцена: пам'ятка праворуч — на вузькій рамці відлік і примітка в лівих 60 %, текст переноситься. */}
          <div className={cn('flex min-h-0 flex-1 flex-col justify-center gap-1 @lg:gap-2', artWide && wideCss.textCol)} data-scene-count-col="">
            {phase.kind === 'count' ? (
              <SceneCountdown left={phase.left} days={longCountdown} />
            ) : phase.kind === 'after' && nextMidnightMs && nextMidnightMs > now ? (
              <SceneCountdown left={nextMidnightMs - now} days={longCountdown} next />
            ) : phase.kind === 'after' ? (
              <SceneYear year={year} />
            ) : framing ? (
              <SceneCountdownPending days={longCountdown} />
            ) : null}
            {note && phase.kind === 'count' ? <p className="text-caption text-text-secondary @lg:text-body">{note}</p> : null}
          </div>
          <div data-scene-place="" className="flex items-center gap-3 @lg:gap-5">
            <span className="@lg:hidden">
              <Flag code={country.flagCode} size="md" decorative />
            </span>
            <span className="hidden @lg:block">
              <Flag code={country.flagCode} size="lg" decorative />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-headline-sm text-text @lg:text-headline-lg">
                {tablet ? (
                  <>
                    {country.name.uk} · <span className={home.sceneCity}>{cityName}</span>
                  </>
                ) : (
                  title
                )}
              </h2>
              {variant === 'expected' ? (
                <p className="text-caption text-text @lg:text-body">{t('expected')}</p>
              ) : (
                <p className="text-caption text-text @lg:text-body">
                  {t.rich('midnightAt', {
                    time: (chunks) => (
                      <time dateTime={new Date(midnightMs).toISOString()} className="font-bold tabular-nums text-highlight">
                        {chunks}
                      </time>
                    ),
                    value: formatClock(midnightMs),
                  })}
                </p>
              )}
              {variant === 'expected' ? (
                <p className="text-caption text-text-secondary">{t('expectedNote', { time: local })}</p>
              ) : (
                <>
                  <p className="hidden text-caption text-text-secondary @lg:block">{t('localTime', { time: local })}</p>
                  {/* `held` уже сказано під відліком («Трансляція увімкнеться тут сама ближче до півночі») — двічі не повторюємо. */}
                  {note && streamStatus === 'held' && phase.kind === 'count' ? null : (
                  <p className="text-caption text-text-secondary @lg:hidden">{framing ? '\u00a0' : variant === 'mode' ? t('modeNote') : t(noteKey)}</p>
                  )}
                </>
              )}
              {placeNotes?.map((n) => (
                <p key={n} className="text-caption text-text-secondary" data-split-states="">
                  {n}
                </p>
              ))}
            </div>
          </div>
          {/* Картки традицій — лише в сцені від 48rem: на 41rem (вікно 800 і 1024 з чатом) вони з’їдали висоту, і рік лягав на
              заголовок, а текст карток обрізався (2026-12-07). */}
          {traditions.length > 0 ? (
            <div className="mt-2 hidden flex-col gap-2 @3xl:flex">
              <h3 className="text-body-strong text-text">{t('howTo')}</h3>
              <ul className="flex gap-2.5">
                {traditions.map((tr) => (
                  <li key={tr.id} className="min-w-0 flex-1 rounded-md border border-border bg-background/70 px-3.5 py-3">
                    <p className="text-label-sm text-text">{tr.title}</p>
                    <p className="mt-0.5 text-caption text-text-secondary">{tr.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
      {center ? null : <SceneWeather place={weather} besideSound={!!sound} />}
      {center ? null : aside}
      {sound ? <SceneSoundButton {...sound} /> : null}
      <SceneFullscreenButton full={fs.full} onToggle={fs.toggle} />
    </section>
  );
  // Розгорнута у вікні сцена — у порталі на `body`: слот плеєра обрізає `fixed`.
  return fs.pseudo && typeof document !== 'undefined' ? createPortal(scene, document.body) : scene;
}
