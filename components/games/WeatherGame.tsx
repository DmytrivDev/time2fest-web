'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/primitives/Icon';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { loadWeather } from '@/lib/games/liveWeather';
import { readSettings } from '@/lib/games/store';
import { unpackUnits } from '@/lib/games/pack';
import { unitName } from '@/lib/games/types';
import { SKIES, skyOf, weatherRounds, withHints, withWeather, type Sky, type WeatherQuestion } from '@/lib/games/weather';
import { runWeatherFx } from '@/lib/weather/fx';
import type { WeatherKind } from '@/lib/weather/kinds';
import { formatTemp, usesFahrenheit } from '@/lib/weather/useWeather';
import { GameShell, type QuestionProps } from './GameShell';
import { useGameT } from './GameTexts';
import { Hints, Thermometer, useHints } from './Hints';
import { PlaceName, ScenePicture, preloadScene } from './Place';
import { countRow, levelAndCount, levelRow } from './settings';
import { styles as g } from './styles.gen';

const CHOICES = { level: ['all', 'easy', 'medium', 'hard'], count: [8, 16] } as const;
const SKY_ICON: Record<Sky, WeatherKind> = { rain: 'rain', snow: 'snow', dry: 'partly' };

/** «Вгадай погоду». */
export function WeatherGame({ packed, art, more }: { packed: string; art: ReactNode; more: ReactNode }) {
  const units = unpackUnits(packed);
  const c = useGameT('common');
  return (
    <GameShell
      game="weather"
      art={art}
      more={more}
      choices={CHOICES}
      rows={[levelRow(c), countRow(c, CHOICES.count)]}
      summary={(o) => levelAndCount(c, o)}
      prepare={async (o) => {
        const file = await loadWeather();
        return file ? weatherRounds(withWeather(units, file, Date.now()), o) : [];
      }}
      question={(p) => <Weather {...p} />}
    />
  );
}

function Weather({ q, next, onScore, answered, dock }: QuestionProps<WeatherQuestion, typeof CHOICES>) {
  const t = useGameT('weather');
  const kinds = useTranslations('weather.kind');
  const [picked, setPicked] = useState<Sky | null>(null);
  // Градуси - ті самі, що вибрано в «Вгадай температуру».
  const [f] = useState(() => readSettings('temperature', { unit: ['c', 'f'] as const }, { unit: usesFahrenheit() ? 'f' : 'c' }).unit === 'f');
  const hints = useHints();
  useEffect(() => preloadScene(next?.unit), [next]);
  const sky = skyOf(q.now.kind)!;
  const temp = formatTemp(q.now.tempC, f);

  return (
    <div className={g.skyGrid}>
      <ScenePicture unit={q.unit} alt={unitName(q.unit)} className={g.skyPicture}>
        {answered ? <Falling kind={q.now.kind} /> : null}
        <PlaceName unit={q.unit} />
      </ScenePicture>
      <div className={g.skySide}>
        <h2 className={g.ask}>{t('question')}</h2>
        <Hints unit={q.unit} hints={hints} icon={<Thermometer className={g.skyIcon} />} label={t('temperature')} answered={answered} first={temp} />
        <ul className={g.skySkies}>
          {SKIES.map((k) => (
            <li key={k}>
              <button
                type="button"
                className={`t2f-focus ${g.skySky}`}
                disabled={answered}
                data-sky={k}
                data-state={!answered ? undefined : k === sky ? 'right' : k === picked ? 'wrong' : 'rest'}
                onClick={() => {
                  setPicked(k);
                  onScore(k === sky ? withHints(100, hints.count) : 0);
                }}
              >
                <WeatherIcon kind={SKY_ICON[k]} className={g.skySkyIcon} />
                {t(`sky.${k}`)}
              </button>
            </li>
          ))}
        </ul>
        {answered ? (
          <div role="status">
            <p className={g.verdictLine} data-right={picked === sky}>
              <Icon name={picked === sky ? 'check-circle' : 'info'} size={22} />
              {t(picked === sky ? 'right' : 'wrong')}
            </p>
            <p className={g.skyNow}>
              <WeatherIcon kind={q.now.kind} className={g.skyIcon} />
              {t('actual', { kind: kinds(q.now.kind), temp })}
            </p>
          </div>
        ) : null}
        {dock}
      </div>
    </div>
  );
}

/** Справжня погода на сцені після відповіді - той самий ефект, що на сторінках країн; з «менше руху» його немає. */
function Falling({ kind }: { kind: WeatherKind }) {
  const calm = useReducedMotion();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!calm && ref.current) return runWeatherFx(ref.current, kind);
  }, [calm, kind]);
  return calm ? null : <canvas ref={ref} aria-hidden="true" className={g.skyFx} />;
}
