/** Тостів цього сезону немає (рішення 2026-11-26): тексти тостів не їдуть у браузер — ключі є, значення порожні. */
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import { TOASTS_ON } from '@/lib/toast/enabled';
import { withoutToastTexts } from '@/lib/toast/messages';

describe.skipIf(TOASTS_ON)('withoutToastTexts', () => {
  it.each([
    ['uk', uk],
    ['en', en],
  ])('%s: у даних немає слів «тост» / «toast»; інші тексти й ключі на місці', (_l, messages) => {
    const out = withoutToastTexts(messages);
    const values = JSON.stringify(out, (k, v) => v).replace(/"[^"]*":/g, '');
    expect(values).not.toMatch(/тост|toast|brindis/i);
    expect((out as typeof uk).toast.phrases.one).toBe('');
    expect((out as typeof uk).header.toast).toBe('');
    expect((out as typeof uk).header.passFull).toBe((messages as typeof uk).header.passFull);
    // Оригінал не змінено.
    expect((messages as typeof uk).header.toast).not.toBe('');
  });
});
