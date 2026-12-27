'use client';

/**
 * Штамп під рядком дій плеєра — окремий блок, не вікно `OverlayManager` (рішення власника 2026-11-01): вікна збоку
 * («Обрати трансляцію», «Ще дії», «Поділитися», оцінка, пропозиції) його не прибирають.
 * - `moment:stamp` (+15 с) показує штамп подій цієї півночі з «ударом» печатки (`showStampMoment` у `useMomentWindows`);
 * - після перезавантаження — штамп поточної події ефіру, якщо він уже є, без удару;
 * - `air:handover` прибирає штамп попередньої події;
 * - поки під ним інше вікно (оцінка, пропозиція), «Поділитися» вторинна — коралова кнопка на екрані одна;
 * - «Як тобі шоу?» (`StampRate`) — під кнопками разом зі штампом (рішення 2026-11-01): «×» прибирає й оцінку, оцінити
 *   можна в паспорті;
 * - «Увійди» відкриває вхід на місці чату (трансляція не зупиняється), «Мій паспорт» — сторінка `/passport/`;
 * - «Сказати тост» (дошки `Desk-Stamp-Header` / `Phone-Stamp-Header` v2, 2026-11-12) — вікно тосту (`useOpenToastWindow`);
 * - «Подивитися штамп» у святі шапки прокручує сюди й ставить фокус на картку (`[data-stamp-card]`);
 * - поява — одразу, без анімації блока (правка власника 2026-11-01); удар печатки й конфеті — як були;
 * - «×» прибирає цей штамп усюди — головна, кімната, інші вкладки — і після перезавантаження (`guest.stampsDismissed`); у
 *   паспорті й на сторінці його країни він лишається: картка гасне й трохи
 *   відпливає вгору, потім порожнє місце стягується.
 */
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useOpenAuthWindow } from '@/components/auth/AuthWindow';
import { useHeaderUser } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { Reveal } from '@/components/primitives/Reveal';
import { useOverlay } from '@/components/shell/OverlayManager';
import { useOpenToastWindow } from '@/components/toast/ToastWindow';
import { useCanToast } from '@/components/toast/useToastSeason';
import { shareWindowSpec } from '@/components/stamp/Share';
import { Stamp, type StampEntry } from '@/components/stamp/Stamp';
import { StampRate } from '@/components/stamp/StampRate';
import { useHasStamp, useStamps, useUnconfirmedStamps } from '@/lib/api/hooks/passport';
import { patchedData } from '@/lib/api/hooks/site';
import { isRateable } from '@/lib/passport/passport';
import type { Stars } from '@/lib/data/types';
import { on } from '@/lib/events/bus';
import { ratingActions, useMyVotes } from '@/lib/api/hooks/rating';
import { useAccountStore } from '@/stores/account';
import { useGuestStore } from '@/stores/guest';
import { utcLabel } from '@/lib/map/model';
import { stampPlace } from '@/lib/stamp/stampPlace';
import { create } from 'zustand';
import { useHasPass } from '@/lib/api/hooks/auth';

interface StampMoment {
  eventIds: string[];
  stamping: boolean;
}

/** Сторінка «Мій паспорт Нових років». */
export const PASSPORT_HREF = '/passport/';
const LEAVE_MS = 220;
const reducedMotionOn = () => typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion !== 'false';

const useStampMoment = create<{ moment: StampMoment | null }>(() => ({ moment: null }));

/** +15 с: показати штамп цих подій (з «ударом», якщо момент не запізнілий). */
export function showStampMoment(eventIds: readonly string[], stamping: boolean): void {
  const moment = { eventIds: [...eventIds], stamping };
  useStampMoment.setState({ moment });
  // Удар — один раз: блок, змонтований пізніше (інша сторінка), показує штамп уже на місці.
  if (stamping && typeof window !== 'undefined') {
    window.setTimeout(() => {
      if (useStampMoment.getState().moment === moment) useStampMoment.setState({ moment: { ...moment, stamping: false } });
    }, 3000);
  }
}

/** Тести й зміна ефіру. */
export function clearStampMoment(): void {
  useStampMoment.setState({ moment: null });
}

