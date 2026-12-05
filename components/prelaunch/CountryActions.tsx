'use client';

/**
 * Ряд кнопок під сценою сторінки країни (пакет 6.4, рішення власника 2026-12-05) — вигляд ряду дій під плеєром на Vercel
 * (`components/live/ActionRow`: `secondary` зліва, `tonal` із жовтуватим значком справа), але до свята лише чотири дії:
 * - «Додати у свій графік» — той самий шлях, що в «Моєму графіку» (`useOfferWindows().requestSchedule`): з пасом додає, без
 *   пасу — вікно паса (десктоп — панель праворуч, телефон — шторка). Додано — плашка «У графіку» з окремим хрестиком (6.11);
 * - «Інші країни поясу» — те саме вікно, що в «Моєму графіку» при додаванні (`ZoneCountriesPanel`); «Додати» там без паса —
 *   пропозиція паса;
 * - «Кімната перегляду» — сторінка кімнати;
 * - «Поділитись» — картинка зі сценою країни (`countryShareSvg`) і запрошення «будь тут за 15 хвилин до опівночі».
 * Без назви й часу (вони вже на сцені), відліку, звуку, вибору трансляції, «Відео / Відлік» і «Режиму вечірки».
 */
import NextLink from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { SCHEDULE_ZONE_ID } from '@/components/schedule/scheduleReplace';
import { ZoneCountriesPanel, ZoneCountriesSub } from '@/components/schedule/ScheduleWindows';
import { useOverlay } from '@/components/shell/OverlayManager';
import { ShareContent } from '@/components/stamp/Share';
import { useSchedule } from '@/lib/api/hooks/auth';
import { getData } from '@/lib/data/load';
import { formatClock } from '@/lib/i18n/time';
import { utcLabel } from '@/lib/map/model';
import { countryShareSvg, type ShareScene } from '@/lib/prelaunch/countryShareImage';
import { PAGES } from '@/lib/prelaunch/href';
import { dayMonth } from '@/lib/prefest/format';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';
import { useNow } from '@/lib/time/TimeProvider';
import { streamStartAt } from '@time2fest/rules/time';
import home from '@/components/live/home.module.css';
import { useKitScheduleArt } from './SchedulePrelaunch';
import x from './countryActions.module.css';

const SHARE_ID = 'O-COUNTRY-SHARE';

/** Сцена як `data:`-URI для картинки поширення (SVG у `<img>` зовнішніх адрес не вантажить). */
function useSceneUri(src: string | undefined): ShareScene | null {
  const [uri, setUri] = useState<ShareScene | null>(null);
  useEffect(() => {
    if (!src) return;
    let alive = true;
    fetch(src)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((svg) => {
        if (!alive) return;
        const bytes = new TextEncoder().encode(svg);
        let bin = '';
        bytes.forEach((b) => (bin += String.fromCharCode(b)));
        const w = Number(/<svg[^>]*\swidth="([\d.]+)"/.exec(svg)?.[1]);
        const h = Number(/<svg[^>]*\sheight="([\d.]+)"/.exec(svg)?.[1]);
        setUri({ uri: `data:image/svg+xml;base64,${btoa(bin)}`, aspect: w > 0 && h > 0 ? w / h : 1.5 });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [src]);
  return uri;
}

export function CountryActions({
  iso,
  zoneId,
  midnightMs,
  title,
  sceneSrc,
  className,
}: {
  iso: string;
  zoneId: string;
  midnightMs: number;
  /** Назва на картинці поширення (країна чи «місто · країна»). */
  title: string;
  sceneSrc?: string | undefined;
  className?: string;
}) {
  const t = useTranslations('prelaunch.country.actions');
  const tz = useTranslations('schedulePage');
  const locale = useLocale();
  const { site } = usePrefest();
  const overlay = useOverlay();
  const { requestSchedule } = useOfferWindows();
  const mySchedule = useSchedule();
  const now = useNow({ granularity: 'minute' });
  const sceneUri = useSceneUri(sceneSrc);
  useKitScheduleArt();

  const eventId = scheduleCountry(getData(), iso, zoneId, now)?.eventId;
  const inSchedule = eventId ? mySchedule.includes(eventId) : false;

  const openZone = useCallback(() => {
    const z = getData().zonesById.get(zoneId);
    if (!z) return;
    const zoneTitle = tz('zone.title', { time: formatClock(z.midnightMs, { locale }), utc: utcLabel(z.offsetMinutes) });
    const show = () =>
      overlay.open({
        id: SCHEDULE_ZONE_ID,
        kind: 'accent',
        chrome: 'board',
        title: zoneTitle,
        description: <ZoneCountriesSub zoneId={zoneId} />,
        content: <ZoneCountriesPanel zoneId={zoneId} onToggle={(id) => requestSchedule(id, undefined, show)} />,
      });
    show();
  }, [zoneId, tz, locale, overlay, requestSchedule]);

  const openShare = () => {
    const at = streamStartAt(midnightMs);
    const date = dayMonth(at);
    const time = formatClock(at, { locale });
    const url = typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`;
    const host = typeof window === 'undefined' ? 'time2fest.com' : window.location.host.replace(/^www\./, '');
    overlay.open({
      id: SHARE_ID,
      kind: 'form',
      title: t('shareTitle'),
      description: t('shareSub'),
      content: (
        <ShareContent
          data={{ place: title, time, url }}
          svgFor={(ratio) =>
            countryShareSvg(ratio, sceneUri, {
              chip: t('cardChip', { date, time }),
              title,
              line: t('cardLine'),
              host,
            })
          }
          previewAlt={t('previewAlt', { country: title })}
          shareText={t('shareText', { date, time })}
          fileStem="time2fest-country"
        />
      ),
    });
  };

  return (
    <div className={cn(home.actions, x.row, className)} role="group" aria-label={t('rowLabel')} data-country-actions="">
      {eventId && inSchedule ? (
        <span className={x.on} data-country-action="schedule" data-schedule-on={eventId}>
          <Icon name="calendar-check" size={18} strokeWidth={2.2} />
          <span>{t('scheduled')}</span>
          <button
            type="button"
            className={cn('t2f-focus', x.remove)}
            aria-label={t('scheduleRemoveAria', { country: title })}
            onClick={() => requestSchedule(eventId)}
          >
            <Icon name="close" size={16} strokeWidth={2.25} />
          </button>
        </span>
      ) : eventId ? (
        <Button variant="secondary" iconLeft="calendar-add" data-country-action="schedule" onClick={() => requestSchedule(eventId)}>
          {t('schedule')}
        </Button>
      ) : null}
      <Button variant="secondary" aria-haspopup="dialog" data-country-action="zone" onClick={openZone}>
        {t('zone')}
        <Icon name="chevron-right" size={16} strokeWidth={2} />
      </Button>
      <span className="flex-1" />
      <Button asChild variant="tonal" className={home.tonal}>
        <NextLink href={site ? site.href(PAGES.room) : PAGES.room} data-country-action="room">
          <Icon name="grid4" size={18} className={home.accentIcon} />
          {t('room')}
        </NextLink>
      </Button>
      <Button variant="tonal" className={home.tonal} aria-haspopup="dialog" data-country-action="share" onClick={openShare}>
        <Icon name="share" size={18} className={home.accentIcon} />
        {t('share')}
      </Button>
    </div>
  );
}
