'use client';

/**
 * Рядок під вікнами кімнати: «Кімната перегляду · N з 4», відлік до найближчої півночі й дії («Додати / Замінити
 * трансляцію», «Поділитися», «Режим вечірки», «⋯»). Телефон — компактний варіант. Виокремлено з `RoomLive.tsx` (WP-F).
 * Макет кімнати передстартового сайту («Як працює кімната», рішення власника 2026-12-02): без `onAdd` і `onMore` —
 * без «Додати трансляцію» і «⋯», `party={false}` — без «Режиму вечірки», назва — не `<h1>` (`titleAs`). Кімната сайту
 * свята передає все й не змінюється.
 */
import { inSiteLocale } from '@/lib/i18n/siteLocale';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import NextLink from 'next/link';
import type { ReactNode } from 'react';
import { TimerDigits } from '@/components/live/Caption';
import { Button } from '@/components/primitives/Button';
import { Icon } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { usePartyHref } from '@/components/shell/OverlayManager';
import s from '@/components/room/room.module.css';

export function RoomInfoBar({
  phone,
  count,
  limit,
  soundLive,
  soundTitle,
  nextMidnight,
  nextCities,
  timerText,
  timerVeiled = false,
  chatButton,
  onAdd,
  onShare,
  onMore,
  party = true,
  titleAs: Title = 'h1',
}: {
  phone: boolean;
  /** Кількість вікон у кімнаті. */
  count: number;
  limit: number;
  soundLive: boolean;
  soundTitle: string;
  nextMidnight: number | undefined;
  nextCities: readonly string[];
  timerText: string;
  /** Остання хвилина до півночі, поки у вікні з цією північчю йде відео: цифри розмиті, як на головній. */
  timerVeiled?: boolean;
  chatButton: ReactNode;
  /** Без значення — без «Додати / Замінити трансляцію» (макет кімнати передстартового сайту). */
  onAdd?: () => void;
  onShare: () => void;
  /** Без значення — без «⋯». */
  onMore?: () => void;
  /** `false` — без «Режиму вечірки» (на передстартовому сайті його сторінки ще немає). */
  party?: boolean;
  /** Тег назви «Кімната перегляду»: на сторінці кімнати — `h1`, у макеті на сторінці з власним заголовком — інший. */
  titleAs?: 'h1' | 'h2' | 'p';
}) {
  const t = useTranslations('room.page');
  const tShare = useTranslations('room.share');
  const tPlayer = useTranslations('player');
  const router = useRouter();
  // «Режим вечірки»: телефон і планшет-портрет — `/tv-info/` (2026-11-10).
  const partyHref = usePartyHref();
  const full = count >= limit;

  const sub =
    count === 0
      ? t('subEmpty', { limit })
      : count > 1
        ? soundLive
          ? t('sub', { count, limit, title: soundTitle })
          : t('subMuted', { count, limit })
        : t('subOne', { count, limit });
  const addBtn = !onAdd ? null : full ? (
    <Button variant="secondary" iconLeft="swap" onClick={onAdd} data-action="room-replace">
      {t('replaceButton')}
    </Button>
  ) : (
    <Button variant="secondary" iconLeft="plus" onClick={onAdd} data-action="room-add">
      {t('addButton')}
    </Button>
  );

  return phone ? (
    <div className={s.phoneActions}>
      <div className={s.phoneTimer}>
        <span>
          {nextMidnight
            ? t('phoneTimer', { count, limit })
            : t('phoneCount', { count, limit })}
        </span>
        {nextMidnight ? (
          <b>{timerVeiled ? <TimerDigits key={nextMidnight} digits={timerText} veiled hint={false} /> : timerText}</b>
        ) : null}
      </div>
      <div className={s.phoneRow}>
        {onAdd ? (
          <Button
            variant="secondary"
            compact
            iconLeft={full ? 'swap' : 'plus'}
            onClick={onAdd}
            data-action={full ? 'room-replace' : 'room-add'}
          >
            {full ? t('replaceShort') : t('addShort')}
          </Button>
        ) : null}
        <span className={s.spacer} />
        <IconButton icon="share" variant="ring" aria-label={tShare('button')} onClick={onShare} />
        {party ? (
          <IconButton
            icon="monitor"
            variant="ring"
            aria-label={tPlayer('partyMode')}
            onClick={() => router.push(partyHref)}
          />
        ) : null}
        {onMore ? (
          <IconButton
            icon="more"
            variant="plain"
            aria-label={tPlayer('moreActions')}
            onClick={onMore}
          />
        ) : null}
      </div>
    </div>
  ) : (
    <>
      <div className={s.info}>
        <div className={s.infoText}>
          <Title className={s.infoTitle}>{t('heading')}</Title>
          <p className={s.infoSub}>{sub}</p>
        </div>
        {/* Чат сховано — «Показати чат» поруч із таймером, як на головній. */}
        {chatButton}
        {nextMidnight ? (
          <div className={s.timer} data-room-timer="">
            <span>{t('untilMidnight', { cities: nextCities.join(inSiteLocale({ uk: ' і ', en: ' and ', es: ' y ', fr: ' et ' })) })}</span>
            <b>{timerVeiled ? <TimerDigits key={nextMidnight} digits={timerText} veiled hint /> : timerText}</b>
          </div>
        ) : count ? (
          <div className={s.timer}>
            <span>{t('allPast')}</span>
          </div>
        ) : null}
      </div>
      <div className={s.actions}>
        {addBtn}
        <Button variant="secondary" iconLeft="share" onClick={onShare} data-action="room-share">
          {tShare('button')}
        </Button>
        <span className={s.spacer} />
        {party ? (
          <Button asChild variant="tonal">
            <NextLink href={partyHref} data-action="party-mode">
              <Icon name="monitor" size={18} />
              {tPlayer('partyMode')}
            </NextLink>
          </Button>
        ) : null}
        {onMore ? (
          <IconButton
            icon="more"
            variant="ring"
            aria-label={tPlayer('moreActions')}
            aria-haspopup="dialog"
            onClick={onMore}
          />
        ) : null}
      </div>
    </>
  );
}
