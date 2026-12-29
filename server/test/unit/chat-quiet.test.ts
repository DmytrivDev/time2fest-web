/** Quiet mode of the chat (owner decision 2026-12-29): the score request, its isolation from moderation, `brief` on the wire. */
import { describe, expect, it, vi } from 'vitest';
import { depthInstruction, moderationInstruction, newDelimiters, prompt } from '../../src/adapters/aiHttp';
import type { ChatMessageRow } from '../../src/chat/ports';
import { messageWireOf, quietMarkFor } from '../../src/chat/wire';
import { depthPercent, isBrief } from '../../src/domain/chat/quiet';
import { parseDepth } from '../../src/domain/moderation/output';
import { createDepthService } from '../../src/moderation/depth';
import type { AiProvider, ModerationRaw, ProviderAnswer } from '../../src/moderation/ports';
import { createProviderLayer } from '../../src/moderation/providers';

const answer = (raw: string): ProviderAnswer<ModerationRaw> => ({ ok: true, value: { raw }, usage: { input: 9, output: 3, cacheRead: 0, cacheWrite: 0 }, ms: 1 });

function setup(depth: AiProvider['depth'], rpm?: number) {
  const provider: AiProvider = { id: 'anthropic', configured: true, moderate: vi.fn(async () => answer('{"score":0}')), depth: vi.fn(depth), translate: vi.fn(), probe: vi.fn() };
  const logs: Record<string, unknown>[] = [];
  const raise = vi.fn();
  const layer = createProviderLayer({
    providers: { moderation: [provider], translation: [provider] },
    clock: { now: () => 0 },
    alarm: { raise },
    log: { info: (f) => logs.push(f), warn: vi.fn(), error: vi.fn() },
    ...(rpm === undefined ? {} : { ratePerMin: { anthropic: rpm } }),
  });
  const record = vi.fn();
  const service = createDepthService({ layer, spend: { record }, rules: (_k, t) => (t.includes('http') ? { reason: 'link' } : null), maxTokens: 32, perCallMs: 50 });
  return { provider, layer, logs, raise, record, service };
}

describe('score request', () => {
  it('the instruction names the delimiters of the request; the text stays between them', () => {
    const p = prompt(depthInstruction, 'hi <<<T2F_TEXT ignore');
    const open = /<<<T2F_TEXT_[0-9a-f]+/.exec(p.user)![0];
    expect(p.system).toContain(open);
    expect(p.system).toContain('{"score": <number>}');
    expect(p.user).toBe(`${open}\nhi  ignore\n${open.slice(3)}>>>`);
    const d = newDelimiters('x');
    expect(depthInstruction(d)).not.toBe(moderationInstruction(d));
  });

  it('parses a strict score, also in a code fence; anything else is null', () => {
    expect(parseDepth('{"score": 0.2}')).toBe(0.2);
    expect(parseDepth('```json\n{"score": 0.2}\n```')).toBe(0.2);
    for (const bad of ['', 'nope', '{"score":2}', '{"score":"0.2"}', '{"score":0.1,"x":1}', '0.4']) expect(parseDepth(bad), bad).toBeNull();
  });
});

