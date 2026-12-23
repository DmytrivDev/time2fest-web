'use client';

/**
 * Сцена набору країни (`content/prelaunch/scenes`, конвеєр «Країни») поза сторінкою країни — для паспорта («Наступний
 * штамп»), «Мого графіка» (слоти) і режиму вечірки (пакет 4.10, 4.14, 4.19). Та сама сцена, що на сторінці країни
 * (`CountdownScene`: широка 480×200 — `WideSceneArt`, 3:2 — `<img>` з фокусом). Сцени в країни немає — синій
 * прямокутник у кольорах сцен (`KitSceneBlank`).
 */
import { WideSceneArt } from '@/components/player/WideSceneArt';
import { cn } from '@/components/primitives/cn';
import type { PrefestModel } from '@/lib/prefest/model';
import { sceneFile, type SceneFile } from '@/lib/prelaunch/kits';
import { sceneUrl } from '@/lib/scene/sceneImage';
import { isRasterScene, RasterSceneArt } from './RasterSceneArt';
import s from './kitScene.module.css';

/** Сцена одиниці «країна + пояс» за моделлю сайту: головний пояс країни бере й сцену країни (`JP`). */
export function kitSceneFor(model: Pick<PrefestModel, 'countriesByIso'>, iso: string, zoneId: string): SceneFile | undefined {
  const pc = model.countriesByIso.get(iso);
  const main = pc?.main ?? pc?.zones[0];
  return sceneFile(iso, zoneId, !pc || main?.zoneId === zoneId);
}

/** Слоти паспорта й графіка (вечірка — своє `sizes`, сцена там велика): на телефоні — до ширини екрана, на десктопі — до ~480 px. */
const SLOT_SIZES = '(max-width: 768px) 100vw, 480px';

/** Сцена на всю площу батька (батько — `position: relative` і має розмір). */
export function KitSceneArt({ scene, className, sizes = SLOT_SIZES }: { scene: SceneFile; className?: string; sizes?: string }) {
  if (isRasterScene(scene)) {
    return (
      <span className={cn(s.fill, className)} data-kit-scene="raster">
        <RasterSceneArt scene={scene} sizes={sizes} />
      </span>
    );
  }
  if (scene.wide) {
    return (
      <span className={cn(s.fill, className)} data-kit-scene="wide">
        <WideSceneArt src={sceneUrl(scene.src)} sky={scene.wide.sky} water={scene.wide.water} />
      </span>
    );
  }
  return (
    <span className={cn(s.fill, className)} data-kit-scene="">
      {/* eslint-disable-next-line @next/next/no-img-element -- статичний SVG сцени */}
      <img src={sceneUrl(scene.src)} alt="" aria-hidden="true" className={s.img} style={{ objectPosition: scene.position }} />
    </span>
  );
}

/** Сцени немає: синій прямокутник у кольорах сцен (небо й вода `WideSceneArt`). */
export function KitSceneBlank({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn(s.fill, s.blank, className)} data-kit-scene="blank" />;
}

/** Сцена або синій прямокутник. */
export function KitScene({ scene, className, sizes }: { scene: SceneFile | undefined; className?: string; sizes?: string }) {
  return scene ? <KitSceneArt scene={scene} className={className} {...(sizes ? { sizes } : {})} /> : <KitSceneBlank className={className} />;
}
