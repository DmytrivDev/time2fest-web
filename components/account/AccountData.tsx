'use client';

/**
 * Розділ «Дані й акаунт» кабінету: вивантаження даних і видалення акаунта з підтвердженням (винесено з SPEC-20 4.12).
 * Після видалення — коротке «Акаунт видалено», далі головна вже без входу. Помилка — текст за причиною:
 * «перевір зв’язок» лише для справжньої помилки мережі.
 */

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import type { ApiError } from '@/lib/api/result';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { profileActions, useSession } from '@/lib/api/hooks/auth';
import { sitePath } from '@/lib/auth/paths';
import { Row } from './AccountParts';
import { useSave } from './useSave';
import s from './account.module.css';
import { withBasePath } from '@/lib/i18n/basePath';

/** Скільки показуємо «Акаунт видалено» перед переходом на головну. */
export const DELETED_PAUSE_MS = 1800;

type ErrKey = 'network' | 'session' | 'rateLimited' | 'failed';

/** Причина відмови → ключ тексту (`account.data.deleteErr.*` / `downloadErr.*`). */
export function errKeyOf(error: ApiError): ErrKey {
  if (error.code === 'network') return 'network';
  if (error.code === 'unauthorized') return 'session';
  if (error.code === 'rate_limited') return 'rateLimited';
  return 'failed';
}

export function AccountData() {
  const t = useTranslations('account.data');
  const email = useSession().session?.user?.email ?? '';
  const sv = useTranslations('account.save');
  const [confirm, setConfirm] = useState(false);
  const del = useSave();
  const [downloadErr, setDownloadErr] = useState<ErrKey | null>(null);
  const [deleteErr, setDeleteErr] = useState<ErrKey | null>(null);
  const [deleted, setDeleted] = useState(false);
  useEffect(() => {
    if (!deleted) return;
    // Повне завантаження головної: сесію й кеші читаємо заново, уже без входу. Перечитати сесію тут не можна —
    // кабінет без входу сам перейде на `/login/` раніше, ніж головна.
    const id = setTimeout(() => window.location.replace(withBasePath(sitePath('home'))), DELETED_PAUSE_MS);
    return () => clearTimeout(id);
  }, [deleted]);
  const download = async () => {
    const res = await profileActions.exportData();
    setDownloadErr(res.ok ? null : errKeyOf(res.error));
    if (!res.ok) return;
    const payload = res.value;
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'time2fest-dani.json';
    a.click();
    URL.revokeObjectURL(url);
  };
  const remove = async () => {
    if (del.state === 'saving' || deleted) return;
    setDeleteErr(null);
    const res = await del.run(profileActions.deleteAccount());
    if (res.ok) setDeleted(true);
    else setDeleteErr(errKeyOf(res.error));
  };
  return (
    <section id="data" aria-labelledby="data-h" className={s.card}>
      <h2 id="data-h" className={s.h2}>
        {t('title')}
      </h2>
      <div className={s.rows}>
        <Row title={t('download')} hint={t('downloadHint')}>
          <button type="button" onClick={download} className={cn('t2f-focus', s.link)}>
            <Icon name="arrow-down" size={16} />
            {t('downloadBtn')}
          </button>
        </Row>
        {downloadErr ? (
          <p className={cn(s.err, s.saveLine)} role="alert" data-testid="download-error">
            <Icon name="alert" size={16} />
            {t(`downloadErr.${downloadErr}`)}
          </p>
        ) : null}
        <Row title={t('delete')} hint={t('deleteHint')}>
          {confirm ? null : (
            <button type="button" onClick={() => setConfirm(true)} className={cn('t2f-focus', s.link, s.danger)}>
              {t('deleteBtn')}
            </button>
          )}
        </Row>
        <div className="t2f-reveal" data-open={confirm}>
          <div className="t2f-reveal-inner">
            {deleted ? (
              <div className={cn(s.confirm, s.confirmDone)} role="status" data-testid="account-deleted">
                <p className={cn(s.ok, s.saveLine, s.doneLine)}>
                  <Icon name="check" size={16} />
                  {t('deleteDone')}
                </p>
                <p className={s.doneHint}>{t('deleteDoneHint')}</p>
              </div>
            ) : (
              <div className={s.confirm} role="alert">
                <p>{t('deleteConfirm', { email })}</p>
                <div className={s.inlineActs}>
                  <button
                    type="button"
                    onClick={remove}
                    aria-busy={del.state === 'saving' || undefined}
                    className={cn('t2f-focus t2f-transition', s.btn, s.dangerBtn)}
                  >
                    {del.state === 'saving' ? <span className={s.spin} aria-hidden="true" /> : null}
                    {del.state === 'saving' ? sv('deleting') : t('deleteYes')}
                  </button>
                  <button type="button" onClick={() => setConfirm(false)} className={cn('t2f-focus', s.link)}>
                    {t('deleteNo')}
                  </button>
                </div>
                {deleteErr && del.state === 'failed' ? (
                  <p className={cn(s.err, s.saveLine, s.confirmErr)} data-testid="delete-error">
                    <Icon name="alert" size={16} />
                    {t(`deleteErr.${deleteErr}`)}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
