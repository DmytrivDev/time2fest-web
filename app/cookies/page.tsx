import { legalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службова сторінка (S-LEGAL): текст — той самий, що на time2fest.com (`content/prelaunch/legal/cookies.uk.md`). */
export const metadata = legalMetadata('cookies', 'uk');

export default function Page() {
  return <SiteLegalPage id="cookies" />;
}
