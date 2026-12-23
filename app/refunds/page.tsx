import { siteLegalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службова сторінка (S-LEGAL): текст — той самий, що на time2fest.com (`content/prelaunch/legal/refunds.uk.md`). */
export function generateMetadata() {
  return siteLegalMetadata('refunds');
}

export default function Page() {
  return <SiteLegalPage id="refunds" />;
}
