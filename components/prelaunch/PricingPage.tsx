'use client';

/**
 * «Ціни» мовного дерева (рішення власника 2026-12-02, дошки `docs/site/prelaunch-shots/pricing-redesign-2026-12-02/`):
 * довідка про гроші, а не повтор блоку «$7» головної й `/pass/`. Порядок: заголовок → «Безплатно чи з пасом» (таблиця
 * документів) → «Що саме ти платиш» (таблиця умов + рамка «Коротко» про повернення) → «Питання про оплату»
 * (`PrefestFaqList`). Продавця названо: Creem — Merchant of Record (рішення 02.12).
 * Кнопка одна — «Оформити пас», веде на `/pass/` (оплату звідси не відкриваємо): на широкому екрані — у рядку «Ціна»
 * під «$7 разово», на телефоні колонка вузька — на всю ширину під таблицею. Видно завжди лише одну з двох.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import legal from '@/components/legal/legal.module.css';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { PrefestFaqList } from '@/components/prefest/PrefestFaq';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import p from '@/components/prefest/prefest.module.css';
import type { SiteData } from '@/lib/prelaunch/site';
import pg from './site.module.css';
import { SITE } from './SiteFooter';
import { SiteShell } from './SiteShell';

/** Рядки порівняння: `f*` — безплатно й з пасом, `p*` — лише з пасом; `later` — запрацює з 31.12 (`pass.laterTag`). */
const FEATURES = [
  { k: 'f1', free: true },
  { k: 'f2', free: true },
  { k: 'f3', free: true },
  { k: 'f4', free: true },
  { k: 'f5', free: true },
  { k: 'p1', free: false },
  { k: 'p2', free: false, later: true },
  { k: 'p3', free: false, later: true },
  { k: 'p4', free: false, later: true },
  { k: 'p5', free: false, later: true },
] as const;

const PAY_ROWS = ['Price', 'Currency', 'Taxes', 'Sub', 'Seller', 'Valid', 'Age'] as const;
const REFUND_FACTS = ['refundReply', 'refundWay', 'refundOff'] as const;
const QUESTIONS = ['once', 'seller', 'refund', 'back', 'eu', 'when'] as const;

