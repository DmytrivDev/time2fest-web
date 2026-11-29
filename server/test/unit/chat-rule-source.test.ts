/**
 * SPEC-15 W19 — the chat judges text only by `@time2fest/rules/text` (AC-4). No file under `server/src/chat` or
 * `server/src/domain/chat` defines a text limit or a link pattern; the send decision gives exactly the shared rule's
 * reason for the shared cases; the reply excerpt equals the site's `excerptOf` (AC-26).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as shared from '@time2fest/rules/text';
import { MAX_TEXT, textRulesFor } from '@time2fest/rules/text';
import { describe, expect, it } from 'vitest';
import { decideSend } from '../../src/domain/chat/sendDecision';
import { EXCERPT_MAX, excerptOf, normaliseText } from '../../src/domain/chat/text';

const SRC = join(__dirname, '../../src');
const DIRS = ['chat', 'domain/chat'];

function files(): { path: string; text: string }[] {
  return DIRS.flatMap((d) =>
    readdirSync(join(SRC, d))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => ({ path: `${d}/${f}`, text: readFileSync(join(SRC, d, f), 'utf8') })),
  );
}

describe('rule source (AC-4)', () => {
  it('no chat file defines a text limit or a link pattern', () => {
    const offenders: string[] = [];
    for (const { path, text } of files()) {
      if (/\b(MAX_TEXT|NICK_MIN|NICK_MAX|TOAST_MAX)\s*=/.test(text)) offenders.push(`${path}: text limit`);
      if (/https\?|www\\\.|t\\\.me|\[a-z0-9-\]\+\\\.\(?:?com/i.test(text)) offenders.push(`${path}: link pattern`);
      if (/\.length\s*>\s*200\b/.test(text)) offenders.push(`${path}: literal 200 limit`);
    }
    expect(offenders).toEqual([]);
  });

  it('text checks import the shared rules', () => {
    const text = readFileSync(join(SRC, 'domain/chat/text.ts'), 'utf8');
    expect(text).toMatch(/from '@time2fest\/rules\/text'/);
  });

  it('the send decision returns exactly the shared rule for the shared cases', () => {
    const cases = [
      '',
      '   ',
      'Привіт світ',
      'x'.repeat(MAX_TEXT),
      'x'.repeat(MAX_TEXT + 1),
      'дивіться www.spam.com зараз',
      'Пишіть мені: t.me/olena_ny 🎉',
      'go https://example.com',
      'Happy 2027, world ✨',
    ];
    for (const raw of cases) {
      const text = normaliseText(raw);
      const shared = textRulesFor('message', text);
      const got = decideSend({ chatOpen: true, banned: false, roomAllowed: true, text, nick: 'Tester', slowSeconds: 0, now: 0 });
      expect(got?.reason ?? null).toBe(shared?.reason ?? null);
    }
  });
});

describe('reply excerpt (AC-26)', () => {
  it('equals the site excerptOf: trimmed, spaces collapsed, <= 60 with an ellipsis', () => {
    expect(EXCERPT_MAX).toBe(60);
    expect(excerptOf('  short   text ')).toBe('short text');
    const long = 'a'.repeat(150);
    const e = excerptOf(long);
    expect(e).toHaveLength(60);
    expect(e.endsWith('…')).toBe(true);
    expect(excerptOf(`${'word '.repeat(20)}`)).toBe(`${'word '.repeat(12).slice(0, 59).trimEnd()}…`);
  });
});

describe('site/server parity by one source (A15-02)', () => {
  const ROOT = join(__dirname, '../../..');
  it('the server excerpt is the shared function itself', () => {
    expect(excerptOf).toBe(shared.excerptOf);
    expect(EXCERPT_MAX).toBe(shared.EXCERPT_MAX);
  });
  it('neither side defines its own excerpt or room-window rule', () => {
    const site = readFileSync(join(ROOT, 'lib/chat/send.ts'), 'utf8');
    expect(site).toMatch(/excerptOf[^;]*roomWriteAllowed as roomWriteRule[^;]*from '@time2fest\/rules\/text'/s);
    expect(site).not.toMatch(/function excerptOf|EXCERPT_MAX\s*=/);
    const limits = readFileSync(join(SRC, 'chat/limits.ts'), 'utf8');
    expect(limits).toMatch(/import \{ roomWriteAllowed as roomRule \} from '@time2fest\/rules\/text'/);
    for (const { path, text } of files()) {
      expect(text, path).not.toMatch(/function (excerptOf|roomAllowed|roomWriteAllowed)\b|EXCERPT_MAX\s*=/);
    }
  });
});
