'use client';

import { useViewers } from '@/lib/api/hooks/live';

/** Тримає спільну підписку онлайну, поки відкрита сторінка; нічого не малює. */
export default function VisitCountNow() {
  useViewers();
  return null;
}
