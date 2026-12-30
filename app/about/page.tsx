import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SiteFrame } from '@/components/site/SiteFrame';
import { SiteJsonLd, siteMeta } from '@/lib/i18n/fullSiteSeo';
import { aboutMedia } from '@/lib/scene/aboutMedia';

/* eslint-disable @typescript-eslint/no-require-imports -- демо має стару коротку сторінку, сайт - нову; зайве не йде в пакет */
const Demo = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1' ? (require('@/components/about/AboutDemo') as typeof import('@/components/about/AboutDemo')).AboutDemo : null;
const Site = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1' ? null : (require('@/components/about/AboutPage') as typeof import('@/components/about/AboutPage')).AboutPage;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('about', { text: 'siteMeta.about', description: true });

const crumb = async () => ({ name: (await getTranslations('prelaunch.footer'))('about'), path: '/about/' });

/** «Про нас»: одна сторінка на обидва статуси (макет B, вибір власника 2026-12-30); демо - коротка сторінка, як була. */
export default function Page() {
  if (Demo) return <Demo />;
  return Site ? (
    <>
      <SiteJsonLd page="about" crumb={crumb()} />
      <SiteFrame page="about">
        <Site media={aboutMedia()} />
      </SiteFrame>
    </>
  ) : null;
}
