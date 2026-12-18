# Plan: SPEC-26 - Пас у подарунок

Spec: `docs/specs/SPEC-26-gift-pass.md`. Execution: one session (`gift-pass`), single lane, phases in order; local checks are targeted only (vitest `--maxWorkers=2`), the full run is the GitHub Actions `verify.yml` on the pushed branch `gift-pass` (never master).

## Wire contract - yes (additive)
- `packages/contracts/src/gift.ts` (types, `GIFT_*` reasons, token format), `gift.schemas.ts` (zod), `giftGuard.ts` (zod-free guards); `checkout.ts`/`checkout.schemas.ts`: optional `gift` in the start body and in `Order`. `scripts/contract-surface.baseline.json` regenerated.

## Payload migration - yes (raw SQL)
- `server/src/migrations/20261219_010000_gift_pass.ts` (+ `.json` snapshot copied from the previous one, no Payload collection change): table `gifts`. Named after `route-share`'s `20261218_210000_schedule_shares`; `index.ts` appended last (merge = keep both rows, route-share first).

## Work items

| # | Item | Files | Done means | AC |
|---|---|---|---|---|
| W1 | Contracts | `packages/contracts/src/gift*.ts`, `checkout*.ts`, `index.ts`, `schemas.ts` | schemas/guards accept the new shapes, unit tests | AC-1, AC-5, AC-9, AC-27 |
| W2 | Pure domain | `server/src/domain/gifts/{text,token,state}.ts` | sanitiser, token format, status derivation; unit tests | AC-1, AC-9, NFR-1 |
| W3 | Migration + store | `server/src/migrations/*gift_pass*`, `server/src/gifts/store.ts` | table, insert in the start tx, markReady/revoke/claim/release SQL | AC-13 |
| W4 | Start | `payments/service.ts`, `payments/store.ts` (`insertWithGift`), `endpoints/checkout.ts` | gift start skips `pass-owned`, metadata `gift:'1'`, `Order.gift` | AC-1, AC-2, AC-4 |
| W5 | Processor | `payments/process.ts` | paid gift → `markReady`, no grant; refund/dispute → `revoke` | AC-3, AC-11 |
| W6 | Gift service + routes | `server/src/gifts/service.ts`, `server/src/endpoints/gifts.ts`, `registries/routes.ts`, `registries/rateLimits.ts`, `endpoints/paymentsWiring.ts` | list / lookup / claim with the one-time rule and race safety | AC-5…AC-10 |
| W7 | Mail | `mail/templates/passGift.ts`, `payments/consentMail.ts` | one `passGift` letter instead of the consent letter for a gift | AC-12 |
| W8 | Subject data | `server/src/gifts/subjectData.ts`, `registries/subjectData.ts` | export/erase for buyer and recipient | AC-14 |
| W9 | Server tests | `server/test/unit/gift-*.test.ts`, `server/test/integration/gift-pass.int.test.ts` | one-time link, race, pass-owned, refund before/after, webhook metadata, rate limits, export/erase | AC-1…AC-15 |
| W10 | Web adapters | `lib/api/contracts/checkout.ts`, `lib/api/http/checkout.ts`, `lib/api/sim/checkout.ts` (+ `sim/gifts.ts`) | gift calls on both adapters; unit tests | AC-27 |
| W11 | Store + card | `stores/pass.ts`, `stores/gift.ts`, `components/pass/PassBuy.tsx`, `components/gift/*` | switch, fields, how-to window, ready window/notice | AC-20…AC-24 |
| W12 | Certificate | `lib/gift/certificate.ts`, `public/brand/fonts/manrope-cert-*.ttf`, `scripts/gift/cert-fonts.py` | PDF with Link annotation, QR, selectable text, 4 languages | AC-25 |
| W13 | Gift page | `app/gift/page.tsx`, `app/[locale]/gift/page.pl.tsx`, `components/gift/GiftPage.tsx`, prelaunch SEO row | states of AC-26 | AC-26 |
| W14 | Texts | `messages/{uk,en,es,fr}.json` (`gift.*`) | parity, short dashes, uk checked by `humanize-text-check` | NFR-3 |
| W15 | Docs | `docs/site/pass.md`, `docs/specs/README.md` row | page described | Docs patch |
| W16 | Verify | push `gift-pass`, CI, Vercel preview screenshots 1440/375, PDFs uk/en | report | all |

## Verification commands (local, targeted)
- `pnpm --dir packages/contracts exec vitest run test/gift.test.ts`
- `pnpm --dir server exec vitest run test/unit/gift-*.test.ts --maxWorkers=2`
- `pnpm exec vitest run tests/unit/gift --maxWorkers=2`
- `pnpm exec tsc --noEmit -p .` and `pnpm --dir server typecheck`
- Integration (`gift-pass.int.test.ts`) - on CI (Docker stack).

## Risks
- Shared files with `route-share`: `messages/*.json`, `registries/routes.ts`, `registries/rateLimits.ts`, `registries/subjectData.ts`, `migrations/index.ts`, `packages/contracts/src/{index,schemas}.ts`, `scripts/contract-surface.baseline.json` - append-only lines at the ends of lists to keep the merge trivial.
