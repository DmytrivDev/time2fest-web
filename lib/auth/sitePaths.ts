/**
 * Сторінки входу, кабінету й «Мого графіка» та сусідні з ними (шлях без мови). Одна таблиця для `lib/auth/paths.ts`
 * (повний сайт) і `lib/prelaunch/paths.ts` (передстартова збірка — ті самі шляхи мовою сторінки).
 */
export const SITE_PATHS = {
  home: '/',
  countries: '/countries/',
  login: '/login/',
  signup: '/signup/',
  account: '/account/',
  schedule: '/schedule/',
  pass: '/pass/',
  passport: '/passport/',
  gifts: '/my-gifts/',
  payments: '/refunds/',
  terms: '/terms/',
  privacy: '/privacy/',
} as const;

export type SitePathKey = keyof typeof SITE_PATHS;
