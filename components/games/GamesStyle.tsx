'use client';

import { GAMES_CSS } from './styles.gen';

/** Стилі ігор тегом у `<head>` (React ставить його один раз): лише там, де є гра. Чому не CSS-модуль - `scripts/games/gen-css.mjs`. */
export const GamesStyle = () => (
  <style href="t2f-games" precedence="t2f-games">
    {GAMES_CSS}
  </style>
);