export function stampEntry(eventId: string): StampEntry | null {
  const data = patchedData();
  const event = data.eventsById.get(eventId);
  if (!event) return null;
  const country = data.countriesByIso.get(event.countryIso);
  const place = stampPlace(data, eventId);
  const entry: StampEntry = {
    eventId,
    city: place?.title ?? '',
    ...(place?.solo ? { solo: true } : {}),
    countryName: country?.name.uk ?? '',
    flagCode: country?.flagCode ?? event.countryIso,
    illustrationId: country?.illustrationId ?? 'generic',
  };
  // Країна з кількома поясами: штамп — за кожен пояс, пояс видно в штампі (рішення 2026-11-05).
  const zone = data.zonesById.get(event.zoneId);
  if (country && country.zoneIds.length > 1 && zone) entry.zone = utcLabel(zone.offsetMinutes);
  return entry;
}

export interface StampBlockProps {
  /** Подія, яку зараз показує плеєр сторінки. */
  eventId: string | null;
  /**
   * Сторінка країни (власник 2026-12-27): події цієї сторінки. Штамп за них висить постійно, без «×» і попри прибраний деінде;
   * штампи інших країн тут не показуємо.
   */
  pageEventIds?: readonly string[];
  /**
   * Кімната перегляду: події всіх вікон. Показуємо штамп головного вікна (або найсвіжіший із вікон), а решту отриманих —
   * рядком «Ще в кімнаті: прапори ✓ · Усі в паспорті ›» (власник 2026-11-05).
   */
  roomEventIds?: readonly string[];
  className?: string;
}

/** Кабінет → «Підказки паспорта на сторінках» вимкнено — блоку під плеєром немає (штамп однаково записується). */
export function StampBlock(props: StampBlockProps) {
  const hints = useAccountStore((st) => st.passportHints);
  return hints ? <StampBlockView {...props} /> : null;
}

