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
 * Сцени країн у вікні «Інші країни поясу» ставить сторінка (`useKitScheduleArt` передстарту, `KitScheduleArt` повного сайту).
 * Повний сайт (SPEC-22b) показує цей самий ряд на сторінці країни до трансляцій (`components/country/CountryPrefest`).
 */
import NextLink from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { usePrefestSite } from '@/components/prefest/PrefestContext';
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
import { countryShareSvg } from '@/lib/prelaunch/countryShareImage';
import { SHARE_FONT_SRC, shareFontStyle } from '@/lib/share/shareFont';
import { useInlineImages } from '@/lib/share/useInlineImages';
import { PAGES } from '@/lib/prelaunch/href';
import { dayMonth } from '@/lib/prefest/format';
import { placeKey } from '@/lib/schedule/countryZone';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';
import { useNow } from '@/lib/time/TimeProvider';
import { streamStartAt } from '@time2fest/rules/time';
import home from '@/components/live/home.module.css';
import x from './countryActions.module.css';

const SHARE_ID = 'O-COUNTRY-SHARE';

/** `true` — після події `load` сторінки й першої вільної миті браузера (`requestIdleCallback`; без нього — 1 с). */
function useAfterLoadIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let cancel = () => {};
    const later = () => {
      if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(() => setIdle(true), { timeout: 3_000 });
        cancel = () => window.cancelIdleCallback(id);
      } else {
        const id = window.setTimeout(() => setIdle(true), 1_000);
        cancel = () => window.clearTimeout(id);
      }
    };
    if (document.readyState === 'complete') later();
    else window.addEventListener('load', later, { once: true });
    return () => {
      window.removeEventListener('load', later);
      cancel();
    };
  }, []);
  return idle;
}

export function CountryActions({
  iso,
  regionId,
  zoneId,
  midnightMs,
  title,
  sceneSrc,
  className,
}: {
  iso: string;
  /** Регіон США сторінки: у графік іде саме він. */
  regionId?: string | undefined;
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
  // Повний сайт (сторінка країни до трансляцій) — без `PrefestProvider`: адреси без мовного префікса, `basePath` додає Next.
  const site = usePrefestSite();
  const overlay = useOverlay();
  const { requestSchedule } = useOfferWindows();
  const mySchedule = useSchedule();
  const now = useNow({ granularity: 'minute' });
  // Картинка поширення (повна сцена й шрифти) — лише коли сторінка вже завантажилась і браузер вільний (2026-12-23): на
  // телефоні сцена на сторінці — мала копія (`-sm`), і повний файл для картки забирав мережу в неї на холодному відкритті.
  const idle = useAfterLoadIdle();
  const images = useInlineImages(idle ? [sceneSrc, SHARE_FONT_SRC.cyrillic, SHARE_FONT_SRC.latin] : []);
  const sceneUri = (sceneSrc && images.get(sceneSrc)) || null;
  const eventId = scheduleCountry(getData(), placeKey({ countryIso: iso, regionId }), zoneId, now)?.eventId;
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
          url={url}
          svgFor={(ratio) =>
            countryShareSvg(ratio, sceneUri, {
              chip: t('cardChip', { date, time }),
              title,
              line: t('cardLine'),
              host,
            }, shareFontStyle(images.get(SHARE_FONT_SRC.cyrillic)?.uri, images.get(SHARE_FONT_SRC.latin)?.uri))
          }
          previewAlt={t('previewAlt', { country: title })}
          shareText={t('shareText', { date, time })}
          fileStem="time2fest-country"
          track={{ contentType: 'country_card', itemId: `${iso}:${zoneId}` }}
        />
      ),
    });
  };

  return (
    <div className={cn(home.actions, x.row, className)} role="group" aria-label={t('rowLabel')} data-country-actions="">
      {/* Пари кнопок (телефон — два ряди на всю ширину: графік · пояс, кімната · поділитись). */}
      <div className={x.pair}>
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
      <Button variant="secondary" iconLeft="globe" aria-haspopup="dialog" data-country-action="zone" onClick={openZone}>
        {t('zone')}
      </Button>
      </div>
      <span className="flex-1" />
      <div className={x.pair}>
      {/* Передстарт — сторінка «Як працює кімната»; повний сайт — справжня кімната перегляду (живе: вікна з трансляціями). */}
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
    </div>
  );
}
