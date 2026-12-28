'use client';

/**
 * «Уже наживо» сторінки країни (рішення власника 2026-12-28): трансляції країни вже йдуть, а на екрані ще сцена відліку. Дотик
 * вмикає трансляцію вгорі. Комп'ютер - картки поверх сцени (нашої, не плеєра YouTube) праворуч унизу, телефон - рядок під нею.
 * Згортається кнопкою з лічильником; згорнуте лишається згорнутим до кінця сеансу.
 * До 1280 px сцена поруч із чатом завузька для карток - там теж рядок під нею (`narrow`). Багато трансляцій - список прокручується.
 */
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { Reveal } from '@/components/primitives/Reveal';
import type { StreamRowData } from '@/lib/live/countryData';
import { STREAM_TYPE_KEY } from '@/lib/live/streamType';
import { windowThumb } from '@/lib/live/thumb';
import s from './LiveNow.module.css';

const KEY = 't2f:session:liveNowClosed';

export interface LiveNowProps {
  rows: readonly StreamRowData[];
  /** Що грає зараз (людина вже обрала). */
  currentId?: string | null;
  onPick(row: StreamRowData): void;
}

const readClosed = () => {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/** Малюється лише коли час уже відомий (після гідратації), тож сховище можна читати одразу. */
export function LiveNow({ rows, currentId = null, onPick, variant }: LiveNowProps & { variant: 'scene' | 'row' | 'narrow' }) {
  const t = useTranslations('player');
  const tType = useTranslations('liveCards.eventCard.type');
  const id = useId();
  const [closed, setClosed] = useState(readClosed);
  const toggle = () => {
    try {
      sessionStorage.setItem(KEY, closed ? '0' : '1');
    } catch {
      // без збереження
    }
    setClosed(!closed);
  };
  return (
    <div data-live-now={variant} className={cn(variant === 'scene' ? s.scene : s.row, variant === 'narrow' && s.narrow)}>
      <button type="button" aria-expanded={!closed} aria-controls={id} onClick={toggle} className={cn('t2f-focus', s.toggle)}>
        <span aria-hidden="true" className={s.dot} />
        {t('liveNowTitle')}
        <span className={s.count}>{rows.length}</span>
        <span aria-hidden="true" className={s.chevron} data-open={!closed}>
          <Icon name="chevron-down" size={16} strokeWidth={2} />
        </span>
      </button>
      <Reveal open={!closed} id={id} {...(s.body ? { className: s.body } : {})}>
        <ul aria-label={t('liveNowTitle')} className={s.list}>
          {rows.map((row) => {
            const thumb = windowThumb(row);
            return (
              <li key={row.id} className={s.item}>
                <button type="button" data-live-now-card={row.id} aria-current={row.id === currentId ? 'true' : undefined} onClick={() => onPick(row)} className={cn('t2f-focus t2f-press', s.card)}>
                  <span aria-hidden="true" className={s.thumb}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- мініатюра YouTube чи сцени */}
                    {thumb ? <img src={thumb} alt="" loading="lazy" decoding="async" /> : null}
                  </span>
                  <span className={s.text}>
                    <span className={s.title}>{row.title}</span>
                    <span className={s.kind}>{tType(STREAM_TYPE_KEY[row.kind])}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Reveal>
    </div>
  );
}
