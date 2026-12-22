'use client';

/**
 * «Новорічний пас» мовного дерева — наявна сторінка паса (`/pass/`, `components/pass`) у її наявному вигляді: герой із
 * квитком і ціною, картка оформлення, «Що дає пас» у двох групах «Доступно одразу» / «З 31.12» (плитки з показом), «Питання й відповіді».
 * Картка оформлення — наявна `PassBuy` (SPEC-17, AC-55): гість купує пас без входу (дві галочки згоди, оплата на сторінці
 * Creem), повернення — смуга `ReturnNotice`; Google, «Увійти» й посилання на сторінки повного сайту в цій збірці
 * сховано (`lib/pass/buyLinks`). Оплату недоступно (`ORIGIN_URL` без сервера, 503) — наявний стан «Оплата тимчасово недоступна».
 */
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { cn } from '@/components/primitives/cn';
import { ReturnNotice } from '@/components/checkout/ReturnNotice';
import { PassBuy, usePassView } from '@/components/pass/PassBuy';
import { GiftNotices } from '@/components/gift/GiftNotice';
import { GiftHero, useGiftEntry } from '@/components/gift/GiftHero';
import { GiftSection } from '@/components/gift/GiftSection';
import { useHasPass } from '@/lib/api/hooks/auth';
import { useOrderUpdates } from '@/lib/api/hooks/checkout';
import { refreshAfterPayment } from '@/lib/prelaunch/deviceSession';
import { resumePassFlow } from '@/stores/pass';
import { Hero } from '@/components/pass/PassPageParts';
import { PrefestFaqList } from '@/components/prefest/PrefestFaq';
import { PassPerksShowcase } from '@/components/pass/PassPerks';
import ps from '@/components/pass/pass.module.css';
import pl from './site.module.css';
import { SEASON_LABEL, SEASON_VALUES } from '@/lib/prelaunch/season';
import type { SiteData } from '@/lib/prelaunch/site';
import { SiteShell } from './SiteShell';

/** Питання сторінки паса (`PassPageParts`), з «Як повернути гроші?» — 30 днів, без пояснення причини (редакція 2026-12-03). */
const PASS_FAQ = [1, 3, 4] as const;

/** Оплата пасу: відновлення незавершеної оплати після перезавантаження; замовлення оплачено — свіжа сесія пристрою й сповіщення (4.23). */
function PaymentSync() {
  useEffect(() => {
    void resumePassFlow();
  }, []);
  useOrderUpdates((o) => {
    if (o.status === 'paid' || o.status === 'refunded') refreshAfterPayment();
  });
  return null;
}

function Body() {
  const t = useTranslations('pass.page');
  const view = usePassView();
  const gift = useGiftEntry();
  // З пасом герой лишається «Активний», навіть коли картка купує пас у подарунок (SPEC-26).
  const hasPass = useHasPass();
  const done = view === 'success' || view === 'active' || hasPass;
  const tTicket = useTranslations('prelaunch.pass');
  const tf = useTranslations('pass.faq');
  return (
    <div className={ps.main} data-view={view}>
      {/* Повернення з Creem (`?order=`) — смуга в контейнері сторінки: краї як у героя й картки оформлення. */}
      {/* Вхід почався з кнопки паса (6.1): після входу — одразу оформлення, без кроку профілю. */}
      <ReturnNotice frame={ps.notice} profileStep="none" />
      <PaymentSync />
      {/* Подарунок оплачено (SPEC-26): на телефоні — плашка з посиланням і PDF над пасом. */}
      <GiftNotices />
      {/* `/pass/#gift` (реклама, власник 22.12): перший екран подарунка замість героя. */}
      <GiftHero />
      <Hero
        active={done}
        priceLabel
        ticket={{
          brand: `TIME2FEST · ${SEASON_LABEL}`,
          title: tTicket('ticketTitle'),
          season: tTicket('ticketSeason'),
          seasonValue: SEASON_LABEL,
        }}
      />
      <section
        id="buy"
        aria-label={t('buyTitle')}
        className={cn('t2f-chat-log t2f-slot-body', ps.card, pl.buyCard)}
        data-block="pass-buy"
        style={{ scrollMarginTop: '5rem' }}
      >
        {/* Пакет 4.8 (як на Vercel): меню, сповіщення та інші вікна на десктопі стають на місце картки оформлення —
            `#chat-slot` усередині картки; закрили — оформлення повертається з усім уже введеним (воно лише сховане). На
            телефоні вікна — шторкою, місце порожнє. */}
        <div id="chat" className={pl.passSide} data-chat-hidden="true">
          <div id="chat-slot" className={pl.passSlot} />
        </div>
        <div className={pl.passBuyBody}>
          <PassBuy variant="page" />
        </div>
      </section>
      <PassPerksShowcase />
      {/* «Пас у подарунок» (SPEC-26, власник 2026-12-19): кроки й «Купити в подарунок». */}
      <GiftSection hero gift={gift} />
      {/* Питання — у вигляді «Коротко про головне» головної (рішення власника 2026-11-19); ті самі питання сторінки паса. */}
      <PrefestFaqList
        stacks
        className={ps.faq}
        title={tf('title')}
        items={PASS_FAQ.map((n) => ({ id: String(n), question: tf(`q${n}`), answer: tf(`a${n}`, SEASON_VALUES) }))}
      />
    </div>
  );
}

export function PassPage({ site }: { site: SiteData }) {
  return (
    <SiteShell site={site} current="pass" page="S-PL-PASS" sideInPage>
      <Body />
    </SiteShell>
  );
}
