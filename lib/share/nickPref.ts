'use client';

/** «Показувати мій нік» на картках «Поділитися» (маршрут, штамп): один вибір на пристрій, за замовчуванням - так. */
import { useCallback, useEffect, useState } from 'react';

const NICK_PREF = 't2f-route-share-nick';

export function readNickPref(): boolean {
  try {
    return window.localStorage.getItem(NICK_PREF) !== '0';
  } catch {
    return true;
  }
}

export function useNickPref(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(true);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- значення з localStorage лише на клієнті
  useEffect(() => setOn(readNickPref()), []);
  const set = useCallback((v: boolean) => {
    setOn(v);
    try {
      window.localStorage.setItem(NICK_PREF, v ? '1' : '0');
    } catch {
      // приватний режим — лише на цей перегляд
    }
  }, []);
  return [on, set];
}