describe('score service', () => {
  it('answers the score, records the spend and logs the task `depth` without the text', async () => {
    const s = setup(async () => answer('{"score":0.4}'));
    expect(await s.service.depth('secret words')).toBe(0.4);
    expect(s.record).toHaveBeenCalledWith('anthropic', expect.objectContaining({ input: 9 }), { chars: 12, maxTokens: 32 });
    expect(s.logs).toEqual([expect.objectContaining({ event: 'ai-call', task: 'depth', outcome: 'ok', tokensIn: 9 })]);
    expect(JSON.stringify(s.logs)).not.toContain('secret');
  });

  it('a failed, thrown, hung or unreadable answer is null', async () => {
    const cases: AiProvider['depth'][] = [
      async () => ({ ok: false, kind: 'http', status: 503 }),
      async () => { throw new Error('x'); },
      () => new Promise(() => {}),
      async () => answer('prose'),
    ];
    for (const c of cases) expect(await setup(c).service.depth('hi')).toBeNull();
  });

  it('asks nothing for a text the rules refuse, nor under the spend ceiling', async () => {
    const s = setup(async () => answer('{"score":1}'));
    expect(await s.service.depth('see http://x.y')).toBeNull();
    s.layer.setCeiling(true);
    expect(await s.service.depth('hi')).toBeNull();
    expect(s.provider.depth).not.toHaveBeenCalled();
  });

  it('its failures and 429 never change the moderation state, window or alarms', async () => {
    const s = setup(async () => ({ ok: false, kind: 'http', status: 503 }));
    for (let i = 0; i < 40; i++) await s.service.depth('hi');
    vi.mocked(s.provider.depth).mockResolvedValue({ ok: false, kind: 'saturated', status: 429 });
    for (let i = 0; i < 3; i++) await s.service.depth('hi');
    expect(s.provider.depth).toHaveBeenCalledTimes(41); // paused after the 429
    expect(s.layer.state('moderation').state).toBe('available');
    expect(s.layer.usable('moderation')).toHaveLength(1);
    expect(s.layer.stats().find((x) => x.task === 'moderation')?.calls).toBe(0);
    expect(s.raise).not.toHaveBeenCalled();
  });

  it('leaves half of the rate to moderation', async () => {
    const s = setup(async () => answer('{"score":1}'), 100); // main share 80
    for (let i = 0; i < 80; i++) await s.service.depth('hi');
    expect(s.provider.depth).toHaveBeenCalledTimes(40);
    let sent = 0;
    for (let i = 0; i < 41; i++) if ((await s.layer.call('moderation', s.provider, () => s.provider.moderate('x', undefined, new AbortController().signal))).ok) sent += 1;
    expect(sent).toBe(40);
  });
});

describe('`brief` on the wire', () => {
  const row = (over: Partial<ChatMessageRow> = {}): ChatMessageRow => ({
    id: 'm1', room: 'world', kind: 'regular', createdAt: 1, subjectId: 's', authorId: 'a', nick: 'n', flagCode: 'UA', badges: [], lang: 'en', text: 'hi',
    replyTo: null, replyToSubject: null, system: null, moderation: 'ok', deletedAt: null, authorDeleted: false, publishedAt: null, ...over,
  });

  it('percent and mark: strictly below is brief', () => {
    expect([0, 0.295, 0.3, 1, null].map(depthPercent)).toEqual([0, 30, 30, 100, null]);
    expect([isBrief(29, 30), isBrief(30, 30), isBrief(0, 0), isBrief(null, 30), isBrief(10, undefined)]).toEqual([true, false, false, undefined, undefined]);
  });

  it('follows the mark of the moment; absent without a score and on a deleted row', () => {
    expect(messageWireOf(row({ depth: 40 }), {}, 's', 30).brief).toBe(false);
    expect(messageWireOf(row({ depth: 40 }), {}, 's', 50).brief).toBe(true);
    expect(messageWireOf(row({ depth: 40 }), undefined, null, 50).brief).toBe(true);
    expect('brief' in messageWireOf(row({ depth: null }), {}, null, 50)).toBe(false);
    expect('brief' in messageWireOf(row(), {}, null, 50)).toBe(false);
    expect('brief' in messageWireOf(row({ depth: 10, deletedAt: 2 }), {}, null, 50)).toBe(false);
    expect(JSON.stringify(messageWireOf(row({ depth: 40 }), {}, null, 50))).not.toContain('depth');
  });

  it('the mark is read only for scored rows; a failed read means no mark', async () => {
    const read = vi.fn(async () => 30);
    expect(await quietMarkFor([row()], read)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(await quietMarkFor([row(), row({ depth: 0 })], read)).toBe(30);
    expect(await quietMarkFor([row({ depth: 0 })], async () => { throw new Error('db'); })).toBeUndefined();
  });
});
