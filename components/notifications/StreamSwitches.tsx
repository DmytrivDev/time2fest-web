'use client';

/**
 * Які трансляції з графіка сповіщати (рішення власника 2026-12-25): головні, місцеві телеканали, вебкамери. Рядки стоять під
 * «Трансляція з мого графіка» і плавно згортаються, коли її (чи всі сповіщення) вимкнено; вибір людини при цьому лишається.
 */
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Switch } from '@/components/primitives/Switch';
import { NOTIF_STREAM_CLASSES, NOTIF_STREAM_SWITCH } from '@/lib/api/contracts/notifications';
import { notifActions, useNotifSettings } from '@/lib/api/hooks/notifications';
import s from './notifications.module.css';
import n from './streamSwitches.module.css';

export function StreamSwitches() {
  const t = useTranslations('notif.settings');
  const {
    settings: { enabled, kinds },
  } = useNotifSettings();
  const open = enabled && kinds.live;
  return (
    <div className={cn(n.fold, open && n.open)} inert={!open} data-block="notif-streams">
      <ul aria-label={t('live.title')} className={n.list}>
        {NOTIF_STREAM_CLASSES.map((c) => {
          const kind = NOTIF_STREAM_SWITCH[c];
          return (
            <li key={c} className={n.row}>
              <Switch
                label={<span className={s.setTitle}>{t(`streams.${c}.title`)}</span>}
                checked={open && kinds[kind]}
                disabled={!open}
                onCheckedChange={(v) => void notifActions.setKind(kind, v)}
                className={s.switch}
              />
              <span className={s.setHint}>{t(`streams.${c}.hint`)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
