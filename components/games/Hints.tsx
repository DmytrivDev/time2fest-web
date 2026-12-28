'use client';

import { useState, type ReactNode } from 'react';
import { Icon } from '@/components/primitives/Icon';
import { HINT_COST } from '@/lib/games/weather';
import type { GameUnit } from '@/lib/games/types';
import { useGameT } from './GameTexts';
import { HintMap } from './HintMap';
import { styles as g } from './styles.gen';

/** Дві підказки: перша - за грою (погода чи температура), друга - мапа. Кожна забирає частку балів. */
export function useHints() {
  const [used, setUsed] = useState({ first: false, map: false });
  const [free, setFree] = useState(false);
  return { used, count: Number(used.first) + Number(used.map && !free), open: (k: 'first' | 'map') => setUsed((u) => ({ ...u, [k]: true })), refund: () => setFree(true) };
}

export function Hints({ unit, hints, icon, label, first, answered }: { unit: GameUnit; hints: ReturnType<typeof useHints>; icon: ReactNode; label: string; first: ReactNode; answered: boolean }) {
  const t = useGameT('common');
  const cost = t('hintCost', { percent: HINT_COST * 100 });
  const button = (k: 'first' | 'map', name: string, i: ReactNode) => (
    <button type="button" className={`t2f-focus ${g.hintButton}`} onClick={() => hints.open(k)} disabled={answered} data-hint={k}>
      {i}
      {name}
      <small>{cost}</small>
    </button>
  );
  return (
    <div className={g.hints} role="group" aria-label={t('hints')}>
      <div className={g.hintRow}>
        {hints.used.first ? (
          <p className={g.hintShown} role="status">
            {first}
          </p>
        ) : (
          button('first', label, icon)
        )}
        {hints.used.map ? null : button('map', t('map'), <Icon name="map" size={20} />)}
      </div>
      {hints.used.map ? <HintMap unit={unit} onFail={hints.refund} /> : null}
    </div>
  );
}

/** Термометр - штрихом іконок сайту (у спільному наборі його немає, а ігри нічого туди не додають). */
export function Thermometer({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className}>
      <path d="M9 13.6V5a3 3 0 0 1 6 0v8.6a5 5 0 1 1-6 0zM12 9v8" />
      <circle cx="12" cy="17.5" r="1.4" />
    </svg>
  );
}
