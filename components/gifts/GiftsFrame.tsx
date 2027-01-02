/** Рамка «Моїх подарунків»: на свято `<main>` ставить макет `(live)`, до свята - сама сторінка. Розкладка - за шириною колонки: чат збоку її звужує. */
import type { ReactNode } from 'react';
import { cn } from '@/components/primitives/cn';
import { Skeleton } from '@/components/primitives/Skeleton';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import s from './gifts.module.css';
import f from './giftsFrame.module.css';

const Tag = IS_PRELAUNCH_BUILD ? 'main' : 'div';

export function GiftsFrame({ children }: { children: ReactNode }) {
  return (
    <Tag id="content" tabIndex={-1} className={cn(s.main, f.frame, !IS_PRELAUNCH_BUILD && f.live, 'focus:outline-none')} data-page="S-MY-GIFTS">
      <div className={f.body}>{children}</div>
    </Tag>
  );
}

export function GiftsWait({ title }: { title?: string }) {
  return (
    <GiftsFrame>
      {title ? <h1 className="sr-only">{title}</h1> : null}
      <div className={s.wait} aria-busy="true">
        <Skeleton variant="block" className={s.skeleton} />
      </div>
    </GiftsFrame>
  );
}
