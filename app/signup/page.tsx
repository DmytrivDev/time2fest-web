import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { AuthPage } from '@/components/auth/AuthPage';
import { AuthShell } from '@/components/auth/AuthShell';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.signup');
  return fullSiteMetadata('/signup/', { title: t('title') });
}

export default function SignupPage() {
  return (
    <AuthShell>
      <AuthPage mode="signup" />
    </AuthShell>
  );
}
