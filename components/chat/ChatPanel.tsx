'use client';

/**
 * C9 ChatPanel — повний чат на сторінці (US4, FR-050…056): склеює `Chat` (шапка, стрічка), `Composer`, вікна O-NICK,
 * O-AUTHOR, дії над повідомленням і стан «сховано». Дані — сервіс чату через хуки (`lib/api/hooks/chat`, шов E5a):
 * стрічка кімнати, стан з’єднання, повільний режим; поле перевіряє текст саме (`lib/chat/send`), сервіс — ще раз.
 *
 * Кімнати: головна — «Світ»; сторінка країни — «Країна» (за замовчуванням) і «Світ» (кімнату «Перший ряд» прибрано
 * разом із рядом, рішення власника 2026-11-12). Перше власне повідомлення без ніка відкриває O-NICK; текст лишається в полі й надсилається після «Готово».
 * Недоступність (стан з’єднання кімнати) замінює чат на «Чат тимчасово недоступний…», решта сайту працює.
 *
 * Файл — композиція: кімната й стрічка — `useChatPanelRoom`, надсилання — `useChatSend`/`useChatSlowMode`, вікна —
 * `useChatPanelWindows`, дії над повідомленням — `useChatMessageActions`, перемикач кімнат — `ChatRoomSwitcher`.
 */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOpenToastWindow } from '@/components/toast/ToastWindow';
