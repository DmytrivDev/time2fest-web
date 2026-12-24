import type { ReactNode } from 'react';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Festive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/shell/LiveShell') as typeof import('@/components/shell/LiveShell')).LiveShell;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Сторінки зі сталим плеєром і чатом: на свято - `LiveShell`; до свята плеєра ще немає, каркас ставить сама сторінка. */
export default function LiveLayout({ children }: { children: ReactNode }) {
  return Festive ? <Festive>{children}</Festive> : children;
}
