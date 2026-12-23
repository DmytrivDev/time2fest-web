import { siteLegalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службова сторінка (S-LEGAL): текст — той самий, що на time2fest.com (`content/prelaunch/legal/cookies.uk.md`). */
export function generateMetadata() {
  return siteLegalMetadata('cookies');
}

export default function Page() {
  return <SiteLegalPage id="cookies" />;
}
