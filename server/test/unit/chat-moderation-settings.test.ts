/** SPEC-16 AC-25: chat moderation settings parse (defaults, bounds), global fields and the 10 s adapter cache. */
import { CHAT_MODERATION_DEFAULTS } from '@time2fest/contracts';
import { describe, expect, it } from 'vitest';
import { createPayloadChatModerationSettings } from '../../src/adapters/payloadChatModerationSettings';
import { CHAT_MODERATION_BOUNDS, parseChatModeration } from '../../src/domain/chat/moderationSettings';
import { chatModerationSettings } from '../../src/globals/chatModerationSettings';

describe('parseChatModeration', () => {
  it('empty and absent fields take the defaults', () => {
    expect(parseChatModeration({})).toEqual({ ok: true, value: { ...CHAT_MODERATION_DEFAULTS } });
    expect(parseChatModeration(null)).toEqual({ ok: true, value: { ...CHAT_MODERATION_DEFAULTS } });
    expect(parseChatModeration({ reportLimit: null })).toMatchObject({ ok: true });
  });

  it('keeps valid values, including the edges of every bound', () => {
    for (const [key, [min, max]] of Object.entries(CHAT_MODERATION_BOUNDS)) {
      for (const n of [min, max]) expect(parseChatModeration({ [key]: n })).toMatchObject({ ok: true, value: { [key]: n } });
    }
    expect(parseChatModeration({ holdNewAuthorsRooms: ['world', 'country:UA'] })).toMatchObject({ ok: true, value: { holdNewAuthorsRooms: ['world', 'country:UA'] } });
  });

  it('names every failing field', () => {
    const res = parseChatModeration({ newAuthorMessages: 0, spikePerMinute: 49, reviewHoldMinutes: 121, reportLimit: 1.5, holdNewAuthorsRooms: [''], nightReportHide: '3' });
    expect(res).toEqual({ ok: false, failing: expect.arrayContaining(['newAuthorMessages', 'spikePerMinute', 'reviewHoldMinutes', 'reportLimit', 'holdNewAuthorsRooms', 'nightReportHide']) });
    expect(res.ok ? [] : res.failing).toHaveLength(6);
  });

  it('has no translateLimit (OQ-2)', () => {
    expect(Object.keys(CHAT_MODERATION_DEFAULTS)).not.toContain('translateLimit');
    expect((chatModerationSettings.fields as { name: string }[]).map((f) => f.name)).not.toContain('translateLimit');
  });
});

describe('global chat-moderation-settings', () => {
  it('has a defaultValue equal to the contract default for every setting, read-only in admin', () => {
    const fields = chatModerationSettings.fields as { name: string; defaultValue?: unknown; admin?: { readOnly?: boolean } }[];
    for (const [k, v] of Object.entries(CHAT_MODERATION_DEFAULTS)) {
      const f = fields.find((x) => x.name === k);
      expect(f?.defaultValue, k).toEqual(v);
      expect(f?.admin?.readOnly, k).toBe(true);
    }
  });
});

describe('adapter cache', () => {
  it('reads once within 10 s, again after; out-of-bounds stored fields fall back to defaults', async () => {
    let now = 1_000;
    let reads = 0;
    const doc = { reportLimit: 500, nightReportHide: 4 };
    const payload = { findGlobal: async () => (reads++, doc) } as never;
    const src = createPayloadChatModerationSettings({ payload: async () => payload, clock: { now: () => now } });
    const first = await src.read();
    expect(first.reportLimit).toBe(CHAT_MODERATION_DEFAULTS.reportLimit);
    expect(first.nightReportHide).toBe(4);
    now += 9_999;
    await src.read();
    expect(reads).toBe(1);
    now += 1;
    await src.read();
    expect(reads).toBe(2);
  });
});
