/**
 * Сторінки країни (SPEC-24, D1): одне правило для сайту (обидві збірки), передстарту й сервера — вкладки, посилання,
 * sitemap, переадресації й адреси в листах. Чиста функція без набору даних: міста, порядок поясів і регіонів приходять ззовні.
 *
 * Країна з одним поясом — одна сторінка `/country/<urlSlug>/` без слага (AC-2). Країна з кількома поясами — сторінка на
 * кожен пояс (`pageSlug` головного міста поясу, AC-3), у США — на кожен регіон (`pageSlug` = регіон, AC-4); основа
 * `/country/<urlSlug>/` переадресовує на основну сторінку (сторінку `mainCityId`).
 * Порядок — як вкладки: за північчю поясу, у поясі — за порядком регіону (головний регіон поясу першим).
 */

export interface PageCity {
  id: string;
  zoneId: string;
  /** Слаг сторінки: головне місто поясу країни з кількома поясами, кожне місто США (регіон). */
  pageSlug?: string;
  /** Регіон США. */
  regionId?: string;
  isCountryMain?: boolean;
}

export interface CountryPagesInput {
  iso: string;
  /** Частина адреси `/country/<urlSlug>/`. */
  urlSlug: string;
  /** Головне місто країни: його сторінка — основна. */
  mainCityId?: string;
  cities: readonly PageCity[];
  /** Ключ порядку поясу (північ раніше — менше). */
  zoneOrder(zoneId: string): number;
  /** Порядок регіону в поясі (менше — раніше); без нього — головне місто поясу першим, далі за слагом. */
  regionOrder?(regionId: string): number | undefined;
}

export interface CountryPageModel {
  /** Слаг сторінки; `null` — країна з одним поясом (сторінка без слага). */
  slug: string | null;
  /** `/country/<urlSlug>/` або `/country/<urlSlug>/<slug>/`. */
  path: string;
  zoneId: string;
  regionId?: string;
  /** Міста сторінки (головне першим). */
  cityIds: string[];
  /** Основна сторінка країни (на неї веде основа `/country/<urlSlug>/`). */
  main: boolean;
  /** Перша сторінка свого поясу (головний регіон / сам пояс). */
  zoneMain: boolean;
  /**
   * Ключ одиниці наборів (AC-23): `ISO` для основної сторінки, `ISO@<zoneId>` для поясу,
   * `ISO@<zoneId>@<regionId>` для регіону, що не є головним у поясі.
   */
  unitKey: string;
}

/** Адреса сторінки країни або її поясу/регіону (зі скісною рискою — `trailingSlash: true`). */
export function zonePagePath(urlSlug: string, pageSlug?: string | null): string {
  return pageSlug ? `/country/${urlSlug}/${pageSlug}/` : `/country/${urlSlug}/`;
}

/** Ключ одиниці набору за поясом і регіоном (без урахування «основна сторінка → ISO»). */
export function pageUnitKey(iso: string, zoneId: string, regionId?: string | null): string {
  return regionId ? `${iso}@${zoneId}@${regionId}` : `${iso}@${zoneId}`;
}

/** Сторінки країни в порядку вкладок. Країна без міст — порожній список. */
export function countryPages(input: CountryPagesInput): CountryPageModel[] {
  const { iso, urlSlug, cities } = input;
  if (cities.length === 0) return [];
  const zoneIds = [...new Set(cities.map((c) => c.zoneId))].sort((a, b) => input.zoneOrder(a) - input.zoneOrder(b));
  const mainCity = cities.find((c) => c.id === input.mainCityId);

  if (zoneIds.length < 2) {
    const ordered = [...cities].sort((a, b) => Number(!!b.isCountryMain) - Number(!!a.isCountryMain));
    return [
      {
        slug: null,
        path: zonePagePath(urlSlug),
        zoneId: zoneIds[0]!,
        cityIds: ordered.map((c) => c.id),
        main: true,
        zoneMain: true,
        unitKey: iso,
      },
    ];
  }

  type Group = { slug: string; zoneId: string; regionId?: string; cities: PageCity[] };
  const pages: Group[] = [];
  for (const zoneId of zoneIds) {
    const own = cities.filter((c) => c.zoneId === zoneId);
    // Місто без власного слага (Мельбурн) — на сторінці головного міста поясу.
    const lead = own.find((c) => c.isCountryMain && c.pageSlug) ?? own.find((c) => c.pageSlug);
    const groups = new Map<string, Group>();
    for (const c of own) {
      const slug = c.pageSlug ?? lead?.pageSlug ?? c.id;
      let g = groups.get(slug);
      if (!g) {
        g = { slug, zoneId, cities: [] };
        groups.set(slug, g);
      }
      if (c.regionId && !g.regionId) g.regionId = c.regionId;
      g.cities.push(c);
    }
    const rank = (g: Group): number => {
      const r = g.regionId !== undefined ? input.regionOrder?.(g.regionId) : undefined;
      if (r !== undefined) return r;
      return g.cities.some((c) => c.isCountryMain) ? -1 : 0;
    };
    const list = [...groups.values()].sort((a, b) => rank(a) - rank(b) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    for (const g of list) {
      g.cities.sort((a, b) => Number(!!b.isCountryMain) - Number(!!a.isCountryMain));
      pages.push(g);
    }
  }

  const mainSlug = (mainCity && pages.find((p) => p.cities.includes(mainCity))?.slug) ?? pages[0]!.slug;
  const firstOfZone = new Set(zoneIds.map((z) => pages.find((p) => p.zoneId === z)!.slug));
  return pages.map((p) => {
    const main = p.slug === mainSlug;
    const zoneMain = firstOfZone.has(p.slug);
    return {
      slug: p.slug,
      path: zonePagePath(urlSlug, p.slug),
      zoneId: p.zoneId,
      ...(p.regionId ? { regionId: p.regionId } : {}),
      cityIds: p.cities.map((c) => c.id),
      main,
      zoneMain,
      unitKey: main ? iso : pageUnitKey(iso, p.zoneId, zoneMain ? null : p.regionId),
    };
  });
}

/** Сторінка за слагом з адреси; невідомий слаг — `undefined` (404). Без слага — сторінка країни з одним поясом. */
export function pageBySlug(pages: readonly CountryPageModel[], slug: string | null | undefined): CountryPageModel | undefined {
  return pages.find((p) => p.slug === (slug ?? null));
}

/** Основна сторінка країни. */
export function mainPage(pages: readonly CountryPageModel[]): CountryPageModel | undefined {
  return pages.find((p) => p.main) ?? pages[0];
}

/** Сторінка міста (події). */
export function pageOfCity(pages: readonly CountryPageModel[], cityId: string): CountryPageModel | undefined {
  return pages.find((p) => p.cityIds.includes(cityId));
}

/** Перша сторінка поясу (головний регіон). */
export function pageOfZone(pages: readonly CountryPageModel[], zoneId: string): CountryPageModel | undefined {
  return pages.find((p) => p.zoneId === zoneId);
}

/** Чи має країна окремі сторінки поясів (основа — переадресація). */
export function hasZonePages(pages: readonly CountryPageModel[]): boolean {
  return pages.length > 0 && pages[0]!.slug !== null;
}
