'use client';

/**
 * «Свято в русі»: годинник півночі обраного поясу в часі відвідувача, плашка з датою «… · за твоїм часом» (або «Це твоя
 * північ», коли пояс — свій), прапори країн, повзунок на 38 поясів і «Програти свято». Плашка — рішення власника 2026-12-12.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { Bar } from '@/components/skeleton/parts';
import { Icon } from '@/components/primitives/Icon';
import { Flag } from '@/components/primitives/Flag';
import { cn } from '@/components/primitives/cn';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { useSitePath } from '@/lib/auth/paths';
import { clock, dayMonth, utcLabel, viewerOffsetMinutes } from '@/lib/prefest/format';
import { byPreference, countriesMetBefore, type PrefestCountry } from '@/lib/prefest/model';
import { useClientReady, usePrefest } from './PrefestContext';
import n from './NightWalk.module.css';
import s from './prefest.module.css';

const LAST = 37;
const SHOWN = 7;
const bold = { b: (c: ReactNode) => <b>{c}</b> };

export function NightWalk() {
  const t = useTranslations('prefest.night');
  const sitePath = useSitePath();
  const { model, site } = usePrefest();
  const ready = useClientReady();
  const reduced = useReducedMotion();
  // На свято блок іде разом зі святом: стоїть на найближчій півночі й сам переходить до наступної (власник 2026-12-24).
  // Людина потягнула повзунок - лишається її пояс до наступної півночі; «Програти свято» не перебиваємо.
  const follow = site?.nightIndex ?? 0;
  const [index, setIndex] = useState(follow);
  const [followed, setFollowed] = useState(follow);
  const [playing, setPlaying] = useState(false);
  if (followed !== follow) {
    setFollowed(follow);
    if (!playing) setIndex(follow);
  }
  const indexRef = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setPlaying(false);
  };
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  // Посилання /uk/#night: браузер прокручує до блоку ще до того, як мапа й розклад вище домалюються за часом людини,
  // і блок з'їжджає вниз (на телефоні ≈ 180 px). Після готовності сторінки прокручуємо до якоря ще раз, один раз.
  useEffect(() => {
    if (!ready || window.location.hash !== '#night') return;
    const raf = requestAnimationFrame(() => document.getElementById('night')?.scrollIntoView({ block: 'start', behavior: 'instant' }));
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  const go = (i: number) => {
    indexRef.current = i;
    setIndex(i);
  };
  const togglePlay = () => {
    if (playing) {
      stop();
      return;
    }
    setPlaying(true);
    go(index >= LAST ? 0 : index);
    timer.current = setInterval(
      () => {
        const next = indexRef.current + 1;
        if (next > LAST) {
          stop();
          return;
        }
        go(next);
      },
      // Передстартовий сайт — трохи швидше (рішення власника 2026-11-19): 38 поясів за ≈ 50 с замість ≈ 72.
      site ? (reduced ? 2000 : 1300) : reduced ? 2600 : 1900,
    );
  };

  const zone = model.zones[index]!;
  // Країни кожного поясу за вподобанням (для поточного й для невидимих копій, що тримають висоту блоку).
  const lists = useMemo(
    () =>
      model.zones.map((z) =>
        z.countries
          .map((iso) => model.countriesByIso.get(iso))
          .filter((c): c is PrefestCountry => Boolean(c))
          .sort(byPreference),
      ),
    [model],
  );
  const list = lists[index]!;
  const pillsOf = (k: number) => lists[k]!.slice(0, SHOWN);
  const zoneCount = (k: number) => lists[k]!.length;
  const met = countriesMetBefore(model, index);
  const utc = utcLabel(zone.offsetMinutes);
  const time = ready ? clock(zone.midnightMs) : '--:--';
  // Свій пояс — зсув відвідувача в мить цієї півночі (літній час уже врахований).
  const mine = ready && zone.offsetMinutes === viewerOffsetMinutes(zone.midnightMs);

  return (
    <section className={cn(s.sec, s.wrap)} id="night" aria-labelledby="night-h">
      <h2 className={s.h2} id="night-h">
        {t('title')}
      </h2>
      <p className={s.intro}>{t('intro')}</p>
      <div className={n.night}>
        <div className={n.stats}>
          <span>{t.rich('statZones', bold)}</span>
          <span>{t.rich('statHours', bold)}</span>
          <span>{t.rich('statCountries', { ...bold, count: model.countries.length })}</span>
        </div>
        <div className={n.grid}>
          <div>
            <span className={n.k}>{t('midnightIn', { utc })}</span>
            <div className={n.time}>
              {ready ? time : <Bar className={n.skel} h={[72, 80, 112]} w={[210, 240, 320]} />}
            </div>
            {/* Дата обов'язкова: залежно від поясу людини північ припадає на 30 грудня … 2 січня. */}
            {ready ? (
              <p className={cn(n.plaque, mine && n.plaqueMine)}>
                <Icon name={mine ? 'party' : 'calendar'} size={18} />
                <span>
                  {mine
                    ? t.rich('localMine', { ...bold, date: dayMonth(zone.midnightMs) })
                    : t('localDate', { date: dayMonth(zone.midnightMs) })}
                </span>
              </p>
            ) : (
              <Bar className={cn(n.skel, n.plaqueSkel)} h={42} w={240} />
            )}
            <p className={n.zone}>{t('zoneLine', { utc, n: index + 1 })}</p>
          </div>
          <div>
            <span className={n.k}>{t('nowKicker')}</span>
            {/* Висота наперед (5.5): у тій самій клітинці сітки лежать невидимі копії рядків країн і «Новий рік уже
                зустріли…» для всіх 38 поясів — блок завжди заввишки з найвищий пояс цієї ширини й мови, тож під час
                гортання шкали «Програти свято» й шкала не стрибають. */}
            <div className={n.stack}>
              {model.zones.map((z, k) =>
                k === index ? null : (
                  <div key={z.id} className={n.ghost} aria-hidden="true">
                    <div className={n.flags}>
                      {pillsOf(k).map((c) => (
                        <span key={c.iso} className={n.pill}>
                          {/* Місце прапора без самого прапора — копія лише тримає розмір, файли не вантажимо. */}
                          <span className="inline-block shrink-0" style={{ width: 24, height: 24 }} />
                          {c.name}
                        </span>
                      ))}
                      {zoneCount(k) > SHOWN ? <span className={cn(n.pill, n.more)}>{t('more', { count: zoneCount(k) - SHOWN })}</span> : null}
                    </div>
                    <p className={n.met}>{k === 0 ? t('first') : t.rich('met', { ...bold, zones: k, countries: countriesMetBefore(model, k) })}</p>
                  </div>
                ),
              )}
              <div className={n.layer}>
                <div className={cn(n.flags, reduced && n.still)} key={index}>
                  {list.slice(0, SHOWN).map((c) =>
                    // Мовне дерево: плашка веде на сторінку країни (рішення власника 2026-11-19).
                    site ? (
                      <NextLink key={c.iso} href={site.countryAt?.(c, zone.id) ?? c.href} className={cn(n.pill, n.pillLink)}>
                        <Flag code={c.flagCode} diameter={24} decorative />
                        {c.name}
                      </NextLink>
                    ) : (
                      <span key={c.iso} className={n.pill}>
                        <Flag code={c.flagCode} diameter={24} decorative />
                        {c.name}
                      </span>
                    ),
                  )}
                  {list.length <= SHOWN ? null : site ? (
                    // «та ще N» — на сторінку «Країни» з розгорнутим поясом (`?zone=`, як «Усі країни поясу ›» зі
                    // сторінки країни); правка власника 2026-12-14.
                    <NextLink
                      href={`${sitePath('countries')}?zone=${encodeURIComponent(zone.id)}`}
                      className={cn(n.pill, n.more, n.pillLink, n.moreLink)}
                      aria-label={t('allZone', { utc })}
                    >
                      {t('more', { count: list.length - SHOWN })}
                      <Icon name="chevron-right" size={16} />
                    </NextLink>
                  ) : (
                    <span className={cn(n.pill, n.more)}>{t('more', { count: list.length - SHOWN })}</span>
                  )}
                </div>
                <p className={n.met} aria-live="polite">
                  {index === 0 ? t('first') : t.rich('met', { ...bold, zones: index, countries: met })}
                </p>
              </div>
            </div>
          </div>
        </div>
        <div className={n.scrub}>
          <div className={n.ticks} aria-hidden="true">
            {model.zones.map((z, k) => (
              <i key={z.id} className={k < index ? n.done : k === index ? n.now : undefined} />
            ))}
          </div>
          <input
            type="range"
            className={n.range}
            min={0}
            max={LAST}
            step={1}
            value={index}
            aria-label={t('rangeAria')}
            aria-valuetext={t('rangeValue', { n: index + 1, utc, time })}
            onChange={(e) => {
              stop();
              go(Number(e.target.value));
            }}
          />
        </div>
        <p className={n.cap}>
          <span>{t('capFirst')}</span>
          <span>{t('capLast')}</span>
        </p>
        <div className={n.controls}>
          <button type="button" className={cn(s.btn, s.btnGhost, s.btnSm)} onClick={togglePlay}>
            {/* Трикутник «Play» — залитий, як усюди (5.6). */}
            <Icon name={playing ? 'pause' : 'play'} size={16} fill={playing ? 'none' : 'currentColor'} />
            <span>{playing ? t('pause') : t('play')}</span>
          </button>
          <span className={n.hint}>{t('hint')}</span>
        </div>
      </div>
    </section>
  );
}
