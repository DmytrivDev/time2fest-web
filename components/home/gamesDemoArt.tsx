import type { ReactNode } from 'react';
import type { GameId } from '@/lib/games/types';

const art = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** Знаки блока ігор: геймпад у заголовку і по одному на вкладку. */
export const GAME_ART: Record<GameId | 'pad', ReactNode> = {
  pad: art(
    <>
      <path d="M7.5 7h9a5 5 0 0 1 4.9 4.1l.9 4.7a2.6 2.6 0 0 1-4.6 2l-1.9-2.4H8.2l-1.9 2.4a2.6 2.6 0 0 1-4.6-2l.9-4.7A5 5 0 0 1 7.5 7z" />
      <path d="M8 9.7v3.4M6.3 11.4h3.4M15 12.6h.01M17.3 10.2h.01" strokeWidth={2.3} />
    </>,
  ),
  scene: art(
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
      <path d="M3.5 17l5-5.5 4 4 2.5-2.5 5.5 5" />
      <path d="M15.5 9h.01" strokeWidth={3} />
    </>,
  ),
  order: art(
    <>
      <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth={3} />
      <path d="M9 6h11M9 12h8M9 18h5" />
    </>,
  ),
  temperature: art(
    <>
      <path d="M14 14.2V5a2.5 2.5 0 0 0-5 0v9.2a4.5 4.5 0 1 0 5 0z" />
      <path d="M11.5 9v8M17.5 6H20M17.5 10H20" />
    </>,
  ),
  weather: art(<path d="M7.2 14.5a3.7 3.7 0 0 1-.3-7.4 5.2 5.2 0 0 1 10-.6 4 4 0 0 1 .4 8zM8.5 17.8l-.9 2.4M12.5 17.8l-.9 2.4M16.5 17.8l-.9 2.4" />),
};
