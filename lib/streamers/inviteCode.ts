/** Код запрошення з адреси (SPEC-27): `/uk/streamer/<код>`; без сервера (розробка, демо) - ще й `/streamer/#<код>`. */
import { normalizeStreamerCode } from '@time2fest/contracts';

export function inviteCodeFrom(url: { pathname: string; hash: string }): string | null {
  const m = /\/streamer\/([^/]+)\/?$/.exec(url.pathname);
  return normalizeStreamerCode(m?.[1]) ?? normalizeStreamerCode(url.hash.replace(/^#/, ''));
}
