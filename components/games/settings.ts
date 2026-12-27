import type { GameT } from './GameTexts';
import type { SettingRow } from './GameShell';

/** Рядки налаштувань, спільні для ігор. */
export const levelRow = (t: GameT): SettingRow => ({
  key: 'level',
  label: t('level'),
  options: ['all', 'easy', 'medium', 'hard'].map((value) => ({ value, label: t(`levels.${value}`) })),
});
export const countRow = (t: GameT, counts: readonly (number | string)[]): SettingRow => ({
  key: 'count',
  label: t('count'),
  options: [...counts].sort((a, b) => (a === 'all' ? 1 : b === 'all' ? -1 : Number(a) - Number(b))).map((value) => ({ value, label: value === 'all' ? t('countAll') : String(value) })),
});
/** «Від легкого до важкого», «8 питань на рівень». */
export const levelAndCount = (t: GameT, s: { level: string; count: number | string }): string[] => [
  t(`levels.${s.level}`),
  s.count === 'all' ? t('everything') : t('perLevel', { count: s.count }),
];
