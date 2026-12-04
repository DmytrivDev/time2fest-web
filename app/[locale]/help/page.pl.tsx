import type { Metadata } from 'next';
import { JsonLd } from '@/components/prelaunch/JsonLd';
import { HelpPage } from '@/components/prelaunch/HelpPage';
import { loadLegal } from '@/lib/prelaunch/legal';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'help');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <>
      <JsonLd locale={locale} page="help" crumb={{ name: loadLegal('help', locale).title, path: '/help/' }} />
      {/* Пакет 5.21: сторінка — форма з частими питаннями, а не текстовий документ. */}
      <HelpPage site={siteData(locale)} />
    </>
  );
}
