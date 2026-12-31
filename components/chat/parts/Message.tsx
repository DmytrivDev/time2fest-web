'use client';

/**
 * C10. Message — рядок чату. Варіанти за `ChatMessage.kind`:
 * - `regular`: прапор xs + нік (одна ціль дотику на висоту рядка, назва «Аміра, Канада») · час праворуч · текст 15/400;
 *   + позначка пасу (не клікабельна), «тост», «це ти», цитата відповіді; тост — рамка й фон за рівнем ($2 / $5 / $10) і
 *   рядок «закріплено під трансляцією» / «закріплено · у привітанні опівночі» (дошка `Desk-Toast-New`, 2026-11-12);
 * - `toast-midnight`: привітання опівночі з ніками тих, хто сказав тост на $10 (`ToastGreeting`);
 * - `system`: знак Time2Fest + текст («Франція, Німеччина й Італія зустріли Новий рік» — через `metPhrase`),
 *   лічильник «+1 240 людей привітали», повільний режим, голосування, лідер рейтингу.
 * «Перший ряд» (позначка, емоція біля ніка, «тепер у першому ряду», привітання місць) прибрано разом із рядом
 * (рішення власника 2026-11-12). Позначки не клікабельні. Назви країн — лише в називному.
 * Реакції під текстом і кнопка «⋯» (C12): при наведенні чи фокусі вона стає на місце часу (час ховається на місці);
 * на телефоні (`menuAlways`) завжди видно, час лівіше. Меню відкриває Chat (`onOpenMenu`); без `onOpenMenu` дій немає.
 * Клік по рядку (крім «⋯» і чипів) відкриває панель автора. Кнопка «⋯» і реакції потрапляють у Tab лише в повідомленні
 * з єдиним Tab-стопом (`tabStop`), решта — `tabindex=-1`.
 * `mention`: «@нік» у тексті виділено.
 * Компонент повертає `<li>`; обгортку `<ol>` дає Chat (або історія).
 */
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { localeTag } from '@/lib/i18n/localeTag';
import { useTranslations } from 'next-intl';
import { EmojiText } from '@/components/primitives/Emoji';
import { Fragment, type KeyboardEvent, type ReactNode } from 'react';
import { Badge } from '@/components/primitives/Badge';
import { isLocalMessage } from '@/lib/chat/message';
import { findLink } from '@/lib/chat/send';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { PassMark } from '@/components/primitives/PassMark';
import { OWNER_FACE } from '@/lib/live/ownerFace';
import { StreamerFace, StreamerTick } from '@/components/streamers/StreamerFace';
import { useStreamer } from '@/lib/api/hooks/streamers';
import { TierMeta } from '@/components/toast/ToastBubble';
import type { Author, ChatMessage, Country, Gender, SystemPayload } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { metCountryName } from '@/lib/chat/metCountry';
import { joinNamesUk, metPhrase } from '@/lib/engine/metPhrase';
import { formatClock, utcLabel } from '@/lib/i18n/time';
import { useTranslateMessage } from '@/lib/chat/translate';
import { greetingParts } from '@/lib/toast/feed';
import { useChatPref } from '@/stores/chatPrefs';
import { ReactionsRow, type MessageActionHandlers } from './MessageActions';
import tm from './toastMessage.module.css';
import { withBasePath } from '@/lib/i18n/basePath';

export interface MessageLookup {
  /** Назва країни за кодом прапора («Австралія»). */
  countryName?: (flagCode: string) => string | undefined;
  /** Країна за ISO — для системного «<країна> зустріла Новий рік». */
  country?: (iso: string) => Pick<Country, 'name' | 'gender'> | undefined;
  /** Назва міста за `cityId` («Лондон»). */
  cityName?: (cityId: string) => string | undefined;
}

