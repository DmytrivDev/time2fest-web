import { legalMetadata, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службова сторінка (S-LEGAL): текст — той самий, що на time2fest.com (`content/prelaunch/legal/rules.uk.md`). */
export const metadata = legalMetadata('rules', 'uk');

export default function Page() {
  return <SiteLegalPage id="rules" />;
}
