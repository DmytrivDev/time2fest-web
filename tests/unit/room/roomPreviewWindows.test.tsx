/** Вікна-сцени порожньої кімнати: 4 (телефон 2) вікна з прапором і назвою, сцена відліку, без плеєра й без дій. */
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { RoomPreviewWindows } from '@/components/room/parts/RoomPreviewWindows';
import { getData } from '@/lib/data/load';
import messages from '@/messages/uk.json';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { TimeMachine } from '@/lib/time/timeMachine';

const data = getData();
const first = Math.min(...data.zones.map((z) => z.midnightMs));

function renderIt(phone: boolean) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages as never} onError={() => undefined}>
      <TimeProvider source={new TimeMachine({ at: first - 7 * 86_400_000, speed: 0 })}>
        <RoomPreviewWindows data={data} now={first - 7 * 86_400_000} phone={phone} />
      </TimeProvider>
    </NextIntlClientProvider>,
  );
}

describe('RoomPreviewWindows', () => {
  it('десктоп: 4 вікна найближчих поясів, inert, без iframe', () => {
    const { container } = renderIt(false);
    const wins = container.querySelectorAll('[data-room-preview]');
    expect(wins).toHaveLength(4);
    wins.forEach((w) => expect(w.hasAttribute('inert')).toBe(true));
    expect(container.querySelectorAll('[data-room-window]')).toHaveLength(4);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.textContent).toContain('Окленд');
    // Сцена - не ефір: значка «Наживо» на вікні немає.
    expect(container.textContent).not.toContain('Наживо');
  });
  it('телефон: 2 вікна', () => {
    const { container } = renderIt(true);
    expect(container.querySelectorAll('[data-room-preview]')).toHaveLength(2);
  });
});
