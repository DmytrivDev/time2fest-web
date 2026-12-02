/**
 * Графік святкувань передстартового сайту: 18 карток, по одній на пояс (рішення власника 2026-12-02), у порядку півночі.
 * Сайт свята й `/before` читають `MAIN_CELEBRATIONS` (`lib/prefest/model.ts`) — він тут не змінюється.
 * Назви міст і пам’яток мовами сторінки беруться з `data/prelaunch/names/<мова>.json` (місто — за ідентифікатором
 * міста каталогу, пам’ятка — за українським текстом).
 */
import type { MAIN_CELEBRATIONS } from '@/lib/prefest/model';

export const PRELAUNCH_CELEBRATIONS: typeof MAIN_CELEBRATIONS = [
  { iso: 'KI', city: 'Кірітіматі', place: 'перша північ у світі', zoneId: 'utc+1400' },
  { iso: 'NZ', city: 'Окленд', place: 'Sky Tower', zoneId: 'utc+1300' },
  { iso: 'AU', city: 'Сідней', place: 'Harbour Bridge', zoneId: 'utc+1100' },
  { iso: 'JP', city: 'Токіо', place: 'дзвони храмів', zoneId: 'utc+0900' },
  { iso: 'HK', city: 'Гонконг', place: 'гавань Вікторія', zoneId: 'utc+0800' },
  { iso: 'TH', city: 'Бангкок', place: 'торговий центр CentralWorld', zoneId: 'utc+0700' },
  { iso: 'IN', city: 'Нью-Делі', place: 'Брама Індії', zoneId: 'utc+0530' },
  { iso: 'AE', city: 'Дубай', place: 'Бурдж-Халіфа', zoneId: 'utc+0400' },
  { iso: 'TR', city: 'Стамбул', place: 'площа Таксім', zoneId: 'utc+0300' },
  { iso: 'UA', city: 'Київ', place: 'майдан Незалежності', zoneId: 'utc+0200' },
  { iso: 'FR', city: 'Париж', place: 'Єлисейські Поля', zoneId: 'utc+0100' },
  { iso: 'GB', city: 'Лондон', place: 'Біг-Бен і London Eye', zoneId: 'utc+0000' },
  { iso: 'CV', city: 'Прая', place: 'острів Сантьягу', zoneId: 'utc-0100' },
  { iso: 'BR', city: 'Ріо-де-Жанейро', place: 'пляж Копакабана', zoneId: 'utc-0300' },
  { iso: 'US', city: 'Нью-Йорк', place: 'Таймс-сквер', zoneId: 'utc-0500' },
  { iso: 'MX', city: 'Мехіко', place: 'площа Сокало', zoneId: 'utc-0600' },
  { iso: 'US', city: 'Лос-Анджелес', place: 'Grand Park', zoneId: 'utc-0800' },
  { iso: 'US', city: 'Гонолулу', place: 'пляж Вайкікі', zoneId: 'utc-1000' },
];
