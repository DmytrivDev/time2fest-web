/** Owner decision 2026-12-30: comments of the project's own account are never moderated; everybody else still is. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chatOf } from '../../src/endpoints/deps';
import { buildChatHarness, chatGuest, cleanSubjects, eventsOf, send, type ChatHarness } from './chat-support';

const started = new Date();
const made: string[] = [];
let c: ChatHarness;

beforeAll(async () => {
  c = await buildChatHarness();
  c.setChatModeration({ holdNewAuthorsRooms: ['world'], newAuthorMessages: 3 });
}, 60_000);

afterAll(async () => {
  await cleanSubjects(c, made, started);
  await c.pool.end();
  await c.close();
});

it('a new owner account in a hold room is shown at once and no AI is asked; another person is refused', { timeout: 30_000 }, async () => {
  const owner = await chatGuest(c, 'own', made);
  const other = await chatGuest(c, 'oth', made);
  // Read once, when the first message builds the send service.
  Object.assign(c.h.deps.env.vars as Record<string, unknown>, { T2F_OWNER_USER_ID: owner.subject });
  c.setVerdict('block');
  await c.advance(3_000);
  const mine = await send(c, owner, { room: 'world', text: 'get the pass on our site' });
  expect(mine.value).toMatchObject({ moderation: 'ok' });
  expect(c.verdicts.some((v) => v.text === 'get the pass on our site')).toBe(false);
  await chatOf(c.h.deps).publisher.settled();
  expect(eventsOf(c, mine.value!.id).filter((e) => e.classKey !== 'user')).toHaveLength(1);

  await c.advance(3_000);
  const theirs = await send(c, other, { room: 'country:PL', text: 'get the pass on my site' });
  expect(theirs.value).toMatchObject({ moderation: 'hidden' });
});
