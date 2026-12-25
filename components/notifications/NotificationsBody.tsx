'use client';

/**
 * Вікно сповіщень O-NOTIF (дошка `Desk-Notif-New`, рішення власника 2026-11-09): десктоп — на місці чату, телефон — шторка до
 * відео. Список: «Нові · N» і «Прочитати все», нижче «Раніше» (приглушені). Кожне — значок свого кольору (з
 * прапором), назва, коротко, час, одна дія; клік — туди й «прочитано». «Налаштувати» — другий рівень того ж вікна
 * (`NotifSettings`, вона ж у кабінеті): «Усі сповіщення» і кожен тип. Порожньо — «Поки тихо».
 * Без стрибків (правка власника 2026-11-10): поки вікно відкрите, групи не перебудовуються — те, що було новим при
 * відкритті, лишається в групі «Нові» (після «Прочитати все» заголовок — просто «Нові»), а позначка «нове» (крапка)
 * лише гасне, не звільняючи місця. Розкладка не змінюється — змінюється тільки колір рядків (плавно, `t2f-transition`).
 */
import { useLocale, useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { cn } from '@/components/primitives/cn';
import { Skeleton } from '@/components/primitives/Skeleton';
import { Flag } from '@/components/primitives/Flag';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { Switch } from '@/components/primitives/Switch';
import { NOTIF_TOGGLE_KINDS, type Notif, type NotifKind, type NotifToggleKind } from '@/lib/api/contracts/notifications';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { notifItemText } from '@/lib/notifications/itemText';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { notifActions, useNotifications, useNotifSettings } from '@/lib/api/hooks/notifications';
import { profileActions, useProfile, useSession } from '@/lib/api/hooks/auth';
import { useNow } from '@/lib/time/TimeProvider';
import s from './notifications.module.css';
import { StreamSwitches } from './StreamSwitches';

export const KIND_ICON: Record<NotifKind, IconName> = {
  live: 'play',
  stamp: 'passport',
  reply: 'message',
  goal: 'star',
  streak: 'sparkles',
  pay: 'ticket',
  account: 'user',
};

function useAgo() {
  const t = useTranslations('notif.ago');
  const now = useNow({ granularity: 'minute' });
  return (at: number) => {
    const min = Math.max(0, Math.round(((now || Date.now()) - at) / 60_000));
    if (min < 1) return t('now');
    if (min < 60) return t('min', { n: min });
    const h = Math.round(min / 60);
    return h < 24 ? t('hour', { n: h }) : t('day', { n: Math.round(h / 24) });
  };
}

const normPath = (p: string) => p.replace(/\/+$/, '') || '/';
const unreadIds = (items: readonly Notif[]): ReadonlySet<string> => new Set(items.filter((x) => !x.read).map((x) => x.id));

function Item({ n, onGo }: { n: Notif; onGo?: (href: string) => void }) {
  const t = useTranslations('notif.items');
  const ago = useAgo();
  const { title, text, action, params } = notifItemText(n, useLocale());
  return (
    <li>
      <NextLink
        href={n.href}
        onClick={() => {
          void notifActions.markRead(n.id);
          onGo?.(n.href);
        }}
        className={cn('t2f-focus t2f-transition', s.item, n.read ? s.read : s.unread)}
        data-notif={n.kind}
      >
        <span aria-hidden="true" className={cn(s.tile, s[n.kind])}>
          <Icon name={KIND_ICON[n.kind]} size={20} />
          {n.flag ? (
            <span className={s.tileFlag}>
              <Flag code={n.flag} size="xs" decorative />
            </span>
          ) : null}
        </span>
        <span className={s.itemText}>
          <span className={s.itemHead}>
            <b className={s.itemTitle}>{t(title, params)}</b>
            <span className={s.ago}>{ago(n.createdAt)}</span>
          </span>
          <span className={s.itemBody}>{t(text, params)}</span>
          <span className={s.action}>{t(action, params)}</span>
        </span>
        {/* Крапка лишається на місці й гасне — ширина тексту, а з нею й висота рядка, не змінюються. */}
        <span className={cn(s.dot, n.read && s.dotOff)} aria-label={n.read ? undefined : t('unread')} aria-hidden={n.read ? true : undefined} />
      </NextLink>
    </li>
  );
}

export function NotificationsBody({ onSettings, onGo }: { onSettings: () => void; onGo?: () => void }) {
  const t = useTranslations('notif');
  const { status, items } = useNotifications();
  // Нові на момент відкриття вікна — лишаються в групі «Нові», навіть прочитані (див. шапку). Кеш зазвичай уже
  // завантажено (дзвіночок у шапці); якщо ні — знімок робимо, щойно список прийде.
  const [openedFresh, setOpenedFresh] = useState<ReadonlySet<string> | null>(() => (status === 'ready' ? unreadIds(items) : null));
  if (openedFresh === null && status === 'ready') setOpenedFresh(unreadIds(items));
  const fresh = items.filter((x) => !x.read || openedFresh?.has(x.id));
  const earlier = items.filter((x) => x.read && !openedFresh?.has(x.id));
  const unread = fresh.filter((x) => !x.read).length;
  const configureRef = useRef<HTMLButtonElement>(null);

  // Клік по сповіщенню (власник 2026-11-10): вікно лишається відкритим, доки не відкриється нова сторінка, — без
  // проблиску чату між закриттям і переходом. Посилання на цю ж сторінку — закриваємо одразу.
  const pathname = usePathname();
  const leaving = useRef<string | null>(null);
  const onGoRef = useRef(onGo);
  useEffect(() => {
    onGoRef.current = onGo;
  });
  useEffect(() => {
    if (leaving.current === null || pathname === leaving.current) return;
    leaving.current = null;
    onGoRef.current?.();
  }, [pathname]);
  const go = (href: string) => {
    if (!onGo) return;
    let target = href;
    try {
      target = new URL(href, window.location.href).pathname;
    } catch {
      // відносне посилання без бази — як є
    }
    if (normPath(target) === normPath(pathname ?? '')) onGo();
    else leaving.current = pathname;
  };

  return (
    <div className={s.body} data-block="notif-list">
      {/* Верхній рядок: «Налаштувати» ліворуч, «Прочитати все» праворуч (коли є нові). */}
      <div className={s.top}>
        <button ref={configureRef} type="button" onClick={onSettings} className={cn('t2f-focus t2f-transition', s.configure)}>
          <Icon name="filter" size={16} />
          {t('configure')}
        </button>
        {unread ? (
          <button
            type="button"
            onClick={() => {
              void notifActions.markAllRead();
              // Кнопка зникає — фокус не губиться, а переходить на сусідню.
              configureRef.current?.focus();
            }}
            className={cn('t2f-focus', s.markAll)}
          >
            {t('markAll')}
          </button>
        ) : null}
      </div>
      {/* До першого завантаження — скелет рядків; помилка — рядок з «Спробувати ще» (стани для `http`, рішення власника
          2026-11-13; у `sim` — `?simDelay=notifications.list:3000`, `?simFail=notifications.list:network`). */}
      {status === 'error' ? (
        <div role="alert" className={s.loadError} data-notif-error="">
          <Icon name="alert" size={18} />
          <span>{t('loadFailed')}</span>
          <button type="button" onClick={() => void notifActions.reload()} className={cn('t2f-focus', s.retry)}>
            {t('retry')}
          </button>
        </div>
      ) : status !== 'ready' ? (
        <div aria-busy="true" className={s.loading} data-notif-loading="">
          <span className="sr-only">{t('loading')}</span>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="chat-line" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className={s.empty}>
          <span className={s.emptyIcon}>
            <Icon name="bell" size={32} />
          </span>
          <b className={s.emptyTitle}>{t('emptyTitle')}</b>
          <p className={s.emptyText}>{t('emptyText')}</p>
        </div>
      ) : (
        <>
          {fresh.length ? (
            <section aria-labelledby="notif-new">
              <div className={s.groupHead}>
                <h3 id="notif-new" className={s.groupTitle}>
                  {t('fresh', { count: unread })}
                </h3>
              </div>
              <ul className={s.list}>
                {fresh.map((n) => (
                  <Item key={n.id} n={n} onGo={go} />
                ))}
              </ul>
            </section>
          ) : null}
          {earlier.length ? (
            <section aria-labelledby="notif-earlier">
              <h3 id="notif-earlier" className={cn(s.groupTitle, s.groupGap)}>
                {t('earlier')}
              </h3>
              <ul className={s.list}>
                {earlier.map((n) => (
                  <Item key={n.id} n={n} onGo={go} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Види, що працюють на передстартовому сайті (до 31.12): лише нагадування з графіка — штампів, чату й досягнень ще немає. */
const PRELAUNCH_KINDS: readonly NotifToggleKind[] = ['live'];

/** Налаштування сповіщень — у вікні O-NOTIF і в кабінеті. `kinds` — які види показувати (типово всі; передстарт — `live`). */
/**
 * П-ДЗ 2 «Листи-нагадування» (рішення власника 2026-11-26): рядок одразу під «Трансляція з мого графіка». Поле профілю
 * `settings.reminderEmails` (типово вимкнено — людина вмикає сама). Лист потребує пошти, тож рядок лише для того, хто
 * ввійшов; без паса графіка немає — перемикач неактивний (вимкнений), підказка та сама (макет `pdz-02-reminder-emails`).
 * Передстартова збірка має власний рядок у кабінеті (`AccountNotifications`).
 */
function ReminderEmailsRow() {
  const t = useTranslations('notif.settings.reminders');
  const hintId = useId();
  const session = useSession().session;
  const saved = useProfile()?.settings.reminderEmails ?? false;
  // Оптимістично, як решта перемикачів: положення змінюється одразу, відмова сервера повертає назад.
  const [pending, setPending] = useState<boolean | null>(null);
  if (!session?.user) return null;
  const locked = !session.hasPass;
  const change = async (v: boolean) => {
    setPending(v);
    await profileActions.update({ settings: { reminderEmails: v } });
    setPending(null);
  };
  return (
    <li className={s.setRow} data-block="reminder-emails" data-locked={locked ? '' : undefined}>
      <span aria-hidden="true" className={cn(s.tile, s.tileSm, s.live)}>
        <Icon name="at" size={18} />
      </span>
      <span className={s.setText}>
        <Switch
          label={<span className={s.setTitle}>{t('title')}</span>}
          checked={!locked && (pending ?? saved)}
          disabled={locked}
          aria-describedby={hintId}
          onCheckedChange={(v) => void change(v)}
          className={s.switch}
        />
        <span id={hintId} className={s.setHint}>
          {t('hint')}
        </span>
      </span>
    </li>
  );
}

export function NotifSettings({
  compact = false,
  kinds: shown = IS_PRELAUNCH_BUILD ? PRELAUNCH_KINDS : NOTIF_TOGGLE_KINDS,
}: {
  compact?: boolean;
  kinds?: readonly NotifToggleKind[];
}) {
  const t = useTranslations('notif.settings');
  const financeHintId = useId();
  const {
    settings: { enabled, kinds },
  } = useNotifSettings();
  const { setEnabled, setKind } = notifActions;
  return (
    <div className={cn(s.settings, compact && s.settingsCompact)} data-block="notif-settings">
      <div className={s.master}>
        <Switch label={<span className={s.setTitle}>{t('all')}</span>} checked={enabled} onCheckedChange={(v) => void setEnabled(v)} className={s.switch} />
        <p className={s.setHint}>{t('allHint')}</p>
      </div>
      <ul className={s.list}>
        {shown.map((k) => (
          <Fragment key={k}>
            <li className={s.setRow}>
              <span aria-hidden="true" className={cn(s.tile, s.tileSm, s[k])}>
                <Icon name={KIND_ICON[k]} size={18} />
              </span>
              <span className={s.setText}>
                <Switch label={<span className={s.setTitle}>{t(`${k}.title`)}</span>} checked={enabled && kinds[k]} disabled={!enabled} onCheckedChange={(v) => void setKind(k, v)} className={s.switch} />
                <span className={s.setHint}>{t(`${k}.hint`)}</span>
                {k === 'live' && FULL_SITE_BUILD ? <StreamSwitches /> : null}
              </span>
            </li>
            {k === 'live' && !IS_PRELAUNCH_BUILD ? <ReminderEmailsRow /> : null}
          </Fragment>
        ))}
        <li className={s.setRow} data-notif-finance="">
          <span aria-hidden="true" className={cn(s.tile, s.tileSm, s.pay)}>
            <Icon name={KIND_ICON.pay} size={18} />
          </span>
          <span className={s.setText}>
            {/* Службовий вид (SPEC-19 [А1]): завжди ввімкнений, не залежить від «Усіх сповіщень»; без обробника. */}
            <Switch
              label={<span className={s.setTitle}>{t('finance.title')}</span>}
              checked
              disabled
              aria-disabled="true"
              aria-describedby={financeHintId}
              className={cn(s.switch, s.switchLocked)}
            />
            <span id={financeHintId} className={s.setHint}>
              {t('finance.hint')}
            </span>
          </span>
        </li>
      </ul>
    </div>
  );
}
