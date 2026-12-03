/**
 * Каталог мовою сторінки для наявних компонентів сайту свята (передстарт, пакет 3). У передстартовій збірці
 * `@/lib/data/load` — підміна `lib/prelaunch/noApi/dataLoad.ts` з цими функціями; в інших збірках (демо, тести) підміни
 * немає — тоді нічого не робимо, а база — звичайний каталог.
 */
import * as load from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';

type Prelaunch = { catalogData?: () => Dataset; setPageData?: (d: Dataset | null) => void };

export function catalogData(): Dataset {
  return (load as Prelaunch).catalogData?.() ?? load.getData();
}

export function setPageData(next: Dataset | null): void {
  (load as Prelaunch).setPageData?.(next);
}
