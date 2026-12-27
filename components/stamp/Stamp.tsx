'use client';

/**
 * C14. Stamp (AchievementCard) — ачівка «Новий штамп у паспорті» за дошкою `Desk-Stamp-Open` (рішення власника 2026-11-01).
 * Окремий блок під рядком дій плеєра (`StampBlock`), не вікно `OverlayManager`: вікна збоку його не прибирають.
 * Завжди розгорнутий, без згортання: зліва тонка смужка кольорів прапора, текст і кнопки; справа — листівка міста
 * з печаткою (`StampArt`, «старий» вигляд). На телефоні листівка на всю ширину згори, назва й країна — по центру.
 * «×» прибирає саме цей штамп (він лишається в «Мій паспорт»); без `onClose` хрестика немає (сторінка країни — штамп
 * висить постійно, рішення 2026-11-05). Країна з кількома поясами — штамп за кожен пояс: пояс у підзаголовку й на печатці.
 *
 * Дошки `Desk-Stamp-Header` / `Phone-Stamp-Header` v2 (рішення власника 2026-11-12): дія «Сказати тост» (золота рамка, келих)
 * між «Поділитися» і «Мій паспорт»; на телефоні картка окремим блоком із повітрям — мітка, місто й країна ліворуч,
 * листівка, «Поділитися» на всю ширину, під нею «Сказати тост» і «Мій паспорт» поруч, оцінка рядком за рискою.
 * Картка — ціль «Подивитися штамп» зі свята в шапці (`data-stamp-card`, фокус програмно).
 *
 * Стани: `stamping` (удар штемпеля ≈ 0,6 с + конфеті — лише у `lively`), `multi` («Сідней · Мельбурн»),
 * `unconfirmed` — сервер не підтвердив штамп довше хвилини (стан шва №14, 2026-11-14): тихий рядок «Штамп збережено на
 * цьому пристрої — додамо до паспорта, щойно з’явиться зв’язок» на місці «Уже в твоєму паспорті», без кнопок (повтор — сам). Коралова «Поділитися» реєструється в `lib/overlay/coral`
 * (кнопка звуку стає нейтральною); alt листівки = текст штампа.
 */
import { upperInSite } from '@/lib/i18n/localeTag';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { Reveal } from '@/components/primitives/Reveal';
import { flagGradient } from '@/lib/flags/colors';
import { useRegisterCoral } from '@/lib/overlay/coral';
import st from './stamp.module.css';
import { EventStamp, hasKitStamp } from './EventStamp';
import './StampMotion.css';

export interface StampEntry {
  eventId?: string;
  /** Підпис штампа (`stampPlace`): країна з одним поясом — «Таїланд», з кількома — місто чи регіон («Сідней»). */
  city: string;
  /** Підпис — сама країна: під ним її не повторюємо. */
  solo?: boolean;
  /** Назва країни в називному відмінку («Австралія»). */
  countryName: string;
  flagCode: string;
  illustrationId: string;
  /** Пояс («UTC−5») — лише для країн з кількома поясами. */
  zone?: string;
}

/** `unconfirmed` — штамп показано, але сервер його ще не підтвердив (повторюємо у фоні). */
export type StampSaveState = 'saved' | 'unconfirmed';

