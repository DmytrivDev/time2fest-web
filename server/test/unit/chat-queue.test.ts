/** SPEC-16 W24 — pure owner-queue rules (AC-11, AC-31, AC-32). */
import { describe, expect, it } from 'vitest';
import { neverShown, orderQueue, projectItem, queueStep, reviewDue, reviewDueBefore, type QueueItemLike } from '../../src/domain/chat/queue';

const item = (over: Partial<QueueItemLike> = {}): QueueItemLike => ({ messageId: 'm1', room: 'world', kind: 'report', state: 'open', reporters: 1, firstAt: 1_000, lastAt: 2_000, ...over });
const shown = { moderation: 'ok' as const, deletedAt: null, heldAt: null, publishedAt: 5 };

describe('owner queue rules', () => {
  it('AC-31: order is reporters desc, then lastAt desc, then id', () => {
    const sorted = orderQueue([
      item({ messageId: 'a', reporters: 1, lastAt: 9 }),
      item({ messageId: 'b', reporters: 3, lastAt: 1 }),
      item({ messageId: 'c', reporters: 1, lastAt: 10 }),
      item({ messageId: 'd', reporters: 1, lastAt: 10 }),
    ]);
    expect(sorted.map((i) => i.messageId)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('AC-31: the projection has the listed fields only — no reporter or author ids', () => {
    const p = projectItem(item({ kind: 'held', state: 'auto-hidden' }), { text: 'hi', nick: 'N', flagCode: 'UA', deletedAt: null, ...{ subjectId: 's', authorId: 'a' } } as never);
    expect(Object.keys(p).sort()).toEqual(['firstAt', 'flagCode', 'kind', 'lastAt', 'messageId', 'nick', 'reporters', 'room', 'state', 'text']);
    expect(p).toMatchObject({ text: 'hi', nick: 'N', flagCode: 'UA', kind: 'held', state: 'auto-hidden' });
    expect(projectItem(item(), null)).toMatchObject({ text: null, nick: null, flagCode: null });
    expect(projectItem(item(), { text: 'x', nick: 'n', flagCode: 'PL', deletedAt: 3 })).toMatchObject({ text: null, nick: null });
  });

  it('AC-11: review is due after reviewHoldMinutes of server time, not before; a clock behind firstAt is not due', () => {
    expect(reviewDue(0, 10 * 60_000 - 1, 10)).toBe(false);
    expect(reviewDue(0, 10 * 60_000, 10)).toBe(true);
    expect(reviewDue(5_000, 1_000, 1)).toBe(false);
    expect(reviewDueBefore(10 * 60_000, 10)).toBe(0);
  });

  it('AC-32: any action on a closed item is a no-op', () => {
    for (const a of ['restore', 'hide', 'dismiss'] as const) expect(queueStep('closed', a, shown)).toEqual({ kind: 'noop' });
  });

  it('AC-32: dismiss closes without touching the message; a deleted or erased message is only closed', () => {
    expect(queueStep('open', 'dismiss', shown)).toEqual({ kind: 'close' });
    expect(queueStep('open', 'hide', { ...shown, deletedAt: 9 })).toEqual({ kind: 'close' });
    expect(queueStep('auto-hidden', 'restore', null)).toEqual({ kind: 'close' });
  });

  it('[А19]: dismiss of a report item on a shown message sets the count base; other dismisses only close', () => {
    expect(queueStep('open', 'dismiss', shown, 'report')).toEqual({ kind: 'dismiss-shown' });
    expect(queueStep('open', 'dismiss', { moderation: 'held', deletedAt: null, heldAt: 1, publishedAt: null }, 'held')).toEqual({ kind: 'close' });
    expect(queueStep('auto-hidden', 'dismiss', { ...shown, moderation: 'hidden' }, 'report')).toEqual({ kind: 'close' });
    expect(queueStep('open', 'dismiss', { ...shown, deletedAt: 9 }, 'report')).toEqual({ kind: 'close' });
    expect(queueStep('closed', 'dismiss', shown, 'report')).toEqual({ kind: 'noop' });
  });

  it('AC-32: restore — held → release; auto-hidden never shown → release; hidden after shown → restore-shown; ok → close', () => {
    expect(queueStep('open', 'restore', { moderation: 'held', deletedAt: null, heldAt: 1, publishedAt: null })).toEqual({ kind: 'release-held' });
    expect(queueStep('auto-hidden', 'restore', { moderation: 'hidden', deletedAt: null, heldAt: 1, publishedAt: null })).toEqual({ kind: 'release-hidden' });
    expect(queueStep('auto-hidden', 'restore', { moderation: 'hidden', deletedAt: null, heldAt: null, publishedAt: 5 })).toEqual({ kind: 'restore-shown' });
    expect(queueStep('open', 'restore', { moderation: 'hidden', deletedAt: null, heldAt: 1, publishedAt: 7 })).toEqual({ kind: 'restore-shown' });
    expect(queueStep('open', 'restore', shown)).toEqual({ kind: 'close' });
  });

  it('AC-32, AC-19: hide — shown → hide-shown; held → hide-held; already hidden → close', () => {
    expect(queueStep('open', 'hide', shown)).toEqual({ kind: 'hide-shown' });
    expect(queueStep('open', 'hide', { moderation: 'held', deletedAt: null, heldAt: 1, publishedAt: null })).toEqual({ kind: 'hide-held' });
    expect(queueStep('auto-hidden', 'hide', { moderation: 'hidden', deletedAt: null, heldAt: 1, publishedAt: null })).toEqual({ kind: 'close' });
  });

  it('neverShown: held and never published only', () => {
    expect(neverShown({ heldAt: 1, publishedAt: null })).toBe(true);
    expect(neverShown({ heldAt: 1, publishedAt: 2 })).toBe(false);
    expect(neverShown({ heldAt: null, publishedAt: null })).toBe(false);
    expect(neverShown({ publishedAt: null })).toBe(false);
  });
});
