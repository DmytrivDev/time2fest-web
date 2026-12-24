'use client';

/**
 * S-PASS - «Новорічний пас» `/pass/`: одна сторінка на обидва статуси сайту (рішення власника 2026-12-24).
 * Герой з квитком і ціною, картка оформлення (усі стани - `PassBuy`), «Що дає пас», «Пас у подарунок», «Питання й відповіді».
 * Телефон - одна колонка; десктоп (від 1024) - оформлення закріплене праворуч, меню й сповіщення стають на його місце.
 *
 * Від статусу залежить лише: до свята - ціна міткою біля назви й питання картками «Коротко про головне»; хто малює вікна на
 * місці оформлення (`PassSide`); чий `<main>` (до свята його ставить каркас `SiteShell`).
 */
import { useTranslations } from 'next-intl';
import { GiftHero, useGiftEntry } from '@/components/gift/GiftHero';
import { GiftNotices } from '@/components/gift/GiftNotice';
import { GiftSection } from '@/components/gift/GiftSection';
import { cn } from '@/components/primitives/cn';
import { useHasPass, useSession } from '@/lib/api/hooks/auth';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SEASON_LABEL, SEASON_VALUES } from '@/lib/prelaunch/season';
import { PREFEST } from '@/lib/site/status';
import { PassBuy, usePassView } from './PassBuy';
import { Faq, Hero, PASS_FAQ } from './PassPageParts';
import { PassPerksShowcase } from './PassPerks';
import s from './pass.module.css';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const SideBefore = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).PassSide : null;
const SideNight = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/pass/PassSide.festive') as typeof import('@/components/pass/PassSide.festive')).PassSide;
const Top = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).PassTop : null;
const buyCardClass = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/pass/PassSide.prefest') as typeof import('@/components/pass/PassSide.prefest')).buyCardClass : undefined;
const FaqCards = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prefest/PrefestFaq') as typeof import('@/components/prefest/PrefestFaq')).PrefestFaqList : null;
/* eslint-enable @typescript-eslint/no-require-imports */
const SITE = PREFEST || FULL_SITE_BUILD;

export function PassPage() {
  // Підписка на сесію (і синхронізація вкладок у `sim`) - поки сторінка відкрита.
  useSession();
  const t = useTranslations('pass.page');
  const tf = useTranslations('pass.faq');
  const view = usePassView();
  const gift = useGiftEntry();
  // З пасом герой лишається «Активний», навіть коли картка купує пас у подарунок (SPEC-26).
  const hasPass = useHasPass();
  const done = view === 'success' || view === 'active' || hasPass;
  const buy = <PassBuy variant="page" />;
  const content = (
    <>
      {Top ? <Top /> : null}
      <GiftNotices />
      {/* `/pass/#gift` (реклама, власник 22.12): перший екран подарунка замість героя. */}
      <GiftHero />
      <Hero active={done} priceLabel={PREFEST} ticket={PREFEST ? { brand: `TIME2FEST · ${SEASON_LABEL}`, seasonValue: SEASON_LABEL } : undefined} />
      {/* `#buy`: «Отримати пас» з головної, реклами й посилань гортає до оформлення. */}
      <section
        id={SITE ? 'buy' : undefined}
        aria-label={t('buyTitle')}
        className={cn('t2f-chat-log t2f-slot-body', s.card, buyCardClass)}
        data-block="pass-buy"
        style={SITE ? { scrollMarginTop: '5rem' } : undefined}
      >
        {SideBefore ? <SideBefore>{buy}</SideBefore> : null}
        {SideNight ? <SideNight>{buy}</SideNight> : null}
      </section>
      <PassPerksShowcase />
      {/* «Пас у подарунок» (SPEC-26, власник 2026-12-19): кроки й «Купити в подарунок». */}
      <GiftSection hero gift={gift} />
      {FaqCards ? (
        <FaqCards
          stacks
          className={s.faq}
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
