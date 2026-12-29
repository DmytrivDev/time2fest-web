'use client';

/** «Зараз в ефірі» - лише повний сайт: демо й передстартова збірка не беруть ні коду, ні стилів (як `FestiveHomeLazy`). */
import dynamic from 'next/dynamic';

const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

export const OnAirNowLazy = FULL ? dynamic(() => import('./OnAirNow').then((m) => m.OnAirNow), { loading: () => null }) : null;
