/**
 * Сцена відліку як «трансляція» (SPEC-21b, рішення власника 2026-12-25): її можна поставити в плеєр головної чи сторінки
 * країни й у вікно кімнати. Скрізь, де ходить id джерела (`GuestRoomWindow.sourceId`, `?w=`, `?s=`, вибір у списку), у сцени
 * id `scene:<eventId>` — форма вікон, збереження, обмін місцями й «Повернути» лишаються ті самі.
 */
const PREFIX = 'scene:';

export const sceneIdOf = (eventId: string): string => `${PREFIX}${eventId}`;

export function isSceneId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(PREFIX);
}

/** Подія сцени; не сцена — `null`. */
export function sceneEventId(id: string | null | undefined): string | null {
  return id && isSceneId(id) ? id.slice(PREFIX.length) : null;
}
