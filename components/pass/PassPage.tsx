'use client';

/**
 * S-PASS — сторінка Новорічного пасу `/pass/` за дошками `S-PASS · …` (розділ «Купівля Новорічного пасу», v100):
 * Герой з квитком і ціною — першим, на рівні з карткою оформлення («На головну» прибрано, власник 2026-11-07), картка оформлення
 * (усі стани — `PassBuy`), «Що вмикається одразу після оплати» (плитки), «Питання й відповіді».
 * Телефон — одна колонка; десктоп (≥ 1024, дошки v102) — ліва колонка (герой, плитки, питання) і оформлення
 * в закріпленому сайдбарі праворуч, як чат на головній.
 */
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
import { IconButton } from '@/components/primitives/IconButton';
import { MenuBody } from '@/components/shell/Menu';
import { PassSideContext } from './PassShell';
import { useTranslations } from 'next-intl';
import { useContext } from 'react';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { useHasPass, useSession } from '@/lib/api/hooks/auth';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { PassBuy, usePassView } from './PassBuy';
import { GiftNotices } from '@/components/gift/GiftNotice';
import { GiftHero, useGiftEntry } from '@/components/gift/GiftHero';
import { GiftSection } from '@/components/gift/GiftSection';
import { Faq, Hero } from './PassPageParts';
import { PassPerksShowcase } from './PassPerks';
import s from './pass.module.css';

/** Меню або сповіщення на місці картки оформлення (десктоп). */
function SidePanel() {
  const tm = useTranslations('menu');
  const tn = useTranslations('notif');
  const { panel, setPanel } = useContext(PassSideContext);
  const close = () => setPanel(null);
  const title = panel === 'menu' ? tm('title') : panel === 'notif-settings' ? tn('settingsTitle') : tn('title');
  return (
    <div className={s.side} data-block="pass-side" data-panel={panel ?? ''}>
      <div className={s.sideHead}>
        {panel === 'notif-settings' ? (
          <button type="button" onClick={() => setPanel('notif')} className={cn('t2f-focus', s.sideBack)}>
            <Icon name="chevron-left" size={18} />
            {tm('back')}
          </button>
        ) : null}
        <h2 className={s.sideTitle}>{title}</h2>
        <IconButton icon="close" iconSize={20} aria-label={tm('closeWindow')} onClick={close} />
      </div>
      <div className={s.sideBody}>
        {panel === 'menu' ? <MenuBody onClose={close} /> : null}
        {panel === 'notif' ? <NotificationsBody onSettings={() => setPanel('notif-settings')} onGo={close} /> : null}
        {panel === 'notif-settings' ? <NotifSettings /> : null}
      </div>
    </div>
  );
}

export function PassPage() {
  // Підписка на сесію (і синхронізація вкладок у `sim`) — поки сторінка відкрита.
  useSession();
  const t = useTranslations('pass.page');
  const view = usePassView();
  const gift = useGiftEntry();
  const { panel } = useContext(PassSideContext);
  // Після оплати змінюється лише картка оформлення (v102): герой — «✓ Активний», плитки й питання лишаються.
  const hasPass = useHasPass();
  const done = view === 'success' || view === 'active' || hasPass;
  return (
    <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-PASS" data-view={view}>
      <GiftNotices />
      {/* `/pass/#gift` (реклама, власник 22.12): перший екран подарунка замість героя — як до свята. */}
      <GiftHero />
      <Hero active={done} />
      {/* `#buy` — як на time2fest.com: «Отримати пас» з головної, реклами й посилань гортає до оформлення (повний сайт). */}
      <section
        id={FULL_SITE_BUILD ? 'buy' : undefined}
        aria-label={t('buyTitle')}
        className={cn('t2f-chat-log t2f-slot-body', s.card)}
        data-block="pass-buy"
        style={FULL_SITE_BUILD ? { scrollMarginTop: '5rem' } : undefined}
      >
        {/* Десктоп: меню й сповіщення — на місці оформлення, як вікна на місці чату (власник 2026-11-09); закрити —
            оформлення повертається з усім уже введеним (воно лише сховане). */}
        {panel ? <SidePanel /> : null}
        <div hidden={!!panel}>
          <PassBuy variant="page" />
        </div>
      </section>
      <PassPerksShowcase />
      {/* «Пас у подарунок» (SPEC-26, власник 2026-12-19): кроки й «Купити в подарунок». */}
      <GiftSection hero gift={gift} />
      <Faq />
    </main>
  );
}
