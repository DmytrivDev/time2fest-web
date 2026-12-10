import { describe, expect, it } from 'vitest';
import { getData } from '@/lib/data/load';
import { notifItemText } from '@/lib/notifications/itemText';
import type { Notif } from '@/lib/api/contracts/notifications';

const jp = [...getData().eventsById.values()].find((e) => e.countryIso === 'JP')!;
const live = {
  id: 'n1',
  kind: 'live',
  at: 0,
  params: { eventId: jp.id, flagCode: 'JP', midnight: Date.parse('2027-01-01T00:00:00Z') },
} as unknown as Notif;

describe('SPEC-25 notification text by page locale (AC-33)', () => {
  it('same notification in uk and es', () => {
    const uk = notifItemText(live, 'uk');
    const es = notifItemText(live, 'es');
    expect(uk.title).toBe(es.title);
    expect(uk.params.country).toBe('Японія');
    expect(es.params.country).toBe('Japón');
    expect(String(uk.params.time)).toMatch(/^\d{2}:\d{2}$/);
    expect(es.params.time).toBeTypeOf('string');
    expect(es.params.city).toBe('Japón');
  });
});
