'use client';

/**
 * «Новорічний пас»: перелік переваг і ціна. Мовне дерево (передстартовий сайт, продаж відкрито — рішення власника 2026-12-02,
 * варіант А): «Оформити пас» відкриває прямо в блоці ту саму картку оформлення, що на `/pass/` (`PassBuy`: вхід у картці,
 * далі згоди й оплата на сторінці Creem), і друга кнопка — «Докладніше про пас». Сайт свята (`/before`) — як був: «продаж згодом».
 * У кого пас уже є, той блока не бачить (рішення власника 2026-12-31).
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useHasPass } from '@/lib/api/hooks/auth';
import { PassBuy } from '@/components/pass/PassBuy';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import { usePrefest, type PrefestSite } from './PrefestContext';
// Порядок важливий для перевірки demo-unchanged: спільний prefest.module.css — перед модулем блока, як на master.
import s from './prefest.module.css';
import p from './PassBlock.module.css';

const ITEMS = ['i1', 'i2', 'i3', 'i4', 'i5'] as const;

/** Права колонка мовного дерева: ціна й дві кнопки; після «Оформити пас» — картка оформлення на її місці. */
function SiteBuy({ site }: { site: PrefestSite }) {
  const t = useTranslations('prefest.pass');
  const tSite = useTranslations('prelaunch.home');
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // Картка з'явилась — фокус на неї (клавіатура й екранний читач продовжують з першого кроку оформлення).
  useEffect(() => {
    if (open) card.current?.focus();
  }, [open]);
  const more = (
    <NextLink className={cn(s.btn, s.btnGhost, p.moreBtn)} href={site.href('/pass/')}>
      {tSite('passMore')}
    </NextLink>
  );
  if (open) {
    return (
      <div className={p.buy}>
        <div ref={card} tabIndex={-1} className={p.checkout} data-block="pass-buy" aria-label={tSite('passBuy')} role="region">
          <PassBuy variant="page" />
        </div>
        {more}
      </div>
    );
  }
  return (
    <div className={p.buy}>
      <div className={p.price}>
        <b>{t('price')}</b>
        <span>{t('priceNote', SEASON_VALUES)}</span>
      </div>
      <button type="button" className={cn(s.btn, s.btnCoral, p.moreBtn)} onClick={() => setOpen(true)}>
        {tSite('passBuy')}
      </button>
      {more}
      <span className={p.fine}>{t('fine')}</span>
    </div>
  );
}

export function PassBlock() {
  const t = useTranslations('prefest.pass');
  const { site } = usePrefest();
  const hasPass = useHasPass();
  if (hasPass) return null;
  return (
    <section className={cn(s.sec, s.wrap)} id="pass" aria-labelledby="pass-h">
      <div className={p.pass}>
        <div>
          <span className={p.badge}>
            <Icon name="ticket" size={16} />
            {t('badge')}
          </span>
          <h2 className={s.h2} id="pass-h">
            {t('title')}
          </h2>
          <p className={cn(s.intro, p.introTop)}>{t('intro')}</p>
          <ul className={p.list}>
            {ITEMS.map((k) => (
              <li key={k}>
                <Icon name="check" size={20} />
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
        {site ? (
          <SiteBuy site={site} />
        ) : (
          <div className={p.buy}>
            <div className={p.price}>
              <b>{t('price')}</b>
              <span>{t('priceNote', SEASON_VALUES)}</span>
            </div>
            <div className={p.soonbox}>
              <Icon name="clock" size={20} />
              {t('soon')}
            </div>
            <span className={p.fine}>{t('fine')}</span>
          </div>
        )}
      </div>
    </section>
  );
}
