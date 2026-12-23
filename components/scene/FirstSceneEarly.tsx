/**
 * Сцена головної й `/tv/` у статичному HTML (2026-12-22, обидва стани): яку сцену показати, залежить від часу, а час
 * сторінка знає лише після JS — тож на холодному відкритті картинка просилась через 9–18 с (Fast 3G, дзеркало). До першої
 * півночі сезону обидві сторінки показують сцену першого поясу (обличчя UTC+14, Кірітіматі), тож маленький скрипт у HTML
 * одразу додає `<link rel="preload" as="image" fetchpriority="high">` саме на неї — з тими самими `imagesrcset` /
 * `imagesizes`, що в `<img>` сцени (`sceneImage`), тож телефон бере малу копію, десктоп — повну, і лише одну. Після першої
 * півночі скрипт нічого не робить (сцена вже інша; її просить `preloadKitScene` під час рендеру). Демо — нічого.
 *
 * З 2026-12-23 — лише `/tv/` (preload з `media`): головна ставить картинку й preload прямо в HTML (`kitArtFramed`), бо
 * вбудований скрипт виконується лише після стилів сторінки, і на Fast 3G сцена головної з'являлась на 6–9 с.
 */
import { getData } from '@/lib/data/load';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { firstFace } from '@/lib/scene/firstFace';
import { kitSceneOfEvent } from '@/lib/scene/kitScene';
import { sceneImage } from '@/lib/scene/sceneImage';

/** Скрипт, що до `firstMidnight` додає preload картинки сцени (рядок для `<script>`; `null` — сцени немає). */
export function firstSceneScript(sizes: string, data = getData(), media?: string): string | null {
  const face = firstFace(data);
  const scene = face ? kitSceneOfEvent(data, face.event.id) : undefined;
  if (!face || !scene) return null;
  const img = sceneImage(scene, sizes);
  const attrs: [string, string][] = [
    ['rel', 'preload'],
    ['as', 'image'],
    ['fetchpriority', 'high'],
    // `/tv/` на телефоні — інформаційна сторінка без сцени: там картинка не потрібна.
    ...(media ? ([['media', media]] as [string, string][]) : []),
    ...(img.srcSet ? ([['imagesrcset', img.srcSet], ['imagesizes', img.sizes ?? sizes]] as [string, string][]) : []),
    ['href', img.src],
  ];
  const set = attrs.map(([k, v]) => `l.setAttribute(${JSON.stringify(k)},${JSON.stringify(v)});`).join('');
  return `(function(){if(Date.now()>=${face.firstMidnightMs})return;var l=document.createElement("link");${set}document.head.appendChild(l)})()`;
}

export function FirstSceneEarly({
  sizes,
  media,
  full = FULL_SITE_BUILD || IS_PRELAUNCH_BUILD,
}: {
  sizes: string;
  /** `media` посилання (preload лише там, де сцену справді видно). */
  media?: string;
  full?: boolean;
}) {
  if (!full) return null;
  const js = firstSceneScript(sizes, getData(), media);
  return js ? <script data-first-scene="" dangerouslySetInnerHTML={{ __html: js }} /> : null;
}