import { useCanToast } from '@/components/toast/useToastSeason';
import { StatusMessage } from '@/components/primitives/StatusMessage';
import { useChatColumn } from '@/components/shell/OverlayManager';
import { useGetPass } from '@/components/pass/PassWindow';
import { useHasPass, useSession } from '@/lib/api/hooks/auth';
import { getData } from '@/lib/data/load';
import type { StreamerPublic } from '@/lib/api/contracts/streamers';
import { useOnScreen, usePollStreamers, useStreamerDirectory } from '@/lib/api/hooks/streamers';
import { streamersTabOpen } from '@/lib/streamers/season';
import { StreamersTab } from '@/components/streamers/StreamersTab';
import streamersCss from '@/components/streamers/streamers.module.css';
import { useNow, useTimeSource } from '@/lib/time/TimeProvider';
import { useChatUi } from '@/stores/chat';
import { useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { Chat } from './Chat';
import { ChatEmptyCountrySub, ChatRoomSwitcher, type ChatTab } from './parts/ChatRoomSwitcher';
import { ChatSettings } from './parts/ChatSettings';
import { Composer, type ComposerError } from './parts/Composer';
import { useChatLookup } from './hooks/useChatLookup';
import { sendReport, useChatMessageActions, type ReportState } from './hooks/useChatMessageActions';
import { useChatPanelRoom } from './hooks/useChatPanelRoom';
import { useChatPanelWindows } from './hooks/useChatPanelWindows';
import { useChatSend, useChatSlowMode } from './hooks/useChatSend';

export interface ChatPanelProps {
  /** Кімната «Країна»: країна сторінки; на головній — країна ефіру, що йде зараз (без країни чипа немає). */
  country?: { iso: string; name: string };
  /** Лише кімната перегляду з вікнами кількох країн: список країн (чип «Країна» відкриває його). */
  countries?: { iso: string; name: string }[];
  onCountryChange?: (iso: string) => void;
  /** Головна: чат відкривається у «Світ», хоча кімната країни є. */
  startInWorld?: boolean;
  /** Сховати чат (кнопка в шапці); без значення — кнопки немає. */
  onHide?: () => void;
  /** Телефон: чат у закріпленому вікні — кнопка шапки «Згорнути чат». */
  collapseMode?: boolean;
  /** «До подій» у стані «чат недоступний». */
  onToEvents?: () => void;
  className?: string;
}

export function ChatPanel({
  country,
  countries,
  onCountryChange,
  startInWorld,
  onHide,
  collapseMode,
  onToEvents,
  className,
}: ChatPanelProps) {
  const t = useTranslations('chat');
  const openToast = useOpenToastWindow();
  // Келих у полі — лише поки свято йде (рішення власника 2026-11-13).
  const canToast = useCanToast();
  const getPass = useGetPass();
  const column = useChatColumn();
  const source = useTimeSource();
  const now = useNow();
  const lookup = useChatLookup();

  const guest = useGuestStore();
  const viewerPass = useHasPass();
  const { recordSent } = guest;
  // «Немає з’єднання» — стан мережі пристрою (тестова панель імітує його для всього сайту, не лише чату).
  const offline = useTestControls((s) => s.offlineSimulated);
  const slowForced = useTestControls((s) => s.slowForcedSec);
  const replyTo = useChatUi((s) => s.replyTo);
  const setReplyTo = useChatUi((s) => s.setReplyTo);

  const { setRoomKey, activeKey, roomId, roomLabel, available, loading, messages, quietHidden } = useChatPanelRoom({
    country,
    startInWorld,
    guest,
    source,
  });

  const draft = useChatUi((s) => s.draft);
  const setDraft = useChatUi((s) => s.setDraft);
  const [error, setError] = useState<ComposerError>(null);
  const [reported, setReported] = useState<ReportState>(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Подяка гасне сама; «скаргу не надіслано» лишається, поки людина не спробує ще (чи не закриє).
    if (reported !== true) return;
    const id = setTimeout(() => setReported(false), 4_000);
    return () => clearTimeout(id);
  }, [reported]);

  const { slowTotal, slowRemaining, onServerWait } = useChatSlowMode({ roomId, now, source, slowForced, guest });

  const focusField = useCallback(() => {
    // Після закриття вікна фокус повертається на тригер; поле беремо наступним кадром.
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const trySend = useChatSend({ roomId, source, replyTo, recordSent, setReplyTo, setDraft, setError, onServerWait });
  const { openNick, submit, openAuthor, openPassGate, openTranslateGate } = useChatPanelWindows({
    lookup,
    focusField,
    trySend,
    setReported,
  });
  const { onReact, onReply, onDelete, onReport, onMention } = useChatMessageActions({
    focusField,
    setDraft,
    setReplyTo,
    setReported,
  });

  // «Стрімери» (SPEC-27): вкладка поруч із кімнатами, поки триває свято; стрічка кімнати лишається під нею як була.
  const ts = useTranslations('streamer.chat');
  const [streamersPicked, setStreamersPicked] = useState(false);
  const streamersOpen = streamersTabOpen(now, getData().zones);
  const streamersOn = streamersPicked && streamersOpen && available;
  const { ref: screenRef, visible: onScreen } = useOnScreen();
  usePollStreamers(onScreen);
  const { online } = useStreamerDirectory();
  const { session } = useSession();
  const pickTab = (key: ChatTab) => {
    setStreamersPicked(key === 'streamers');
    if (key !== 'streamers') setRoomKey(key);
  };
  const openStreamer = (p: StreamerPublic) =>
    openAuthor({
      id: p.authorId,
      nick: p.nick,
      flagCode: p.flagCode,
      badges: p.owner ? ['owner', 'pass'] : ['pass'],
      ...(p.authorId === (session?.user?.id ?? null) || p.authorId === guest.id ? { isMine: true } : {}),
    });

  const switcher = country || streamersOpen ? (
    <ChatRoomSwitcher
      country={country}
      countries={countries}
      onCountryChange={onCountryChange}
      activeKey={streamersOn ? 'streamers' : activeKey}
      onRoomChange={pickTab}
      streamers={streamersOpen ? online.length : undefined}
    />
  ) : undefined;

  const banner = offline ? (
    <StatusMessage kind="offline">{t('offline')}</StatusMessage>
  ) : typeof reported === 'object' ? (
    // Скарга не дійшла (стан №13): «Спробувати ще» — у рядку тексту (як смуги повернення), щоб текст не стискався.
    <StatusMessage kind="error">
      {t('reportFailed')}{' '}
      <button
        type="button"
        className="t2f-focus text-body-strong underline"
        data-action="report-retry"
        onClick={() => {
          const m = reported.failed;
          setReported(true);
          void sendReport(m, setReported);
        }}
      >
        {t('reportRetry')}
      </button>
    </StatusMessage>
  ) : reported ? (
    <StatusMessage kind="success">{t('reportedVisible')}</StatusMessage>
  ) : undefined;

  const ownFlag = guest.flagCode ?? guest.detectedFlag;
  const emptyInfo =
    activeKey === 'country' && country
      ? { flagCode: country.iso, sub: <ChatEmptyCountrySub country={country} ownFlag={ownFlag} /> }
      : undefined;

  return (
    <Chat
      room={{ id: roomId, label: roomLabel }}
      messages={messages}
      state={!available ? 'unavailable' : loading ? 'l' : 'live'}
      lookup={lookup}
      roomSwitcher={switcher}
      cover={streamersOn ? <StreamersTab countryName={lookup.countryName} onOpen={openStreamer} /> : undefined}
      emptyInfo={emptyInfo}
      banner={banner}
      onAuthorOpen={openAuthor}
      onHide={onHide}
      collapseMode={collapseMode}
      onToEvents={onToEvents}
      settings={({ titleRef, id, openRules: openRulesPanel }) => (
        <ChatSettings
          id={id}
          titleRef={titleRef}
          hasPass={viewerPass}
          quietHidden={quietHidden}
          nick={guest.nick ?? null}
          flagCode={guest.flagCode ?? guest.detectedFlag ?? null}
          countryName={getData().countries.find((c) => c.flagCode === (guest.flagCode ?? guest.detectedFlag))?.name.uk}
          onEditNick={() => openNick(null)}
          onRules={openRulesPanel}
          onGetPass={() => getPass()}
          onPassGate={openPassGate}
        />
      )}
      announceNew
      messageActions={{ menuAlways: !column, onReact, onReply, onMention, onReport, onDelete, onTranslateLocked: viewerPass ? undefined : openTranslateGate }}
      composer={
        <div ref={screenRef} className={streamersCss.composer}>
          <div inert={streamersOn} className={streamersOn ? 'invisible' : undefined}>
            <Composer
              room={{ id: roomId, label: roomLabel }}
              value={draft}
              onValueChange={(v) => {
                setDraft(v);
                if (error) setError(null);
              }}
              onSubmit={() => submit(draft)}
              error={error}
              slowRemaining={slowRemaining}
              slowTotal={slowTotal}
              offline={offline}
              reply={
                replyTo && replyTo.room === roomId
                  ? { nick: replyTo.nick, excerpt: replyTo.excerpt }
                  : null
              }
              onCancelReply={() => setReplyTo(null)}
              textareaRef={textareaRef}
              onToast={canToast ? () => openToast() : undefined}
            />
          </div>
          {streamersOn ? (
            <p className={streamersCss.composerNote} data-row="streamers-note">
              {ts('composerNote')}
            </p>
          ) : null}
        </div>
      }
      className={className}
    />
  );
}
