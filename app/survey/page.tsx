import type { Metadata } from 'next';
import { PassFrame } from '@/components/site/PassFrame';
import { SurveyPage } from '@/components/survey/SurveyPage';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';

/** Опитування після свята за особистим посиланням з листа (рішення власника 2027-01-01); закрита (`PRIVATE_ROUTES`). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('survey', { text: 'survey', title: 'metaTitle', closed: true });

export default function Survey() {
  return (
    <PassFrame page="survey">
      <SurveyPage />
    </PassFrame>
  );
}
