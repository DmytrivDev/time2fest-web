# SPEC-22b M2 — SEO and marketing parity of the full site (`--flavor prod`) with out-prelaunch

Date: 2026-12-21. Branch `spec-22b`. Scope: `scripts/site`, `scripts/prelaunch/seo-files.mjs`, page metadata, root layout. `workers/**` untouched (M1).

## Blocker found (outside M2, must be fixed before the domain switch)

**The `prod` flavor renders "service unavailable" (`BackendDown`) instead of every page.** `lib/api/ApiGuard.tsx` replaces the whole
app when a migrated domain has no `http` adapter; `lib/api/domains.ts` `MIGRATED_DOMAINS` contains `toasts`, `lib/api/http/domains.ts`
`HTTP_DOMAINS` does not. Verified on a local `build --flavor prod --locales en`: `out/index.html`, `out/pass/index.html`,
`out/country/japan/index.html` all carry `data-api-unavailable`; visible HTML text of `/country/japan/` is 137 chars vs 2 677 on
prelaunch, no `<h1>`, no story. The head tags are fine (they come from metadata), but page content and the JSON-LD `<script>`s
(rendered in the body) are not in the HTML. The int flavor does not show it (test build: missing domains fall back to sim).
Fix options (decision for the orchestrator): add a no-op `http` toasts adapter (toasts are off this season, `TOASTS_ON`), or drop
`toasts` from the prod domain list. Until then the new CI job `prod-seo` will be red on JSON-LD.

## URL parity (item 3)

Baseline: local `web/out-prelaunch` (build of 21.12, read-only): 325 HTML pages per locale × 4 = 1 300; sitemap 1 268 URLs.
Full site routes: `app/(live)/**`, `app/*` pages, `/country/<urlSlug>/` for every catalog country (`urlSlugOf`), zone pages from
`countryPagesOf` (= `scripts/prelaunch/zone-pages.mjs`, already tested equal).

| | count / pattern | resolution |
|---|---|---|
| Prelaunch pages present in the full site | 324 of 325 per locale | — |
| Country slugs | 246 catalog countries, all have `urlSlug`; full site uses the same `/country/<urlSlug>/` and the same zone slugs | no rename |
| Missing: `/pricing/` (+ `/uk|es|fr/pricing/`, legacy `/en/pricing/`) | 1 pattern × 4 locales | 301 → `/pass/` of the same locale in the generated `_redirects`; `/toasts` now goes straight to `/pass/` (no chain); `/pricing/` removed from the full-site sitemap |
| Extra in full site: `/before/`, `/about/` | 2 × 4 | stay `noindex`, not in sitemap |
| Extra: 20 multi-zone country bases (`/country/australia/` …) | 20 × 4 | noindex fallback with canonical to the main zone page (SPEC-24); on the domain the same `_redirects` 301 them, as on prelaunch |

Checked by `tests/unit/site/domain-seo.test.ts` ("кожна сторінка out-prelaunch — сторінка повного сайту або 301"): every
`allowedRoutes()` path is a full-site page or a `_redirects` source; the only non-page is `/pricing/`.

## What was done

1. **Indexing.** `lib/prelaunch/seo.ts`: `SITE_INDEX_BUILD` = `NEXT_PUBLIC_SITE_INDEX=1` and not test env and not prelaunch;
   `INDEX_BUILD` = prelaunch `--index` OR that. Only `FLAVORS.prod` sets the variable (`scripts/site/build.mjs`, also inlined in
   `next.config.ts`). test/int/edge-test/rehearsal (`NEXT_PUBLIC_ENV=test`) and the demo stay noindex: root layout default
   `robots: noindex` kept; `public/_headers` (X-Robots-Tag) unchanged for every non-prod output. Vercel demo: noindex comes from
   the meta (Vercel ignores `_headers`); unchanged. Private pages, country/zone pages without kit, 404, `/before/`, `/about/`,
   multi-zone bases stay noindex. No host logic in the build.
