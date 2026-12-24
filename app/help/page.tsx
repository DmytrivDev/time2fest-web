import { SiteFrame } from '@/components/site/SiteFrame';
import { legalCrumb, SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { siteLegalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const HelpBody = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1' ? null : (require('@/components/prelaunch/HelpPage') as typeof import('@/components/prelaunch/HelpPage')).HelpBody;
/* eslint-enable @typescript-eslint/no-require-imports */

/** «Допомога»: форма звернення й часті питання; демо - текстовий документ. */
export function generateMetadata() {
  return siteLegalMetadata('help');
}

export default function Page() {
  if (!HelpBody) return <SiteLegalPage id="help" />;
  return (
    <>
      <SiteJsonLd page="help" crumb={legalCrumb('help')} />
      <SiteFrame page="help">
        <HelpBody />
      </SiteFrame>
    </>
  );
}
