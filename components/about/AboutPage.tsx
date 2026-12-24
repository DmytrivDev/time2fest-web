'use client';

/**
 * Сторінка «Про нас» `/about/` (рішення власника 2026-11-09): поки проста — що таке Time2Fest, примітка, що розповідь
 * про команду й історію з’явиться згодом, і посилання «Написати нам». Оболонка така сама, як у службових сторінок
 * (шапка, меню, сповіщення, футер); сайдбару документів немає. Пошта — та сама, що у футері.
 */
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { SUPPORT_EMAIL } from '@/components/shell/Footer';
import { PageFrame } from '@/components/shell/PageFrame';
import s from './about.module.css';

export function AboutPage() {
  const t = useTranslations('aboutPage');

  return (
    <PageFrame header={{ current: 'about' }}>
      <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-ABOUT">
        <h1 className={s.h1}>{t('title')}</h1>
        <p className={s.lead}>{t('lead')}</p>
        <p className={s.soon}>{t('soon')}</p>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={cn('t2f-focus', s.mail)}>
          <Icon name="mail" size={16} />
          {t('write')}
        </a>
      </main>
    </PageFrame>
  );
}