2. **Domain files.** `writeDomainFiles` (prod only, after assembly): `robots.txt` (allow + sitemap), `sitemap.xml`
   (`sitemapXml(…, FULL_SITE_STATIC_ROUTES)`, hreflang 4 + x-default), `_redirects` (`redirectsFile({ fullSite: true })`, 598
   rules, 6 with `*`), `_headers` = `public/_headers` without X-Robots-Tag + `/media/*` cache + HSTS/nosniff/XFO/frame-ancestors
   (`domainHeaders`); copies `content/prelaunch/media` → `/media/` (OG image, banner video, photos) and scenes → `/scenes/`.
   Generators are the prelaunch ones (`scripts/prelaunch/seo-files.mjs`), extended with parameters; the prelaunch build now uses the
   shared `MEDIA_CACHE_HEADERS` / `SECURITY_HEADERS` constants (byte-identical output). Note: the `workers.dev` noindex rule in the
   live out-prelaunch `_headers` comes from the prelaunch deploy script, not the build — the Worker (M1) owns host noindex.
3. **URL parity** — above.
4. **Head metadata.** `lib/i18n/fullSiteSeo.tsx`: in full-site builds pages call the prelaunch helpers in the build locale —
   `pageMetadata` (home, countries, pass, gift, the 7 legal docs incl. credits/help, room, rating, tv-info, passport, tv, login,
   signup, account, schedule, s), `countryMetadata` / `zoneMetadata` (`countrySeo`, same arguments as `app/[locale]/country/**`),
   `JsonLd` (home WebSite+Organization in en, breadcrumbs on countries, pass, room, legal, country, zone). Demo gets exactly its
   old metadata (`fallback`). Root layout (prod only): icons and `facebook-domain-verification` as on prelaunch (icons by absolute
   URL because uk/es/fr builds have a basePath).
   Verified on the local en prod build against out-prelaunch with `check.mjs --flavor prod`: **0 differences** in canonical,
   hreflang, title, description, robots, og:*/twitter:* on all shared en pages; JSON-LD differs on 314 pages only because of the
   blocker above (it sits in the RSC payload, not in HTML).
5. **Meta Pixel.** `components/site/MarketingTags.tsx` (Plerdy, `MetaPixelLoader`, `GoogleConsentSync`, `GaClickEvents` — the
   prelaunch components, host-gated to time2fest.com, consent from the same `guest.consent` written by the full-site `CookieLayer`)
   mounted in `app/layout.tsx` only when `SITE_INDEX_BUILD`. Covers `(live)`, pass/gift/auth/legal shells alike.
6. **Checks and CI.** `scripts/site/check.mjs --flavor prod` (`cfg.index`): open pages (sitemap set) without noindex, all others
   with it; `_headers` without X-Robots-Tag and with security + media rules; robots.txt, sitemap.xml, `_redirects` with
   `/pricing/ → /pass/`; with `--prelaunch` also title/description/robots/OG/JSON-LD equality. New job `prod-seo` in
   `.github/workflows/verify.yml`: `build:prelaunch:domain` + `pnpm build` (4 locales) + that check.

## Tests

- `npx vitest run --maxWorkers=2` on `tests/unit/site/**` (incl. new `domain-seo.test.ts`, extended `check.test.ts`),
  `tests/unit/i18n/full-site-seo.test.ts` (new), `full-site-meta.test.ts`, `tests/unit/prelaunch/{seo,zone-seo,redirects}.test.ts`:
  all pass (`css-fingerprint.test.ts` timed out once under parallel load, passes alone — pre-existing timing).
- `npx tsc --noEmit -p .`: clean. `npx eslint <changed files>`: clean.
- One local `node scripts/site/build.mjs --flavor prod --locales en` (216 s, out 584 MB incl. 315 MB media) + check, results above;
  output deleted afterwards.

## Open

- **Blocker:** `toasts` without http adapter → prod flavor shows BackendDown everywhere (see top). After the fix, rerun `prod-seo`.
- Country page body in prod is a client shell even without the blocker? Unknown until the fix — the checker's story comparison
  (AC-30) runs only for int; if the prod country HTML still has no story, crawlers lose the text content prelaunch serves.
- `/pricing/` → `/pass/` is a 301 now; if Creem's review still needs a "Pricing" page, keep one (owner's call).
- Mirror/edge: confirm on the Worker that `_redirects` wins over the existing fallback HTML of multi-zone bases and that
  `/media/*` Range (banner) works with the new asset set (M1).
- `media/` adds ~315 MB to `out`; the prelaunch deploy already ships it, but check the asset upload of the edge Worker.
