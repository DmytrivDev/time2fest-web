/**
 * Передстартова збірка: каталог мовою сторінки. Модуль стоїть на місці `@/lib/data/load` (`resolveAlias` у
 * `next.config.ts`): наявні компоненти сайту свята («Мій графік», паспорт, рейтинг, режим вечірки) беруть назви країн і
 * міст з `getData()` (поле `name.uk`), тож на сторінках en/es/fr вони мали б українські назви. `SiteProvider` ставить
 * сюди каталог мовою сторінки (`localizeDataset`) під час рендеру — як мову часу (`setDefaultTimeLocale`); каталог збірки
 * без перекладу — `catalogData()`.
 */
import type { Dataset } from '@/lib/data/types';
// Відносний шлях — сам модуль каталогу, а не ця підміна.
import { data } from '../../data/load';

export { buildDataset } from '../../data/build';
export { data };

let pageData: Dataset | null = null;

/** Каталог мовою сторінки (до `setPageData` — каталог збірки). */
export function getData(): Dataset {
  return pageData ?? data;
}

/** Каталог збірки без перекладу (база для `localizeDataset`). */
export function catalogData(): Dataset {
  return data;
}

export function setPageData(next: Dataset | null): void {
  pageData = next;
}