function StampBlockView({ eventId, pageEventIds, roomEventIds, className }: StampBlockProps) {
  const tRoom = useTranslations('room.stamp');
  const ownStamps = useStamps();
  // Сервер не підтвердив штамп довше хвилини — тихий рядок у картці (стан №14); штамп лишається.
  const unconfirmed = useUnconfirmedStamps();
  const tShare = useTranslations('share');
  const { open, current: win } = useOverlay();
  const openAuth = useOpenAuthWindow();
  const openToast = useOpenToastWindow();
  // «Сказати тост» на картці — лише поки свято йде (рішення власника 2026-11-13).
  const canToast = useCanToast();
  const router = useRouter();
  const user = useHeaderUser();
  const moment = useStampMoment((s) => s.moment);
  const hasStamp = useHasStamp(eventId);
  const dismissed = useGuestStore((s) => s.stampsDismissed);
  const dismissStamps = useGuestStore((s) => s.dismissStamps);
  const myVotes = useMyVotes();
  const guestId = useGuestStore((s) => s.id);
  // Під штампом — пропозиція пасу (`OfferBlock`) зі своєю кораловою дією → «Поділитися» вторинна.
  const hasPass = useHasPass();
  const offerShown = useGuestStore((s) => {
    if (hasPass) return false;
    const last = s.offers.history.findLast((e) => e.kind === 'pass-offer');
    return !!last && last.dismissedAt === undefined;
  });

  useEffect(() => on('air:handover', () => clearStampMoment()), []);
  // «Скинути стан гостя» (машина часу): показаний штамп належав попередньому гостю.
  const lastGuest = useRef(guestId);
  useEffect(() => {
    if (lastGuest.current !== guestId) clearStampMoment();
    lastGuest.current = guestId;
  }, [guestId]);

  const roomGot = roomEventIds ? roomEventIds.filter((id) => ownStamps.some((x) => x.eventId === id)) : [];
  // Прибраний будь-де («×» на головній, у кімнаті) — прибраний усюди; у кімнаті тоді на черзі ще не прибраний штамп іншого вікна.
  const roomLeft = roomGot.filter((id) => !dismissed?.includes(id));
  const roomPrimary = roomEventIds ? (eventId && roomLeft.includes(eventId) ? eventId : roomLeft[roomLeft.length - 1]) : undefined;
  const own = pageEventIds?.filter((id) => moment?.eventIds.includes(id) || ownStamps.some((x) => x.eventId === id));
  const ownMain = own && (eventId && own.includes(eventId) ? eventId : own[0]);
  const ids = own
    ? ownMain
      ? [ownMain]
      : []
    : (moment?.eventIds ?? (roomEventIds ? (roomPrimary ? [roomPrimary] : []) : eventId && hasStamp ? [eventId] : [])).filter(
        (id) => !dismissed?.includes(id),
      );
  const roomOthers = roomGot.filter((id) => !ids.includes(id)).map(stampEntry).filter((e): e is StampEntry => e !== null);
  const more = roomEventIds
    ? {
        count: roomOthers.length,
        line: roomOthers.length ? (
          <>
            <span className="text-text-muted">{tRoom('more')}</span>
            {roomOthers.map((e) => (
              <span key={e.eventId} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface-raised pl-1 pr-2.5 text-label-sm text-text">
                <Flag code={e.flagCode} size="xs" decorative />
                {e.city}
                <Icon name="check" size={14} className="text-highlight" />
              </span>
            ))}
            <NextLink href={PASSPORT_HREF} className="t2f-focus inline-flex items-center gap-0.5 rounded-sm text-label-sm text-text underline underline-offset-2">
              {tRoom('all')}
              <Icon name="chevron-right" size={14} />
            </NextLink>
          </>
        ) : null,
      }
    : undefined;
  const key = ids.join('|');
  const list = ids.map(stampEntry).filter((e): e is StampEntry => e !== null);
  const visible = list.length > 0;

  // «×»: картка спершу гасне й трохи відпливає вгору (≈ 220 мс), потім порожнє місце плавно стягується. Позначку
  // «зникає» не знімаємо, поки місце стягується (інакше картка на мить повертається); знімаємо, коли штамп знову видно.
  const [leaving, setLeaving] = useState<string | null>(null);
  // Поки блок плавно зникає після «×», показуємо той самий штамп.
  const [shown, setShown] = useState<{ key: string; list: StampEntry[]; stamping: boolean } | null>(null);
  useEffect(() => {
    if (visible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- запам’ятати останній показаний штамп для анімації зникнення
      setShown({ key, list, stamping: !!moment?.stamping });
      setLeaving(null);
    }
    // `list` похідний від `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, key, moment?.stamping]);
  const current = visible ? { key, list, stamping: !!moment?.stamping } : shown;

  const leaveTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  const dismiss = (entries: StampEntry[], k: string) => {
    // Разом із штампами, названими в тій самій плашці кімнати («Ще в кімнаті: …»): одне «×» — одна плашка.
    const ids = [...entries.map((e) => e.eventId!), ...roomGot].filter(Boolean);
    if (reducedMotionOn()) return dismissStamps(ids);
    setLeaving(k);
    leaveTimer.current = window.setTimeout(() => {
      dismissStamps(ids);
    }, LEAVE_MS);
  };

  const values: Partial<Record<string, Stars>> = {};
  for (const e of current?.list ?? []) {
    const stars = e.eventId ? myVotes[e.eventId] : undefined;
    if (stars !== undefined) values[e.eventId!] = stars;
  }
  // «Як тобі шоу?» — лише святкування з трансляцією (`isRateable`), як у паспорті й «Рейтингу святкувань».
  const rateRows = (current?.list ?? [])
    .filter((e) => !!e.eventId && isRateable(patchedData(), e.eventId))
    .map((e) => ({ eventId: e.eventId!, city: e.city }));

  return (
    <Reveal open={visible} className={cn('t2f-reveal-instant', className)}>
      {current ? (
        // `key` — новий штамп — новий блок (позначка «зникає» попереднього не переходить на нього).
        <div key={current.key} className="pb-4" data-stamp-block="" data-leaving={leaving === current.key || undefined}>
          <Stamp
            key={current.key}
            stamps={current.list}
            stamping={current.stamping}
            quiet={win?.kind === 'inflow' || offerShown}
            signedIn={!!user}
            saveState={current.list.some((e) => !!e.eventId && unconfirmed.includes(e.eventId)) ? 'unconfirmed' : 'saved'}
            onShare={() => open(shareWindowSpec(current.list, tShare('title')))}
            onSignIn={() => openAuth('signin')}
            onPassport={() => router.push(PASSPORT_HREF)}
            onToast={canToast ? () => openToast() : undefined}
            onClose={pageEventIds ? undefined : () => dismiss(current.list, current.key)}
            more={more && more.count > 0 ? more : undefined}
            rate={
              rateRows.length ? <StampRate rows={rateRows} values={values} onRate={(id, stars) => void ratingActions.vote(id, stars)} /> : undefined
            }
          />
        </div>
      ) : null}
    </Reveal>
  );
}