/** Вміст сторінки без оболонки: передстарт — у `SiteShell`, повний сайт — у `FestiveSitePage` (SPEC-22b). */
export function PricingBody() {
  const t = useTranslations('prelaunch.pricing');
  const { site } = usePrefest();
  const link = (href: string, className: string | undefined = 'underline underline-offset-2') =>
    function PricingLink(chunks: React.ReactNode) {
      return site ? (
        <NextLink href={site.href(href)} className={className}>
          {chunks}
        </NextLink>
      ) : (
        chunks
      );
    };
  const mail = (className: string | undefined) =>
    function PricingMail(chunks: React.ReactNode) {
      return (
        <a href={`mailto:${SITE.email}`} className={className}>
          {chunks}
        </a>
      );
    };
  const rich = {
    refunds: link('/refunds/'),
    terms: link('/terms/'),
    mail: mail('underline underline-offset-2'),
    email: SITE.email,
    ...SEASON_VALUES,
  };
  const richBox = { ...rich, refunds: link('/refunds/', legal.link), mail: mail(legal.link) };
  const check = (
    <>
      <Icon name="check" size={20} />
      <span className="sr-only">{t('yes')}</span>
    </>
  );
  const buy = (className: string | undefined) =>
    site ? (
      <NextLink className={cn(p.btn, p.btnCoral, className)} href={site.href('/pass/')}>
        <Icon name="ticket" size={18} />
        {t('buy')}
      </NextLink>
    ) : null;
  return (
    <>
      <section className={cn(p.sec, p.wrap, pg.pricingHead)} aria-labelledby="pricing-h" data-block="pricing-head">
        <h1 className={p.h2} id="pricing-h">
          {t('title')}
        </h1>
        <p className={p.intro}>{t('lead')}</p>
      </section>

      <section className={cn(p.sec, p.wrap)} aria-labelledby="cmp-h" data-block="pricing-compare">
        <h2 className={p.h2} id="cmp-h">
          {t('cmpTitle')}
        </h2>
        <div className={cn(pg.tableWrap, pg.pricingBody)}>
          <table className={cn(pg.table, pg.pricingCmp)}>
            <thead>
              <tr>
                <th scope="col">{t('colFeature')}</th>
                <th scope="col">{t('colFree')}</th>
                <th scope="col">{t('colPass')}</th>
              </tr>
            </thead>
            <tbody>
              {FEATURES.map((f) => (
                <tr key={f.k}>
                  <th scope="row">{t(f.k)}</th>
                  <td>
                    {f.free ? (
                      check
                    ) : (
                      <>
                        <span className={pg.pricingNo} aria-hidden="true">
                          —
                        </span>
                        <span className="sr-only">{t('no')}</span>
                      </>
                    )}
                  </td>
                  <td>
                    {check}
                    {'later' in f ? <span className={pg.pricingLater}>{t('later')}</span> : null}
                  </td>
                </tr>
              ))}
              <tr className={pg.pricingPriceRow}>
                <th scope="row">{t('priceRow')}</th>
                <td>{t('priceFree')}</td>
                <td>
                  {/* 5.12: «$7» — у першому рядку на рівні з «Ціна» й «Безплатно»; «разово» на телефоні — другим рядком. */}
                  {(() => {
                    const [amount, ...rest] = t('pricePass').split(' ');
                    return (
                      <>
                        <span className={pg.pricingAmount}>{amount}</span>
                        {rest.length ? <span className={pg.pricingOnce}> {rest.join(' ')}</span> : null}
                      </>
                    );
                  })()}
                </td>
              </tr>
              {/* Пакет 4.7: «Ціна · Безплатно · $7 разово» — один рядок на одному рівні, кнопка — рядком нижче
                  (на телефоні рядка немає — кнопка під таблицею). */}
              <tr className={pg.pricingBuyRow}>
                <th scope="row">
                  <span className="sr-only">{t('priceRow')}</span>
                </th>
                <td />
                <td>{buy(cn(p.btnSm, pg.pricingBuyCell))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {buy(pg.pricingBuyBelow)}
        <p className={pg.pricingNote}>{t('laterNote')}</p>
        {/* Пас стрімера (SPEC-27): окремий товар, ті самі умови. */}
        <p className={pg.pricingNote}>{t('streamerNote')}</p>
      </section>

      <section className={cn(p.sec, p.wrap)} aria-labelledby="pay-h" data-block="pricing-pay">
        <h2 className={p.h2} id="pay-h">
          {t('payTitle')}
        </h2>
        <div className={cn(pg.pricingPay, pg.pricingBody)}>
          <div className={pg.tableWrap}>
            <table className={pg.table}>
              <tbody>
                {PAY_ROWS.map((r) => (
                  <tr key={r}>
                    <th scope="row">{t(`pay${r}L`)}</th>
                    <td>{t(`pay${r}V`, SEASON_VALUES)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={cn(legal.short, pg.pricingRefund)}>
            <p>
              <b>{t('refundTitle')}</b> {t('refundText')}
            </p>
            <ul>
              <li>
                <Icon name="check" size={20} />
                <span>{t.rich('refundHow', richBox)}</span>
              </li>
              {REFUND_FACTS.map((k) => (
                <li key={k}>
                  <Icon name="check" size={20} />
                  <span>{t(k)}</span>
                </li>
              ))}
            </ul>
            <p className={pg.pricingRefundMore}>{t.rich('refundMore', richBox)}</p>
          </div>
        </div>
      </section>

      <PrefestFaqList
        className={cn(p.sec, p.wrap)}
        stacks
        headingId="faq-h"
        title={t('faqTitle')}
        items={QUESTIONS.map((k) => ({
          id: k,
          question: t(`${k}Q`),
          answer: t.rich(`${k}A`, rich),
        }))}
      />
    </>
  );
}

export function PricingPage({ site }: { site: SiteData }) {
  return (
    <SiteShell site={site} current="pricing" page="S-PL-PRICING">
      <PricingBody />
    </SiteShell>
  );
}
