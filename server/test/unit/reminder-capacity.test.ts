/** SPEC-19 W50 (NFR-7): the pure reminder-mail capacity estimate and the template's unit-level facts. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CAPACITY_FACTOR, isCapacityShort, reminderRoomLeft } from '../../src/domain/notifications/capacity';
import { unsubscribeKeyOf } from '../../src/domain/notifications/unsubscribe';
import { reminderMail, reminderMailId } from '../../src/mail/templates/reminder';

const KEY = unsubscribeKeyOf('test-secret');

describe('reminder capacity', () => {
  it('room left is 80 % of the ceiling minus what was sent, never negative', () => {
    expect(reminderRoomLeft({ sent: 0, ceiling: 100 })).toBe(80);
    expect(reminderRoomLeft({ sent: 20, ceiling: 100 })).toBe(60);
    expect(reminderRoomLeft({ sent: 95, ceiling: 100 })).toBe(0);
  });

  it('alarms below 3x the estimate (ceiling 100, estimate 40 → 80 < 120), not at or above it', () => {
    expect(CAPACITY_FACTOR).toBe(3);
    expect(isCapacityShort(40, { sent: 0, ceiling: 100 })).toBe(true);
    expect(isCapacityShort(27, { sent: 0, ceiling: 100 })).toBe(true); // 80 < 81
    expect(isCapacityShort(26, { sent: 0, ceiling: 100 })).toBe(false); // 80 >= 78
    expect(isCapacityShort(10, { sent: 0, ceiling: 100 })).toBe(false);
    expect(isCapacityShort(0, { sent: 99, ceiling: 100 })).toBe(false);
  });
});

describe('reminder mail template', () => {
  const base = { id: reminderMailId(KEY, 's1', '2026-27', 1), from: 'Time2Fest <x@mail.time2fest.com>', to: 'a@t2f.test', events: [{ name: 'Fiji', url: 'https://time2fest.com/country/fiji/?e=ev1', iso: 'FJ' }], unsubscribeUrl: 'https://time2fest.com/api/unsubscribe/reminders?t=abc', siteUrl: 'https://time2fest.com' };

  it('has the one-click headers, class reminder, an unsubscribe link and no account data, in four locales', () => {
    for (const locale of ['uk', 'en', 'es', 'fr'] as const) {
      const m = reminderMail({ ...base, locale });
      expect(m.class).toBe('reminder');
      expect(m.headers['List-Unsubscribe']).toBe(`<${base.unsubscribeUrl}>`);
      expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
      expect(m.text).toContain(base.unsubscribeUrl);
      expect(m.text).toContain('Fiji');
      expect(m.html).toContain(`lang="${locale}"`);
      expect(m.text).not.toContain('s1');
    }
    expect(reminderMail({ ...base, locale: 'xx' }).subject).toContain('15 minutes');
  });

  it('the id is stable per (account, season, midnight) and hides the subject', () => {
    expect(reminderMailId(KEY, 's1', '2026-27', 1)).toBe(reminderMailId(KEY, 's1', '2026-27', 1));
    expect(reminderMailId(KEY, 's1', '2026-27', 1)).not.toBe(reminderMailId(KEY, 's1', '2026-27', 2));
    expect(reminderMailId(KEY, 's1', '2026-27', 1)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('the id is a keyed hash: not a plain hash of the subject, and another key gives another id', () => {
    const id = reminderMailId(KEY, 's1', '2026-27', 1);
    const plain = createHash('sha256').update('reminder:s1:2026-27:1').digest('hex');
    const plainSubject = createHash('sha256').update('s1').digest('hex');
    const flat = id.replace(/-/g, '');
    expect(flat).not.toBe(plain.slice(0, 32));
    expect(id).not.toContain('s1');
    expect(flat).not.toContain(plainSubject.slice(0, 8));
    expect(reminderMailId(unsubscribeKeyOf('other'), 's1', '2026-27', 1)).not.toBe(id);
    expect(reminderMail({ ...base, id, locale: 'en' }).headers['Message-ID']).toBe(`<${id}@mail.time2fest.com>`);
  });
});
