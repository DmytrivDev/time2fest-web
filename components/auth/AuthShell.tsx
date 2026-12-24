'use client';

import type { ReactNode } from 'react';
import { TimeMachineMount } from '@/components/dev/TimeMachineMount';
import { PageFrame } from '@/components/shell/PageFrame';
import { TimeProvider } from '@/lib/time/TimeProvider';

/** `/login/` і `/signup/`: поза `(live)`, без плеєра й чату, але з машиною часу тестової збірки (перемикачі входу). */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <TimeProvider>
      <TimeMachineMount />
      <PageFrame header={{ signInCurrent: true }}>{children}</PageFrame>
    </TimeProvider>
  );
}
