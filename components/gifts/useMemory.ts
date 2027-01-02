'use client';

/** Дані паспорта для подарунків після свята: рядки штампів, числа й тексти картки та плаката. */
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { useProfile } from '@/lib/api/hooks/auth';
import { useStamps } from '@/lib/api/hooks/passport';
import { getData } from '@/lib/data/load';
import type { MemberText, MemoryText } from '@/lib/passport/memoryImage';
import { passportStamps, passportStats, type PassportStamp } from '@/lib/passport/passport';

/** Тексти картки й плаката; множина - за мовою сторінки. */
export function useMemoryText(rows: readonly PassportStamp[], name: string): MemoryText {
  const t = useTranslations('passport');
  return useMemo(() => {
    const s = passportStats(rows, getData());
    return {
      kicker: t('card.giftKicker'),
      line: t('card.giftLine', { count: rows.length }),
      posterTitle: t('card.posterTitle'),
      name,
      stats: [
        { value: s.stamps, label: t('tiles.stamps', { count: s.stamps }) },
        { value: s.countries, label: t('tiles.countries', { count: s.countries }) },
        { value: s.continents.size, label: t('tiles.continents', { count: s.continents.size }) },
        { value: s.zones, label: t('tiles.zones', { count: s.zones }) },
      ],
    };
  }, [rows, name, t]);
}

/** Тексти посвідчення «Перший сезон». */
export function useMemberText(rows: readonly PassportStamp[], name: string): MemberText {
  const t = useTranslations('myGifts');
  return useMemo(
    () => ({
      kind: t('member.kind'),
      title: t('member.title'),
      result: rows.length ? t('member.result', { count: rows.length, countries: passportStats(rows, getData()).countries }) : '',
      nameLabel: t('member.name'),
      name,
      untilLabel: t('member.until'),
      until: t('member.untilDate'),
    }),
    [t, rows, name],
  );
}

export function useMemoryRows(): { ready: boolean; rows: readonly PassportStamp[]; name: string } {
  const t = useTranslations('passport');
  const stamps = useStamps();
  const nick = useProfile()?.nick;
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- штампи відомі лише в браузері
  useEffect(() => setReady(true), []);
  const rows = useMemo(() => (ready ? passportStamps(stamps, getData()) : []), [ready, stamps]);
  return { ready, rows, name: nick || t('guestName') };
}

/** Картинка, яку ще малюють: `undefined` - чекаємо, `null` - не вийшло. Новий `make` - нова картинка. */
export function useImage(make: (() => Promise<string>) | null): { svg: string | null | undefined; retry: () => void } {
  const [state, setState] = useState<{ make: unknown; svg: string | null }>();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!make) return;
    let alive = true;
    make()
      .then((svg) => alive && setState({ make, svg }))
      .catch(() => alive && setState({ make, svg: null }));
    return () => {
      alive = false;
    };
  }, [make, turn]);
  return {
    svg: state && state.make === make ? state.svg : undefined,
    retry: () => {
      setState(undefined);
      setTurn((n) => n + 1);
    },
  };
}