export interface StampProps {
  /** Одна або кілька подій цього моменту (кілька → «Сідней · Мельбурн»). */
  stamps: StampEntry[];
  /** Зіграти «удар» штемпеля й конфеті (лише у `lively`; під «зменшити рух» штемпель одразу на місці). */
  stamping?: boolean;
  /** Гість з акаунтом? Для гостя без входу показуємо «Збережено на цьому пристрої · Увійди…». */
  signedIn?: boolean;
  saveState?: StampSaveState;
  onShare?: () => void;
  onPassport?: () => void;
  /** «Сказати тост» — вікно тосту (`useOpenToastWindow`); без обробника кнопки немає. */
  onToast?: () => void;
  onSignIn?: () => void;
  /** Під штампом інше вікно з власною кораловою дією (пропозиція, оцінка) → «Поділитися» стає вторинною: коралова — одна. */
  quiet?: boolean;
  /** «×» — прибрати цей штамп. */
  onClose?: () => void;
  /** «Як тобі шоу?» рядком під кнопками (з +5 хв): плавно розкривається, коли з’являється. */
  rate?: ReactNode;
  /**
   * Кімната перегляду (власник 2026-11-05): «Ще в кімнаті: прапори ✓ · Усі в паспорті ›» — на місці рядка «Збережено на
   * цьому пристрої», і «· +N ще» поруч із «Новий штамп у паспорті».
   */
  more?: { line: ReactNode; count: number };
  className?: string;
}

const CONFETTI_TONES = ['var(--color-highlight)', 'var(--color-primary)', 'var(--color-text)'] as const;
const CONFETTI = Array.from({ length: 16 }, (_, i) => ({
  left: `${(i * 37 + 6) % 94}%`,
  drift: `${(((i * 13) % 5 - 2) * 14) / 16}rem`,
  spin: `${240 + i * 31}deg`,
  delay: `${(i % 6) * 110}ms`,
  tone: CONFETTI_TONES[i % CONFETTI_TONES.length],
}));

/** Тривалість «удару» + конфеті, після якої `data-stamping` знімається. */
const STAMPING_MS = 2600;

