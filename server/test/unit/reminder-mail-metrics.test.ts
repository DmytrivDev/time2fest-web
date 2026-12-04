/** SPEC-19 NFR-11: the reminder job emits `reminder.sent`, `reminder.refused`, `reminder.skipped-late` by name. */
import { describe, expect, it } from 'vitest';
import { runReminderMail, type ReminderDeps } from '../../src/notifications/reminderMail';
import type { MailService } from '../../src/mail/ports';
import type { MomentActionGroup } from '../../src/scheduler/ports';

const AT = 1_000_000_000_000;
const group = (over: Partial<MomentActionGroup> = {}): MomentActionGroup =>
  ({ action: 'notif-reminder-mail', at: AT, now: AT + 1000, lateMs: 1000, consequenceId: 'c', runEpoch: 0, moments: [{ kind: 'event-reminder', at: AT, eventId: 'e1', countryIso: 'fj' }], ...over }) as unknown as MomentActionGroup;

function harness(send: MailService['send']) {
  const lines: Record<string, unknown>[] = [];
  let pages = 0;
  const q = {
    async query(sql: string) {
      if (sql.includes('count(*)')) return { rows: [{ n: 1 }] };
      if (sql.includes('INSERT INTO reminder_mails')) return { rows: [{ ok: 1 }] };
      if (sql.includes('UPDATE reminder_mails')) return { rows: [] };
      pages += 1;
      return { rows: pages === 1 ? [{ subject_id: 's1', email: 'a@t2f.test', events: ['e1'], locale: 'en' }] : [] };
    },
  };
  const deps = {
    db: async () => q,
    mail: () => ({ send }) as unknown as MailService,
    from: () => 'T <x@t2f.test>',
    siteUrl: () => 'https://time2fest.com',
    unsubscribeKey: () => Buffer.alloc(32, 1),
    season: () => ({ currentKey: '2001-02', currentEndMs: AT * 2 }),
    countryOf: async () => () => ({ slug: 'fiji', name: { en: 'Fiji' } }),
    alarm: { raise: () => {} },
    log: { info: (f: Record<string, unknown>) => lines.push(f), warn: () => {}, error: () => {} },
  } as unknown as ReminderDeps;
  const names = () => lines.filter((l) => l.event === 'metric').map((l) => l.metric);
  return { deps, names };
}

describe('reminder metrics (NFR-11)', () => {
  it('a sent letter emits reminder.sent', async () => {
    const h = harness(async () => ({ ok: true, provider: 'primary' }) as never);
    await runReminderMail(group({ now: AT + 1000 }), h.deps);
    expect(h.names()).toContain('reminder.sent');
    expect(h.names()).not.toContain('reminder.refused');
  });
  it('a refused letter emits reminder.refused', async () => {
    const h = harness(async () => ({ ok: false, reason: 'unavailable' }));
    await runReminderMail(group(), h.deps);
    expect(h.names()).toContain('reminder.refused');
    expect(h.names()).not.toContain('reminder.sent');
  });
  it('a late run emits reminder.skipped-late', async () => {
    const h = harness(async () => ({ ok: true, provider: 'primary' }) as never);
    await runReminderMail(group({ lateMs: 400_000, now: AT + 400_000 }), h.deps);
    expect(h.names()).toEqual(['reminder.skipped-late']);
  });
});
