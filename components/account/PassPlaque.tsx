'use client';

/**
 * Плашка пасу в профілі кабінету: стан пасу, квитанція / «Що це», «Отримати» (під час святкування — вікно пасу).
 * Пас лише на цьому пристрої (акаунт, у який ввійшли, уже мав власний пас, тож пас пристрою лишився неприєднаним;
 * рішення 2026-11-15) — чесно: «на цьому пристрої».
 */

import { PASS_AFTER, PASS_ON_SALE, SALE_OFF_STYLE } from '@/lib/pass/sale';
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { useOpenPassWindow } from '@/components/pass/PassWindow';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { usePassNight, useSession } from '@/lib/api/hooks/auth';
import { useMyStreamer } from '@/lib/api/hooks/streamers';
import { hasSitePage, useSitePath } from '@/lib/auth/paths';
import { getData } from '@/lib/data/load';
import { isCelebrating } from '@time2fest/rules/time';
import { useNow } from '@/lib/time/TimeProvider';
import s from './account.module.css';
import p from './passPlaque.module.css';

export function PassPlaque({ hasPass: sessionPass }: { hasPass: boolean }) {
  const t = useTranslations('account.pass');
  const ts = useTranslations('streamer.account');
  const mine = useMyStreamer();
  const streamer = mine.streamer !== null;
  const hasPass = sessionPass || streamer;
  const openPass = useOpenPassWindow();
  const path = useSitePath();
  const celebrating = isCelebrating(useNow({ granularity: 'minute' }), getData());
  const session = useSession().session;
  // SPEC-17 AC-52: пас повернено (стан №9) — лише коли активного паса немає, зокрема паса для стрімера (власник 2026-12-23).
  const refunded = !hasPass && mine.ready && session?.passRefund?.status === 'refunded';
  const device = hasPass && session?.passOn === 'device' ? session.devicePass : null;
  // П-ДЗ 1: «Пас діє на Новий рік 2026/27» — з `passNight` сервера.
  const night = usePassNight();
  return (
    <div className={cn(s.plaque, hasPass ? s.plaqueOn : s.plaqueOff)} data-block="pass-plaque" data-pass={device ? 'device' : hasPass ? 'active' : refunded ? 'refunded' : 'inactive'}>
      <span aria-hidden="true" className={s.plaqueIcon}>
        <Icon name="ticket" size={22} />
      </span>
      <div className={s.plaqueText}>
        <div className={s.plaqueTitle}>
          {streamer && hasPass ? ts('passTitle') : t('title')}
          <span className={cn(s.status, hasPass ? s.statusOn : s.statusOff)}>{device ? t('device') : hasPass ? t('active') : refunded ? t('off') : t('inactive')}</span>
        </div>
        <p className={s.plaqueHint}>
          {streamer && hasPass
            ? ts('passText')
            : device
            ? t('deviceText')
            : hasPass
              ? night
                ? t('activeNight', { night })
                : t('activeText')
              : refunded
                ? t('refundedText')
                : t.rich('inactiveText', { b: (x) => <b>{x}</b> })}
        </p>
      </div>
      <div className={cn(s.plaqueActs, p.acts)}>
        {hasPass ? (
          <>
            {/* TODO(квитанція): посилання на квитанцію Creem (лист від Creem) — поки сторінка «Оплата й повернення». */}
            {hasSitePage('payments') ? (
              <NextLink href={path('payments')} className={cn('t2f-focus', s.link)}>
                {t('receipt')}
              </NextLink>
            ) : null}
            {/* Після свята головне в пасі - подарунки (власник 2027-01-02). */}
            {PASS_AFTER && sessionPass && hasSitePage('gifts') ? (
              <NextLink href={path('gifts')} className={cn('t2f-focus t2f-transition', s.btn, s.gold)} data-action="plaque-gifts">
                {t('gifts')}
              </NextLink>
            ) : (
              <NextLink href={path('pass')} className={cn('t2f-focus t2f-transition', s.btn, s.line)}>
                {t('what')}
              </NextLink>
            )}
          </>
        ) : (
          <>
            <NextLink href={path('pass')} className={cn('t2f-focus', s.link, s.under)}>
              {t('more')}
            </NextLink>
            {PASS_ON_SALE ? <NextLink
              href={path('pass')}
              onClick={(e) => {
                if (!celebrating) return;
                e.preventDefault();
                openPass();
              }}
              className={cn('t2f-focus t2f-transition', s.btn, s.gold)}
            >
              {t('get')}
            </NextLink> : (
              <button type="button" disabled className={cn(s.btn, s.line)} style={SALE_OFF_STYLE}>
                {t('get')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
