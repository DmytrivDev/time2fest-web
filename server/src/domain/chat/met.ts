/**
 * "Met" messages (SPEC-15 AC-33, EC-6, [А10]), domain ring: pure. At the `event-stamp` instant (m + 15 s) of a
 * midnight moment the World room gets ONE `country-midnight` message with every country of the moment, and every
 * country room gets its own. `createdAt` = the instant; ids come from `metId(instant, room)`, so a retry or a
 * second node produces the same ids (AC-34). Hidden events and moments without a two-letter ISO are left out.
 */
import { metId } from './ids';

export type MetGender = 'm' | 'f' | 'n' | 'pl' | null;

/** The part of a season moment the grouping reads. */
export interface MetMoment {
  readonly eventId?: string;
  readonly countryIso?: string;
  readonly hidden?: boolean;
}

export interface MetMessage {
  id: string;
  room: string;
  createdAt: number;
  system: { kind: 'country-midnight'; countries: { iso: string; gender: MetGender }[]; eventIds: string[] };
}

/** Lateness beyond which the run is skipped (journal + `chat/system-refused`), AC-34. */
export const MET_LATE_MS = 300_000;

const ISO = /^[A-Z]{2}$/;
const GENDERS = new Set(['m', 'f', 'n', 'pl']);

/** A catalog `gender` value narrowed to the wire set; anything else is `null`. */
export function genderValue(raw: unknown): MetGender {
  return typeof raw === 'string' && GENDERS.has(raw) ? (raw as MetGender) : null;
}

/** True when a run this late must be skipped. */
export function metTooLate(lateMs: number): boolean {
  return lateMs > MET_LATE_MS;
}

/**
 * The messages of one instant `at`: World first, then one per country in the moments' order (C1). A country with
 * several events of the instant appears once, with all its event ids. No country → no message.
 */
export function metMessages(at: number, moments: readonly MetMoment[], genderOf: (iso: string) => MetGender): MetMessage[] {
  const byCountry = new Map<string, string[]>();
  for (const m of moments) {
    if (m.hidden === true) continue;
    const iso = typeof m.countryIso === 'string' ? m.countryIso.toUpperCase() : '';
    if (!ISO.test(iso)) continue;
    const ids = byCountry.get(iso) ?? [];
    if (typeof m.eventId === 'string' && m.eventId !== '' && !ids.includes(m.eventId)) ids.push(m.eventId);
    byCountry.set(iso, ids);
  }
  if (byCountry.size === 0) return [];
  const countries = [...byCountry.keys()].map((iso) => ({ iso, gender: genderOf(iso) }));
  const out: MetMessage[] = [
    {
      id: metId(at, 'world'),
      room: 'world',
      createdAt: at,
      system: { kind: 'country-midnight', countries, eventIds: [...byCountry.values()].flat() },
    },
  ];
  for (const c of countries) {
    const room = `country:${c.iso}`;
    out.push({ id: metId(at, room), room, createdAt: at, system: { kind: 'country-midnight', countries: [c], eventIds: [...(byCountry.get(c.iso) ?? [])] } });
  }
  return out;
}