export interface MessageProps extends Pick<MessageActionHandlers, 'onReact'> {
  message: ChatMessage;
  /** Кнопка «⋯» відкриває меню повідомлення (його малює Chat у своєму шарі); без значення дій немає. */
  onOpenMenu?: (message: ChatMessage, trigger: HTMLElement) => void;
  /** Своє повідомлення: замість «⋯» — червоний «×», клік видаляє одразу, без підтвердження (рішення власника 2026-10-29). */
  onDelete?: (message: ChatMessage) => void;
  /** Повідомлення, на яке відповідали, видалено — у цитаті «Повідомлення видалено». */
  quoteDeleted?: boolean;
  /** Меню цього повідомлення відкрито: рядок лишається підсвіченим, «⋯» натиснуто. */
  menuOpen?: boolean;
  /** Телефон: «⋯» завжди видно в куті, час лівіше нього. */
  menuAlways?: boolean;
  lookup?: MessageLookup;
  /** Нік — єдиний Tab-стоп чату (рухомий tabindex): `true` лише для одного повідомлення. */
  tabStop?: boolean;
  /** Відкрити O-AUTHOR (дотик, Enter). */
  onAuthorOpen?: (author: Author) => void;
  onAuthorFocus?: () => void;
  onAuthorKeyDown?: (e: KeyboardEvent<HTMLButtonElement>) => void;
  className?: string;
}

function Mark({ label = true }: { label?: boolean }) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label ? 'Time2Fest' : undefined}
      aria-hidden={label ? undefined : true}
      className="t2f-sys-mark flex size-4 shrink-0 items-center justify-center bg-highlight text-on-highlight"
    >
      {/* Макет `Main`: чотирипроменева зірка 10 px на жовтому квадраті 16 px (радіус 4). */}
      <svg width="0.625rem" height="0.625rem" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 1l2.6 8.4L23 12l-8.4 2.6L12 23l-2.6-8.4L1 12l8.4-2.6z" />
      </svg>
    </span>
  );
}

const ROW = 'flex h-4.5 items-center gap-1.5';

/**
 * Повідомлення акаунта проєкту: посилання відкриваються в новій вкладці (власник 2026-12-31). Позначку `owner` ставить
 * лише сервер; у решти людей посилань у тексті не буває (правило `link-forbidden`).
 */
