'use client';

/**
 * Сторінка країни мовного дерева — наявна сторінка країни (`components/country`, дошки `Desk-Country-Full`,
 * `Phone-Country-Full`) без трансляції й чату, у наявних блоках і на тій самій сітці колонки (`live-shell`):
 *   крихти (лише поки немає трансляції — `CountryCrumbs`) · рядок країни `CountryHeader` (кілька поясів — його наявні
 *   чипи / кнопка поясу; один пояс — без них) · на місці відео — сцена відліку `CountdownScene` (як на сайті до
 *   півночі; понад добу — з днями) · «Як святкувати» й «Як <країна> зустрічає Новий рік» (`HowToCard`, одне фото з
 *   автором і ліцензією) — лише для описаних країн · «Питання й відповіді» сторінки країни (без питань про трансляції й
 *   кімнату) · «Того ж часу Новий рік зустрічають» (схвалено власником 2026-11-18).
 * Два стани (`data-state`): «описано» (є розповідь мовою сторінки) і «лише факти» (без розповіді й вигаданих традицій).
 * SPEC-24: країна з кількома поясами — сторінка на кожен пояс (у США — регіон), `pageSlug` з адреси; вкладки — посилання.
 * Вміст — одиниці сторінки (`unitKey`: тексти, сцена, фото); немає — наявний запасний стан неголовного поясу (листівка
 * країни, без фото, розповідь країни під назвою країни).
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { CountryCrumbs, showCountryCrumbs } from '@/components/country/CountryCrumbs';
import { CountryHeader, type CountryZoneOption } from '@/components/country/CountryHeader';
import { PrefestFaqList } from '@/components/prefest/PrefestFaq';
import { HowToCard } from '@/components/live/HowToCard';
import { CountryActions } from './CountryActions';
import { ExpectedCards } from './ExpectedCards';
import { CountdownScene } from '@/components/player/CountdownScene';
import { PlayerSlot } from '@/components/player/PlayerSlot';
import { mediaAlt, usePrefest } from '@/components/prefest/PrefestContext';
import { Flag } from '@/components/primitives/Flag';
import { hasPostcardScene } from '@/components/stamp/StampArt';
import { kitIcon, sceneFile } from '@/lib/prelaunch/kits';
import { isRasterScene, RasterSceneArt } from './RasterSceneArt';
import { faqWhenKey, pageOptionId } from '@/components/country/countryHelpers';
import { broadcastInfo } from '@/lib/prelaunch/broadcastStatus';
import type { Locale } from '@/i18n/locales';
import { countryPagesOf, mainPage, pageBySlug, pageInOf, pageTitleOf, regionOf } from '@/lib/pages/countryPages';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';
import { cn } from '@/components/primitives/cn';
import shell from '@/app/(live)/live-shell.module.css';
import live from '@/components/live/live.module.css';
import { formatClock } from '@/lib/i18n/time';
import { utcLabel } from '@/lib/map/model';
import { byPreference } from '@/lib/prefest/model';
import { PAGES } from '@/lib/prelaunch/href';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import type { SiteData } from '@/lib/prelaunch/site';
import { useNow } from '@/lib/time/TimeProvider';
import { useKitScheduleArt } from './SchedulePrelaunch';
import { SiteShell } from './SiteShell';
import s from './site.module.css';

/** Скільки країн того ж поясу показати посиланнями. */
const NEIGHBORS = 12;

