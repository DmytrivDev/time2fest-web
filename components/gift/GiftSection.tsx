'use client';

/**
 * «Пас у подарунок» на сторінці паса (SPEC-26, правка власника 2026-12-19): секція після «Що дає пас» - заголовок,
 * «Купити в подарунок» (картка оформлення одразу в режимі подарунка) і 4 кроки з іконками. Ті самі кроки (`GiftSteps`)
 * показує вікно «Як купити пас у подарунок» - одна версія тексту, тексти `gift.steps.*`.
 */
import { PASS_AFTER, PASS_PROMOTED } from '@/lib/pass/sale';
import { useTranslations } from 'next-intl';
import { authStyles as a } from '@/components/auth/AuthParts';
import { cn } from '@/components/primitives/cn';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { usePassStore } from '@/stores/pass';
import { funnelStep } from '@/lib/analytics/funnel';
import ps from '@/components/pass/pass.module.css';
import g from './gift.module.css';

const STEPS: readonly { n: 1 | 2 | 3 | 4; icon: IconName }[] = [
  { n: 1, icon: 'pencil' },
  { n: 2, icon: 'envelope' },
  { n: 3, icon: 'send' },
  { n: 4, icon: 'globe' },
];

/** 4 кроки подарунка: у секції - плитками в ряд (телефон - стовпчиком), у вікні - стовпчиком (`compact`). */
export function GiftSteps({ compact = false, picked = false }: { compact?: boolean; picked?: boolean }) {
  const t = useTranslations('gift.steps');
  const th = useTranslations('gift.hero');
  // «У подарунок» уже вибрано (`#gift`) — перший крок одразу про імена.
  const text = (key: 's1t' | 's1' | 's2t' | 's2' | 's3t' | 's3' | 's4t' | 's4') => (picked && (key === 's1t' || key === 's1') ? th(key) : t(key));
  return (
    <ol className={cn(g.giftSteps, compact && g.giftStepsCompact)} data-row="gift-steps">
      {STEPS.map(({ n, icon }) => (
        <li key={n} className={g.giftStep}>
          <span aria-hidden="true" className={g.giftStepIcon}>
            <Icon name={icon} size={compact ? 18 : 20} />
          </span>
          <span className={g.giftStepBody}>
            <span className={g.giftStepTitle}>
              <span className={g.giftStepNum}>{n}.</span> {text(`s${n}t`)}
            </span>
            <span className={g.giftStepText}>{text(`s${n}`)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Картка оформлення - у режимі подарунка й на екрані (десктоп - праворуч угорі, телефон - над пасом). */
export function openGiftCard() {
  // Лічильник воронки: «Купити в подарунок» — теж кнопка паса.
  funnelStep('cta');
  const st = usePassStore.getState();
  // Щойно оплачений пас чи подарунок - спершу назад до форми, далі новий подарунок.
  if (st.phase === 'success' || st.phase === 'giftReady') st.reset();
  usePassStore.getState().setMode('gift');
  const card = document.querySelector<HTMLElement>('[data-block="pass-buy"]');
  card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Фокус - на перемикач «Кому пас», щоб з клавіатури продовжити з того самого місця.
  requestAnimationFrame(() =>
    card
      ?.querySelector<HTMLElement>('[data-row="gift-choice"] [aria-checked="true"]')
      ?.focus({ preventScroll: true }),
  );
}

/** `hero` — на сторінці є перший екран подарунка (`GiftHero`, `#gift` — його); `gift` — сторінку відкрито по подарунок. */
export function GiftSection({ hero = false, gift = false, className }: { hero?: boolean; gift?: boolean; className?: string | undefined }) {
  const th = useTranslations('gift.hero');
  const t = useTranslations('gift.section');
  // Після свята пас у подарунок не продаємо (власник 2027-01-01).
  if (PASS_AFTER) return null;
  return (
    <section
      id={hero ? 'gift-how' : 'gift'}
      aria-labelledby="pass-gift-title"
      className={cn(g.giftSection, className)}
      data-block="pass-gift"
      style={{ scrollMarginTop: '5rem' }}
    >
      <span className={ps.eyebrow}>
        <Icon name="party" size={16} />
        {t('eyebrow')}
      </span>
      <div className={g.giftHead}>
        <div>
          <h2 id="pass-gift-title" className={ps.perksTitle}>
            {gift ? th('howTitle') : t('title')}
          </h2>
          <p className={g.giftLead}>{t('lead')}</p>
        </div>
        {gift ? null : (
          <button
            type="button"
            className={cn('t2f-focus', a.btn, PASS_PROMOTED ? a.ghost : a.disabled, g.giftCta)}
            disabled={!PASS_PROMOTED}
            onClick={openGiftCard}
            data-action="gift-buy"
          >
            <Icon name="party" size={18} />
            {t('cta')}
          </button>
        )}
      </div>
      <GiftSteps picked={gift} />
    </section>
  );
}
