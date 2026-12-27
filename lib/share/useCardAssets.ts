'use client';

/** Картинки й шрифт карток «Поділитися» штампом і кімнатою: спільне тло й логотип плюс свої (сцени, прапори, піктограма). */
import type { ShareRatio } from '@/lib/offers/shareImage';
import { CARD_BG_SRC, CARD_LOGO_SRC, type CardAssets } from './cardArt';
import { SHARE_FONT_SRC, shareFontStyle } from './shareFont';
import { isInlinePending, useInlineImages, type InlineImage } from './useInlineImages';

export interface UseCardAssets {
  /** Усе завантажено (чи не вдалося): картку можна показувати й зберігати. */
  ready: boolean;
  at: (src: string | undefined) => InlineImage | undefined;
  assets: (ratio: ShareRatio) => CardAssets;
}

export function useCardAssets(srcs: readonly (string | undefined)[]): UseCardAssets {
  const images = useInlineImages([CARD_BG_SRC.story, CARD_BG_SRC.square, CARD_LOGO_SRC, SHARE_FONT_SRC.cyrillic, SHARE_FONT_SRC.latin, ...srcs]);
  const at = (src: string | undefined) => (src ? images.get(src) : undefined);
  return {
    ready: !isInlinePending(images),
    at,
    assets: (ratio) => ({ bg: at(CARD_BG_SRC[ratio]), logo: at(CARD_LOGO_SRC), fontStyle: shareFontStyle(at(SHARE_FONT_SRC.cyrillic)?.uri, at(SHARE_FONT_SRC.latin)?.uri) }),
  };
}
