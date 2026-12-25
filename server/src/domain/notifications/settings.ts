/**
 * SPEC-19 W5 (AC-10, AC-17, [А1]): may an item of this kind be created for a person with these settings?
 * `pay` and `account` are service kinds: always created, whatever `enabled` and the toggles say. The other five need
 * `enabled` and their own toggle at the moment of the event; a suppressed item is never created later (no queue).
 */
import { DEFAULT_NOTIF_SETTINGS, NOTIF_STREAM_SWITCH, NOTIF_SWITCHES } from '@time2fest/contracts';
import type { NotifKind, NotifSettings, NotifStreamClass, NotifToggleKind } from '@time2fest/contracts';

const SERVICE_KINDS: readonly NotifKind[] = ['pay', 'account'];

export function isServiceKind(kind: NotifKind): boolean {
  return SERVICE_KINDS.includes(kind);
}

/** `stream` = the class of a `live` item about a stream on air: it needs its own switch as well. */
export function shouldCreate(settings: NotifSettings, kind: NotifKind, stream?: NotifStreamClass): boolean {
  if (isServiceKind(kind)) return true;
  return settings.enabled && settings.kinds[kind as NotifToggleKind] === true && (stream === undefined || settings.kinds[NOTIF_STREAM_SWITCH[stream]] === true);
}

export function isDefaultSettings(s: NotifSettings): boolean {
  return s.enabled === DEFAULT_NOTIF_SETTINGS.enabled && NOTIF_SWITCHES.every((k) => s.kinds[k] === DEFAULT_NOTIF_SETTINGS.kinds[k]);
}