function Body({ iso, pageSlug }: { iso: string; pageSlug: string | null }) {
  const t = useTranslations('prelaunch.country');
  const tc = useTranslations('country');
  const tNav = useTranslations('nav');
  const { model, data, site } = usePrefest();
  const now = useNow({ granularity: 'minute' });
  // Сцени країн у вікні «Інші країни поясу» (ряд дій, 6.4).
  useKitScheduleArt();
  const country = data.countriesByIso.get(iso);
  const pc = model.countriesByIso.get(iso);
  const locale = (site?.locale ?? 'uk') as Locale;
  // Сторінки країни (SPEC-24): адреса мовного дерева — англійський urlSlug і в демо (`site.href` додає мову).
  const pages = useMemo(
    () => (country ? countryPagesOf(data, country, COUNTRY_EXTRAS[iso]?.urlSlug ?? country.slug) : []),
    [data, country, iso],
  );
  const page = pageBySlug(pages, pageSlug) ?? mainPage(pages);
  const zone = data.zonesById.get(page?.zoneId ?? '');
  const zoneOptions = useMemo<CountryZoneOption[] | undefined>(() => {
    if (pages.length < 2 || !site) return undefined;
    // США (регіони, рішення власника В13): один ряд, групи за поясом з розділювачем «UTC−5».
    const grouped = pages.some((p) => p.regionId);
    return pages.flatMap((p) => {
      const zz = data.zonesById.get(p.zoneId);
      if (!zz) return [];
      const utc = utcLabel(zz.offsetMinutes);
      const title = pageTitleOf(p, locale, (id) => data.citiesById.get(id)?.name.uk ?? '') || utc;
      return [
        {
          id: pageOptionId(p),
          utc,
          city: title,
          midnightMs: zz.midnightMs,
          href: site.href(p.path),
          ...(grouped ? { group: utc } : {}),
        },
      ];
    });
  }, [pages, data, site, locale]);
  if (!country || !pc || !page || !zone || !site) return null;

  // Місто сторінки (сцена, «що очікується») і назва сторінки (вкладка, заголовок: регіон США чи місто поясу).
  const city = data.citiesById.get(page.cityIds[0] ?? '')?.name.uk ?? country.name.uk;
  const pageTitle = pageTitleOf(page, locale, () => city);
  const region = regionOf(page.regionId);
  // Одиниця набору — сторінка (`docs/site/country-kit.md` §6д, SPEC-24 AC-23): пояс `ISO@пояс`, регіон `ISO@пояс@регіон`.
  const mainZone = page.main;
  // Перший регіон поясу (Чикаго, Скелясті гори, Каліфорнія, Аляска, Гаваї) — одиниця поясу `ISO@пояс`, як `page.unitKey`.
  const unitRegion = mainZone || page.zoneMain ? undefined : (page.regionId ?? undefined);
  const unit = page.unitKey;
  const zoneStory = mainZone ? undefined : site.zoneStory?.(iso, page.zoneId, unitRegion);
  // Сцена: файл набору (одиниця, для основної сторінки — і країна), інакше вбудована листівка; немає жодної — без сцени.
  const sceneSrc = sceneFile(iso, page.zoneId, mainZone, unitRegion);
  const scene = Boolean(sceneSrc) || hasPostcardScene(country.illustrationId);
  // Видимий заголовок і H1 — «Новий рік у Новій Зеландії» (рішення власника 2026-11-19); рік — лише в title/description.
  // Неосновна сторінка ([А4]): «Новий рік у <регіоні/місті>» — форма «у …» з `regions.json` / `zone-in.json`, тож кожна
  // сторінка поясу має свій H1. Без форми — заголовок країни, а в H1 ще й назва сторінки.
  const countryIn = site.inCountry(iso);
  const countryHeading = countryIn
    ? t('titleIn', { ...SEASON_VALUES, inCountry: countryIn })
    : t('title', { ...SEASON_VALUES, country: country.name.uk });
  const pageIn = mainZone ? undefined : pageInOf(page, locale);
  const heading = mainZone ? countryHeading : pageIn ? t('titleIn', { ...SEASON_VALUES, inCountry: pageIn }) : countryHeading;
  const h1 = mainZone || pageIn ? heading : `${heading} · ${pageTitle}`;
  // Регіон США з частиною штату в сусідньому поясі (AC-14): примітка з `regions.json` — у сцені під назвою місця, а не
  // окремим рядком над сценою (висота блоку — як на master).
  const splitNotes = region?.splitStates.map((x) => {
    const z = data.zonesById.get(x.zoneId);
    return tc('zone.splitState', { state: x.names[locale], zone: z ? utcLabel(z.offsetMinutes) : x.zoneId });
  });
  const after = now > 0 && now >= zone.midnightMs;
  // Фото одиниці: пояс (`country:BR@utc-0400`), для головного поясу — країни; чужого міста не показуємо.
  const photo =
    site.media[`country:${unit}`] ??
    (mainZone ? site.media[`country:${iso}`] : undefined);
  const gallery = photo
    ? [
        {
          src: photo.src,
          alt: mediaAlt(photo, site.locale, t('photoAlt', { country: country.name.uk })),
          author: photo.author ?? '',
          license: photo.license ?? '',
          ...(photo.position ? { position: photo.position } : {}),
        },
      ]
    : [];
  // Тексти поясу; немає — тексти країни. Назва блоку — місто поясу, якщо тексти саме про нього (§6б).
  const storyText = zoneStory?.text ?? (pc.described ? country.howTo.text : undefined);
  const storyTraditions = zoneStory
    ? zoneStory.traditions.map((x) => ({ ...x, iconId: x.iconId ?? 'fireworks' }))
    : country.howTo.traditions;
  const storyName = zoneStory ? pageTitle : country.name.uk;
  const main = mainPage(pages);
  const faq = (['when', 'stamp'] as const).map((id) => ({
    id,
    question: tc(`faq.items.${id}.q`),
    answer: tc(`faq.items.${id}.${id === 'when' ? faqWhenKey(zone.midnightMs, now) : 'a'}`, { time: formatClock(zone.midnightMs) }),
  }));
  const neighbors = model.zonesById
    .get(zone.id)
    ?.countries.filter((x) => x !== iso)
    .map((x) => model.countriesByIso.get(x))
    .filter((x) => x !== undefined)
    .sort(byPreference)
    .slice(0, NEIGHBORS);

  return (
    <div className={cn(shell.shell, s.solo)}>
      <div className={shell.top}>
        <article className={shell.main} data-state={pc.described ? 'story' : 'facts'}>
          {/* Трансляції на передстартовому сайті немає ніколи — на місці відео сцена відліку, крихти є. */}
          {showCountryCrumbs('countdown-scene') ? (
            <CountryCrumbs
              className={cn(live.pad, 'pb-3')}
              label={t('breadcrumbLabel')}
              links={[
                { label: t('breadcrumbHome'), href: site.href(PAGES.home) },
                { label: t('breadcrumbCountries'), href: site.href(PAGES.countries) },
                // Неосновна сторінка поясу/регіону: країна — посиланням на основну сторінку.
                ...(!mainZone && main ? [{ label: country.name.uk, href: site.href(main.path) }] : []),
              ]}
              current={mainZone ? country.name.uk : pageTitle}
            />
          ) : null}
          {/* Як на наявній сторінці країни: H1 для читачів екрана й пошуку, видимий заголовок — рядок країни. */}
          {/* Рядок країни показує той самий заголовок з роком (рішення власника 2026-11-19); крихти й списки — коротко. */}
          <h1 className="sr-only">{h1}</h1>
          <CountryHeader
            country={country}
            midnightMs={zone.midnightMs}
            after={after}
            zones={zoneOptions}
            selectedZoneId={pageOptionId(page)}
            displayName={heading}
          />
          <PlayerSlot
            id="main"
            className={scene ? s.sceneFit : s.sceneBare}
            fallback={
              <CountdownScene
                country={country}
                cityName={city}
                midnightMs={zone.midnightMs}
                offsetMinutes={zone.offsetMinutes}
                variant="no-stream"
                longCountdown
                art={scene}
                artSrc={sceneSrc?.src}
                artPosition={sceneSrc?.position}
                artWide={sceneSrc?.wide}
                artNode={isRasterScene(sceneSrc) ? <RasterSceneArt scene={sceneSrc} /> : undefined}
                traditions={false}
                streamStatus={broadcastInfo(iso, zone.id).status}
                placeNotes={splitNotes}
              />
            }
          />
          {!after ? (
            <CountryActions
              iso={iso}
              zoneId={zone.id}
              midnightMs={zone.midnightMs}
              title={zoneStory ? `${pageTitle} · ${country.name.uk}` : country.name.uk}
              sceneSrc={sceneSrc?.src}
              className={live.pad}
            />
          ) : null}
          <div className="flex flex-col gap-8 pb-8 pt-8">
            {/* Що саме тут очікується (рішення власника 2026-11-18): тип події й головне місто, без посилань. */}
            {!after ? (
              <ExpectedCards
                country={country.name.uk}
                kinds={page.zoneMain ? (site.expectedKinds?.(iso, zone.id) ?? []) : []}
                city={city}
                mediaSlot={
                  page.zoneMain ? model.celebrations.find((c) => c.iso === iso && c.zoneId === zone.id)?.mediaSlot : undefined
                }
                photo={photo}

                illustrationId={country.illustrationId}
                midnightMs={zone.midnightMs}
                className={live.pad}
              />
            ) : null}
            {zoneStory || pc.described ? (
              <HowToCard
                country={storyName}
                traditions={storyTraditions}
                gallery={gallery}
                text={storyText}
                variant="full"
                iconFor={kitIcon}
                className={live.pad}
              />
            ) : null}
            {neighbors?.length ? (
              <section className={live.pad} aria-labelledby="near-h">
                <h2 id="near-h" className="text-headline-sm text-text">
                  {t('neighborsTitle')}
                </h2>
                <ul className={s.chips}>
                  {neighbors.map((c) => (
                    <li key={c.iso}>
                      <NextLink className={s.chipLink} href={site.countryAt?.(c, zone.id) ?? c.href}>
                        <Flag code={c.flagCode} diameter={24} decorative />
                        {c.name}
                      </NextLink>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {/* Питання — у самому низу (рішення власника 2026-11-19). */}
            <PrefestFaqList stacks title={tNav('faq')} items={faq} className={live.pad} />
          </div>
        </article>
      </div>
    </div>
  );
}

/** `pageSlug` — сторінка поясу/регіону (SPEC-24); `null` — країна з одним поясом. */
export function CountryPage({ site, iso, pageSlug = null }: { site: SiteData; iso: string; pageSlug?: string | null }) {
  return (
    <SiteShell site={site} current="countries" page="S-PL-COUNTRY" pinned>
      <Body iso={iso} pageSlug={pageSlug} />
    </SiteShell>
  );
}
