'use client';

/**
 * Сторінка паса після свята (рішення власника 2027-01-01, ескіз `docs/eskiz-podarunky/pas.html`): герой із прикладом плаката
 * й гайд кожного подарунка - що це і як працює. Оформлення лишається карткою сторінки (`#buy`). Приклади намальовано тим
 * самим шаблоном, що й справжні подарунки; подорож у них вигадана.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { cn } from '@/components/primitives/cn';
import { useSitePrices } from '@/lib/api/hooks/site';
import { useSitePath } from '@/lib/auth/paths';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { formatUsd } from '@/lib/offers/format';
import { saleOpenAt } from '@/lib/pass/sale';
import { useNow } from '@/lib/time/TimeProvider';
import s from '@/components/gifts/gifts.module.css';

const example = (name: string) => `/gift/memory/example-${name}-${SITE_LOCALE}.webp`;

function Example({ name, w, h, alt, eager, className }: { name: string; w: number; h: number; alt: string; eager?: boolean; className?: string }) {
  return (
    <span className={cn(s.pic, className)} style={{ aspectRatio: `${w} / ${h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- готовий webp потрібного розміру */}
      <img src={example(name)} width={w} height={h} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    </span>
  );
}

export function PassGiftsHero({ active }: { active: boolean }) {
  const t = useTranslations('myGifts.pass');
  const p = useTranslations('pass.page');
  const price = formatUsd(useSitePrices().pass);
  const path = useSitePath();
  const open = saleOpenAt(useNow({ granularity: 'minute' }));
  return (
    <section aria-labelledby="pass-title" className={s.passHero} data-block="pass-hero">
      <div>
        <p className={s.eyebrow}>{active ? p('activeNight') : open ? t('until') : p('title')}</p>
        <h1 id="pass-title" className={s.h1}>
          {active ? t('titleActive') : t('title')}
        </h1>
        <p className={s.sub}>{active ? t('leadActive') : t('lead')}</p>
        {active ? (
          <div className={s.row}>
            <NextLink href={path('gifts')} className={cn('t2f-focus t2f-press', s.btn, s.gold)} data-action="pass-gifts">
              {t('open')}
            </NextLink>
          </div>
        ) : open ? (
          <>
            <div className={s.row}>
              <a href="#buy" className={cn('t2f-focus t2f-press', s.btn, s.coral)} data-action="pass-hero-buy">
                {t('buy', { price })}
              </a>
            </div>
            <p className={s.note}>{t('once')}</p>
          </>
        ) : null}
      </div>
      <Example name="garland" w={1200} h={849} alt={t('altGarland')} eager />
    </section>
  );
}

function Guide({ title, text, steps, flip, children }: { title: string; text: string; steps: readonly string[]; flip?: boolean; children: ReactNode }) {
  return (
    <div className={s.guide} data-flip={flip || undefined}>
      <div>{children}</div>
      <div>
        <h3 className={s.h3}>{title}</h3>
        <p className={s.sub}>{text}</p>
        <ol className={s.steps}>
          {steps.map((x) => (
            <li key={x}>
              <span>{x}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function PassGiftsGuides() {
  const t = useTranslations('myGifts.pass');
  const b = useTranslations('primitives.badge');
  return (
    <section id="perks" aria-labelledby="pass-perks-title" className={s.guides} data-block="pass-perks" style={{ scrollMarginTop: '5rem' }}>
      <h2 id="pass-perks-title" className={s.h2}>
        {t('guides')}
      </h2>
      <Guide title={t('poster.title')} text={t('poster.text')} steps={[t('poster.s1'), t('poster.s2'), t('poster.s3')]}>
        <Example name="paper" w={1200} h={849} alt={t('altPaper')} />
      </Guide>
      <Guide flip title={t('badge.title')} text={t('badge.text')} steps={[t('badge.s1'), t('badge.s2'), t('badge.s3')]}>
        <div className={s.chat}>
          <div className={s.msg}>
            <b>{t('badge.nick')}</b>
            <span className={s.pill}>{b('firstSeason')}</span>
            <div>{t('badge.msg')}</div>
          </div>
          <div className={s.msg}>
            <b>Liam</b>
            <div>Wow, which one was the best?</div>
          </div>
        </div>
      </Guide>
      <div className={s.guide} style={{ display: 'block' }}>
        <div className={s.next}>
          <div>
            <p className={s.year}>2027/28</p>
            <h3 className={s.h3}>{t('next.title')}</h3>
            <p className={s.sub}>{t('next.text')}</p>
          </div>
        </div>
      </div>
      <Guide title={t('card.title')} text={t('card.text')} steps={[t('card.s1'), t('card.s2'), t('card.s3')]}>
        <div className={s.cards}>
          <Example name="story" w={540} h={960} alt={t('altCard')} className={s.story} />
          <Example name="square" w={720} h={720} alt="" className={s.square} />
        </div>
      </Guide>
    </section>
  );
}
