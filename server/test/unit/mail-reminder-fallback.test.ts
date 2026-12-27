/** The test site has no real primary channel: a reminder letter may take the fallback there, and only there (AC-61). */
import { expect, it } from 'vitest';
import type { MailMessage } from '../../src/mail/ports';
import { createMailService } from '../../src/mail/service';
import { createMemoryStore } from '../../src/adapters/redis';

const letter = { class: 'reminder', from: 'a@time2fest.com', to: 'b@example.com', subject: 's', text: 't', html: 'h' } as unknown as MailMessage;
const run = async (reminderFallback?: boolean) => {
  let fallback = 0;
  const service = createMailService({
    primary: { send: async () => ({ ok: false, err: Object.assign(new Error('x'), { code: 'ESOCKET' }) as never }) },
    fallback: { send: async () => ((fallback += 1), { ok: true }) },
    store: createMemoryStore({ now: () => Date.now() }),
    alarm: { raise: () => undefined },
    clock: { now: () => Date.UTC(2026, 11, 31, 12) },
    ceilings: { primary: 100, fallback: 10 },
    ...(reminderFallback === undefined ? {} : { reminderFallback }),
  });
  return { ok: (await service.send(letter)).ok, fallback };
};

it('a reminder with a dead primary: the fallback on the test site, a refusal everywhere else', async () => {
  expect(await run(true)).toEqual({ ok: true, fallback: 1 });
  expect(await run(false)).toEqual({ ok: false, fallback: 0 });
  expect(await run()).toEqual({ ok: false, fallback: 0 });
});
