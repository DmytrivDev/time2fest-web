import { describe, expect, it, vi } from 'vitest';

/** SPEC-14 W3 / contract run: two copies of `endpoints/deps` in one process (Next bundles) share one presence boot id. */
// Cold imports of the whole deps graph take seconds on a loaded machine.
describe('presence boot id', { timeout: 30_000 }, () => {
  it('is the same in every module copy of one process', async () => {
    vi.resetModules();
    const a = await import('../../src/endpoints/deps');
    vi.resetModules();
    const b = await import('../../src/endpoints/deps');
    expect(a).not.toBe(b);
    expect(a.bootIdOf('presence')).toBe(b.bootIdOf('presence'));
    expect(a.bootIdOf('presence')).not.toBe(a.bootIdOf('other'));
  });

  it('SPEC-16: the chat node id is one per process too (route chunk and ticker chunk)', async () => {
    vi.resetModules();
    const a = await import('../../src/endpoints/deps');
    vi.resetModules();
    const b = await import('../../src/endpoints/deps');
    expect(a.CHAT_BOOT_ID).toBe(b.CHAT_BOOT_ID);
    expect(a.CHAT_BOOT_ID).toBe(a.bootIdOf('chat'));
  });

  it('P4b: every module copy builds one chat services object per deps (route marks reach the ticker)', async () => {
    vi.resetModules();
    const a = await import('../../src/endpoints/deps');
    vi.resetModules();
    const b = await import('../../src/endpoints/deps');
    const log = { info() {}, warn() {}, error() {} };
    const deps = { env: { class: 'test', vars: {} }, clock: { now: () => 0 }, log, alarm: { raise() {} } } as unknown as Parameters<typeof a.chatOf>[0];
    const chat = a.chatOf(deps);
    expect(b.chatOf(deps)).toBe(chat);
    expect(b.chatOf(deps).updates).toBe(chat.updates);
  });

  it('P4b: fault switches are one per process', async () => {
    vi.resetModules();
    const a = await import('../../src/chat/faults');
    const p = await import('../../src/presence/faults');
    vi.resetModules();
    const b = await import('../../src/chat/faults');
    const q = await import('../../src/presence/faults');
    expect(b.chatFaults).toBe(a.chatFaults);
    expect(q.presenceFaults).toBe(p.presenceFaults);
  });
});
