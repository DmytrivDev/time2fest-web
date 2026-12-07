'use client';

/**
 * Плеєр ролика «Що таке Time2Fest» — без автозапуску (ні зі звуком, ні без).
 * Ролик лежить сегментами HLS без перекодування (`scripts/prelaunch/promo-video.mjs`).
 *
 * До натискання «грати» не вантажиться нічого, крім постера (рішення власника 2026-12-07): ні hls.js, ні список
 * сегментів, ні сегменти; у `<video>` немає джерела. Поверх постера — велика кругла кнопка «грати» (дизайн кадру-
 * заглушки цієї ж секції). Натискання: `play()` у межах того ж жесту (тому й зі звуком; відтворення чекає на джерело),
 * далі джерело — hls.js (легка збірка; браузери з MediaSource: Chrome, Edge, Firefox, Safari на Mac і iPad) або власний
 * HLS Safari на iPhone, і звичайні кнопки керування `<video controls>`. `canPlayType` не єдина підстава: він буває
 * «maybe» там, де HLS насправді не грає. Звичайний mp4 — те саме, лише без hls.js.
 */
import { useEffect, useRef, useState } from 'react';
import w from './WhatIs.module.css';

const nativeHls = (v: HTMLVideoElement) =>
  typeof window.MediaSource === 'undefined' && v.canPlayType('application/vnd.apple.mpegurl') !== '';

export function PromoVideo({
  src,
  poster,
  className,
  title,
  playLabel,
}: {
  src: string;
  poster?: string;
  className?: string;
  title: string;
  playLabel: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const hls = useRef<{ destroy: () => void } | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => () => hls.current?.destroy(), []);

  const start = () => {
    const v = ref.current;
    if (!v || started) return;
    setStarted(true);
    // У межах натискання: браузер дозволяє звук, а відтворення чекає на джерело.
    v.play().catch(() => {});
    requestAnimationFrame(() => v.focus());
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
        poster={poster}
        controls={started}
        preload="none"
        playsInline
        aria-label={title}
      />
      {started ? null : (
        <button type="button" className={w.start} aria-label={playLabel} onClick={start}>
          <span className={w.play} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
          </span>
        </button>
      )}
    </div>
  );
}
