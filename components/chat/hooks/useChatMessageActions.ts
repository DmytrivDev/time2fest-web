/**
 * Дії над повідомленням для `ChatPanel`: реакція, відповідь, видалення свого, скарга, звернення `@нік`.
 */
import { useTranslations } from 'next-intl';
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { useAnnounce } from '@/components/primitives/a11y/LiveAnnouncer';
import { useOverlay } from '@/components/shell/OverlayManager';
import { chatActions } from '@/lib/api/hooks/chat';
import { excerptOf } from '@/lib/chat/send';
import type { ChatMessage, ReactionId } from '@/lib/data/types';
import { useChatUi } from '@/stores/chat';
import { AUTHOR_WINDOW_ID } from './useChatPanelWindows';

/** Смуга над полем після скарги: `true` — «Дякуємо, скаргу передано»; `{ failed }` — не дійшла (стан шва №13). */
export type ReportState = boolean | { failed: ChatMessage };

/** Відмови, після яких людині однаково показуємо подяку: ліміт скарг і повідомлення, якого вже немає (EC-5). */
const REPORT_THANKS: ReadonlySet<string> = new Set(['rate_limited', 'not_found']);

/**
 * Надіслати скаргу: подяку показуємо одразу (як і раніше); сервер не прийняв — смуга «Скаргу не надіслано» з
 * «Спробувати ще» на місці подяки.
 */
export async function sendReport(m: ChatMessage, setReported: Dispatch<SetStateAction<ReportState>>): Promise<void> {
  const res = await chatActions.report(m.room, m.id);
  // `ok`, повтор, ліміт скарг і «повідомлення вже немає» — для людини те саме «Дякуємо» (AC-33); збій — смуга з повтором.
  if (!res.ok && !REPORT_THANKS.has(res.error.code)) setReported({ failed: m });
}

export function useChatMessageActions(o: {
  focusField: () => void;
  setDraft: ReturnType<typeof useChatUi.getState>['setDraft'];
  setReplyTo: ReturnType<typeof useChatUi.getState>['setReplyTo'];
  setReported: Dispatch<SetStateAction<ReportState>>;
}) {
  const { focusField, setDraft, setReplyTo, setReported } = o;
  const t = useTranslations('chat');
  const announce = useAnnounce();
  const overlay = useOverlay();

  const onReact = useCallback((m: ChatMessage, reaction: ReactionId, on: boolean) => void chatActions.react(m.room, m.id, reaction, on), []);
  const onReply = useCallback(
    (m: ChatMessage) => {
      if (!m.author) return;
      setReplyTo({ id: m.id, room: m.room, nick: m.author.nick, excerpt: excerptOf(m.text ?? '') });
      overlay.close(AUTHOR_WINDOW_ID);
      focusField();
    },
    [setReplyTo, overlay, focusField],
  );
  // Своє повідомлення: видалити назавжди (у стрічці лишається рядок «Твоє повідомлення видалено»), фокус — у поле.
  const onDelete = useCallback(
    (m: ChatMessage) => {
      void chatActions.remove(m.room, m.id);
      announce(t('deletedOwn'));
      focusField();
    },
    [announce, t, focusField],
  );
  const onReport = useCallback(
    (m?: ChatMessage) => {
      setReported(true);
      announce(t('reported'));
      if (m) void sendReport(m, setReported);
    },
    [announce, t, setReported],
  );

  const onMention = useCallback(
    (m: ChatMessage) => {
      const nick = m.author?.nick;
      if (!nick) return;
      setDraft((v) => `${v}${v && !v.endsWith(' ') ? ' ' : ''}@${nick} `);
      overlay.close(AUTHOR_WINDOW_ID);
      focusField();
    },
    [overlay, focusField, setDraft],
  );

  return { onReact, onReply, onDelete, onReport, onMention };
}
