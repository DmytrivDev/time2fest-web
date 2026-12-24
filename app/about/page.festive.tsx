import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AboutPage } from '@/components/about/AboutPage';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.about');
  return { title: t('title'), description: t('description') };
}

/** Сторінка «Про нас» (2026-11-09): проста заглушка в оболонці службових сторінок. */
export default function Page() {
  return <AboutPage />;
}
