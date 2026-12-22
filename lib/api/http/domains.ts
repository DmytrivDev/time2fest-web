/**
 * Домени з адаптером `http`. Без імпортів значень: список читає й `next.config.ts` (розклад інтеграційної збірки).
 * `httpFactories` (`./index.ts`) типізовано цим списком — розійтися вони не можуть.
 */
import type { ServiceName } from '../services';

export const HTTP_DOMAINS = ['auth', 'catalog', 'chat', 'checkout', 'live', 'notifications', 'passport', 'profile', 'rating', 'site', 'streamers', 'toasts'] as const satisfies readonly ServiceName[];

export type HttpDomain = (typeof HTTP_DOMAINS)[number];
