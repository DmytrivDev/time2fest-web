/** Розділ «Канал стрімера» в кабінеті (SPEC-27): адреса мовою сторінки й якір. */
import { useSitePath } from '@/lib/auth/paths';

export const STREAMER_SECTION_ID = 'streamer';

export function useStreamerSection(): string {
  return `${useSitePath()('account')}#${STREAMER_SECTION_ID}`;
}
