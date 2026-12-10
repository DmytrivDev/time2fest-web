export interface ZonePageModel {
  slug: string | null;
  path: string;
  zoneId: string;
  regionId?: string;
  cityIds: string[];
  main: boolean;
  zoneMain: boolean;
  unitKey: string;
}
export interface CountryPages {
  iso: string;
  urlSlug: string;
  multi: boolean;
  pages: ZonePageModel[];
}
export function countryPageModels(): CountryPages[];
