'use client';

/**
 * Вміст вікна «Поділитися штампом» (рішення власника 2026-12-27, варіант B): картка-сторінка паспорта з поточною сценою й
 * печаткою набору (`lib/stamp/stampCard.ts`). Одна для всіх місць, де є штамп (`shareWindowSpec`); окремий шматок пакета.
 * Нік - за тим самим перемикачем, що на картці маршруту; без ніка поля «Мандрівник» немає.
 */
import { useLocale, useTranslations } from 'next-intl';
import { Switch } from '@/components/primitives/Switch';
import type { Locale } from '@/i18n/locales';
import { useProfile } from '@/lib/api/hooks/auth';
import { getData } from '@/lib/data/load';
import { formatClock } from '@/lib/i18n/time';
import { withBasePath } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import type { ShareRatio } from '@/lib/offers/shareImage';
import { countryPagesOf, pageOfCity } from '@/lib/pages/countryPages';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import { kitSceneOfEvent, kitUnitOfEvent } from '@/lib/scene/kitScene';
import { sceneUrl } from '@/lib/scene/sceneImage';
import { useNickPref } from '@/lib/share/nickPref';
import { useCardAssets } from '@/lib/share/useCardAssets';
import { alpha3 } from '@/lib/stamp/alpha3';
import { mainStampEventId } from '@/lib/stamp/mainStamp';
import { stampCardSvg } from '@/lib/stamp/stampCard';
import { stampHeading } from '@/lib/stamp/stampHeading';
import { stampPlace } from '@/lib/stamp/stampPlace';
import { kitStampCaptions, kitStampIcon } from './KitStamp';
import { ShareContent } from './Share';

/** Хвіст машинного рядка: у паспортах він завжди латиницею. */
const MRZ_TAIL: Record<Locale, string> = { uk: 'NOVYI<RIK<', en: 'NEW<YEAR<', es: 'ANO<NUEVO<', fr: 'NOUVEL<AN<' };

const flagSrc = (code: string) => `/flags/round/${code.toLowerCase()}.svg`;

export function StampShare({ eventIds }: { eventIds: readonly string[] }) {
  const t = useTranslations('share');
  const locale = useLocale();
  const data = getData();
  const [showNick, setShowNick] = useNickPref();
  const profile = useProfile();
  const nick = profile?.nick?.trim() || null;
  // Кілька штампів однієї півночі - картка головного з них.
  const eventId = mainStampEventId(data, eventIds) ?? '';
  const event = data.eventsById.get(eventId);
  const country = event ? data.countriesByIso.get(event.countryIso) : undefined;
  const unit = event ? kitUnitOfEvent(data, eventId) : undefined;
  const scene = event ? kitSceneOfEvent(data, eventId) : undefined;
  const sceneSrc = scene ? sceneUrl(scene.src) : undefined;
  const iconSrc = unit ? kitStampIcon(unit) : undefined;
  const countryFlag = country ? flagSrc(country.flagCode) : undefined;
  const nickFlag = profile?.flagCode ? flagSrc(profile.flagCode) : undefined;
  const { ready, at, assets } = useCardAssets([sceneSrc, iconSrc, countryFlag, nick ? nickFlag : undefined]);
  const heading = stampHeading(data, eventId, SITE_LOCALE);
  if (!event || !country || !heading) return null;

  const title = stampPlace(data, eventId)?.title ?? country.name.uk;
  const city = data.citiesById.get(event.cityId)?.name.uk ?? '';
  const seal = kitStampCaptions(unit, SITE_LOCALE);
  const page = pageOfCity(countryPagesOf(data, country), event.cityId);
  const svgFor = (ratio: ShareRatio) =>
    stampCardSvg(
      ratio,
      {
        text: {
          kicker: t('stamp.kicker'),
          lead: t('stamp.lead', { in: heading.preposition }).trim(),
          place: heading.place,
          travellerLabel: t('stamp.traveller'),
          placeLabel: t('stamp.place'),
          city,
          midnightLabel: t('stamp.midnight'),
          date: t('stamp.date', SEASON_VALUES),
        },
        scene: { image: at(sceneSrc), unit },
        flag: at(countryFlag),
        seal: { ...seal, icon: at(iconSrc) },
        who: nick && showNick ? { nick, flag: nickFlag ? at(nickFlag) : null } : null,
        mrz: { country: alpha3(country.iso), city: event.cityId, tail: `${MRZ_TAIL[SITE_LOCALE]}${SEASON_VALUES.year}` },
      },
      assets(ratio),
    );
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <ShareContent
      url={`${origin}${withBasePath(page?.path ?? '/')}`}
      svgFor={svgFor}
      ready={ready}
      previewAlt={t('previewAlt', { caption: t('caption', { place: title, time: formatClock(event.midnightMs, { locale }) }) })}
      shareText={t('shareText', { place: title })}
      fileStem="time2fest-stamp"
      extra={nick ? <Switch checked={showNick} onCheckedChange={setShowNick} label={t('stamp.showNick', { nick })} labelSide="end" data-row="nick" /> : null}
    />
  );
}
