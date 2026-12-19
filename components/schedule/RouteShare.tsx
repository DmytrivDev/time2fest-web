'use client';

/**
 * «Поділитись маршрутом» на «Моєму графіку» (рішення власника 2026-12-18): під мапою дві кнопки — «Поділитись» (вікно
 * O-SHARE з картинкою маршруту, як «Поділитися шляхом» паспорта: 9:16 / 1:1, «Поділитися…», WhatsApp, посилання,
 * зображення) і «Копіювати посилання» на сторінку графіка. Посилання коротке, через базу: `[/uk|/es|/fr]/s/<id>`, одне на
 * акаунт (повторне «поділитися» дає той самий id), показує завжди поточний графік (`lib/api/hooks/scheduleShare.ts`).
 * У вікні людина бачить, що нік буде видно, і може його прибрати (тоді «Traveller» без прапора); вибір запам’ятовується
 * й діє і на кнопку «Копіювати посилання». Там же — «Вимкнути посилання»: сторінка скаже «Посилання більше не діє».
 */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Switch } from '@/components/primitives/Switch';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { useOverlay } from '@/components/shell/OverlayManager';
import { SHARE_WINDOW_ID, ShareContent } from '@/components/stamp/Share';
import { useProfile } from '@/lib/api/hooks/auth';
import { createScheduleShare, disableScheduleShare } from '@/lib/api/hooks/scheduleShare';
import { getData } from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';
import { loadRoundFlags } from '@/lib/flags/roundFlags';
import type { ZoneMapGeometry } from '@/lib/map/model';
import type { ShareRatio } from '@/lib/offers/shareImage';
import { scheduledCountries } from '@/lib/schedule/countryZone';
import { ROUTE_BG_SRC, routeSvg, type RouteSlot } from '@/lib/schedule/routeImage';
import { formatClock } from '@/lib/i18n/time';
import { viewerCityLabel } from '@/lib/i18n/zoneCity';
import { SHARE_FONT_SRC, shareFontStyle } from '@/lib/share/shareFont';
import { useInlineImages } from '@/lib/share/useInlineImages';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import sh from './share.module.css';

const NICK_PREF = 't2f-route-share-nick';

/** Пояси графіка за північчю: прапори країн у порядку додавання. */
export function routeSlots(schedule: readonly string[], data: Dataset): RouteSlot[] {
  return [...data.zones]
    .sort((a, b) => a.midnightMs - b.midnightMs)
    .map((z) => ({
      zoneId: z.id,
      flagCodes: scheduledCountries(schedule, z.id, data).map((iso) => data.countriesByIso.get(iso)?.flagCode ?? iso.toLowerCase()),
    }))
    .filter((x) => x.flagCodes.length > 0);
}

/** Адреса сторінки графіка за id поруч із поточною мовою: «/uk/schedule/» → «https://…/uk/s/<id>». */
export function routeShareUrl(id: string): string {
  if (typeof window === 'undefined') return '';
  const base = window.location.pathname.replace(/schedule\/?$/, '');
  return `${window.location.origin}${base}s/${id}`;
}

/** Id посилання цієї сторінки (одне на акаунт): кнопка «Копіювати» бере його одразу, без очікування сервера. */
let cachedId: string | null = null;

/** Створює посилання або оновлює `showNick` наявного; `null` — не вдалося (немає мережі, паса чи сервера). */
async function ensureShare(showNick: boolean): Promise<string | null> {
  const r = await createScheduleShare(showNick);
  cachedId = r.ok ? r.value.id : null;
  return cachedId;
}

function readNickPref(): boolean {
  try {
    return window.localStorage.getItem(NICK_PREF) !== '0';
  } catch {
    return true;
  }
}

/** Показувати нік у посиланні й на картинці (за замовчуванням так). */
function useNickPref(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- значення з localStorage лише на клієнті
  useEffect(() => setOn(readNickPref()), []);
  const set = useCallback((v: boolean) => {
    setOn(v);
    try {
      window.localStorage.setItem(NICK_PREF, v ? '1' : '0');
    } catch {
      // приватний режим — лише на цей перегляд
    }
  }, []);
  return [on, set];
}

