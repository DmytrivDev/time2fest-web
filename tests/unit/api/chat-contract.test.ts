import { beforeEach } from 'vitest';
import { applyHeldVerdict, createSimChat, holdNextSends, resetChatLimits, setAiCeilingExhausted, setChatClock } from '@/lib/api/sim/chat';
import { useChatFeed } from '@/lib/chat-sim/store';
import type { ChatMessage, RoomId } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { describeDomain, type ChatSuiteCtx } from '../../contract/chat.suite';

let t = Date.UTC(2026, 11, 31, 12, 0, 0);
let n = 0;

const rooms: RoomId[] = [...new Set(getData().events.map((e) => e.countryIso))].slice(0, 7).map((iso) => `country:${iso}` as RoomId);

beforeEach(() => {
  useChatFeed.getState().reset();
  useTestControls.setState({ chatAvailable: true, offlineSimulated: false, slowForcedSec: 0, emptyCountry: false });
  useGuestStore.getState().resetGuest();
  useAuthStore.setState({ user: null, passes: {}, devicePass: null });
  resetChatLimits();
  setChatClock(() => t);
});

const ctx: ChatSuiteCtx = {
  rooms: () => rooms,
  now: () => t,
  async advance(ms) {
    t += ms;
  },
  async giveNick() {
    const nick = `Sim${n++}`;
    useGuestStore.setState({ nick, flagCode: 'UA' });
    return nick;
  },
  async seed(room, texts) {
    const messages: ChatMessage[] = texts.map((text, i) => ({
      id: `seed-${room}-${n++}`,
      room,
      kind: 'regular',
      createdAt: t - (texts.length - i) * 1_000,
      author: { id: 'seed-author', nick: 'Emma', flagCode: 'GB', badges: [] },
      text,
      moderation: 'ok',
    }));
    useChatFeed.getState().append(messages);
    return messages.map((m) => m.id);
  },
  async setSlow(_room, seconds) {
    useTestControls.setState({ slowForcedSec: seconds });
  },
  async setChatOpen(open) {
    useTestControls.setState({ chatAvailable: open });
  },
  async ban() {},
  canBan: false, // the sim has no bans
  serverRules: false, // no interval, no chat-closed reason, no not_found checks, no idempotency
  pushes: true,
  held: {
    async holdNext() {
      holdNextSends(1);
    },
    async verdict(room, id, verdict) {
      applyHeldVerdict(room, id, verdict);
    },
  },
  canReport: true,
  translate: {
    async givePass() {
      useAuthStore.setState({ devicePass: { id: 'suite-pass', email: 'suite@example.com', since: t } });
    },
    async exhaustCeiling(on) {
      setAiCeilingExhausted(on);
    },
  },
};

describeDomain('chat (sim)', () => createSimChat(), ctx);
