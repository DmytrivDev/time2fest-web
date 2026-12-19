/**
 * Тексти PDF-сертифіката з наявних словників (SPEC-26): `gift.cert.*`, квиток — `pass.buy.ticket*`, що дає пас —
 * назви можливостей `pass.perks.*` (ті самі, що на сторінці паса). `t` — перекладач від кореня словника.
 */
import type { CertificateTexts } from './certificate';

export type RootTranslate = (key: string, values?: Record<string, string>) => string;

/** Можливості паса в сертифікаті — порядок як у «Що дає пас». */
export const CERT_PERKS = ['chat', 'schedule', 'quiet', 'chatx', 'card'] as const;

export function certificateTexts(t: RootTranslate, recipientName?: string): CertificateTexts {
  const name = recipientName?.trim();
  return {
    title: t('gift.cert.title'),
    hello: name ? t('gift.cert.hello', { name }) : t('gift.cert.helloNoName'),
    lead: t('gift.cert.lead'),
    ticketBrand: t('pass.buy.ticketBrand'),
    ticketName: t('pass.buy.ticketName'),
    ticketSeason: t('pass.buy.ticketSeason'),
    ticketYear: '2026/27',
    perksTitle: t('gift.cert.perksTitle'),
    perks: CERT_PERKS.map((k) => t(`pass.perks.${k}`)),
    wish: t('gift.cert.wish'),
    from: t('gift.cert.from'),
    howTitle: t('gift.cert.howTitle'),
    how: t('gift.cert.how'),
    once: t('gift.cert.once'),
  };
}
