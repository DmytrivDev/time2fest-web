'use client';

import { useStreamerBeat } from '@/lib/api/hooks/streamers';

/** «Я на сайті» стрімера (SPEC-27) - раз на макет сайту; звичайним людям нічого не робить. */
export function StreamerBeat() {
  useStreamerBeat();
  return null;
}