export function messageBody(text: string | undefined, badges: readonly string[] | undefined): ReactNode {
  const out: ReactNode[] = [];
  let rest = text ?? '';
  if (!badges?.includes('owner')) return withMentions(text);
  for (let link = findLink(rest); link; link = findLink(rest)) {
    const url = rest.slice(link.start, link.end).replace(/[.,!?;:)\]»"']+$/u, '');
    if (!url) break;
    out.push(<Fragment key={out.length}>{withMentions(rest.slice(0, link.start))}</Fragment>);
    out.push(
      <a
        key={out.length}
        href={/^https?:\/\//i.test(url) ? url : `https://${url}`}
        target="_blank"
        rel="noopener noreferrer"
        className="t2f-focus wrap-anywhere text-highlight underline underline-offset-2"
      >
        {url}
      </a>,
    );
    rest = rest.slice(link.start + url.length);
  }
  return out.length ? [...out, <Fragment key="end">{withMentions(rest)}</Fragment>] : withMentions(text);
}

/** «@Аміра» у тексті — виділено (mention); відомі емодзі — фірмові значки (символ лишається для копіювання). */
export function withMentions(text: string | undefined): ReactNode {
  if (!text) return text;
  const parts = text.split(/(@[\p{L}\d_-]+)/u);
  if (parts.length === 1) return <EmojiText text={text} />;
  return parts.map((part, i) =>
    part.startsWith('@') ? (
      <span key={i} data-mention="" className="font-semibold text-highlight">
        {part}
      </span>
    ) : (
      <EmojiText key={i} text={part} />
    ),
  );
}

/**
 * Текст повідомлення. З «Перекладати повідомлення» (пас) чи після «Перекласти» в меню — переклад мовою сайту й
 * рядок «Перекладено з {мова} · Оригінал» («Оригінал» повертає текст автора для цього повідомлення).
 */
function MessageText({ message }: { message: ChatMessage }) {
  const t = useTranslations('chat.translate');
  const auto = useChatPref('translate');
  const tr = useTranslateMessage(message, auto);
  if (tr.lang && !tr.showing && tr.text !== undefined) {
    // Переклад був, людина повернула оригінал — дати змогу знову побачити переклад.
    return (
      <>
        <p className="t2f-msg-text text-chat text-text">{messageBody(message.text, message.author?.badges)}</p>
        <p className="t2f-msg-tr" data-row="original">
          <button type="button" onClick={tr.toggle} className="t2f-focus t2f-msg-tr-btn">
            {t('show')}
          </button>
        </p>
      </>
    );
  }
  if (tr.failed) {
    // Переклад не вдався (стан шва №13): оригінал і тихий рядок із «Спробувати ще».
    return (
      <>
        <p className="t2f-msg-text text-chat text-text">{messageBody(message.text, message.author?.badges)}</p>
        <p className="t2f-msg-tr" data-row="translate-failed">
          <Icon name="translate" size={12} className="shrink-0" />
          <span>{t('failed')}</span>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={tr.retry} className="t2f-focus t2f-msg-tr-btn">
            {t('retry')}
          </button>
        </p>
      </>
    );
  }
  if (!tr.showing || tr.text === undefined) return <p className="t2f-msg-text text-chat text-text">{messageBody(message.text, message.author?.badges)}</p>;
  return (
    <>
      <p className="t2f-msg-text text-chat text-text" lang={SITE_LOCALE}>
        {messageBody(tr.text, message.author?.badges)}
      </p>
      <p className="t2f-msg-tr" data-row="translated">
        <Icon name="translate" size={12} className="shrink-0" />
        <span>{tr.lang && t.has(`langs.${tr.lang}` as never) ? t('from', { lang: t(`langs.${tr.lang}` as never) }) : t('fromUnknown')}</span>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={tr.toggle} className="t2f-focus t2f-msg-tr-btn">
          {t('original')}
        </button>
      </p>
    </>
  );
}

/**
 * Привітання опівночі від Time2Fest (рішення власника 2026-11-12, дошки `Desk-Toast-New` · «Північ · привітання»,
 * `Phone-Toast-New`): «Північ · UTC+1 — з Новим роком!», країни поясу (перші три й «й ще N»), «Тост цієї півночі
 * піднімають:» і до 8 чипів «прапор + нік», далі «і ще N». Нікого — без рядка тостів.
 */
function ToastGreeting({
  message,
  payload,
  lookup,
  className,
}: {
  message: ChatMessage;
  payload: Extract<SystemPayload, { kind: 'toast-midnight' }>;
  lookup?: MessageLookup;
  className?: string;
}) {
  const t = useTranslations('toast.greeting');
  const names = payload.countryIsos.map((iso) => lookup?.country?.(iso)?.name.uk ?? iso);
  const parts = greetingParts(names, payload.toasters);
  const countries = parts.moreCountries
    ? t('countriesMore', { names: parts.countries.join(', '), countries: parts.moreCountries })
    : joinNamesUk(parts.countries);
  return (
    <li data-kind="system" data-system="toast-midnight" data-msg-id={message.id} className={cn(tm.greet, className)}>
      <div className={tm.greetHead}>
        <span className={tm.greetMark} aria-hidden="true">
          <Icon name="spark" size={14} strokeWidth={2.4} />
        </span>
        <span className={tm.greetFrom}>Time2Fest</span>
        <time dateTime={new Date(message.createdAt).toISOString()} className={tm.greetTime}>
          {formatClock(message.createdAt)}
        </time>
      </div>
      <p className={tm.greetTitle}>
        <EmojiText text={t('title', { zone: utcLabel(payload.offsetMinutes) })} />
      </p>
      {countries ? <p className={tm.greetCountries}>{countries}</p> : null}
      {parts.chips.length ? (
        <>
          <p className={tm.greetLead}>{t('toasters')}</p>
          <ul className={tm.chips} data-row="toasters">
            {parts.chips.map((c, i) => (
              <li key={`${c.nick}-${i}`} className={tm.chip}>
                <Flag code={c.flagCode} diameter={18} decorative />
                {c.nick}
              </li>
            ))}
            {parts.moreToasters ? (
              <li className={tm.more} data-row="toasters-more">
                {t('more', { count: parts.moreToasters })}
              </li>
            ) : null}
          </ul>
        </>
      ) : null}
    </li>
  );
}

export function Message({
  message,
  lookup,
  tabStop = false,
  onOpenMenu,
  onDelete,
  quoteDeleted,
  menuOpen = false,
  menuAlways = false,
  onReact,
  onAuthorOpen,
  onAuthorFocus,
  onAuthorKeyDown,
  className,
}: MessageProps) {
  const t = useTranslations('chat');
  const met = useTranslations('met');
  // Стрімер (SPEC-27): картинка замість прапора й галочка; решта людей - без змін.
  const streamer = useStreamer(message.author?.deleted ? undefined : message.author?.id);
  const time = formatClock(message.createdAt);

  // Видалене автором: тонкий рядок замість повідомлення — бачать усі (своє — «Твоє повідомлення видалено»).
  if (message.deleted) {
    const own = !!message.author?.isMine;
    return (
      <li data-kind="deleted" data-own={own ? 'true' : undefined} data-msg-id={message.id} className={cn('t2f-msg-deleted', className)}>
        <svg width="0.875rem" height="0.875rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6h16M9 6V3.5h6V6M6 6l1 14h10l1-14" />
        </svg>
        {own || !message.author ? (
          <span>{own ? t('deletedOwn') : t('deletedQuote')}</span>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Flag code={message.author.flagCode} size="xs" decorative />
            <span className="truncate">{t('deletedOther', { nick: message.author.nick })}</span>
          </span>
        )}
        <time dateTime={new Date(message.createdAt).toISOString()} className="ms-auto">
          {time}
        </time>
      </li>
    );
  }

  // Утримане («На перевірці», П-ДЗ №8) чи відхилене модерацією («Відхилено», власник 2026-12-29): лише автор, приглушеним
  // текстом із позначкою замість часу; інші люди повідомлення не бачать.
  const rejected = message.moderation === 'hidden';
  const held = message.moderation === 'held' || rejected;
  if (held && !message.author?.isMine) return null;

  if (message.kind === 'system' && message.system?.kind === 'toast-midnight') {
    return <ToastGreeting message={message} payload={message.system} lookup={lookup} className={className} />;
  }

  // Оголошення Time2Fest (AC-46; погоджений стан №6, `pdz-06-07-chat-announcement`): рамка 1 px `highlight`, радіус
  // `radius-md` (10 px), тло `highlight-tint`; шапка `caption` 13 px, рядок 18 px, 700, `highlight` — значок, «Time2Fest» і «· оголошення»
  // (500, `text-muted`); текст — як звичайне повідомлення (`text-chat`). Без автора, прапора, реакцій і «⋯»; текст
  // звичайний (без розмітки й автопосилань, NFR-6).
  if (message.kind === 'system' && message.system?.kind === 'announcement') {
    const [brand = 'Time2Fest', ...rest] = t('announcementCaption').split(' · ');
    return (
      <li
        data-kind="system"
        data-system="announcement"
        data-msg-id={message.id}
        className={cn(
          'mx-2 my-1.5 flex flex-col gap-1 rounded-md border border-highlight bg-highlight-tint px-2.5 pt-2 pb-2.5',
          className,
        )}
      >
        <div className="flex items-center gap-1.5 text-caption leading-4.5 font-bold text-highlight">
          <Mark />
          {brand}
          {rest.length > 0 && <span className="font-medium text-text-muted">· {rest.join(' · ')}</span>}
        </div>
        <p className="t2f-msg-text text-chat text-text whitespace-pre-wrap">{message.system.text}</p>
      </li>
    );
  }

  // «Час уточнюється» (AC-47): системний рядок того ж вигляду, що «… зустріла Новий рік»; невідома подія — нічого.
  if (message.kind === 'system' && message.system?.kind === 'time-pending') {
    const iso = getData().eventsById.get(message.system.eventId)?.countryIso;
    const name = iso ? (lookup?.country?.(iso)?.name.uk ?? getData().countriesByIso.get(iso)?.name.uk) : undefined;
    if (!name) return null;
    return (
      <li
        data-kind="system"
        data-system="time-pending"
        data-msg-id={message.id}
        className={cn(
          't2f-sys mx-2 my-1.5 flex items-center gap-2 rounded-sm bg-highlight-tint px-2 py-1 text-highlight',
          className,
        )}
      >
        <Mark />
        <span className="min-w-0">{t('timePending', { country: name })}</span>
      </li>
    );
  }

  if (message.kind === 'system') {
    const s = message.system;
    let body: ReactNode = message.text ?? null;
    let counter = false;
    if (s?.kind === 'country-midnight') {
      const countries = s.countries.map((c) => {
        const found = lookup?.country?.(c.iso);
        return {
          name: { uk: metCountryName(getData(), c.iso, found?.name.uk ?? c.iso, s.eventIds) },
          gender: (found?.gender ?? c.gender) as Gender,
        };
      });
      if (countries.length > 0) {
        const p = metPhrase(countries);
        body =
          p.kind === 'single'
            ? met('single', p.params)
            : p.kind === 'multi'
              ? met('multi', { names: joinNamesUk(p.params.names) })
              : met('fallback', p.params);
      }
    } else if (s?.kind === 'greetings-counter') {
      counter = true;
      body = (
        <>
          <span>{t('repeat', { count: new Intl.NumberFormat(localeTag(SITE_LOCALE)).format(s.count) })}</span>
          <span aria-hidden="true" className="ms-1.5 inline-flex">
            {s.flagCodes.slice(0, 5).map((code, i) => (
              <Flag
                key={code + i}
                code={code}
                size="xs"
                decorative
                className={i > 0 ? '-ms-1' : undefined}
              />
            ))}
          </span>
        </>
      );
    } else if (s?.kind === 'slow-mode') {
      body = t('systemSlowMode', { seconds: s.seconds });
    } else if (s?.kind === 'poll-open') {
      body = t('systemPoll');
    } else if (s?.kind === 'rating-leader') {
      // «Новий лідер рейтингу святкувань — Варшава · ★ 4,8 · Рейтинг ›» (рішення власника 2026-11-07).
      // Місто - мовою сторінки, як у рядку «країни зустріли»: сервер надсилає одну назву для всіх мов.
      const data = getData();
      const city = data.citiesById.get(data.eventsById.get(s.eventId)?.cityId ?? '')?.name.uk ?? s.city;
      body = (
        <>
          {t('systemRatingLeader', { city, score: s.score.toFixed(1).replace('.', ',') })}{' '}
          <a href={withBasePath('/rating/')} className="t2f-focus font-semibold underline underline-offset-2">
            {t('systemRatingLink')}
          </a>
        </>
      );
    }
    if (counter) {
      return (
        <li
          data-kind="system"
          data-system="greetings-counter"
          data-msg-id={message.id}
          className={cn(
            'flex items-center gap-1.5 px-2 py-1.5 text-label-badge-chat text-text-muted',
            className,
          )}
        >
          {body}
        </li>
      );
    }
    return (
      <li
        data-kind="system"
        data-system={s?.kind}
        data-msg-id={message.id}
        className={cn(
          't2f-sys mx-2 my-1.5 flex items-center gap-2 rounded-sm bg-highlight-tint px-2 py-1 text-highlight',
          className,
        )}
      >
        <Mark />
        <span className="min-w-0">{body}</span>
      </li>
    );
  }

  // regular
  const a = message.author;
  const authorGone = !!a?.deleted;
  const openAuthor = authorGone ? undefined : onAuthorOpen;
  const country = a ? lookup?.countryName?.(a.flagCode) : undefined;
  const authorLabel = a ? (country ? t('authorLabel', { name: a.nick, country }) : a.nick) : '';
  const pass = !authorGone && (a?.badges.includes('pass') || a?.badges.includes('vip'));
  const owner = !authorGone && a?.badges.includes('owner');
  // Рядок, на який сервер ще не відповів, видаляти нічого: дія з’явиться з відповіддю.
  const local = isLocalMessage(message);
  const del = a?.isMine && !local ? onDelete : undefined;
  const more = del || local ? undefined : onOpenMenu;
  return (
    // Клік по рядку (крім ⋯ і чипів реакцій) відкриває панель автора — те саме, що клік по ніку (рішення власника 2026-10-27).
    // Enter на сфокусованому рядку — так само. Кнопка ⋯ відкриває меню дій окремо.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      data-kind="regular"
      data-own={a?.isMine ? 'true' : undefined}
      data-held={held ? 'true' : undefined}
      data-rejected={rejected ? 'true' : undefined}
      data-toast={message.toast ? 'true' : undefined}
      data-toast-tier={message.toast ? message.toast.amount : undefined}
      data-msg-id={message.id}
      data-actions-open={menuOpen ? 'true' : undefined}
      data-menu-always={menuAlways && (more || del) ? 'true' : undefined}
      tabIndex={a && openAuthor ? -1 : undefined}
      onClick={(e) => {
        if (!a || !openAuthor) return;
        const target = e.target as HTMLElement;
        // Портали (меню дій) спливають через React-дерево, але лежать поза рядком.
        if (
          !e.currentTarget.contains(target) ||
          target.closest('button, a, input, textarea, [role="menu"], [role="menuitem"]')
        )
          return;
        openAuthor(a);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.target !== e.currentTarget || !a || !openAuthor) return;
        e.preventDefault();
        openAuthor(a);
      }}
      className={cn(
        't2f-msg t2f-focus relative flex flex-col gap-0.5 my-px px-2.5 py-2',
        message.toast && tm.toast,
        a && openAuthor && 'cursor-pointer',
        className,
      )}
    >
      <div className={cn(ROW, 't2f-msg-head')}>
        {a && authorGone ? (
          <span data-author-deleted="" className="italic text-text-muted">
            {t('deletedAuthor')}
          </span>
        ) : a ? (
          <button
            type="button"
            data-chat-author=""
            aria-label={authorLabel}
            tabIndex={tabStop ? 0 : -1}
            onClick={() => openAuthor?.(a)}
            onFocus={onAuthorFocus}
            onKeyDown={onAuthorKeyDown}
            className="t2f-nick -mx-1 -my-3.5 inline-flex min-h-touch-min items-center px-1 text-text"
          >
            {/* Ціль 44 px невидима; наведення — підсвітка всього рядка повідомлення, фокус — рамка лише навколо
                прапора й імені (раніше підсвітка 44-піксельної цілі заходила на попереднє повідомлення). */}
            <span className={cn('t2f-nick-label inline-flex items-center gap-1.5 rounded-sm', held && 'opacity-55')}>
              {owner || streamer ? <StreamerFace avatar={owner ? OWNER_FACE : streamer?.avatar} flagCode={a.flagCode} /> : <Flag code={a.flagCode} size="xs" decorative />}
              <span className="t2f-nick-name">{a.nick}</span>
            </span>
          </button>
        ) : null}
        {owner ? <Badge variant="owner" /> : null}
        {streamer ? <StreamerTick /> : null}
        {pass ? <PassMark /> : null}
        {message.toast ? (
          <span data-toast-badge="" className="t2f-toast-badge">
            {t('toastBadge')}
          </span>
        ) : null}
        {a?.isMine ? <Badge variant="you" /> : null}
        {held ? (
          <span data-held-label="" className="ms-auto inline-flex items-center gap-1 text-caption text-text-secondary">
            <Icon name={rejected ? 'close' : 'clock'} size={12} strokeWidth={2} />
            {t(rejected ? 'removed' : 'held')}
          </span>
        ) : (
          <time
            dateTime={new Date(message.createdAt).toISOString()}
            className="ms-auto text-text-muted"
          >
            {time}
          </time>
        )}
        {del ? (
          <button
            type="button"
            data-msg-delete=""
            tabIndex={tabStop ? 0 : -1}
            aria-label={t('deleteOwn')}
            title={t('deleteOwn')}
            onClick={() => del(message)}
            className="t2f-msg-more t2f-msg-del"
          >
            <span aria-hidden="true">
              <Icon name="close" size={16} strokeWidth={2.25} />
            </span>
          </button>
        ) : more ? (
          <button
            type="button"
            data-msg-trigger=""
            tabIndex={tabStop ? 0 : -1}
            aria-label={t('actionsLabel', { nick: a?.nick ?? '' })}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(e) => more(message, e.currentTarget)}
            className="t2f-msg-more"
          >
            <span aria-hidden="true">
              <Icon name="more" size={18} />
            </span>
          </button>
        ) : null}
      </div>
      {message.replyTo ? (
        <p className="t2f-quote" data-row="reply">
          <Icon name="reply" size={14} strokeWidth={2} className="shrink-0" />
          <span className="sr-only">{t('replyTo', { nick: message.replyTo.nick })}</span>
          <span aria-hidden="true" className="t2f-quote-nick">
            {message.replyTo.nick}
          </span>
          <span className="t2f-quote-text">{quoteDeleted ? t('deletedQuote') : message.replyTo.excerpt}</span>
        </p>
      ) : null}
      {held ? (
        <div data-held-text="" className="opacity-55">
          <MessageText message={message} />
        </div>
      ) : (
        <MessageText message={message} />
      )}
      {message.toast ? <TierMeta tier={message.toast.amount} /> : null}
      <ReactionsRow
        message={message}
        tabStop={tabStop}
        onReact={onOpenMenu && !held ? onReact : undefined}
        disabled={held}
        className="pt-1"
      />
    </li>
  );
}
