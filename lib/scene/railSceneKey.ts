import type { MainCelebration } from '@/lib/prefest/model';
import type { SceneImage } from './sceneImage';

/** Готові адреси сцен карток розкладу за ключем картки (рахує `railScenes` на сервері сторінки). */
export type RailScenes = Readonly<Record<string, SceneImage>>;

export const railSceneKey = (c: Pick<MainCelebration, 'iso' | 'zoneId'>): string => `${c.iso}|${c.zoneId}`;
