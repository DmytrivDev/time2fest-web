/**
 * Статус сайту в цій збірці. Сайт один і сторінка одна (рішення власника 2026-12-24: «одна сторінка, один файл, де if else
 * різні»): ті самі файли `app/` збираються двічі - до свята (`prefest`) і на свято (`festive`), а Worker за перемикачем
 * віддає потрібний вигляд. У сторінці різне - лише під `PREFEST ? … : …`.
 *
 * Важкі блоки одного статусу беруть через `require` з умовою прямо на `process.env.*`: тоді код і стилі іншого статусу
 * не потрапляють у сторінку.
 */
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';

export const PREFEST = IS_PRELAUNCH_BUILD;
export type SiteStatus = 'prefest' | 'festive';
export const SITE_STATUS: SiteStatus = PREFEST ? 'prefest' : 'festive';
