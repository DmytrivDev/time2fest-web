/**
 * Відео вантажиться (власник 2026-12-27: «замість сцени країни краще показувати підвантаження відео»): скелетон плеєра з
 * індикатором посередині. Стоїть ПІД прозорим плеєром (`PlayerSlot under`, вікна кімнати) — нічого поверх відео.
 */
import { Skeleton } from '@/components/primitives/Skeleton';

export function VideoLoading() {
  return (
    <div data-video-under="" data-video-loading="" aria-hidden="true" className="pointer-events-none absolute inset-0">
      <Skeleton variant="player" className="size-full" />
      <span className="absolute inset-0 flex items-center justify-center">
        <svg className="t2f-spin" width={48} height={48} viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="24" r="20" stroke="var(--color-border-strong)" strokeWidth="4" />
          <path d="M24 4a20 20 0 0 1 20 20" stroke="var(--color-highlight)" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}
