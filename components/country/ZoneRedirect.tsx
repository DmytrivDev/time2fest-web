'use client';

/**
 * Основа `/country/<urlSlug>/` країни з кількома поясами в повному сайті (SPEC-24 AC-8): статичний експорт не вміє 301 з
 * параметрами, тож сторінка на клієнті замінює адресу на сторінку поясу (`?zone=` / `?e=` [`&s=`] → сторінка поясу/події,
 * без параметрів — основна). Поки триває заміна — той самий скелетон сторінки країни, що й під час завантаження.
 */
import { useEffect } from 'react';
import { CountrySkeleton } from '@/components/skeleton/LiveSkeletons';
import { SITE_BASE_PATH } from '@/lib/i18n/basePath';
import { baseRedirectHref, type BaseRedirectTargets } from '@/lib/pages/countryPages';

export function ZoneRedirect({ targets }: { targets: BaseRedirectTargets }) {
  useEffect(() => {
    window.location.replace(`${SITE_BASE_PATH}${baseRedirectHref(window.location.search, targets)}`);
  }, [targets]);
  return <CountrySkeleton />;
}
