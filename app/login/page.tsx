import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { AuthPage } from '@/components/auth/AuthPage';
import { AuthFrame } from '@/components/site/AuthFrame';

export const generateMetadata = (): Promise<Metadata> => siteMeta('login', { text: 'siteMeta.login' });

export default function LoginPage() {
  return (
    <AuthFrame page="login">
      <AuthPage mode="signin" />
    </AuthFrame>
  );
}
