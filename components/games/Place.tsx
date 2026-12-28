import type { ReactNode } from 'react';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { sceneName, unitName, type GameUnit } from '@/lib/games/types';
import { styles as s } from './styles.gen';

/** Сцена місця: пам'ятка - у правій третині, тож на вузькому екрані лишаємо правий край. `alt` відповіді не видає. */
export function ScenePicture({ unit, alt, className, children }: { unit: GameUnit; alt: string; className?: string; children?: ReactNode }) {
  return (
    <div className={cn(s.scene, className)} style={{ backgroundColor: unit.scene.sky }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний webp набору, експорт без оптимізації */}
      <img src={unit.scene.full} srcSet={`${unit.scene.small} 800w, ${unit.scene.full} 1920w`} sizes="(max-width: 767px) 100vw, 60vw" alt={alt} draggable={false} decoding="async" />
      {children}
    </div>
  );
}

/** Прапор і назва поверх сцени. */
export function PlaceName({ unit, scene }: { unit: GameUnit; scene?: boolean }) {
  return (
    <p className={s.placeName}>
      <Flag code={unit.flag} diameter={28} decorative />
      <span>{scene ? sceneName(unit) : unit.multi || unit.city === unit.country ? unitName(unit) : `${unit.country} · ${unit.city}`}</span>
    </p>
  );
}

/** Наступну сцену браузер бере заздалегідь - тим самим розміром, що її покаже. */
export function preloadScene(unit: GameUnit | undefined): void {
  if (!unit) return;
  const img = new Image();
  img.sizes = '(max-width: 767px) 100vw, 60vw';
  img.srcset = `${unit.scene.small} 800w, ${unit.scene.full} 1920w`;
}
