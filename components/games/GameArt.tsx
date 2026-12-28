import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { WeatherIcon } from '@/components/weather/WeatherIcon';
import type { GameId, GameUnit } from '@/lib/games/types';
import { SCENE_SIZES } from './Place';
import { styles as own } from './styles.gen';

/** Сцена, на якій намальовано картку гри, і чотири прапори для «Розстав». */
const SCENE: Record<GameId | 'countries', string> = { countries: 'FR', scene: 'JP', order: 'AU', temperature: 'NO', weather: 'GB' };
const FLAGS = ['NZ', 'JP', 'FR', 'BR'];

/** Картинка гри: сцена сайту й знак гри поверх неї. Прикраса: назва гри стоїть поруч текстом. */
type ArtClasses = Record<'artArt' | 'artAsk' | 'artFlags' | 'artHeat' | 'artKinds', string>;

/** `cls` - свої класи блока поза іграми (головна): стилі ігор туди не вантажаться. */
export function GameArt({ game, units, eager, small, cls: s = own }: { game: GameId | 'countries'; units: readonly GameUnit[]; eager?: boolean; small?: boolean; cls?: ArtClasses }) {
  const scene = units.find((u) => u.key === SCENE[game])!.scene;
  return (
    <div className={s.artArt} data-art={game} style={{ backgroundColor: scene.sky }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний webp набору, експорт без оптимізації */}
      <img src={scene.small} srcSet={`${scene.small} 800w, ${scene.full} 1920w`} sizes={small ? '340px' : SCENE_SIZES} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" />
      {game === 'countries' ? (
        <span className={s.artAsk}>
          <Icon name="globe" size={32} />
        </span>
      ) : null}
      {game === 'scene' ? <span className={s.artAsk}>?</span> : null}
      {game === 'order' ? (
        <span className={s.artFlags}>
          {FLAGS.map((iso, i) => (
            <span key={iso}>
              <Flag code={units.find((u) => u.iso === iso)!.flag} diameter={34} decorative />
              <b>{i + 1}</b>
              {i < FLAGS.length - 1 ? <Icon name="chevron-right" size={18} /> : null}
            </span>
          ))}
        </span>
      ) : null}
      {game === 'temperature' ? (
        <span className={s.artHeat}>
          <b>?°</b>
          <i />
        </span>
      ) : null}
      {game === 'weather' ? (
        <span className={s.artKinds}>
          {(['rain', 'snow', 'partly'] as const).map((k) => (
            <WeatherIcon key={k} kind={k} />
          ))}
        </span>
      ) : null}
    </div>
  );
}
