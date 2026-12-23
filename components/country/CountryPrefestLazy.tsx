'use client';

/**
 * Блоки time2fest.com для сторінки країни повного сайту (`CountryPrefest`) — окремим шматком `next/dynamic` (з SSR: крихти
 * й посилання на сусідів є в статичному HTML). Умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки:
 * пакувальник обчислює її під час збирання, тож демо й передстартова збірка шматка (і його стилів) не беруть — `null`.
 *
 * Кожен блок — у власній межі `Suspense` (`loading`): без неї `next/dynamic` з SSR не ставить межі, і шматок, що ще
 * вантажиться під час гідратації, тримає неґідратованою найближчу межу — `loading.tsx` сторінки, тобто всю сторінку. Перша ж
 * зміна контексту згори (час глядача) змушує React відкинути серверний HTML цієї межі й малювати її на клієнті: сторінка
 * блимала скелетоном, рядок країни з вкладками поясів знімався й ставився заново (i18n-e2e zone-pages, 2026-12-22). Тепер
 * так поводиться лише сам блок, решта сторінки гідратується на місці.
 */
import dynamic from 'next/dynamic';
import { memo } from 'react';

// Власна межа `Suspense` для блоку (див. вище; `next/dynamic` вимагає опції літералом); заповнювач порожній: крихти й
// сусіди вже є в HTML збірки, ряд дій і «Трансляції - очікуються» з’являються після гідратації.

const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

// Блоки — у `memo` (2026-12-23): сторінка країни перемальовується щосекунди (час), і кожен новий рендер блоку з ще не
// гідратованою межею (шматок у дорозі) React вважав оновленням межі — й, не маючи шматка, викидав її серверний HTML:
// крихти, ряд дій і картки зникали й поверталися (CLS 0.4–0.8 на телефоні з повільною мережею). Властивості блоків —
// рядки, числа й незмінні об'єкти набору, тож з `memo` межа не чіпається, доки не прийде шматок, і гідратується на місці.
// Шматок вантажиться, щойно виконується JS сторінки, а не коли React дійде до блоків.
const load = () => import('./CountryPrefest');
if (FULL && typeof window !== 'undefined') void load();

export const CountryPrefestCrumbsLazy = FULL
  ? memo(dynamic(() => import('./CountryPrefest').then((m) => m.CountryPrefestCrumbs), { loading: () => null }))
  : null;
export const CountryActionsLazy = FULL
  ? memo(dynamic(() => import('./CountryPrefest').then((m) => m.CountryActions), { loading: () => null }))
  : null;
export const ExpectedCardsLazy = FULL
  ? memo(dynamic(() => import('./CountryPrefest').then((m) => m.ExpectedCards), { loading: () => null }))
  : null;
export const CountryNeighboursLazy = FULL
  ? memo(dynamic(() => import('./CountryPrefest').then((m) => m.CountryNeighbours), { loading: () => null }))
  : null;
