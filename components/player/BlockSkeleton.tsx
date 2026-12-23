/**
 * Скелетон блоку під плеєром (рядок назви, коли плеєр із доком — головна й сторінка країни на телефоні й планшеті).
 *
 * 2026-12-23: три рядки скелетона були нижчі за справжній блок (820: 100 px проти 154 px), і, коли час ставав відомим,
 * «Зараз і далі» під ним стрибав на 53 px (CLS ≈ 0.21 на планшеті в усіх мовах). Тепер скелетон складено з тих самих
 * класів, що й справжній блок (`Caption` варіанта `title` + `ActionRow`): та сама сітка підпису, рядок назви з кружком
 * прапора тієї ж висоти, рядок підпису й ряд дій заввишки з кнопку — висота збігається за будь-якої ширини й мови, без
 * чисел для окремих мов.
 */
import { cn } from '@/components/primitives/cn';
import home from '@/components/live/home.module.css';

/** Заливка з відблиском — та сама, що в `Skeleton`. */
const SHINE = 't2f-shine relative overflow-hidden bg-surface';
/** Діаметр прапора в назві (`Flag` розміру `md`, `Caption`). */
const FLAG_D = 26;

export function BlockSkeletonTitle({ actions }: { actions: boolean }) {
  return (
    <>
      <div data-caption="title" className={cn(home.caption, home.captionTitleOnly)} aria-hidden="true">
        <p className={home.title}>
          <span className={home.titleFlag}>
            <span className={cn(SHINE, 'inline-block shrink-0 rounded-full align-middle')} style={{ width: FLAG_D, height: FLAG_D }} />
          </span>
          <span className={cn(SHINE, 'inline-block h-4 w-1/3 rounded-sm align-middle')} />
        </p>
        <p className={home.sub}>
          <span className={cn(SHINE, 'inline-block h-3 w-2/3 rounded-sm align-middle')} />
        </p>
      </div>
      {actions ? (
        <div className={home.actions} aria-hidden="true">
          <span className={cn(SHINE, 'block min-h-touch-min w-1/2 rounded-full')} />
        </div>
      ) : null}
    </>
  );
}
