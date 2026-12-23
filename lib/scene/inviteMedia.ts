/**
 * Картинки й ролик знайомства з Time2Fest на запрошенні стрімера (дизайн затверджено власником 2026-12-23). Викликати з
 * серверного компонента сторінки: у браузер ідуть лише готові адреси, а не весь список сцен і медіа. Файли `/scenes/` і
 * `/media/` лежать у корені домену лише в повному сайті - у демо `undefined` (сторінка без картинок).
 */
import mediaJson from '@/data/prelaunch/media.json';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { sceneFile } from '@/lib/prelaunch/kits';
import { sceneImage } from './sceneImage';

export interface InviteScene {
  src: string;
  srcSet?: string;
}
export interface InviteMedia {
  /** Сідней - великий перший кадр. */
  hero: InviteScene;
  /** Токіо - картка відліку. */
  count: InviteScene;
  /** Чотири міста - картка «Живі трансляції». */
  live: InviteScene[];
  video?: { src: string; poster?: string; duration?: number };
}

const scene = (iso: string, zone: string): InviteScene | undefined => {
  const file = sceneFile(iso, zone, true);
  if (!file) return undefined;
  const { src, srcSet } = sceneImage(file, '');
  return { src, ...(srcSet ? { srcSet } : {}) };
};

export function inviteMedia(full: boolean = FULL_SITE_BUILD, locale: string = SITE_LOCALE): InviteMedia | undefined {
  if (!full) return undefined;
  const hero = scene('AU', 'utc+1100');
  const count = scene('JP', 'utc+0900');
  const live = [scene('FR', 'utc+0100'), scene('US', 'utc-0500'), scene('AE', 'utc+0400'), scene('BR', 'utc-0300')].filter((x) => x !== undefined);
  if (!hero || !count || live.length !== 4) return undefined;
  const items = (mediaJson as { items: Record<string, { src: string; poster?: string; duration?: number }> }).items;
  const v = items[`video:what:${locale}`] ?? items['video:what'];
  return {
    hero,
    count,
    live,
    ...(v ? { video: { src: v.src, ...(v.poster ? { poster: v.poster } : {}), ...(v.duration ? { duration: v.duration } : {}) } } : {}),
  };
}
