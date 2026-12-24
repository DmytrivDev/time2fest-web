'use client';

/** На свято: меню або сповіщення на місці картки оформлення (десктоп, власник 2026-11-09). До свята це місце займає менеджер вікон (`PassSide.prefest`). */
import { useTranslations } from 'next-intl';
import { useContext, type ReactNode } from 'react';
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { MenuBody } from '@/components/shell/Menu';
import { PassSideContext } from './PassShell';
import s from './pass.module.css';

function SidePanel() {
  const tm = useTranslations('menu');
  const tn = useTranslations('notif');
  const { panel, setPanel } = useContext(PassSideContext);
  const close = () => setPanel(null);
  const title = panel === 'menu' ? tm('title') : panel === 'notif-settings' ? tn('settingsTitle') : tn('title');
  return (
    <div className={s.side} data-block="pass-side" data-panel={panel ?? ''}>
      <div className={s.sideHead}>
        {panel === 'notif-settings' ? (
          <button type="button" onClick={() => setPanel('notif')} className={cn('t2f-focus', s.sideBack)}>
            <Icon name="chevron-left" size={18} />
            {tm('back')}
          </button>
        ) : null}
        <h2 className={s.sideTitle}>{title}</h2>
        <IconButton icon="close" iconSize={20} aria-label={tm('closeWindow')} onClick={close} />
      </div>
      <div className={s.sideBody}>
        {panel === 'menu' ? <MenuBody onClose={close} /> : null}
        {panel === 'notif' ? <NotificationsBody onSettings={() => setPanel('notif-settings')} onGo={close} /> : null}
        {panel === 'notif-settings' ? <NotifSettings /> : null}
      </div>
    </div>
  );
}

/** Картка оформлення: поки відкрите вікно, вона сховане під ним з усім уже введеним. */
export function PassSide({ children }: { children: ReactNode }) {
  const { panel } = useContext(PassSideContext);
  return (
    <>
      {panel ? <SidePanel /> : null}
      <div hidden={!!panel}>{children}</div>
    </>
  );
}
