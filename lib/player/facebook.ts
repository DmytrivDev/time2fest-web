/**
 * Відео Facebook (SPEC-21b): лише адреса й рядок iframe, без SDK і без жодного запиту. Адреси приходять із сервера вже
 * нормалізованими (`packages/contracts/src/facebook.ts`); тут — друга перевірка перед тим, як вставити їх у сторінку.
 */
const HOST = /^(?:(?:www|m|web)\.)?facebook\.com$/;

/** `https`-адреса сторінки facebook.com: без чужих вузлів, портів, імен користувача й порожнього шляху. */
export function isFacebookVideoUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && HOST.test(url.hostname) && !url.port && !url.username && !url.password && url.pathname.length > 1;
}

/**
 * Звичайне вбудовування Facebook («Embedded Video Player»); `null` — адреса не з facebook.com. Автозапуск там завжди без
 * звуку, а на телефоні Facebook його не робить: людина натискає «грати» в самому плеєрі.
 */
export function facebookEmbedUrl(raw: string | null | undefined): string | null {
  if (!isFacebookVideoUrl(raw)) return null;
  return `https://www.facebook.com/plugins/video.php?${new URLSearchParams({ href: raw, show_text: 'false', autoplay: 'true', mute: '1' })}`;
}
