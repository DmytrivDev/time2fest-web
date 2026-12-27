'use client';

/**
 * Печатка набору країни (затверджений тип B, `docs/site/country-kit.md` §3): кільця, «НОВИЙ РІК 2027» угорі, країна чи
 * «місто · країна» внизу, посередині — піктограма пам'ятки. Будова й «чорнило» — точно як у `stamp-<мова>.svg` набору; піктограма —
 * файл `/scenes/<ключ>-stamp.svg`, написи — `stamps.json` (обидва генерує `scripts/prelaunch/kit-stamps.mjs`). Окремий шматок
 * (`next/dynamic` в `EventStamp`), тож написи 303 одиниць не йдуть у пакет сторінок. Прихована від зчитувача: назва — в листівки.
 */
import { useId } from 'react';
import stampsJson from '@/content/prelaunch/scenes/stamps.json';
import type { Locale } from '@/i18n/locales';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { sceneUrl } from '@/lib/scene/sceneImage';

type Caption = string | readonly [text: string, size: number, spacing: number];
type KitStampEntry = { v: string } & Record<Locale, Caption>;
export const KIT_STAMPS = (stampsJson as unknown as { stamps: Record<string, KitStampEntry> }).stamps;

/** Верхній напис печатки — як у наборах. */
const TOP: Record<Locale, string> = { uk: 'НОВИЙ РІК 2027', en: 'NEW YEAR 2027', es: 'AÑO NUEVO 2027', fr: 'NOUVEL AN 2027' };

export const kitStampIcon = (unit: string): string => sceneUrl(`/scenes/${unit.replace(/@/g, '-')}-stamp.svg?v=${KIT_STAMPS[unit]?.v ?? ''}`);

/** Написи печатки мовою `locale`; одиниці немає - лише верхній. */
export function kitStampCaptions(unit: string | undefined, locale: Locale): { top: string; bottom: string; bottomSize: number; bottomSpacing: number } {
  const low = (unit ? KIT_STAMPS[unit]?.[locale] : undefined) ?? '';
  const [bottom, bottomSize, bottomSpacing] = typeof low === 'string' ? ([low, 10, 1] as const) : low;
  return { top: TOP[locale], bottom, bottomSize, bottomSpacing };
}

export function KitStamp({ unit, locale = SITE_LOCALE }: { unit: string; locale?: Locale }) {
  const id = `ks${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (!KIT_STAMPS[unit]) return null;
  const { top, bottom, bottomSize, bottomSpacing } = kitStampCaptions(unit, locale);
  return (
    <svg viewBox="0 0 130 130" width="100%" height="100%" aria-hidden="true" focusable="false" data-kit-stamp={unit} className="text-highlight">
      <defs>
        <filter id={`${id}i`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="1" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="2" />
        </filter>
        <path id={`${id}t`} d="M18.5,65 a46.5,46.5 0 0,1 93,0" />
        <path id={`${id}b`} d="M11,65 a54,54 0 0,0 108,0" />
      </defs>
      <g className="t2f-stamp-hit" style={{ transformOrigin: '65px 65px', transformBox: 'view-box' }}>
        <g filter={`url(#${id}i)`} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="65" cy="65" r="59" strokeWidth="3" strokeDasharray="70 4 40 3 120 5 60 3" />
          <circle cx="65" cy="65" r="41" strokeWidth="1.5" strokeDasharray="50 3 80 4 70 2" />
          <g fill="currentColor" stroke="none" fontWeight="700">
            <text fontSize="10" letterSpacing="1">
              <textPath href={`#${id}t`} startOffset="50%" textAnchor="middle">
                {top}
              </textPath>
            </text>
            <text fontSize={bottomSize} letterSpacing={bottomSpacing}>
              <textPath href={`#${id}b`} startOffset="50%" textAnchor="middle">
                {bottom}
              </textPath>
            </text>
            <circle cx="14.5" cy="65" r="1.8" />
            <circle cx="115.5" cy="65" r="1.8" />
          </g>
          <image href={kitStampIcon(unit)} width="130" height="130" />
        </g>
      </g>
    </svg>
  );
}
