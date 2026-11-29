import { describe, expect, it, vi } from 'vitest';

/** SPEC-14 W3 / contract run: two copies of `endpoints/deps` in one process (Next bundles) share one presence boot id. */
describe('presence boot id', () => {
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
});
