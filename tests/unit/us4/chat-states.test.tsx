/**
 * SPEC-15 W44/W45: перемикач чату й відмови відправлення (AC-45): вимкнено — «Чат тимчасово недоступний»;
 * `chat-closed`, `banned`, `room-forbidden` — «Не надіслано…», текст лишається в полі.
 */
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { setServicesForTest } from '@/lib/api/services';
import { ok } from '@/lib/api/result';
import type { SiteService, SiteState } from '@/lib/api/contracts/site';
import { resetSimFaultsForTest, simFaults } from '@/lib/api/sim/faults';
import { useChatFeed } from '@/lib/chat-sim/store';
import { useChatUi } from '@/stores/chat';
import { createDefaultGuest, useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { renderApp } from '../us1/render';

const QUIET = Date.parse('2027-01-01T00:20:00Z');
const NOT_SENT = 'Не надіслано — перевір зв’язок і надішли ще раз';

const siteState = (chat: boolean, chatRooms: Record<string, boolean> = {}): SiteState => ({
  version: 1,
  at: new Date(0).toISOString(),
  switches: {
    chat,
    toasts: false,
    pass: true,
    passGift: true,
    payments: true,
    viewersMap: true,
    viewersCount: true,
    passOffer: true,
    chatRooms,
    toastTiers: { '2': true, '5': true, '10': true },
  },
  products: [],
  catalogVersion: 'a+b',
  eventPatches: {},
});

function siteService(state: SiteState): SiteService {
  return { state: async () => ok(state), subscribe: (): (() => void) => () => {}, peek: () => state };
}

let restore: (() => void) | undefined;
beforeEach(() => {
  useChatFeed.getState().reset();
  useChatUi.getState().reset();
  useGuestStore.setState({ ...createDefaultGuest(), nick: 'Мирон', flagCode: 'UA' });
  useTestControls.setState({ chatAvailable: true, offlineSimulated: false });
});
afterEach(() => {
  cleanup();
  restore?.();
  restore = undefined;
  resetSimFaultsForTest();
});
vi.setConfig({ testTimeout: 20_000 });

describe('стани чату за перемикачами та відмовами (AC-45)', () => {
  it('перемикач чату вимкнено — «Чат тимчасово недоступний», поля немає', async () => {
    restore = setServicesForTest({ site: siteService(siteState(false)) });
    renderApp(<ChatPanel />, QUIET);
    expect(await screen.findByText(/Чат тимчасово недоступний/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Повідомлення в чат/ })).toBeNull();
  });

  it('кімнату «Світ» вимкнено — той самий стан', async () => {
    restore = setServicesForTest({ site: siteService(siteState(true, { world: false })) });
    renderApp(<ChatPanel />, QUIET);
    expect(await screen.findByText(/Чат тимчасово недоступний/)).toBeInTheDocument();
  });

  for (const [code, reason] of [
    ['unavailable', 'chat-closed'],
    ['forbidden', 'banned'],
    ['forbidden', 'room-forbidden'],
  ] as const) {
    it(`${reason}: «Не надіслано…», текст лишився в полі`, async () => {
      const user = userEvent.setup();
      renderApp(<ChatPanel />, QUIET);
      const field = screen.getByRole('textbox', { name: /Повідомлення в чат/ });
      simFaults.failNext('chat', 'send', code, reason);
      await user.type(field, 'Привіт усім');
      await act(async () => {
        await user.click(screen.getByRole('button', { name: 'Надіслати' }));
      });
      await waitFor(() => expect(screen.getByText(NOT_SENT)).toBeInTheDocument());
      expect(field).toHaveValue('Привіт усім');
    });
  }
});
