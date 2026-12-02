/**
 * Text of a bell item, built on the client from the data the wire carries (SPEC-19 [А2]): message keys under
 * `notif.items.<kind>…` plus ICU params. Names of countries come from the catalog (uk) or `Intl.DisplayNames` (other
 * languages); the catalog has Ukrainian city names only, so in other languages the place is the country.
 * An event missing from the catalog gets the generic text of the kind (no names). Pure: no hooks.
 */
import { getData } from '@/lib/data/load';
import { formatClock } from '@/lib/i18n/time';
import type { Notif } from '@/lib/api/contracts/notifications';

export interface NotifItemText {
  /** Key prefix of the item under `notif.items`; `title`, `text` and `action` follow. */
  title: string;
  text: string;
  action: string;
  params: Record<string, string | number>;
}

const REFUND_REASONS = ['pass-owned', 'mismatch', 'account-deleted'];

function countryName(iso: string, locale: string): string {
  const uk = getData().countriesByIso.get(iso)?.name.uk ?? '';
  if (locale === 'uk') return uk;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(iso.toUpperCase()) || uk;
  } catch {
    return uk;
  }
}

function keys(prefix: string, titleText = prefix): Pick<NotifItemText, 'title' | 'text' | 'action'> {
  return { title: `${titleText}.title`, text: `${titleText}.text`, action: `${prefix}.action` };
}

export function notifItemText(n: Notif, locale: string): NotifItemText {
  switch (n.kind) {
    case 'live':
    case 'stamp': {
      const data = getData();
      const event = data.eventsById.get(n.params.eventId);
      const country = countryName(n.params.flagCode, locale);
      if (!event || !country) return { ...keys(n.kind, `${n.kind}.generic`), params: {} };
      const city = (locale === 'uk' && data.citiesById.get(event.cityId)?.name.uk) || country;
      const params: Record<string, string | number> = n.kind === 'live' ? { city, country, time: formatClock(n.params.midnight, { locale }) } : { city, country };
      return { ...keys(n.kind), params };
    }
    case 'goal':
      return { ...keys(`goal.${n.params.what}`), params: { count: n.params.count } };
    case 'streak':
      return { ...keys('streak'), params: { count: n.params.count } };
    case 'reply':
      return { ...keys('reply'), params: { nick: n.params.nick, text: n.params.text } };
    case 'pay': {
      const { change, reason } = n.params;
      const k = change === 'refund-started' ? `pay.refund-started.${reason && REFUND_REASONS.includes(reason) ? reason : 'other'}` : `pay.${change}`;
      return { ...keys(k), params: {} };
    }
    case 'account':
      return { ...keys(`account.${n.params.action}`), params: {} };
  }
}
