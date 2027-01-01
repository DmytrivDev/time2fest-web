'use client';

/**
 * Перший екран подарунка (`/pass/#gift` і `/pass/?gift`, макет власника 2026-12-22, правки 2026-12-23): хто прийшов по подарунок (реклама, посилання), одразу
 * бачить, що отримає друг, сертифікат, ціну й «Купити в подарунок» — замість героя паса. Звичайна `/pass/` не змінюється.
 *
 * Без миготіння: мітку `data-pass-gift` на `<html>` ставить маленький скрипт у розмітці ще до першого малювання, вигляд
 * перемикає CSS. Перехід усередині сайту (скрипт не виконується) — те саме робить ефект.
 * Картка оформлення одразу в режимі «У подарунок». Телефон: кнопка веде до картки; десктоп (≥ 1024): картка вже поруч і
 * закріплена — кнопка підсвічує її й ставить курсор у перше поле.
 */
import { PASS_PROMOTED } from '@/lib/pass/sale';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { authStyles as a } from '@/components/auth/AuthParts';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import ps from '@/components/pass/pass.module.css';
import c from '@/components/pass/passCard.module.css';
import { useSitePrices } from '@/lib/api/hooks/site';
import { formatUsd } from '@/lib/offers/format';
import { usePassStore } from '@/stores/pass';
import { passLinkCta } from '@/lib/analytics/passCta';
import { openGiftCard } from './GiftSection';
import h from './giftHero.module.css';

const HASH = '#gift';
const ATTR = 'data-pass-gift';
/** Вимикач власника без викладення (`workers/edge/src/giftHero.ts`): `<html data-gift-hero="off">` — звичайна сторінка паса. */
const OFF = 'data-gift-hero';
const MARK = `(function(r){if((location.hash==='${HASH}'||new URLSearchParams(location.search).get('gift')==='')&&r.getAttribute('${OFF}')!=='off')r.setAttribute('${ATTR}','')})(document.documentElement)`;

/** `/pass/#gift` або коротке `/pass/?gift`; `?gift=<id>` — інше: сертифікат з листа (`takeGiftParam`). */
const isGiftAddress = () => window.location.hash === HASH || new URLSearchParams(window.location.search).get('gift') === '';

/** Звичайне посилання на сторінку паса («Новорічний пас» шапки, меню, підвалу), не подарунок і не вибір мови. */
function isPlainPassLink(target: EventTarget | null): boolean {
  const link = (target as Element | null)?.closest?.('a[href]');
  if (!link || link.hasAttribute('hreflang') || !passLinkCta(link.getAttribute('href') ?? '', window.location.href)) return false;
  const url = new URL(link.getAttribute('href') ?? '', window.location.href);
  return url.hash !== HASH && !url.searchParams.has('gift');
}

/** Сторінку відкрито по подарунок (`#gift`, `?gift`): після монтування — true; виставляє мітку й режим картки. */
export function useGiftEntry(): boolean {
  const [gift, setGift] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => {
      if (!PASS_PROMOTED || !isGiftAddress()) return;
      // Картка — «У подарунок» і з вимкненим екраном: людина прийшла по подарунок.
      if (usePassStore.getState().phase === 'form') usePassStore.getState().setMode('gift');
      if (root.getAttribute(OFF) === 'off') return;
      root.setAttribute(ATTR, '');
      setGift(true);
    };
    read();
    // Сторінка вже відкрита по подарунок, а натиснули звичайний «Новорічний пас»: вона не монтується знову, тож «Собі» - тут.
    const onClick = (e: MouseEvent) => {
      if (!isPlainPassLink(e.target)) return;
      usePassStore.getState().startSelf();
      root.removeAttribute(ATTR);
      setGift(false);
    };
    window.addEventListener('hashchange', read);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('hashchange', read);
      document.removeEventListener('click', onClick, true);
      root.removeAttribute(ATTR);
    };
  }, []);
  return gift;
}

const PERKS = [
  ['p0', 'freeNow'],
  ['p1', 'now'],
  ['p2', 'now'],
  ['p3', 'now'],
] as const;

/** «Купити в подарунок» першого екрана: телефон — до картки; десктоп — підсвітити картку поруч, курсор у перше поле. */
function buyGift() {
  openGiftCard();
  if (!window.matchMedia('(min-width: 1024px)').matches) return;
  const card = document.querySelector<HTMLElement>('[data-block="pass-buy"]');
  if (!card) return;
  card.classList.remove(h.flash!);
  void card.offsetWidth; // повторне натискання — підсвітка знову
  card.classList.add(h.flash!);
  // Після фокуса `openGiftCard` (наступний кадр).
  requestAnimationFrame(() => requestAnimationFrame(() => card.querySelector<HTMLElement>('input:not([type="checkbox"]):not([type="radio"])')?.focus({ preventScroll: true })));
}

export function GiftHero() {
  const t = useTranslations('gift.hero');
  const ts = useTranslations('gift.section');
  const locale = useLocale();
  const price = useSitePrices().pass;
  // Продаж закрито: `#gift` і `?gift` показують звичайну сторінку паса.
  if (!PASS_PROMOTED) return null;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MARK }} />
      <section id="gift" aria-labelledby="gift-hero-title" className={cn(ps.gold, h.hero, c.hero)} data-block="gift-hero" style={{ scrollMarginTop: '5rem' }}>
        <div className={h.head}>
          <span className={ps.eyebrow}>
            <Icon name="party" size={16} />
            {ts('eyebrow')}
          </span>
          <h2 id="gift-hero-title" className={h.title}>
            {t('title')}
          </h2>
          <p className={h.lead}>{t('lead')}</p>
        </div>
        <div className={h.buy}>
          <p className={h.price}>
            <b>{formatUsd(price)}</b>
            <span>{t('once')}</span>
          </p>
          <button type="button" className={cn('t2f-focus', a.btn, a.coral, h.cta)} onClick={buyGift} data-action="gift-buy">
            {ts('cta')}
          </button>
        </div>
        <div className={h.gets}>
          <p className={h.getsTitle}>{t('gets')}</p>
          <ul className={h.list}>
            {PERKS.map(([k, when]) => (
              <li key={k}>
                <Icon name="check" size={20} />
                <span>
                  {t(k)}
                  <small>{t(when)}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <figure className={cn(h.cert, c.cert)}>
          {/* Справжній сертифікат генератора сайту (`lib/gift/certificate`) з іменами для прикладу. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/gift/cert-example-${locale}.webp`} alt={t('certAlt')} width={480} height={696} decoding="async" />
          <figcaption>{t('cert')}</figcaption>
        </figure>
      </section>
    </>
  );
}
