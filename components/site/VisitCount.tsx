'use client';

/**
 * Людина рахується в онлайні на будь-якій сторінці (власник 2027-01-02), не лише там, де число показують. Тримає ту саму
 * спільну підписку, що й головна. Починає за 4 с, щоб не заважати завантаженню сторінки. Нічого не малює й не зберігає.
 */
import { useEffect, useState } from 'react';
import { useViewers } from '@/lib/api/hooks/live';

const START_AFTER_MS = 4_000;

function Counted() {
  useViewers();
  return null;
}

export function VisitCount() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setOn(true), START_AFTER_MS);
    return () => window.clearTimeout(id);
  }, []);
  return on ? <Counted /> : null;
}
