'use client';

/**
 * Підвал повного сайту = підвал time2fest.com (SPEC-22b, рішення власника 2026-12-22: time2fest.com — еталон вигляду й
 * текстів). Той самий компонент `SiteFooter` передстартового сайту: групи «Свято» / «Про нас» / «Документи», 4 мови,
 * «Налаштування cookies», «Автори фото й відео», справжні соцмережі з `data/prelaunch/site.json`. Різниця — лише адреси
 * збірки (без мови: `basePath` додає `next/link`), якорі головної повного сайту й живий рядок нижче.
 * Разом із підвалом — те, що на time2fest.com дає оболонка `SiteShell`: смужка переходу, підказка мови й плашка cookies
 * (сторінки поза `(live)` мають лише цей підвал, тож так плашка є на кожній сторінці).
 */
import { useTranslations } from 'next-intl';
import { CookieLayer, SITE_OPTIONAL_COOKIES } from '@/components/legal/CookieLayer';
import { LangHint } from '@/components/prelaunch/LangHint';
import { NavProgress } from '@/components/prelaunch/NavProgress';
import { SiteFooter, type FootKey } from '@/components/prelaunch/SiteFooter';
import { Icon } from '@/components/primitives/Icon';
import { Switch } from '@/components/primitives/Switch';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { useGuestStore } from '@/stores/guest';
import { PRICING_HREF } from './pricingHref';
import s from './footer.module.css';

/**
 * Цілі пунктів, яких у повному сайті інакше немає: «Розклад» і «Мапа поясів» — блоки головної (`HomeLive`: найближчі
 * північ і мапа), «Ціни» — `PRICING_HREF`.
 */
export const FULL_FOOTER_PATHS: Partial<Record<FootKey, string>> = {
  schedule: '/#now-next',
  map: '/#zone-map',
  pricing: PRICING_HREF,
};

const samePath = (path: string) => path;
const always = () => true;

export function FullSiteFooter({ cookieLayer = true }: { cookieLayer?: boolean }) {
  const t = useTranslations('footer');
  const motion = useGuestStore((g) => g.reducedMotion);
  const setMotion = useGuestStore((g) => g.setReducedMotion);
  return (
    <>
      <SiteFooter
        locale={SITE_LOCALE}
        hrefOf={samePath}
        enabled={always}
        paths={FULL_FOOTER_PATHS}
        optionalCookies={SITE_OPTIONAL_COOKIES}
        extra={
          // Лише повний сайт (живі функції): трансляції феєрверків і свято штампа мають спалахи — попередження й
          // «Зменшити рух» під рукою на кожній сторінці (ІНВ C23). На time2fest.com трансляцій немає, тож і рядка немає.
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2" data-footer-live="">
            <p className={s.flash}>
              <Icon name="zap" size={14} />
              {t('flashWarning')}
            </p>
            <Switch compact labelSide="end" label={t('reduceMotion')} checked={motion} onCheckedChange={setMotion} />
          </div>
        }
      />
      <NavProgress />
      <LangHint locale={SITE_LOCALE} />
      {cookieLayer ? <CookieLayer /> : null}
    </>
  );
}
