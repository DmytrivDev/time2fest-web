'use client';

/**
 * Ролик «Що таке Time2Fest» — без автозапуску (ні зі звуком, ні без).
 * Ролик лежить сегментами HLS без перекодування (`scripts/prelaunch/promo-video.mjs`).
 *
 * До натискання — обкладинка A2 (затверджена власником 2026-12-08): мапа поясів, салют на canvas (безшовний цикл 6 с,
 * `coverFireworks.ts`), біла «пігулка» «Переглянути відео…» по центру й тривалість у куточку. Уся обкладинка — одна
 * кнопка. До натискання не вантажиться нічого, крім мапи (рішення власника 2026-12-07): ні hls.js, ні список сегментів,
 * ні сегменти, ні постер; у `<video>` немає джерела.
 *
 * Натискання: `play()` у межах того ж жесту (тому й зі звуком; відтворення чекає на джерело), далі джерело — hls.js
 * (легка збірка; браузери з MediaSource: Chrome, Edge, Firefox, Safari на Mac і iPad) або власний HLS Safari на iPhone,
 * і звичайні кнопки керування `<video controls>`. `canPlayType` не єдина підстава: він буває «maybe» там, де HLS
 * насправді не грає. Звичайний mp4 — те саме, лише без hls.js.
 *
 * Телефон: ролик одразу на весь екран. Android — `requestFullscreen` у тому ж жесті й поворот горизонтально
 * (`screen.orientation.lock`); iPhone — без `playsinline` Safari сам відкриває повноекранний плеєр, який повертається
 * разом із телефоном.
 *
 * `cover` - кадр самого ролика замість мапи із салютом (ролик для стримерів, 2026-12-26); кнопка й поведінка ті самі.
 */
import { useEffect, useRef, useState } from 'react';
import { startFireworks } from './coverFireworks';
import c from './PromoCover.module.css';
import w from './WhatIs.module.css';

const nativeHls = (v: HTMLVideoElement) =>
  typeof window.MediaSource === 'undefined' &&
  v.canPlayType('application/vnd.apple.mpegurl') !== '';

/** Телефон: вузький екран і дотик. */
const isPhone = () => window.matchMedia('(max-width: 767.98px) and (pointer: coarse)').matches;

const fmt = (sec: number) =>
  `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

type Orientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

function enterFullscreen(v: HTMLVideoElement) {
  if (typeof v.requestFullscreen !== 'function') return; // iPhone: повний екран дає сам Safari (без playsinline)
  const orientation = screen.orientation as Orientation | undefined;
  const onChange = () => {
    if (document.fullscreenElement) return;
    orientation?.unlock?.();
    document.removeEventListener('fullscreenchange', onChange);
  };
  v.requestFullscreen()
    .then(() => {
      document.addEventListener('fullscreenchange', onChange);
      return orientation?.lock?.('landscape');
    })
    .catch(() => {});
}

export interface PromoCover {
  src: string;
  srcSet?: string;
}

const MAP: PromoCover = {
  src: '/media/what/cover/map.webp',
  srcSet: '/media/what/cover/map-960.webp 960w, /media/what/cover/map.webp 1920w',
};

function Cover({
  long,
  short,
  duration,
  image,
  onStart,
}: {
  long: string;
  short: string;
  duration?: number;
  image?: PromoCover;
  onStart: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current || !canvas.current) return;
    return startFireworks(canvas.current, ref.current);
  }, []);
  const dur = duration ? fmt(duration) : null;
  return (
    <button
      ref={ref}
      type="button"
      className={c.cover}
      aria-label={dur ? `${long} (${dur})` : long}
      onClick={onStart}
    >
      {/* Мапа — єдине, що вантажиться до натискання. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний експорт, свій srcset */}
      <img
        className={c.map}
        src={(image ?? MAP).src}
        srcSet={(image ?? MAP).srcSet}
        sizes="(max-width: 1199.98px) 100vw, 60vw"
        alt=""
        decoding="async"
        loading="lazy"
      />
      {image ? null : (
        <>
          <span className={c.band} aria-hidden="true" />
          <canvas ref={canvas} className={c.canvas} aria-hidden="true" />
        </>
      )}
      <span className={c.shade} aria-hidden="true" />
      <span className={c.pill} aria-hidden="true">
        <span className={c.ico}>
          <svg viewBox="0 0 24 24">
            {/* Трикутник центровано за центром мас, а не за рамкою: зсув 0.19 виміряно по відмальованій формі із заокругленими кутами. */}
            <path
              d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.6-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8z"
              transform="translate(0.19 0)"
              fill="currentColor"
            />
          </svg>
        </span>
        <span className={c.long}>{long}</span>
        <span className={c.short}>{short}</span>
      </span>
      {dur ? (
        <span className={c.dur} aria-hidden="true">
          {dur}
        </span>
      ) : null}
    </button>
  );
}

export function PromoVideo({
  src,
  poster,
  cover,
  duration,
  className,
  title,
  playLabel,
  playLabelShort,
}: {
  src: string;
  /** Кадр, поки ролик вантажиться після натискання (до натискання не вантажиться). */
  poster?: string;
  /** Кадр ролика на обкладинці; без нього - мапа із салютом. */
  cover?: PromoCover;
  /** Тривалість у секундах — у куточку обкладинки. */
  duration?: number;
  className?: string;
  title: string;
  playLabel: string;
  playLabelShort: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const hls = useRef<{ destroy: () => void } | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => () => hls.current?.destroy(), []);

  const start = () => {
    const v = ref.current;
    if (!v || started) return;
    setStarted(true);
    const phone = isPhone();
    if (poster) v.poster = poster;
    if (phone) v.playsInline = false; // iPhone: повноекранний плеєр Safari
    v.controls = true;
    // У межах натискання: браузер дозволяє звук, а відтворення чекає на джерело.
    v.play().catch(() => {});
    if (phone) enterFullscreen(v);
    else requestAnimationFrame(() => v.focus());
    if (!src.endsWith('.m3u8') || nativeHls(v)) {
      v.src = src;
      return;
    }
    void import('hls.js/light').then(({ default: Hls }) => {
      if (!Hls.isSupported()) {
        v.src = src;
        return;
      }
      const h = new Hls();
      h.loadSource(src);
      h.attachMedia(v);
      hls.current = h;
    });
  };

  return (
    <div className={className}>
      {/* Підписи вшиті в кадр кожною мовою — окремої доріжки субтитрів немає. */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- підписи в самому кадрі */}
      <video
        ref={ref}
        className={w.media}
        controls={started}
        preload="none"
        playsInline
        aria-label={title}
      />
      {started ? null : (
        <Cover long={playLabel} short={playLabelShort} duration={duration} image={cover} onStart={start} />
      )}
    </div>
  );
}
