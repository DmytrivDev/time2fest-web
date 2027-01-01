'use client';

/**
 * S-PASS - «Новорічний пас» `/pass/`: одна сторінка на обидва статуси сайту (рішення власника 2026-12-24).
 * Герой з квитком і ціною, картка оформлення (усі стани - `PassBuy`), «Що дає пас», «Пас у подарунок», «Питання й відповіді».
 * Телефон - одна колонка; десктоп (від 1024) - оформлення закріплене праворуч, меню й сповіщення стають на його місце.
 *
 * Від статусу залежить лише: до свята - ціна міткою біля назви й питання картками «Коротко про головне»; хто малює вікна на
 * місці оформлення (`PassSide`); чий `<main>` (до свята його ставить каркас `SiteShell`).
 */
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { GiftHero, useGiftEntry } from '@/components/gift/GiftHero';
import { GiftNotices } from '@/components/gift/GiftNotice';
import { GiftSection } from '@/components/gift/GiftSection';
import { cn } from '@/components/primitives/cn';
import { useHasPass, useSession } from '@/lib/api/hooks/auth';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SEASON_LABEL, SEASON_VALUES } from '@/lib/prelaunch/season';
import { PrefestFaqList } from '@/components/prefest/PrefestFaq';
import { PREFEST } from '@/lib/site/status';
import { usePassView } from './PassBuy';
import { Faq, Hero, PASS_FAQ } from './PassPageParts';
import { PassPerksShowcase } from './PassPerks';
import gap from '@/components/site/blockGap.module.css';
import s from './pass.module.css';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Top = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).PassTop : null;
const buyCardClass = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).buyCardClass : undefined;
/* eslint-enable @typescript-eslint/no-require-imports */
// Після свята: герой із плакатом і гайди подарунків. `dynamic`, а не `require`: блок залежить від годинника сайту.
const AFTER = process.env.NEXT_PUBLIC_PASS_SALES === 'after';
const AfterHero = AFTER ? dynamic(() => import('./PassGifts').then((m) => m.PassGiftsHero)) : null;
const AfterGuides = AFTER ? dynamic(() => import('./PassGifts').then((m) => m.PassGiftsGuides)) : null;
const SITE = PREFEST || FULL_SITE_BUILD;

/** `children` - картка оформлення (`PassSide` з `PassBuy`): її ставить `app/pass/page.tsx`, бо вона залежить від статусу. */
export function PassPage({ children }: { children: ReactNode }) {
  // Підписка на сесію (і синхронізація вкладок у `sim`) - поки сторінка відкрита.
  useSession();
  const t = useTranslations('pass.page');
  const tf = useTranslations('pass.faq');
  const view = usePassView();
  const gift = useGiftEntry();
  // З пасом герой лишається «Активний», навіть коли картка купує пас у подарунок (SPEC-26).
  const hasPass = useHasPass();
  const done = view === 'success' || view === 'active' || hasPass;
  const content = (
    <>
      {Top ? <Top /> : null}
      <GiftNotices />
      {/* `/pass/#gift` (реклама, власник 22.12): перший екран подарунка замість героя. */}
      <GiftHero />
      {/* Після свята (власник 2027-01-01): приклад плаката й гайд кожного подарунка замість квитка й вітрини. */}
      {AfterHero ? <AfterHero active={done} /> : <Hero active={done} priceLabel={PREFEST} ticket={PREFEST ? { brand: `TIME2FEST · ${SEASON_LABEL}`, seasonValue: SEASON_LABEL } : undefined} />}
      {/* `#buy`: «Отримати пас» з головної, реклами й посилань гортає до оформлення. */}
      <section
        id={SITE ? 'buy' : undefined}
        aria-label={t('buyTitle')}
        className={cn('t2f-chat-log t2f-slot-body', s.card, buyCardClass)}
        data-block="pass-buy"
        style={SITE ? { scrollMarginTop: '5rem' } : undefined}
      >
        {children}
      </section>
      {AfterGuides ? <AfterGuides /> : <PassPerksShowcase />}
      {/* «Пас у подарунок» (SPEC-26, власник 2026-12-19): кроки й «Купити в подарунок». */}
      <GiftSection hero gift={gift} className={SITE ? gap.block : undefined} />
      {SITE ? (
        <PrefestFaqList
          stacks
          className={cn(s.faq, gap.block)}
          title={tf('title')}
          items={PASS_FAQ.map((n) => ({ id: String(n), question: tf(`q${n}`), answer: tf(`a${n}`, SEASON_VALUES) }))}
        />
      ) : (
        <Faq />
      )}
    </>
  );
  return PREFEST ? (
    <div className={s.main} data-view={view}>
      {content}
    </div>
  ) : (
    <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-PASS" data-view={view}>
      {content}
    </main>
  );
}
