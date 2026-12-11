'use client';

/**
 * Розділ «Сповіщення» кабінету: налаштування сповіщень (спільний блок із вікном сповіщень). Передстартова збірка
 * додає перемикач «Листи-нагадування» (`settings.reminderEmails` профілю на сервері, типово вимкнено; Умови 6.3) —
 * тим самим рядком-перемикачем, що й у `NotifSettings`. На повному сайті рядок живе в самому `NotifSettings` (П-ДЗ 2).
 */

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { NotifSettings } from '@/components/notifications/NotificationsBody';
import n from '@/components/notifications/notifications.module.css';
import { Switch } from '@/components/primitives/Switch';
import { profileActions, useProfile } from '@/lib/api/hooks/auth';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { SaveLine } from './AccountParts';
import { useSave } from './useSave';
import s from './account.module.css';

function ReminderEmails() {
  const t = useTranslations('account.notifications');
  const sv = useTranslations('account.save');
  const saved = useProfile()?.settings.reminderEmails ?? false;
  // Оптимістично, як решта перемикачів: положення змінюється одразу, сервер підтверджує (відмова — назад).
  const [pending, setPending] = useState<boolean | null>(null);
  const save = useSave();
  const change = async (v: boolean) => {
    setPending(v);
    await save.run(profileActions.update({ settings: { reminderEmails: v } }));
    setPending(null);
  };
  return (
    <>
      <div className={n.setRow} data-block="reminder-emails">
        <span className={n.setText}>
          <Switch
            label={<span className={n.setTitle}>{t('emails')}</span>}
            checked={pending ?? saved}
            onCheckedChange={(v) => void change(v)}
            className={n.switch}
          />
          <span className={n.setHint}>{t('emailsHint')}</span>
        </span>
      </div>
      <SaveLine state={save.state} failed={sv('settingFailed')} />
    </>
  );
}

export function AccountNotifications({ reminderEmails = IS_PRELAUNCH_BUILD }: { reminderEmails?: boolean } = {}) {
  const t = useTranslations('account.notifications');
  return (
    <section id="notifications" aria-labelledby="notifications-h" className={s.card}>
      <h2 id="notifications-h" className={s.h2}>
        {t('title')}
      </h2>
      <p className={s.lead}>{t('lead')}</p>
      <div className={s.rows}>
        <NotifSettings compact />
        {reminderEmails ? <ReminderEmails /> : null}
      </div>
    </section>
  );
}
