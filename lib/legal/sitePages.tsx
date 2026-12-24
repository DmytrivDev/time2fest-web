/**
 * Серверна частина службових сторінок сайту свята (демо): тексти — ті самі файли, що й на time2fest.com
 * (`content/prelaunch/legal/<документ>.<мова>.md`), читаються під час збирання. Мови, крім української, отримують свій
 * набір текстів інтерфейсу (шапка, меню, підвал) — `clientMessages` мовного дерева.
 */
import { LegalPage } from '@/components/legal/LegalPage';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { legalCrumb, SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { clientMessages } from '@/lib/prelaunch/messages';
import { legalNavDocs, loadLegal } from '@/lib/prelaunch/legal';
import { siteData } from '@/lib/prelaunch/siteData';
import { withoutToastTexts } from '@/lib/toast/messages';
import { SITE_LEGAL_IDS, type LegalLocale, type SiteLegalId } from './siteLinks';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PrefestShell = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/SiteShell') as typeof import('@/components/prelaunch/SiteShell')).SiteShell : null;
const FestiveFrame = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/shell/PageFrame') as typeof import('@/components/shell/PageFrame')).PageFrame;
/* eslint-enable @typescript-eslint/no-require-imports */

export function siteLegalDoc(id: SiteLegalId, locale: LegalLocale) {
  return loadLegal(id, locale);
}

export function legalMetadata(id: SiteLegalId, locale: LegalLocale): Metadata {
  const doc = loadLegal(id, locale);
  const meta: Metadata = { title: `${doc.title} — Time2Fest`, description: doc.short.replace(/\*\*|\[([^\]]+)\]\([^)]*\)/g, '$1').slice(0, 160) };
  // Сторінка мовою збірки — з canonical і hreflang (SPEC-25 AC-13); `/en|es|fr/<док>/` живуть лише в демо — як були.
  return locale === SITE_LOCALE ? fullSiteMetadata(`/${id}/`, meta) : meta;
}

/**
 * Метадані документа мовою збірки (SPEC-22b M2): повний сайт — ті самі, що на передстарті (`pageMetadata`: title, опис,
 * canonical, hreflang, robots, OG); демо — як було (`legalMetadata`).
 */
export function siteLegalMetadata(id: SiteLegalId): Promise<Metadata> {
  return sitePageMetadata(id, legalMetadata(id, SITE_LOCALE));
}

export function SiteLegalPage({ id, locale = SITE_LOCALE }: { id: SiteLegalId; locale?: LegalLocale }) {
  const doc = loadLegal(id, locale);
  const docs = PrefestShell ? legalNavDocs(locale) : SITE_LEGAL_IDS.map((d) => loadLegal(d, locale));
  const body = <LegalPage doc={doc} docs={docs} locale={locale} />;
  const page = PrefestShell ? (
    <PrefestShell site={siteData(SITE_LOCALE)} current={id} page={`S-PL-LEGAL-${id}`}>
      {body}
    </PrefestShell>
  ) : FestiveFrame ? (
    <FestiveFrame attrs={{ lang: locale }} footer={false}>
      {body}
    </FestiveFrame>
  ) : null;
  return locale === SITE_LOCALE ? (
    <>
      {/* Хлібні крихти JSON-LD — як на передстарті; лише повний сайт (демо — без них). */}
      <SiteJsonLd page={id} crumb={legalCrumb(id, locale)} />
      {page}
    </>
  ) : (
    <NextIntlClientProvider locale={locale} messages={withoutToastTexts(clientMessages(locale))}>
      {page}
    </NextIntlClientProvider>
  );
}

export function isSiteLegalId(v: string): v is SiteLegalId {
  return (SITE_LEGAL_IDS as readonly string[]).includes(v);
}

export const siteLegalParams = () => SITE_LEGAL_IDS.map((doc) => ({ doc }));
