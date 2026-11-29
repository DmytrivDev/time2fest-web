/** SPEC-15 W24, AC-32, AC-51: the system-message interface publishes the six allowed kinds and refuses the rest. */
import { describe, expect, it } from 'vitest';
import { CHAT_SYSTEM_KINDS_ALLOWED, CHAT_SYSTEM_KINDS_REFUSED } from '@time2fest/contracts';
import type { ChatMessageRow, NewChatMessage } from '../../src/chat/ports';
import { createChatSystem, SystemKindRefused } from '../../src/chat/system';
import type { AlarmInput } from '../../src/ports';

const PAYLOADS: Record<string, Record<string, unknown>> = {
  'country-midnight': { countries: [{ iso: 'DE', gender: 'n' }], eventIds: ['de-berlin'] },
  'greetings-counter': { count: 5, flagCodes: ['de'], eventId: 'de-berlin' },
  'slow-mode': { seconds: 10 },
  'rating-leader': { eventId: 'de-berlin', city: 'Berlin', flagCode: 'de', score: 12 },
  announcement: { text: 'Hello' },
  'time-pending': { eventId: 'de-berlin' },
};

function harness() {
  const rows = new Map<string, ChatMessageRow>();
  const published: { room: string; ids: string[] }[] = [];
  const deleted: { room: string; id: string }[] = [];
  const alarms: AlarmInput[] = [];
  const db = {
    async query(text: string, values?: readonly unknown[]) {
      expect(text).toMatch(/^UPDATE chat_messages SET deleted_at/);
      const [id, at] = values as [string, number];
      const r = rows.get(id);
      if (!r || r.kind !== 'system' || r.deletedAt !== null) return { rows: [] };
      r.deletedAt = at;
      return { rows: [{ room: r.room }] };
    },
  };
  const system = createChatSystem({
    db: async () => db as never,
    messages: {
      async insert(_db, row: NewChatMessage) {
        const have = rows.get(row.id);
        if (have) return { row: have, created: false };
        const full: ChatMessageRow = { ...row, deletedAt: null, authorDeleted: false, publishedAt: null };
        rows.set(row.id, full);
        return { row: full, created: true };
      },
      async markSystemDeleted(_db, id: string, at: number) {
        const r = rows.get(id);
        if (!r || r.kind !== 'system' || r.deletedAt !== null) return null;
        r.deletedAt = at;
        return r.room;
      },
    },
    publisher: {
      async publishMessages(room, list) {
        published.push({ room, ids: list.map((r) => r.id) });
        return 'queued';
      },
      async publishDeleted(room, id) {
        deleted.push({ room, id });
        return 'queued';
      },
    },
    alarm: { raise: (a) => alarms.push(a) },
  });
  return { system, rows, published, deleted, alarms };
}

describe('chat system interface', () => {
  it('each allowed kind is stored as a system row and published once', async () => {
    const h = harness();
    for (const kind of CHAT_SYSTEM_KINDS_ALLOWED) {
      const id = `t:${kind}`;
      const r = await h.system.publishSystem({ room: 'world', kind, payload: PAYLOADS[kind] ?? {}, id, createdAt: 1000 });
      expect(r.created).toBe(true);
      expect(r.row).toMatchObject({ kind: 'system', room: 'world', subjectId: null, text: null, moderation: 'ok', createdAt: 1000 });
      expect(r.row.system?.kind).toBe(kind);
      expect('toast' in (r.row as object)).toBe(false);
    }
    expect(h.published.map((p) => p.ids[0])).toEqual(CHAT_SYSTEM_KINDS_ALLOWED.map((k) => `t:${k}`));
  });

  it('the same id again stores and publishes nothing new (AC-34)', async () => {
    const h = harness();
    const input = { room: 'country:DE', kind: 'country-midnight', payload: PAYLOADS['country-midnight'] ?? {}, id: 'met:1:country:DE', createdAt: 1 };
    expect((await h.system.publishSystem(input)).created).toBe(true);
    expect((await h.system.publishSystem(input)).created).toBe(false);
    expect(h.published).toHaveLength(1);
    expect(h.rows.size).toBe(1);
  });

  it.each(CHAT_SYSTEM_KINDS_REFUSED.map((k) => [k]))('refuses %s with SystemKindRefused and the chat/system-refused alarm', async (kind) => {
    const h = harness();
    await expect(h.system.publishSystem({ room: 'world', kind, payload: {}, id: `x:${kind}`, createdAt: 1 })).rejects.toBeInstanceOf(SystemKindRefused);
    expect(h.rows.size).toBe(0);
    expect(h.published).toEqual([]);
    expect(h.alarms).toEqual([{ level: 'log', source: 'chat', code: 'chat/system-refused', details: { kind, room: 'world' } }]);
  });

  it('refuses an unknown kind, an invalid room, a bad payload and a long id', async () => {
    const h = harness();
    await expect(h.system.publishSystem({ room: 'world', kind: 'poll', payload: {}, id: 'a', createdAt: 1 })).rejects.toBeInstanceOf(SystemKindRefused);
    await expect(h.system.publishSystem({ room: 'country:xx', kind: 'slow-mode', payload: { seconds: 1 }, id: 'a', createdAt: 1 })).rejects.toThrow(/room/);
    await expect(h.system.publishSystem({ room: 'world', kind: 'slow-mode', payload: { seconds: 'x' }, id: 'a', createdAt: 1 })).rejects.toThrow();
    await expect(h.system.publishSystem({ room: 'world', kind: 'slow-mode', payload: { seconds: 1, toast: true }, id: 'a', createdAt: 1 })).rejects.toThrow();
    await expect(h.system.publishSystem({ room: 'world', kind: 'slow-mode', payload: { seconds: 1 }, id: 'a'.repeat(65), createdAt: 1 })).rejects.toThrow(/id/);
    expect(h.rows.size).toBe(0);
  });

  it('removeSystem marks the row deleted once and publishes `deleted`', async () => {
    const h = harness();
    await h.system.publishSystem({ room: 'world', kind: 'announcement', payload: { text: 'Hi' }, id: 'ann:1', createdAt: 1 });
    expect(await h.system.removeSystem('ann:1', 50)).toBe(true);
    expect(await h.system.removeSystem('ann:1', 60)).toBe(false);
    expect(await h.system.removeSystem('missing', 60)).toBe(false);
    expect(h.rows.get('ann:1')?.deletedAt).toBe(50);
    expect(h.deleted).toEqual([{ room: 'world', id: 'ann:1' }]);
  });
});
