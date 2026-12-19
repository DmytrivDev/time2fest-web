/**
 * Чужий графік за коротким посиланням `[/uk|/es|/fr]/s/<id>` (рішення власника 2026-12-18): графік, нік і прапор
 * віддає сервер (`GET /api/schedule/share/:id`, `lib/api/hooks/scheduleShare.ts`). Тут — розбір адреси сторінки й
 * перевірка того, що прийшло, перед показом.
 */
import { isScheduleShareId } from '@time2fest/contracts';
import type { Dataset } from '@/lib/data/types';
import flagColors from '@/lib/flags/colors.json';

export interface SharedRoute {
  schedule: string[];
  nick: string | null;
  flagCode: string | null;
}

const FLAG_CODES = new Set(Object.keys(flagColors as Record<string, unknown>));

/** Id з адреси сторінки: «/uk/s/k3m9x2p7qa/» → «k3m9x2p7qa»; інакше `null`. */
export function shareIdFromPath(pathname: string): string | null {
  const m = /\/s\/([^/]+)\/?$/.exec(pathname);
  const id = m?.[1]?.toLowerCase() ?? null;
  return id && isScheduleShareId(id) ? id : null;
}

/** Код прапора, який сайт уміє намалювати (інакше без прапора). */
export function cleanFlag(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toLowerCase();
  return /^[a-z]{2}$/.test(code) && FLAG_CODES.has(code) ? code : null;
}

/** Відповідь сервера → те, що показуємо: лише відомі події, без повторів; прапор лише разом із ніком. */
export function sharedRouteOf(raw: SharedRoute, data: Dataset): SharedRoute {
  const nick = raw.nick?.trim() || null;
  return {
    schedule: [...new Set(raw.schedule)].filter((id) => data.eventsById.has(id)),
    nick,
    flagCode: nick ? cleanFlag(raw.flagCode) : null,
  };
}
