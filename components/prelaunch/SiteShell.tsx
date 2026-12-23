'use client';

/** Оболонка сторінки мовного дерева: дані мовою сторінки, шапка, вміст, підвал, підказка мови. */
import { useRef, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import p from '@/components/prefest/prefest.module.css';
import { useNotifMigration } from '@/lib/prelaunch/notifMigration';
import type { PageKey } from '@/lib/prelaunch/href';
import type { SiteData } from '@/lib/prelaunch/site';
import { LangHint } from './LangHint';
import { NavProgress } from './NavProgress';
import { GoogleConsentSync } from './GoogleConsentSync';
import { GaClickEvents } from './GaClickEvents';
import { FunnelCounter } from './FunnelCounter';
import { StreamerBeat } from '@/components/streamers/StreamerBeat';
import { PlerdyLoader } from './PlerdyLoader';
import { MetaPixelLoader } from './MetaPixelLoader';
import { LangPathContext } from './LangSwitch';
import { SiteCookieLayer } from './SiteCookies';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { SiteProvider } from './SiteProvider';
import { OverlayManager } from '@/components/shell/OverlayManager';
import shell from '@/app/(live)/live-shell.module.css';
import s from './site.module.css';
import { usePinnedGridCols } from './usePinnedGridCols';

/** «Перейти до вмісту» мовою сторінки: перше в порядку Tab, видно лише у фокусі (як `SkipLinks` сайту). */
function SkipLink({ to }: { to: string }) {
  const t = useTranslations('a11y');
  return (
    <a
      href={`#${to}`}
      className="t2f-focus fixed left-2 top-2 z-50 -translate-y-24 rounded-md bg-surface-raised px-4 py-3 text-label-button text-text focus:translate-y-0"
    >
      {t('skipToContent')}
    </a>
  );
}

export function SiteShell({
  site,
  current,
  page,
  overlay = false,
  langPath,
  mainId = 'content',
  ownMain = false,
  skipTo = 'content',
  solo = false,
  pinned = false,
  sideInPage = false,
  children,
}: {
  site: SiteData;
  current?: PageKey;
  /** Позначка сторінки для перевірок і знімків (`data-page`). */
  page: string;
  /** Шапка поверх першого екрана (головна). */
  overlay?: boolean;
  children: ReactNode;
  langPath?: string;
  /** `id` обгортки `<main>`; `null` — без нього (сторінка сама ставить `id="content"`, як кабінет). */
  mainId?: string | null;
  /** Сторінка має власний `<main>` (вхід, `AuthPage`) — без обгортки. */
  ownMain?: boolean;
  /** Куди веде «Перейти до вмісту». */
  skipTo?: string;
  /** Вміст у контейнері сторінок сайту свята без колонки чату (як «Країни»): ширина й бокові поля як у шапки. */
  solo?: boolean;
  /**
   * Бічна панель прикріплена: відкрите вікно стоїть праворуч, а вміст сторінки звужується (як сторінки сайту свята з
   * колонкою чату: «Країни», сторінка країни, «Мій графік», паспорт, рейтинг, «Про режим», кімната). Без нього — та сама
   * панель поверх сторінки, вміст не звужується (головна, документи, «Допомога», ціни, кабінет, вхід — як на Vercel, сторінка
   * за сторінкою; головна — рішення власника 2026-12-03). Пас має власну праву колонку (картка оформлення), вікно стає на її місце.
   */
  pinned?: boolean;
  /**
   * Місце бічної панелі (`#chat` / `#chat-slot`) ставить сама сторінка (пас, пакет 4.8: вікна — на місці картки
   * оформлення, як на Vercel); оболонка своєї колонки не малює.
   */
  sideInPage?: boolean;
}) {
  useNotifMigration();
  const tA = useTranslations('a11y');
  const pageRef = useRef<HTMLDivElement>(null);
  usePinnedGridCols(pageRef, pinned);
  return (
    <SiteProvider site={site}>
      {/* Вікна сайту (меню, сповіщення, вибір країни графіка, пас…) — через менеджер вікон сайту свята: десктоп і
          планшет-альбом — бічна панель праворуч (`#chat`; на сторінках з `pinned` вміст звужується, як на Vercel з колонкою
          чату, на решті панель поверх сторінки); телефон і планшет-портрет — шторка `Sheet`. Чату на передстарті немає — колонка видна лише з вікном. */}
      <OverlayManager columnHidden>
        <LangPathContext.Provider value={langPath ?? null}>
          <div ref={pageRef} className={cn(p.page, s.page)} data-page={page} data-locale={site.locale} data-side-pin={pinned ? '' : undefined}>
            <SkipLink to={skipTo} />
            <NavProgress />
            <SiteHeader locale={site.locale} current={current} overlay={overlay} />
            {/* Прикріплена бічна панель (пакет 3.1): місце колонки чату сайту свята, id — як у `(live)` (`#chat`,
                `CHAT_SLOT_ID`); відкрита, поки відкрите вікно (`data-chat-forced` ставить менеджер вікон). */}
            {sideInPage ? null : (
              <aside id="chat" aria-label={tA('sidePanel')} className={s.side} data-chat-hidden="true">
                <div id="chat-slot" className={s.sideSlot} />
              </aside>
            )}
            {ownMain ? (
              children
            ) : (
              <main
                id={mainId ?? undefined}
                tabIndex={mainId ? -1 : undefined}
                className={cn('focus:outline-none', !overlay && s.main)}
              >
                {solo ? (
                  <div className={cn(shell.shell, s.solo, s.soloPad)}>
                    <div className={shell.top}>
                      <div className={shell.main}>{children}</div>
                    </div>
                  </div>
                ) : (
                  children
                )}
              </main>
            )}
            <SiteFooter locale={site.locale} />
            <LangHint locale={site.locale} />
            {/* Згода на cookies: необхідні завжди, «Аналітика» (Plerdy) — лише з дозволу (2026-12-09). */}
            <SiteCookieLayer />
            <PlerdyLoader />
            {/* Meta Pixel: only with "Marketing" consent (2026-12-21). */}
            <MetaPixelLoader />
            <GoogleConsentSync />
            <GaClickEvents />
            {/* Знеособлений лічильник воронки реклами без cookies і сховища (2026-12-22). */}
            <FunnelCounter />
            {/* SPEC-27: стрімер «на сайті», поки відкрита будь-яка сторінка; решті людей - нічого. */}
            <StreamerBeat />
          </div>
        </LangPathContext.Provider>
      </OverlayManager>
    </SiteProvider>
  );
}
