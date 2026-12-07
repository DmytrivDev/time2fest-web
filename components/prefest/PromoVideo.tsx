'use client';

/**
 * Плеєр ролика «Що таке Time2Fest»: звичайний `<video controls>` без автозапуску (ні зі звуком, ні без).
 * Ролик лежить сегментами HLS без перекодування (`scripts/prelaunch/promo-video.mjs`). Грає hls.js (легка збірка;
 * без MSE — власний HLS браузера), який підвантажується лише коли секція близько до екрана; сегменти починають
 * качатись лише після «грати» чи перемотування (до того — лише список сегментів і тривалість). Звичайний mp4 — як є.
 */
import { useEffect, useRef } from 'react';

export function PromoVideo({
  src,
  poster,
  className,
  label,
}: {
  src: string;
  poster?: string;
  className?: string;
  label: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const isHls = src.endsWith('.m3u8');

  useEffect(() => {
    const v = ref.current;
    if (!v || !isHls) return;
    let dead = false;
    let destroy: (() => void) | null = null;
    const attach = async () => {
      // Є MediaSource (Chrome, Edge, Firefox, Safari на Mac і iPad) — hls.js: `canPlayType` буває «maybe» і там, де HLS
      // насправді не грає. Немає (iPhone) — власний HLS Safari, без завантаження hls.js.
      if (typeof window.MediaSource === 'undefined' && v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = src;
        return;
      }
      const { default: Hls } = await import('hls.js/light');
      if (dead) return;
      if (!Hls.isSupported()) {
        v.src = src;
        return;
      }
      const hls = new Hls({ autoStartLoad: false });
      let started = false;
      const start = () => {
        if (started) return;
        started = true;
        hls.startLoad(v.currentTime > 0 ? v.currentTime : -1);
      };
      v.addEventListener('play', start);
      v.addEventListener('seeking', start);
      hls.loadSource(src);
      hls.attachMedia(v);
      destroy = () => {
        v.removeEventListener('play', start);
        v.removeEventListener('seeking', start);
        hls.destroy();
      };
    };
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void attach();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(v);
    return () => {
      dead = true;
      io.disconnect();
      destroy?.();
    };
  }, [src, isHls]);

  return (
    // Підписи вшиті в кадр кожною мовою — окремої доріжки субтитрів немає.
    // eslint-disable-next-line jsx-a11y/media-has-caption -- підписи в самому кадрі
    <video
      ref={ref}
      className={className}
      src={isHls ? undefined : src}
      poster={poster}
      controls
      preload="metadata"
      playsInline
      aria-label={label}
    />
  );
}
