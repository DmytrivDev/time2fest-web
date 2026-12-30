/**
 * Надсилання повідомлення з `ChatPanel` (`useChatSend`) і повільний режим кімнати (`useChatSlowMode`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { chatActions, chatDev, useSlowModeSeconds } from '@/lib/api/hooks/chat';
import { currentSession, hasPassNow } from '@/lib/api/hooks/auth';
import { MAX_TEXT, ownAuthor, SEND_INTERVAL_SEC, slowRemainingSec, validateSend, type SendContext, type SendError } from '@/lib/chat/send';
import type { RoomId } from '@/lib/data/types';
import type { TimeSourceLike } from '@/lib/time/types';
import { useChatUi } from '@/stores/chat';
import { useGuestStore, type GuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import type { ComposerError } from '@/components/chat/parts/Composer';

/** Повільний режим: загальна пауза, залишок до наступного повідомлення; тестовий перемикач додає системне повідомлення. */
export function useChatSlowMode(o: { roomId: RoomId; now: number; source: TimeSourceLike; slowForced: ReturnType<typeof useTestControls.getState>['slowForcedSec']; guest: GuestStore }) {
  const { roomId, now, source, slowForced, guest } = o;
  const slowTotal = useSlowModeSeconds(roomId, now);
  // Увімкнули повільний режим перемикачем — у кімнаті з’являється системне повідомлення, як на початку вікна сценарію.
  useEffect(() => {
    if (!slowForced) return;
    chatDev.forcedSlowNotice(roomId, source.now());
  }, [slowForced, roomId, source]);
  // Скільки чекати, сказав сервер (відмова на відправлення): відлік видно, навіть якщо пристрій про паузу не знав.
  const [serverWait, setServerWait] = useState<{ room: RoomId; until: number } | null>(null);
  const left = serverWait && serverWait.room === roomId ? Math.ceil((serverWait.until - now) / 1_000) : 0;
  const slowRemaining = Math.max(slowRemainingSec(guest.chat.sentAt, now, Math.max(slowTotal, SEND_INTERVAL_SEC)), left > 3_600 ? 0 : left, 0);
  const onServerWait = useCallback((room: RoomId, until: number) => setServerWait({ room, until }), []);
  return { slowTotal, slowRemaining, onServerWait };
}

export function useChatSend(o: {
  roomId: RoomId;
  source: TimeSourceLike;
  replyTo: ReturnType<typeof useChatUi.getState>['replyTo'];
  recordSent: GuestStore['recordSent'];
  setReplyTo: ReturnType<typeof useChatUi.getState>['setReplyTo'];
  setDraft: ReturnType<typeof useChatUi.getState>['setDraft'];
  setError: (e: ComposerError) => void;
  onServerWait: (room: RoomId, until: number) => void;
}) {
  const { roomId, source, replyTo, recordSent, setReplyTo, setDraft, setError, onServerWait } = o;
  const seq = useRef(0);

  /**
   * Відправлення; `override` — свіжі нік і прапор одразу після O-NICK (стан гостя ще не оновився). Поле перевіряє текст
   * саме (та сама `validateSend`, що в сервісі) — відповідь «нік потрібен» відкриває O-NICK без очікування сервера;
   * сервіс перевіряє ще раз (відмова — текст повертається в поле з тією ж причиною).
   */
  const trySend = useCallback(
    (text: string, override?: { nick: string; flagCode: string }): 'sent' | 'nick' | 'error' => {
      const nowMs = source.now();
      const store = useGuestStore.getState();
      const reply = replyTo && replyTo.room === roomId ? replyTo : null;
      const ctx: SendContext = {
        now: nowMs,
        guestId: store.id,
        nick: override?.nick ?? store.nick,
        flagCode: override?.flagCode ?? store.flagCode ?? store.detectedFlag,
        hasPass: hasPassNow(),
        isOwner: currentSession()?.owner === true,
        canWrite: () => true,
        slowSeconds: Math.max(chatActions.slowSeconds(roomId, nowMs), SEND_INTERVAL_SEC),
        sentAt: store.chat.sentAt,
        available: chatActions.connection(roomId) !== 'unavailable' && !useTestControls.getState().offlineSimulated,
        ...(reply ? { replyTo: { id: reply.id, nick: reply.nick, excerpt: reply.excerpt } } : {}),
      };
      seq.current += 1;
      const req = { clientId: `${store.id}:${nowMs}:${seq.current}`, room: roomId, text };
      const showError = (error: SendError | string | undefined) => {
        if (error === 'link-forbidden') setError('link');
        else if (error === 'too-long') setError('too-long');
        else setError(null);
      };
      // Сервер не прийняв (стан шва №12): мережа, сервіс недоступний чи невідома відмова — «Не надіслано…», текст у полі,
      // «Надіслати» — спробувати ще. Повільний режим і перевірки тексту мають свої рядки.
      const notSent = (code: string, reason: string | undefined) =>
        (!reason && (code === 'network' || code === 'unavailable' || code === 'unknown' || code === 'rate_limited')) ||
        reason === 'chat-closed' ||
        reason === 'banned' ||
        reason === 'room-forbidden';
      const bad = validateSend(req, ctx);
      if (bad) {
        showError(bad.error);
        return bad.error === 'nick-required' ? 'nick' : 'error';
      }
      // У `sim` повідомлення з’являється в стрічці ще до повернення з виклику (як раніше — одразу).
      void chatActions.send({
        ...req,
        ...(reply ? { replyToId: reply.id } : {}),
        local: { author: ownAuthor(ctx), createdAt: nowMs, ...(ctx.replyTo ? { replyTo: ctx.replyTo } : {}) },
      }).then((res) => {
        if (res.ok) {
          // Паузу сервер рахує від свого часу прийому: відлік узгоджуємо з ним, щоб не скінчився на секунду раніше.
          const at = res.value.createdAt;
          if (at > nowMs && at < nowMs + 10_000) {
            useGuestStore.getState().forgetSent(nowMs);
            recordSent(at);
          }
          return;
        }
        useGuestStore.getState().forgetSent(nowMs);
        // Людина вже пише далі — її нове не губимо: повернений текст стає перед ним.
        const typed = useChatUi.getState().draft;
        setDraft(typed ? `${text} ${typed}`.slice(0, MAX_TEXT) : text);
        const wait = res.error.code === 'rate_limited' ? (res.error.retryAfterMs ?? 0) : 0;
        // Довша за годину пауза - не повільний режим: чесно кажемо «Не надіслано», а не мовчки повертаємо текст.
        if (wait > 0 && wait <= 3_600_000) {
          onServerWait(roomId, source.now() + wait);
          setError(null);
        } else if (wait > 3_600_000 || notSent(res.error.code, res.error.reason)) setError('not-sent');
        else showError(res.error.reason);
      });
      recordSent(nowMs);
      setDraft('');
      setError(null);
      setReplyTo(null);
      return 'sent';
    },
    [source, roomId, replyTo, recordSent, setReplyTo, setDraft, setError, onServerWait],
  );

  return trySend;
}
