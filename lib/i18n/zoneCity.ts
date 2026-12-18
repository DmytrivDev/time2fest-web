/**
 * Місто поясу гостя мовою сторінки для підписів «за твоїм часом (Київ)» і картки маршруту «Північ о 12:00 · Київ»
 * (правка власника 2026-12-18: не латиницею, якщо є переклад). Назва береться з каталогу мовою сторінки (`getData()` —
 * на передстартовому сайті підмінений набором мови сторінки, у демо — мовою збірки), за останньою частиною назви
 * IANA; немає такого міста в каталозі — латиницею, як раніше (`viewerZoneLabel`). Пояс, обраний у кабінеті, — з його
 * підписом.
 */
import { getData } from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';
import { viewerTimeZone, viewerZoneChoice, viewerZoneLabel } from './time';

/** Назви поясів IANA, що не збігаються з ідентифікатором міста в каталозі (як на передстартовому сайті). */
export const ZONE_CITY_IDS: Record<string, string> = {
  kiev: 'kyiv',
  saigon: 'ho-chi-minh',
  ho_chi_minh: 'ho-chi-minh',
  calcutta: 'new-delhi',
  kolkata: 'new-delhi',
  katmandu: 'kathmandu',
  rangoon: 'yangon',
  godthab: 'nuuk',
  sao_paulo: 'rio-de-janeiro',
};

/** Місто каталогу для поясу IANA (`Europe/Kyiv` → назва Києва мовою каталогу) або `null`. */
export function zoneCatalogCity(timeZone: string, data: Pick<Dataset, 'citiesById'> = getData()): string | null {
  const raw = (timeZone.split('/').pop() ?? '').toLowerCase();
  return data.citiesById.get(ZONE_CITY_IDS[raw] ?? raw.replace(/_/g, '-'))?.name.uk ?? null;
}

/** Підпис міста поясу гостя мовою сторінки; без перекладу — латиницею. */
export function viewerCityLabel(timeZone: string = viewerTimeZone(), data: Pick<Dataset, 'citiesById'> = getData()): string {
  const chosen = viewerZoneChoice();
  if (chosen && chosen.timeZone === timeZone) return chosen.label;
  return zoneCatalogCity(timeZone, data) ?? viewerZoneLabel(timeZone);
}
