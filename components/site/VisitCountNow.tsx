'use client';

import { useViewers } from '@/lib/api/hooks/live';
import { useSiteState } from '@/lib/api/hooks/site';

/**
 * Тримає спільну підписку онлайну, поки відкрита сторінка; нічого не малює. Назву каналу дає знімок `site`, а «Про нас»,
 * «Заявка» чи «Допомога» його самі не читають - без нього підписка чекала б вічно, і людину не рахували б.
 */
export default function VisitCountNow() {
  useSiteState();
  useViewers();
  return null;
}
