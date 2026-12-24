import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { AuthPage } from '@/components/auth/AuthPage';
import { AuthFrame } from '@/components/site/AuthFrame';

export const generateMetadata = (): Promise<Metadata> => siteMeta('signup', { text: 'siteMeta.signup' });

export default function SignupPage() {
  return (
    <AuthFrame page="signup">
      <AuthPage mode="signup" />
    </AuthFrame>
  );
}
