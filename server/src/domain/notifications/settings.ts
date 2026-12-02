/**
 * SPEC-19 W5 (AC-10, AC-17, [А1]): may an item of this kind be created for a person with these settings?
 * `pay` and `account` are service kinds: always created, whatever `enabled` and the toggles say. The other five need
 * `enabled` and their own toggle at the moment of the event; a suppressed item is never created later (no queue).
 */
import { DEFAULT_NOTIF_SETTINGS, NOTIF_TOGGLE_KINDS } from '@time2fest/contracts';
import type { NotifKind, NotifSettings, NotifToggleKind } from '@time2fest/contracts';

const SERVICE_KINDS: readonly NotifKind[] = ['pay', 'account'];

export function isServiceKind(kind: NotifKind): boolean {
  return SERVICE_KINDS.includes(kind);
}

export function shouldCreate(settings: NotifSettings, kind: NotifKind): boolean {
  if (isServiceKind(kind)) return true;
  return settings.enabled && settings.kinds[kind as NotifToggleKind] === true;
}

export function isDefaultSettings(s: NotifSettings): boolean {
  return s.enabled === DEFAULT_NOTIF_SETTINGS.enabled && NOTIF_TOGGLE_KINDS.every((k) => s.kinds[k] === DEFAULT_NOTIF_SETTINGS.kinds[k]);
}
