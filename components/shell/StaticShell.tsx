'use client';

import type { ReactNode } from 'react';
import { PageFrame } from './PageFrame';

/** 404 і помилка: вміст посередині. Без плеєра, чату й менеджера вікон; працює і без провайдерів (global-error). */
export function StaticShell({ children }: { children: ReactNode }) {
  return (
    <PageFrame>
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center focus:outline-none">
        {children}
      </main>
    </PageFrame>
  );
}
