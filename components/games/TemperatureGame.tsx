'use client';

import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/primitives/Button';
import { Icon } from '@/components/primitives/Icon';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import { loadWeather } from '@/lib/games/liveWeather';
import { unpackUnits } from '@/lib/games/pack';
import { unitName } from '@/lib/games/types';
import { shownTemp, TEMP_RANGE, temperaturePoints, temperatureRounds, withHints, withWeather, type WeatherQuestion } from '@/lib/games/weather';
import { formatTemp, usesFahrenheit } from '@/lib/weather/useWeather';
import { GameShell, type QuestionProps } from './GameShell';
import { useGameT } from './GameTexts';
import { Hints, useHints } from './Hints';
import { PlaceName, ScenePicture, preloadScene } from './Place';
import { countRow, levelAndCount, levelRow } from './settings';
import { styles as g } from './styles.gen';

const CHOICES = { unit: ['c', 'f'], level: ['all', 'easy', 'medium', 'hard'], count: [16, 8, 'all'] } as const;

/** «Вгадай температуру». */
export function TemperatureGame({ packed, art, more }: { packed: string; art: ReactNode; more: ReactNode }) {
  const units = unpackUnits(packed);
  const c = useGameT('common');
  const t = useGameT('temperature');
  return (
    <GameShell
      game="temperature"
      art={art}
      more={more}
      choices={CHOICES}
      base={() => ({ unit: usesFahrenheit() ? 'f' : 'c' })}
      rows={[{ key: 'unit', label: t('unit'), options: CHOICES.unit.map((value) => ({ value, label: value === 'c' ? '°C' : '°F' })) }, levelRow(c), countRow(c, CHOICES.count)]}
      summary={(o) => [o.unit === 'c' ? '°C' : '°F', ...levelAndCount(c, o)]}
      prepare={async (o) => {
        const file = await loadWeather();
        return file ? temperatureRounds(withWeather(units, file, Date.now()), o) : [];
      }}
      question={(p) => <Temperature {...p} />}
    />
  );
}

/** «−3°» без літери: шкалу видно з повзунка. */
const degrees = (n: number) => `${n < 0 ? '\u2212' : ''}${Math.abs(n)}°`;

function Temperature({ q, next, settings, onScore, answered, dock }: QuestionProps<WeatherQuestion, typeof CHOICES>) {
  const t = useGameT('temperature');
  const kinds = useTranslations('weather.kind');
  const f = settings.unit === 'f';
  const { min, max, start } = TEMP_RANGE[settings.unit];
  const [value, setValue] = useState<number>(start);
  const hints = useHints();
  const id = useId();
  useEffect(() => preloadScene(next?.unit), [next]);

  const actual = shownTemp(q.now.tempC, f);
  const off = Math.abs(value - actual);
  const at = (n: number) => `${(100 * (Math.min(max, Math.max(min, n)) - min)) / (max - min)}%`;
  const step = (d: number) => setValue((v) => Math.min(max, Math.max(min, v + d)));
  const letter = f ? 'F' : 'C';

  return (
    <div className={g.skyGrid}>
      <ScenePicture unit={q.unit} alt={unitName(q.unit)} className={g.skyPicture}>
        <PlaceName unit={q.unit} />
      </ScenePicture>
      <div className={g.skySide}>
        <h2 className={g.ask}>{t('question')}</h2>
        <Hints unit={q.unit} hints={hints} icon={<WeatherIcon kind="cloud" className={g.skyIcon} />} label={t('weather')} answered={answered} first={<><WeatherIcon kind={q.now.kind} className={g.skyIcon} />{kinds(q.now.kind)}</>} />
        {answered ? (
          <p className={g.verdictLine} data-right={off <= (f ? 5 : 3)} role="status">
            <Icon name={off <= (f ? 5 : 3) ? 'check-circle' : 'info'} size={22} />
            {off === 0 ? t('exact') : off <= (f ? 5 : 3) ? t('close') : t('off', { n: off })}
          </p>
        ) : null}
        <div className={g.skySlider}>
          <output htmlFor={id} className={g.skyValue} data-testid="games-value">
            {answered ? t('actual', { temp: formatTemp(q.now.tempC, f) }) : `${degrees(value)}${letter}`}
          </output>
          <div className={g.skySliderRow}>
            <button type="button" className={`t2f-focus ${g.skyStep}`} aria-label={t('less')} disabled={answered || value <= min} onClick={() => step(-1)}>
              <Icon name="minus" size={20} />
            </button>
            <div className={g.skyTrack} style={{ '--at': at(value) } as CSSProperties}>
              <input
                id={id}
                type="range"
                className="t2f-focus"
                aria-label={t('slider')}
                aria-valuetext={`${degrees(value)}${letter}`}
                min={min}
                max={max}
                step={1}
                value={value}
                disabled={answered}
                onChange={(e) => setValue(Number(e.target.value))}
              />
              {answered ? <span className={g.skyTruth} style={{ '--at': at(actual) } as CSSProperties} aria-hidden="true" /> : null}
            </div>
            <button type="button" className={`t2f-focus ${g.skyStep}`} aria-label={t('more')} disabled={answered || value >= max} onClick={() => step(1)}>
              <Icon name="plus" size={20} />
            </button>
          </div>
          <p className={g.skyScale} aria-hidden="true">
            {[0, 0.25, 0.5, 0.75, 1].map((k) => (
              <span key={k}>{degrees(Math.round(min + (max - min) * k))}</span>
            ))}
          </p>
          {answered ? <p className={g.skyYours}>{t('yours', { temp: `${degrees(value)}${letter}` })}</p> : null}
        </div>
        {dock ?? (
          <div className={g.dock}>
            <Button variant="coral" size="lg" onClick={() => onScore(withHints(temperaturePoints(value, q.now.tempC, f), hints.count))}>
              {t('answer')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
