/** SPEC-15 W57, AC-31a: рядок лічильника привітань видно лише глядачу з пасом і ввімкненим тихим режимом. */
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { OverlayInFlowOutlet, OverlayManager } from '@/components/shell/OverlayManager';
import { useChatFeed } from '@/lib/chat-sim/store';
import type { Author, ChatMessage } from '@/lib/data/types';
import { CoralProvider } from '@/lib/overlay/coral';
import { useChatUi } from '@/stores/chat';
import { useChatPrefs } from '@/stores/chatPrefs';
import { createDefaultGuest, useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { grantTestPass } from '@/tests/unit/_support/pass';
import { renderApp, stubBrowserApis } from '../us1/render';

stubBrowserApis();

const AT = Date.parse('2027-01-01T00:20:00Z');
const GREETING = 'З Новим роком!';

const greeting = (i: number): ChatMessage => ({
  id: `g${i}`,
  room: 'world',
  kind: 'regular',
  createdAt: AT - 60_000 + i * 1000,
  author: { id: `u${i}`, nick: `Гість${i}`, flagCode: 'UA', badges: [] } satisfies Author,
  text: GREETING,
  moderation: 'ok',
});
const real: ChatMessage = {
  id: 'real',
  room: 'world',
  kind: 'regular',
  createdAt: AT - 30_000,
  author: { id: 'ur', nick: 'Тарас', flagCode: 'UA', badges: [] },
  text: 'Хто з якої країни? Пишіть!',
  moderation: 'ok',
};
const counter: ChatMessage = {
  id: 'gc1',
  room: 'world',
  kind: 'system',
  createdAt: AT - 20_000,
  system: { kind: 'greetings-counter', count: 7, flagCodes: ['UA'], eventId: 'e' },
  moderation: 'ok',
};

function mount() {
  return renderApp(
    <CoralProvider>
      <OverlayManager>
        <OverlayInFlowOutlet />
        <ChatPanel />
      </OverlayManager>
    </CoralProvider>,
    AT,
  );
}
const greetingRows = () => [...document.querySelectorAll('[data-msg-id]')].filter((el) => el.textContent?.includes(GREETING) && el.getAttribute('data-msg-id')?.startsWith('g'));
const counterRows = () => document.querySelectorAll('[data-system="greetings-counter"]');

beforeEach(() => {
  useChatFeed.getState().reset();
  useChatUi.getState().reset();
  useChatPrefs.getState().reset();
  useGuestStore.setState({ ...createDefaultGuest(), nick: 'Олена', flagCode: 'UA' });
  useTestControls.setState({ chatAvailable: true, offlineSimulated: false });
  useChatFeed.getState().append([...Array.from({ length: 10 }, (_, i) => greeting(i)), counter, real]);
});
afterEach(cleanup);
vi.setConfig({ testTimeout: 20_000 });

describe('рядок лічильника привітань: лише пас + тихий режим (AC-31a)', () => {
  it('без паса: усі 10 привітань видно, лічильника немає', () => {
    mount();
    expect(greetingRows()).toHaveLength(10);
    expect(counterRows()).toHaveLength(0);
  });

  it('з пасом і тихим режимом: лічильник видно, банальні привітання сховано', () => {
    grantTestPass();
    useChatPrefs.getState().set('quiet', true);
    mount();
    expect(counterRows()).toHaveLength(1);
    expect(greetingRows()).toHaveLength(0);
    expect(document.querySelector('[data-msg-id="real"]')).not.toBeNull();
  });

  it('з пасом без тихого режиму: як без паса — усе видно, лічильника немає', () => {
    grantTestPass();
    mount();
    expect(greetingRows()).toHaveLength(10);
    expect(counterRows()).toHaveLength(0);
  });
});
