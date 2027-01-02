'use client';

/**
 * «Твої подарунки готові» - блок головної для тих, хто має пас (рішення власника 2027-01-02): на місці вітрини продажу та сама
 * гірлянда зі своїми штампами, свої плакати й посвідчення (їх малює браузер, коли блок близько) і дорога на «Мої подарунки».
 * Без штампів плаката немає - лише посвідчення й міста свята на гірлянді.
 */
import NextLink from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useImage, useMemberText, useMemoryRows, useMemoryText } from '@/components/gifts/useMemory';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { useSitePath } from '@/lib/auth/paths';
import { getData } from '@/lib/data/load';
import { svgDataUrl } from '@/lib/offers/shareImage';
import { buildMember, buildPoster } from '@/lib/passport/memoryImage';
import { passportStamps, passportStats } from '@/lib/passport/passport';
import p from '@/components/prefest/prefest.module.css';
import { Garland, MAX, SAMPLE } from './Garland';
import o from './PassOwned.module.css';
import s from './PassShowcase.module.css';

/** Картинка малюється довго або не вийшла - лишається тло рамки: зміст блока в тексті й кнопці. */
function Pic({ svg, className }: { svg: string | null | undefined; className: string | undefined }) {
  return (
    <span className={cn(o.pic, className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- картинка з даних людини, її малює браузер */}
      {svg ? <img src={svgDataUrl(svg)} alt="" decoding="async" /> : null}
    </span>
  );
}

export function PassOwned() {
  const t = useTranslations('offers.journey');
  const ty = useTranslations('myGifts.year');
  const sitePath = useSitePath();
  const { rows, name } = useMemoryRows();
  const text = useMemoryText(rows, name);
  const memberText = useMemberText(rows, name);
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '300px' });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  const data = getData();
  const own = rows.length > 0;
  const member = useImage(useMemo(() => (near ? () => buildMember(memberText) : null), [near, memberText]));
  const poster = useCallback((style: 'garland' | 'paper') => (near && own ? () => buildPoster(style, rows, text) : null), [near, own, rows, text]);
  const garland = useImage(useMemo(() => poster('garland'), [poster]));
  const paper = useImage(useMemo(() => poster('paper'), [poster]));
  return (
    <section className={cn(p.sec, p.wrap, s.sec)} aria-labelledby="owned-h" data-block="pass-owned" data-ga-location="owned">
      <div className={s.box} ref={box}>
        <div className={s.card}>
          <Garland rows={(own ? rows : passportStamps(SAMPLE, data)).slice(-MAX)} label={t(own ? 'pathLabel' : 'citiesLabel')} />
          <h2 id="owned-h" className={s.title}>
            {t('owned.title')}
          </h2>
          <p className={s.sub}>{own ? t('sub', { count: rows.length, countries: passportStats(rows, data).countries }) : t('owned.empty')}</p>
          <div className={o.stage} data-solo={!own || undefined} aria-hidden="true">
            {own ? <Pic svg={paper.svg} className={o.left} /> : null}
            <Pic svg={member.svg} className={own ? o.right : o.solo} />
            {own ? <Pic svg={garland.svg} className={o.main} /> : null}
          </div>
          <p className={s.ask}>{t('owned.ask')}</p>
          <ul className={cn(s.perks, own ? o.four : o.two)}>
            {(own ? (['poster', 'member', 'card', 'next'] as const) : (['member', 'next'] as const)).map((k) => (
              <li key={k}>{k === 'next' ? t(k) : t(`owned.${k}`)}</li>
            ))}
          </ul>
          <div className={s.actions}>
            <NextLink href={sitePath('gifts')} className={cn(s.button, o.gold)} data-action="owned-gifts">
              <Icon name="gift" size={18} />
              {t('owned.open')}
            </NextLink>
            <NextLink href={sitePath('passport')} className={s.button} data-action="owned-passport">
              <Icon name="passport" size={18} />
              {t('passport')}
            </NextLink>
          </div>
          {/* Інші свята року (власник 2027-01-02): у планах, тож ні назв, ні дат. */}
          <div className={o.plans}>
            <span className={cn(o.tag, o.plansTag)}>{ty('tag')}</span>
            <p className={o.plansText}>
              <b>{ty('title')}</b>
              {ty('mail')}
            </p>
            <Icon name="envelope" size={24} />
          </div>
        </div>
      </div>
    </section>
  );
}
