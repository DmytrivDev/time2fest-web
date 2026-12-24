import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { AuthPage } from '@/components/auth/AuthPage';
import { AuthFrame } from '@/components/site/AuthFrame';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.signup');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('signup', fullSiteMetadata('/signup/', { title: t('title') }));
}

export default function SignupPage() {
  return (
    <AuthFrame page="signup">
      <AuthPage mode="signup" />
    </AuthFrame>
  );
}
