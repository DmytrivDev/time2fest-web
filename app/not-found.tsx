import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotFoundContent } from '@/components/shell/NotFoundContent';
import { StaticShell } from '@/components/shell/StaticShell';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';

/** Заголовок 404 мовою збірки (SPEC-25 AC-16); демо — як було (заголовок з кореневого макета). */
export async function generateMetadata(): Promise<Metadata> {
  if (!FULL_SITE_BUILD) return {};
  const t = await getTranslations('states');
  return { title: `${t('notFound')} — Time2Fest` };
}

export default function NotFound() {
  return (
    <StaticShell>
      <NotFoundContent />
    </StaticShell>
  );
}
