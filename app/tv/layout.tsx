import type { ReactNode } from 'react';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Festive = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/tv/TvShell') as typeof import('@/components/tv/TvShell')).TvShell;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Режим вечірки: на свято навколо екрана плеєр і ефір (`TvShell`), до свята - нічого. */
export default function TvLayout({ children }: { children: ReactNode }) {
  return Festive ? <Festive>{children}</Festive> : children;
}
