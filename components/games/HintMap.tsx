'use client';

import { useEffect, useMemo, useState } from 'react';
import { pointToPercent, type ZoneMapGeometry } from '@/lib/map/model';
import { unitName, type GameUnit } from '@/lib/games/types';
import { useGameT } from './GameTexts';
import { styles as s } from './styles.gen';

/** Підказка «Мапа»: увесь світ, країна (у великих - її частина в цьому поясі) підсвічена, місто - точка. */
export function HintMap({ unit, onFail }: { unit: GameUnit; onFail: () => void }) {
  const t = useGameT('common');
  const [geo, setGeo] = useState<ZoneMapGeometry | null | 'failed'>(null);
  useEffect(() => {
    let on = true;
    import('@/data/zonemap.json').then(
      (m) => on && setGeo(m.default as unknown as ZoneMapGeometry),
      () => {
        if (!on) return;
        setGeo('failed');
        onFail();
      },
    );
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- мапа вантажиться один раз на підказку
  }, []);
  const paths = useMemo(() => {
    if (!geo || geo === 'failed') return null;
    const all = geo.zones.flatMap((z) => z.countries.map((c) => ({ ...c, zoneId: z.zoneId })));
    const own = all.filter((c) => c.iso === unit.iso && c.zoneId === unit.zoneId && (!unit.regionId || c.region === unit.regionId));
    return { world: all.map((c) => c.d).join(''), own: own.map((c) => c.d).join('') };
  }, [geo, unit]);

  if (geo === 'failed') return <p className={s.mapNote}>{t('mapFail')}</p>;
  if (!geo || !paths) return <div className={s.map} data-loading="true" />;
  const { left, top } = pointToPercent(unit.point, geo.meta);
  return (
    <div className={s.map} role="img" aria-label={t('mapAlt', { place: unitName(unit) })} data-testid="games-map">
      <svg viewBox={`0 0 ${geo.meta.width} ${geo.meta.height}`} aria-hidden="true">
        <line x1="0" x2={geo.meta.width} y1={geo.meta.equatorY} y2={geo.meta.equatorY} className={s.mapEquator} />
        <path d={paths.world} className={s.mapLand} />
        {geo.borders ? <path d={geo.borders} className={s.mapBorder} /> : null}
        <path d={paths.own} className={s.mapOwn} />
      </svg>
      <span className={s.mapPin} style={{ left: `${left}%`, top: `${top}%` }} />
    </div>
  );
}
