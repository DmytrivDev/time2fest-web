import { notFound } from 'next/navigation';
import { isSiteLegalId, legalMetadata, siteLegalParams, SiteLegalPage } from '@/lib/legal/sitePages';

/** Службові сторінки мовою en (`/en/privacy/` тощо): ті самі тексти, що на time2fest.com/en/. */
type Params = Promise<{ doc: string }>;

export const dynamicParams = false;
export const generateStaticParams = siteLegalParams;

export async function generateMetadata({ params }: { params: Params }) {
  const { doc } = await params;
  return isSiteLegalId(doc) ? legalMetadata(doc, 'en') : {};
}

export default async function Page({ params }: { params: Params }) {
  const { doc } = await params;
  if (!isSiteLegalId(doc)) notFound();
  return <SiteLegalPage id={doc} locale="en" />;
}
