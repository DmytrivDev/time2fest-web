'use client';

/**
 * Людина рахується в онлайні на будь-якій сторінці (власник 2027-01-02), не лише там, де число показують. Починає за 4 с і
 * вантажиться окремим шматком: не заважає завантаженню сторінки й не міняє порядок стилів спільного макета. Нічого не зберігає.
 */
import { useEffect, useState, type ComponentType } from 'react';

const START_AFTER_MS = 4_000;

export function VisitCount() {
  const [Now, setNow] = useState<ComponentType | null>(null);
  useEffect(() => {
    let gone = false;
    const id = window.setTimeout(() => {
      void import('./VisitCountNow').then(
        (m) => {
          if (!gone) setNow(() => m.default);
        },
        () => undefined,
      );
    }, START_AFTER_MS);
    return () => {
      gone = true;
      window.clearTimeout(id);
    };
  }, []);
  return Now ? <Now /> : null;
}