export function Stamp({
  stamps,
  stamping = false,
  quiet = false,
  signedIn = false,
  saveState = 'saved',
  onShare,
  onPassport,
  onToast,
  onSignIn,
  onClose,
  rate,
  more,
  className,
}: StampProps) {
  const t = useTranslations('windows.achievement');
  const titleId = useId();

  const [playing, setPlaying] = useState(stamping);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- синхронізація з пропом `stamping` і таймер завершення
    setPlaying(stamping);
    if (!stamping) return;
    const id = window.setTimeout(() => setPlaying(false), STAMPING_MS);
    return () => window.clearTimeout(id);
  }, [stamping]);

  useRegisterCoral(!quiet);

  const first = stamps[0];
  if (!first) return null;

  const cities = stamps.map((s) => s.city);
  const placesShort = cities.length === 2 ? t('multi', { first: cities[0]!, second: cities[1]! }) : cities.join(' · ');
  const zone = stamps.length === 1 ? first.zone : undefined;
  const countries = [...new Set(stamps.filter((s) => !s.solo).map((s) => s.countryName))].join(' · ') + (zone ? ` · ${zone}` : '');
  const stampText = t('stamped', { city: upperInSite(zone ? `${placesShort} · ${zone}` : placesShort) });
  const multi = stamps.length > 1;
  const unconfirmed = saveState === 'unconfirmed';
  const strip = flagGradient(first.flagCode);

  const content: ReactNode = (
    <>
      {/* Смужка кольорів прапора — лівий край картки (загинається по заокругленнях кутів), плавний градієнт переважних
          кольорів (`lib/flags/colors`), білий — білий; за нею ледь помітне сяйво. Текст на неї не лягає. */}
      {strip ? (
        <>
          <span aria-hidden="true" className={st.glow} style={{ '--flag': strip } as CSSProperties} />
          <span aria-hidden="true" className={st.strip} style={{ '--flag': strip } as CSSProperties} />
        </>
      ) : null}
      <p className={st.head}>
        {t('heading')}
        {more && more.count > 0 ? <span className="font-semibold text-text-secondary"> · {t('moreCount', { count: more.count })}</span> : null}
      </p>
      <div className={st.art}>
        <div data-stamping={playing ? 'true' : 'false'} className="relative overflow-hidden rounded-md">
          <EventStamp eventId={first.eventId} illustrationId={first.illustrationId} stampText={stampText} stamping={playing} />
          <span aria-hidden="true" className="t2f-stamp-spark" style={hasKitStamp(first.eventId) ? { right: 'auto', left: '3.5rem' } : undefined} />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0">
            {CONFETTI.map((c, i) => (
              <span
                key={i}
                className="t2f-confetti"
                style={{ '--left': c.left, '--drift': c.drift, '--spin': c.spin, '--delay': c.delay, '--tone': c.tone } as CSSProperties}
              />
            ))}
          </span>
        </div>
      </div>
      <div className={st.body}>
        <div className={st.titleBlock}>
          <h2 id={titleId} className={st.title}>
            <span className={st.flags}>
              {stamps.map((s) => (
                <Flag key={s.flagCode + (s.eventId ?? s.city)} code={s.flagCode} size="md" decorative />
              ))}
            </span>
            {/* Слова — окремо: на планшеті назва переноситься лише цілими словами, не на дефісі (2026-11-10). */}
            <span>
              {placesShort.split(' ').map((w, i) => (
                <Fragment key={i}>
                  {i > 0 ? ' ' : null}
                  <span className={st.word}>{w}</span>
                </Fragment>
              ))}
            </span>
          </h2>
          <p className={st.sub}>{countries ? t('subline', { country: countries }) : t('sublineSolo')}</p>
        </div>
        {unconfirmed ? (
          <p className={cn('flex items-center gap-1.5 text-text-secondary', st.saved, st.line)} data-row="stamp-unconfirmed" role="status">
            <Icon name="clock" size={16} className="shrink-0" />
            {t('unconfirmed')}
          </p>
        ) : (
          <>
            <p className={cn('flex items-center gap-1.5', st.inPassport, st.line)} data-row="in-passport">
              <Icon name="check" size={16} />
              {t('inPassport')}
            </p>
            {more ? (
              <div className={cn('flex flex-wrap items-center gap-2', st.saved)} data-row="room-more">
                {more.line}
              </div>
            ) : !signedIn ? (
              <p className={st.saved} data-row="saved-local">
                {t.rich('savedLocal', {
                  signIn: (chunks) => (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="t2f-focus -my-3 inline-flex min-h-touch-min items-center rounded-sm text-body-strong text-text underline underline-offset-2"
                    >
                      {chunks}
                    </button>
                  ),
                })}
              </p>
            ) : null}
          </>
        )}
      </div>
      <div className={cn(st.actions, onToast && st.actionsToast)}>
        <Button variant={quiet ? 'secondary' : 'coral'} size="lg" iconLeft="share" onClick={onShare} className={st.share}>
          {t('share')}
        </Button>
        {onToast ? (
          <Button variant="secondary" size="lg" iconLeft="glass" onClick={onToast} className={st.toast} data-action="stamp-toast">
            {t('toast')}
          </Button>
        ) : null}
        <Button variant="secondary" size="lg" iconLeft="passport" onClick={onPassport} className={st.passport}>
          {t('passport')}
        </Button>
      </div>
      <Reveal open={!!rate} className={st.rate}>
        {rate}
      </Reveal>
    </>
  );

  return (
    <section
      aria-labelledby={titleId}
      tabIndex={-1}
      data-stamp-card=""
      data-stamp={multi ? 'multi' : 'expanded'}
      data-save-state={saveState}
      className={cn(
        // Без золотої рамки (правка власника 2026-11-01): край картки — смужка прапора.
        't2f-focus relative overflow-hidden rounded-lg bg-surface-raised',
        st.card,
        className,
      )}
    >
      {content}
      {onClose ? (
        <IconButton
          icon="close"
          variant="plain"
          iconSize={18}
          aria-label={t('dismiss')}
          className="absolute right-0.5 top-0 text-text-muted md:right-1.5 md:top-2"
          onClick={onClose}
        />
      ) : null}
    </section>
  );
}

/** Назва з інвентаря компонентів (C14). */
export const AchievementCard = Stamp;