function useFlags(codes: readonly string[]): Record<string, string> {
  const [flags, setFlags] = useState<Record<string, string>>({});
  const key = codes.join(',');
  useEffect(() => {
    let alive = true;
    void loadRoundFlags(key.split(',').filter(Boolean)).then((f) => {
      if (alive) setFlags(f);
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return flags;
}

function useGeometry(): ZoneMapGeometry | null {
  const [geo, setGeo] = useState<ZoneMapGeometry | null>(null);
  useEffect(() => {
    let alive = true;
    import('@/data/zonemap.json')
      .then((m) => {
        if (alive) setGeo(m.default as unknown as ZoneMapGeometry);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return geo;
}

interface RouteShareProps {
  schedule: readonly string[];
  nick: string | null;
  flagCode: string | null;
  now: number;
  zoneStates: Readonly<Record<string, 'past' | 'live' | 'next' | 'future'>>;
}

function RouteShareWindow({ schedule, nick, flagCode, now, zoneStates }: RouteShareProps) {
  const t = useTranslations('schedulePage.share');
  const data = getData();
  const [showNick, setShowNick] = useNickPref();
  const who = showNick && nick ? { nick, flagCode } : null;
  const slots = useMemo(() => routeSlots(schedule, data), [schedule, data]);
  const countries = slots.reduce((n, x) => n + x.flagCodes.length, 0);
  const codes = useMemo(() => [...new Set([...slots.flatMap((x) => x.flagCodes), ...(flagCode ? [flagCode] : [])])], [slots, flagCode]);
  const flags = useFlags(codes);
  const geometry = useGeometry();
  const points = useMemo(() => buildSchedulePath([], schedule, data, now), [schedule, data, now]);
  const name = who?.nick ?? t('traveller');
  const locale = useLocale();
  const images = useInlineImages([SHARE_FONT_SRC.cyrillic, SHARE_FONT_SRC.latin, ROUTE_BG_SRC.story, ROUTE_BG_SRC.square]);
  const fontStyle = shareFontStyle(images.get(SHARE_FONT_SRC.cyrillic)?.uri, images.get(SHARE_FONT_SRC.latin)?.uri);
  // Один пояс — великий прапор з містом і часом півночі (за часом того, хто ділиться).
  const hub = points.find((p) => !p.hubOf);
  const single = slots.length === 1 && hub ? { city: hub.city, time: t('single', { time: formatClock(hub.midnightMs, { locale }), zone: viewerCityLabel() }) } : undefined;
  const text = {
    kicker: t('kicker'),
    name,
    nameFlag: who?.flagCode ?? null,
    stats: t('stats', { zones: slots.length, countries }),
    host: 'time2fest.com',
    footer: t('footer'),
    ...(single ? { single } : {}),
  };
  const map = geometry ? { geometry, zoneStates, visited: [], points } : null;
  // Фон із розмитим салютом — коли завантажився; до того картка на чистому темному тлі.
  const svgFor = (ratio: ShareRatio) => routeSvg(ratio, text, map, slots, flags, fontStyle, images.get(ROUTE_BG_SRC[ratio])?.uri ?? '');
  // Посилання — з бази: створюємо при відкритті вікна й коли змінюється «показувати нік» (той самий id).
  const [link, setLink] = useState<{ id: string | null; state: 'pending' | 'ok' | 'error' | 'off' }>({ id: cachedId, state: 'pending' });
  useEffect(() => {
    let alive = true;
    void ensureShare(showNick).then((id) => {
      if (alive) setLink({ id, state: id ? 'ok' : 'error' });
    });
    return () => {
      alive = false;
    };
  }, [showNick]);
  const turnOff = async () => {
    const r = await disableScheduleShare();
    if (r.ok) {
      cachedId = null;
      setLink({ id: null, state: 'off' });
    }
  };
  const url = link.id ? routeShareUrl(link.id) : '';
  return (
    <ShareContent
      data={{ place: name, time: '', url }}
      svgFor={svgFor}
      shareText={t('shareText', { zones: slots.length, countries })}
      previewAlt={t('previewAlt', { zones: slots.length, countries })}
      fileStem="time2fest-route"
      track={{ contentType: 'route' }}
      extra={
        <div className={sh.linkRow}>
          {nick ? (
            <Switch checked={showNick} onCheckedChange={setShowNick} label={t('showNick', { nick })} labelSide="end" data-row="nick" />
          ) : null}
          {link.state === 'error' ? (
            <p role="status" className={sh.linkNote}>
              {t('linkError')}
            </p>
          ) : null}
          {link.state === 'off' ? (
            <p role="status" className={sh.linkNote}>
              {t('linkOffDone')}
            </p>
          ) : null}
          {link.state === 'ok' ? (
            <button type="button" onClick={() => void turnOff()} className={cn('t2f-focus', sh.linkOff)} data-action="route-link-off">
              {t('linkOff')}
            </button>
          ) : null}
        </div>
      }
    />
  );
}

/** Кнопки під мапою «Мого графіка»: «Поділитись» і «Копіювати посилання». */
export function RouteShareButtons({ schedule, now, zoneStates }: Omit<RouteShareProps, 'nick' | 'flagCode'>) {
  const t = useTranslations('schedulePage.share');
  const tShare = useTranslations('share');
  const overlay = useOverlay();
  const profile = useProfile();
  const nick = profile?.nick?.trim() || null;
  const flagCode = profile?.flagCode ? profile.flagCode.toLowerCase() : null;
  const [copied, setCopied] = useState(false);
  const empty = schedule.length === 0;

  const open = () =>
    overlay.open({
      id: SHARE_WINDOW_ID,
      kind: 'form',
      title: t('windowTitle'),
      content: <RouteShareWindow schedule={schedule} nick={nick} flagCode={flagCode} now={now} zoneStates={zoneStates} />,
    });

  const copy = async () => {
    try {
      const id = cachedId ?? (await ensureShare(readNickPref()));
      if (!id) return;
      await navigator.clipboard.writeText(routeShareUrl(id));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // буфер недоступний — є «Поділитись» з посиланням у вікні
    }
  };

  return (
    <div className={sh.shareRow} data-route-share="">
      <button type="button" disabled={empty} onClick={open} className={cn('t2f-focus t2f-press', sh.btnCoral)} data-action="share-route">
        <Icon name="share" size={18} />
        {t('share')}
      </button>
      <button type="button" disabled={empty} onClick={() => void copy()} className={cn('t2f-focus t2f-press', sh.btnSecondary)} data-action="copy-route-link">
        <Icon name={copied ? 'check' : 'link'} size={18} />
        {copied ? tShare('copied') : tShare('copy')}
      </button>
      <span role="status" className="sr-only">
        {copied ? tShare('copied') : ''}
      </span>
    </div>
  );
}
